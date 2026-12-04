// js/sales-telegram.js
// Cierre Comercial, Cascada Waterfall, Bot de Telegram (Disparo Único) y Crédito Casa Tasa 0%
import {
  doc,
  setDoc,
  updateDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { db } from "./firebase-config.js";
import {
  state,
  formatMXN,
  round2,
  cleanVin,
  isValidVin,
  getTodayIso,
  computeNextMonthDueDate,
  evaluateLoanSemaphore,
  canEditOperations,
  canDeleteRecords
} from "./state-utils.js";

// ============================================================================
// 1. MOTOR DE NOTIFICACIONES TELEGRAM (SIN STICKERS, FORMATO EJECUTIVO HTML)
// ============================================================================
function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function sendTelegramTestMessage(token, chatId) {
  const cleanToken = String(token || "").trim().replace(/^bot/i, "");
  const cleanChatId = String(chatId || "").trim();

  if (!cleanToken || !cleanChatId) {
    throw new Error("Falta capturar el Token o el Chat ID del grupo.");
  }

  const text = [
    "<b>AUTOPCION OAXACA - PRUEBA DE CONEXION ERP</b>",
    "----------------------------------------",
    "El enlace entre el sistema ERP y el grupo de socios se encuentra activo.",
    `Fecha: ${getTodayIso()}`,
    "Estado: Listo para recibir reportes automaticos de ventas."
  ].join("\n");

  const response = await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: cleanChatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true
    })
  });

  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(result.description || `Error HTTP ${response.status} en Telegram.`);
  }
  return result;
}

async function sendTelegramSaleNotification(payload) {
  const { telegramBotToken, telegramChatId, telegramEnabled } = state.integrations || {};
  if (!telegramEnabled || !telegramBotToken || !telegramChatId) {
    return { sent: false, reason: "Integración pausada o sin credenciales." };
  }

  const cleanToken = String(telegramBotToken).trim().replace(/^bot/i, "");
  const cleanChatId = String(telegramChatId).trim();

  const partnersLines =
    payload.partnersList.length > 0
      ? payload.partnersList
          .map(
            (p) =>
              `- ${escapeHtml(p.nombre)} (${(p.porcentajeParticipacion * 100).toFixed(1)}%): ` +
              `Capital ${formatMXN(p.aportacion, 2)} | Utilidad ${formatMXN(p.gananciaAsignada, 2)}`
          )
          .join("\n")
      : "- Operacion sin socios individuales registrados.";

  const retentionNote = payload.liquidacionRetenida
    ? "ESTATUS DISPERSION: RETENIDA POR CREDITO CASA (Se libera al liquidar saldo)"
    : "ESTATUS DISPERSION: LIBERADA PARA PAGO A SOCIOS";

  const messageLines = [
    "<b>REPORTE DE UNIDAD VENDIDA - AUTOPCION OAXACA</b>",
    "----------------------------------------",
    `<b>Unidad:</b> ${escapeHtml(payload.vehiculoDescripcion)}`,
    `<b>VIN:</b> <code>${escapeHtml(payload.vin)}</code>`,
    `<b>Fecha de Venta:</b> ${escapeHtml(payload.fechaVenta)}`,
    `<b>Modalidad:</b> ${escapeHtml(payload.tipoVenta)}`,
    `<b>Vendedor:</b> ${escapeHtml(payload.vendedor || "Directa")}`,
    "----------------------------------------",
    "<b>DESGLOSE FINANCIERO</b>",
    `Precio de Venta: <b>${formatMXN(payload.precioVentaFinal, 2)}</b>`,
    `Costo Total Adquisicion: ${formatMXN(payload.costoTotal, 2)}`,
    `Comision Vendedor: ${formatMXN(payload.comisionTotalVendedor, 2)}`,
    `Utilidad Neta Unidad: <b>${formatMXN(payload.utilidadNeta, 2)}</b>`,
    `Retencion Fija Lote (${payload.wfPct}%): ${formatMXN(payload.aporteGastosFijos, 2)}`,
    `Utilidad Distribuible Socios: <b>${formatMXN(payload.utilidadNetaDistribuible, 2)}</b>`,
    "----------------------------------------",
    "<b>PARTICIPACION DE SOCIOS</b>",
    partnersLines,
    "----------------------------------------",
    `<b>${retentionNote}</b>`
  ];

  const response = await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: cleanChatId,
      text: messageLines.join("\n"),
      parse_mode: "HTML",
      disable_web_page_preview: true
    })
  });

  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(result.description || `Error HTTP ${response.status}`);
  }
  return { sent: true };
}

// ============================================================================
// 2. MODAL DE CIERRE COMERCIAL Y CASCADA WATERFALL
// ============================================================================
export function openSaleLiquidationModal(vin) {
  if (!canEditOperations()) return;

  state.activeSaleVin = vin;
  const pub = state.publicVehicles.find((v) => v.vin === vin) || {};
  const priv = state.privateVehiclesMap[vin] || {};
  const alertBox = document.getElementById("sale-form-alert");
  alertBox?.classList.add("hidden");

  document.getElementById("sale-vin").value = vin;
  document.getElementById("sale-modal-title").textContent =
    `Cierre Comercial y Cascada • ${pub.marca || ""} ${pub.modelo || ""} (${vin})`;

  const todayIso = getTodayIso();
  document.getElementById("sale-fecha").value = priv.fechaVenta || todayIso;
  document.getElementById("sale-tipo").value = priv.tipoVenta || "Contado";
  document.getElementById("sale-vendedor").value = priv.vendedor || "Armando";
  document.getElementById("sale-factura-folio").value = priv.facturaFiscalFolio || "";

  document.getElementById("sale-cliente-nombre").value = priv.clienteNombre || "";
  document.getElementById("sale-cliente-tel").value = priv.clienteTelefono || "";
  document.getElementById("sale-cliente-dir").value = priv.clienteDireccion || "";

  const costoTotal = round2(
    Number(priv.precioToma || 0) +
      Number(priv.gastoPlacas || 0) +
      Number(priv.gastoRefacturacion || 0) +
      Number(priv.gastoHojalateria || 0) +
      Number(priv.gastoMecanico || 0) +
      Number(priv.esteticaAutomotriz || 0)
  );

  document.getElementById("sale-costo-total").value = costoTotal;
  document.getElementById("sale-precio-final").value =
    priv.precioVentaFinal || pub.precioVentaFinal || 0;
  document.getElementById("sale-enganche").value = priv.montoEnganche || 0;
  document.getElementById("sale-desembolso").value = priv.desembolsoFinanciamiento || 0;

  document.getElementById("sale-comision-trad").value = priv.comisionTradicional ?? 3000;
  document.getElementById("sale-comision-banco").value = priv.comisionBanco ?? 0;
  document.getElementById("sale-bono-lote").value = priv.ingresoExtraBonoBanco ?? 0;

  document.getElementById("sale-override-profit").checked = Boolean(priv.manualProfitOverride);

  const wfPct = Number(state.settings.waterfallRetentionPct ?? 30);
  const wfLabel = document.getElementById("sale-wf-pct-label");
  if (wfLabel) wfLabel.textContent = String(wfPct);

  document.getElementById("sale-loan-plazo").value = 3;
  document.getElementById("sale-loan-diapago").value = 15;
  document.getElementById("sale-loan-prox-venc").value = computeNextMonthDueDate(todayIso, 15);
  document.getElementById("sale-loan-notas").value = "";
  document.getElementById("sale-audit-notes").value = priv.notasLiquidacion || "";

  toggleSaleCreditBox();
  recalculateSaleWaterfallPreview();

  document.getElementById("sale-liquidation-modal")?.classList.remove("hidden");
}

function toggleSaleCreditBox() {
  const tipo = document.getElementById("sale-tipo")?.value || "Contado";
  const box = document.getElementById("sale-credit-config-box");
  if (box) box.classList.toggle("hidden", tipo !== "Crédito Casa");
}

function recalculateSaleWaterfallPreview() {
  const vin = state.activeSaleVin;
  if (!vin) return;
  const priv = state.privateVehiclesMap[vin] || {};

  const costoTotal = round2(document.getElementById("sale-costo-total")?.value);
  const precioVentaFinal = round2(document.getElementById("sale-precio-final")?.value);
  const montoEnganche = round2(document.getElementById("sale-enganche")?.value);
  const comTrad = round2(document.getElementById("sale-comision-trad")?.value);
  const comBanco = round2(document.getElementById("sale-comision-banco")?.value);
  const comisionTotalVendedor = round2(comTrad + comBanco);

  document.getElementById("sale-comision-total").value = comisionTotalVendedor;

  const isOverride = document.getElementById("sale-override-profit")?.checked;
  const utilInput = document.getElementById("sale-utilidad-neta");
  const fijosInput = document.getElementById("sale-aporte-fijos");
  const distInput = document.getElementById("sale-utilidad-distribuible");

  utilInput.readOnly = !isOverride;
  fijosInput.readOnly = !isOverride;

  let utilidadNeta = 0;
  let aporteGastosFijos = 0;
  let utilidadNetaDistribuible = 0;

  if (!isOverride) {
    utilidadNeta = round2(precioVentaFinal - costoTotal - comisionTotalVendedor);
    const wfPct = Number(state.settings.waterfallRetentionPct ?? 30) / 100;
    if (utilidadNeta > 0) {
      aporteGastosFijos = round2(utilidadNeta * wfPct);
      utilidadNetaDistribuible = round2(utilidadNeta - aporteGastosFijos);
    } else {
      aporteGastosFijos = 0;
      utilidadNetaDistribuible = utilidadNeta;
    }
    utilInput.value = utilidadNeta;
    fijosInput.value = aporteGastosFijos;
    distInput.value = utilidadNetaDistribuible;
  } else {
    utilidadNeta = round2(utilInput.value);
    aporteGastosFijos = round2(fijosInput.value);
    utilidadNetaDistribuible = round2(utilidadNeta - aporteGastosFijos);
    distInput.value = utilidadNetaDistribuible;
  }

  const tipoVenta = document.getElementById("sale-tipo")?.value || "Contado";
  if (tipoVenta === "Crédito Casa") {
    const financiado = Math.max(0, round2(precioVentaFinal - montoEnganche));
    const plazo = Math.max(1, parseInt(document.getElementById("sale-loan-plazo")?.value, 10) || 1);
    const mensualidad = round2(financiado / plazo);
    document.getElementById("sale-loan-financiado").value = financiado;
    document.getElementById("sale-loan-mensualidad").value = mensualidad;
    document.getElementById("sale-desembolso").value = financiado;
  }

  const partMap = priv.participaciones || {};
  const partnersArray = Object.values(partMap).filter((p) => Number(p.aportacion || 0) > 0);
  const totalCap = round2(partnersArray.reduce((acc, p) => acc + Number(p.aportacion || 0), 0));

  let sumAssignedProfit = 0;
  let maxPartnerIdx = 0;
  let maxContribution = -1;

  const computedPartners = partnersArray.map((p, idx) => {
    const ap = round2(p.aportacion);
    if (ap > maxContribution) {
      maxContribution = ap;
      maxPartnerIdx = idx;
    }
    const pct = totalCap > 0 ? ap / totalCap : 0;
    const ganancia = round2(utilidadNetaDistribuible * pct);
    sumAssignedProfit = round2(sumAssignedProfit + ganancia);
    return {
      investorId: p.investorId,
      nombre: p.nombre,
      aportacion: ap,
      porcentajeParticipacion: Number(pct.toFixed(6)),
      gananciaAsignada: ganancia,
      devolucionTotal: round2(ap + ganancia)
    };
  });

  if (computedPartners.length > 0) {
    const pennyDiff = round2(utilidadNetaDistribuible - sumAssignedProfit);
    if (Math.abs(pennyDiff) > 0 && Math.abs(pennyDiff) <= 0.1) {
      computedPartners[maxPartnerIdx].gananciaAsignada = round2(
        computedPartners[maxPartnerIdx].gananciaAsignada + pennyDiff
      );
      computedPartners[maxPartnerIdx].devolucionTotal = round2(
        computedPartners[maxPartnerIdx].aportacion + computedPartners[maxPartnerIdx].gananciaAsignada
      );
    }
  }

  const tbody = document.getElementById("tbody-sale-waterfall-preview");
  if (!tbody) return;

  if (computedPartners.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align:center; color:var(--text-muted); padding:1rem;">
          Esta unidad no tiene aportaciones de socios registradas (Consignación o Capital 100% Lote).
        </td>
      </tr>
    `;
    return;
  }

  const isRetained = tipoVenta === "Crédito Casa";
  tbody.innerHTML = computedPartners
    .map(
      (p) => `
      <tr>
        <td><strong>${p.nombre}</strong></td>
        <td>${formatMXN(p.aportacion, 2)}</td>
        <td>${(p.porcentajeParticipacion * 100).toFixed(2)}%</td>
        <td><strong>${formatMXN(p.gananciaAsignada, 2)}</strong></td>
        <td><strong>${formatMXN(p.devolucionTotal, 2)}</strong></td>
        <td>
          ${
            isRetained
              ? `<span class="semaphore-badge pendiente">RETENIDO POR COBRANZA</span>`
              : `<span class="semaphore-badge liquidado">LISTO PARA DISPERSIÓN</span>`
          }
        </td>
      </tr>
    `
    )
    .join("");
}

async function submitSaleLiquidationForm(e) {
  e.preventDefault();
  if (!canEditOperations()) return;

  const vin = state.activeSaleVin;
  if (!vin) return;

  const alertBox = document.getElementById("sale-form-alert");
  alertBox.classList.add("hidden");

  const btn = document.getElementById("btn-submit-sale-liquidation");
  btn.disabled = true;

  try {
    const nowIso = new Date().toISOString();
    const pub = state.publicVehicles.find((v) => v.vin === vin) || {};
    const priv = state.privateVehiclesMap[vin] || {};

    // Bandera para disparar Telegram únicamente la primera vez que pasa a Vendida
    const isFirstTimeSold = pub.estatus !== "Vendida" && priv.estatus !== "Vendida" && !priv.telegramSaleNotified;

    const fechaVenta = document.getElementById("sale-fecha").value;
    const tipoVenta = document.getElementById("sale-tipo").value;
    const vendedor = document.getElementById("sale-vendedor").value.trim();
    const facturaFiscalFolio = document.getElementById("sale-factura-folio").value.trim();
    const clienteNombre = document.getElementById("sale-cliente-nombre").value.trim().toUpperCase();
    const clienteTelefono = document.getElementById("sale-cliente-tel").value.trim();
    const clienteDireccion = document.getElementById("sale-cliente-dir").value.trim();

    const costoTotal = round2(document.getElementById("sale-costo-total").value);
    const precioVentaFinal = round2(document.getElementById("sale-precio-final").value);
    const montoEnganche = round2(document.getElementById("sale-enganche").value);
    const desembolsoFinanciamiento = round2(document.getElementById("sale-desembolso").value);
    const comisionTradicional = round2(document.getElementById("sale-comision-trad").value);
    const comisionBanco = round2(document.getElementById("sale-comision-banco").value);
    const comisionTotalVendedor = round2(comisionTradicional + comisionBanco);
    const ingresoExtraBonoBanco = round2(document.getElementById("sale-bono-lote").value);

    const manualProfitOverride = Boolean(document.getElementById("sale-override-profit").checked);
    const utilidadNeta = round2(document.getElementById("sale-utilidad-neta").value);
    const aporteGastosFijos = round2(document.getElementById("sale-aporte-fijos").value);
    const utilidadNetaDistribuible = round2(document.getElementById("sale-utilidad-distribuible").value);
    const notasLiquidacion = document.getElementById("sale-audit-notes").value.trim();

    const isCreditCasa = tipoVenta === "Crédito Casa";
    const montoFinanciado = isCreditCasa ? Math.max(0, round2(precioVentaFinal - montoEnganche)) : 0;
    const liquidacionRetenida = isCreditCasa && montoFinanciado > 0;

    const partMap = { ...(priv.participaciones || {}) };
    const totalCap = Number(priv.totalCapitalSocios || 0);
    let sumAssigned = 0;
    let maxKey = null;
    let maxVal = -1;

    Object.keys(partMap).forEach((k) => {
      const ap = round2(partMap[k].aportacion);
      if (ap > maxVal) {
        maxVal = ap;
        maxKey = k;
      }
      const pct = totalCap > 0 ? ap / totalCap : 0;
      const gan = ap > 0 ? round2(utilidadNetaDistribuible * pct) : 0;
      sumAssigned = round2(sumAssigned + gan);
      partMap[k] = {
        ...partMap[k],
        porcentajeParticipacion: Number(pct.toFixed(6)),
        gananciaAsignada: gan,
        devolucionTotal: round2(ap + gan)
      };
    });

    if (maxKey && maxVal > 0) {
      const pennyDiff = round2(utilidadNetaDistribuible - sumAssigned);
      if (Math.abs(pennyDiff) > 0 && Math.abs(pennyDiff) <= 0.1) {
        partMap[maxKey].gananciaAsignada = round2(partMap[maxKey].gananciaAsignada + pennyDiff);
        partMap[maxKey].devolucionTotal = round2(
          partMap[maxKey].aportacion + partMap[maxKey].gananciaAsignada
        );
      }
    }

    const vehiculoDescripcion = `${pub.marca || ""} ${pub.modelo || ""} ${pub.version || ""} ${pub.anio || ""}`.trim();

    await updateDoc(doc(db, "vehicles_public", vin), {
      estatus: "Vendida",
      precioVentaFinal,
      updatedAt: nowIso
    });

    let telegramNotifiedFlag = Boolean(priv.telegramSaleNotified);

    if (isFirstTimeSold) {
      try {
        const partnersList = Object.values(partMap).filter((p) => Number(p.aportacion || 0) > 0);
        const tgRes = await sendTelegramSaleNotification({
          vin,
          vehiculoDescripcion,
          fechaVenta,
          tipoVenta,
          vendedor,
          costoTotal,
          precioVentaFinal,
          comisionTotalVendedor,
          utilidadNeta,
          wfPct: Number(state.settings.waterfallRetentionPct ?? 30),
          aporteGastosFijos,
          utilidadNetaDistribuible,
          liquidacionRetenida,
          partnersList
        });
        if (tgRes.sent) telegramNotifiedFlag = true;
      } catch (tgErr) {
        console.warn("Venta guardada, pero falló el envío a Telegram:", tgErr.message);
      }
    }

    await setDoc(
      doc(db, "vehicles_private", vin),
      {
        estatus: "Vendida",
        fechaVenta,
        tipoVenta,
        vendedor,
        facturaFiscalFolio,
        clienteNombre,
        clienteTelefono,
        clienteDireccion,
        precioVentaFinal,
        montoEnganche,
        desembolsoFinanciamiento,
        comisionTradicional,
        comisionBanco,
        comisionTotalVendedor,
        ingresoExtraBonoBanco,
        manualProfitOverride,
        utilidadNeta,
        aporteGastosFijos,
        utilidadNetaDistribuible,
        liquidacionRetenida,
        participaciones: partMap,
        notasLiquidacion,
        telegramSaleNotified: telegramNotifiedFlag,
        updatedAt: nowIso
      },
      { merge: true }
    );

    for (const k of Object.keys(partMap)) {
      const p = partMap[k];
      if (Number(p.aportacion || 0) > 0) {
        await setDoc(
          doc(db, "investments", `${vin}_${k}`),
          {
            id: `${vin}_${k}`,
            vin,
            vehiculoDescripcion,
            estatusUnidad: "Vendida",
            investorId: k,
            investorNombre: p.nombre,
            aportacion: p.aportacion,
            porcentajeParticipacion: p.porcentajeParticipacion,
            gananciaSocio: p.gananciaAsignada,
            devolucionTotal: p.devolucionTotal,
            liquidado: !liquidacionRetenida,
            liquidacionRetenida,
            fechaLiquidacion: fechaVenta,
            updatedAt: nowIso
          },
          { merge: true }
        );
      }
    }

    if (isCreditCasa) {
      const plazoMeses = Math.max(1, parseInt(document.getElementById("sale-loan-plazo").value, 10) || 1);
      const diaPago = Math.min(31, Math.max(1, parseInt(document.getElementById("sale-loan-diapago").value, 10) || 15));
      const mensualidadFija = round2(montoFinanciado / plazoMeses);
      const proximoVencimiento =
        document.getElementById("sale-loan-prox-venc").value || computeNextMonthDueDate(fechaVenta, diaPago);
      const notasSeguimiento = document.getElementById("sale-loan-notas").value.trim();
      const semStatus = evaluateLoanSemaphore(montoFinanciado, false, proximoVencimiento);

      await setDoc(
        doc(db, "in_house_loans", vin),
        {
          vin,
          vehiculoDescripcion,
          cliente: {
            nombre: clienteNombre,
            telefonoMovil: clienteTelefono,
            direccionResidencia: clienteDireccion
          },
          precioVentaFinal,
          montoEnganche,
          montoFinanciado,
          plazoMeses,
          diaPago,
          mensualidadFija,
          mesesPagados: 0,
          pagoMesActual: false,
          totalAmortizado: 0,
          saldoRestante: montoFinanciado,
          proximoVencimiento,
          estatusCobranza: semStatus,
          liquidacionRetenida,
          activeInvestorIds: priv.activeInvestorIds || [],
          notasSeguimiento,
          historialPagos: [],
          updatedAt: nowIso
        },
        { merge: true }
      );
    }

    document.getElementById("sale-liquidation-modal")?.classList.add("hidden");
  } catch (err) {
    alertBox.textContent = "Error al guardar la liquidación: " + err.message;
    alertBox.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
}

// ============================================================================
// 3. CRÉDITO CASA TASA 0% Y CONTROL DE COBRANZA
// ============================================================================
export function renderInHouseLoansTable() {
  const tbody = document.getElementById("tbody-in-house-loans");
  if (!tbody) return;

  const searchVal = (document.getElementById("loan-search-input")?.value || "").trim().toLowerCase();
  const semFilter = document.getElementById("loan-filter-semaphore")?.value || "ALL";
  const retFilter = document.getElementById("loan-filter-retention")?.value || "ALL";

  const loans = state.inHouseLoans;
  const totalCollected = round2(loans.reduce((acc, l) => acc + Number(l.totalAmortizado || 0), 0));
  const totalRisk = round2(loans.reduce((acc, l) => acc + Number(l.saldoRestante || 0), 0));
  const totalFinanced = round2(loans.reduce((acc, l) => acc + Number(l.montoFinanciado || 0), 0));
  const overdueCount = loans.filter((l) => l.estatusCobranza === "ATRASADO").length;
  const retainedCount = loans.filter((l) => l.liquidacionRetenida && l.saldoRestante > 0).length;
  const recoveryPct = totalFinanced > 0 ? ((totalCollected / totalFinanced) * 100).toFixed(1) : "0.0";

  const elCol = document.getElementById("loan-kpi-collected");
  if (elCol) elCol.textContent = formatMXN(totalCollected, 2);
  const elRisk = document.getElementById("loan-kpi-risk");
  if (elRisk) elRisk.textContent = formatMXN(totalRisk, 2);
  const elOver = document.getElementById("loan-kpi-overdue");
  if (elOver) {
    elOver.textContent = String(overdueCount);
    elOver.style.color = overdueCount > 0 ? "#fca5a5" : "#e5e7eb";
  }
  const elRetNote = document.getElementById("loan-kpi-retention-note");
  if (elRetNote) elRetNote.textContent = `${retainedCount} liquidaciones de socios en retención`;
  const elRecPct = document.getElementById("loan-kpi-recovery-pct");
  if (elRecPct) elRecPct.textContent = `${recoveryPct}%`;

  const dashRisk = document.getElementById("stat-credit-risk");
  if (dashRisk) dashRisk.textContent = formatMXN(totalRisk, 0);

  const filtered = loans.filter((l) => {
    if (semFilter !== "ALL" && l.estatusCobranza !== semFilter) return false;
    if (retFilter === "RETENIDO" && !(l.liquidacionRetenida && l.saldoRestante > 0)) return false;
    if (retFilter === "LIBERADO" && l.liquidacionRetenida && l.saldoRestante > 0) return false;

    const text = `${l.vin} ${l.vehiculoDescripcion} ${l.cliente?.nombre || ""} ${l.cliente?.telefonoMovil || ""} ${l.cliente?.direccionResidencia || ""}`.toLowerCase();
    return !searchVal || text.includes(searchVal);
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" style="text-align:center; padding: 2.2rem; color: var(--text-muted);">
          No hay contratos de Crédito Casa con ese filtro.
        </td>
      </tr>
    `;
    return;
  }

  const allowEdit = canEditOperations();
  tbody.innerHTML = filtered
    .map((l) => {
      const semClass =
        l.estatusCobranza === "LIQUIDADO"
          ? "liquidado"
          : l.estatusCobranza === "AL DÍA"
          ? "al-dia"
          : l.estatusCobranza === "ATRASADO"
          ? "atrasado"
          : "pendiente";

      const isRetained = Boolean(l.liquidacionRetenida && l.saldoRestante > 0);

      return `
        <tr>
          <td>
            <span class="vin-mono">${l.vin}</span>
            <div><strong>${l.vehiculoDescripcion || "-"}</strong></div>
          </td>
          <td>
            <div><strong>${l.cliente?.nombre || "-"}</strong></div>
            <small style="color:var(--text-muted); display:block;">Tel: ${l.cliente?.telefonoMovil || "-"}</small>
            <small style="color:var(--text-dim); display:block;">${l.cliente?.direccionResidencia || "-"}</small>
          </td>
          <td>
            <div>Venta: ${formatMXN(l.precioVentaFinal, 0)}</div>
            <small style="color:var(--text-muted);">Enganche: ${formatMXN(l.montoEnganche, 0)}</small>
          </td>
          <td>
            <div><strong>${formatMXN(l.montoFinanciado, 2)}</strong></div>
            <small style="color:var(--text-muted);">Plazo: ${l.plazoMeses} ${l.plazoMeses === 1 ? "mes" : "meses"}</small>
          </td>
          <td>
            <div><strong>${formatMXN(l.mensualidadFija, 2)}</strong></div>
            <small style="color:var(--text-muted);">Día ${l.diaPago} de cada mes</small>
          </td>
          <td>
            <div style="color:#a7f3d0;">Pagado: ${formatMXN(l.totalAmortizado, 2)} (${l.mesesPagados}/${l.plazoMeses}m)</div>
            <div><strong>Saldo: ${formatMXN(l.saldoRestante, 2)}</strong></div>
          </td>
          <td>
            <div><strong>${l.proximoVencimiento || "-"}</strong></div>
            <span class="semaphore-badge ${semClass}">${l.estatusCobranza}</span>
          </td>
          <td>
            <div style="margin-bottom:0.35rem;">
              ${
                isRetained
                  ? `<span class="alert-chip-mismatch">Utilidad Retenida</span>`
                  : `<span class="ok-chip-funded">Utilidad Liberada</span>`
              }
            </div>
            <button class="btn-table-sm ${allowEdit ? "btn-sale-action" : ""}" data-manage-loan="${l.vin}">
              ${allowEdit ? "Abonar / Cobranza" : "Ver Historial"}
            </button>
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll("[data-manage-loan]").forEach((btn) => {
    btn.addEventListener("click", () => openLoanPaymentModal(btn.getAttribute("data-manage-loan")));
  });

  if (state.activeLoanVin) {
    refreshActiveLoanModalView(state.activeLoanVin);
  }
}

function openLoanPaymentModal(vin) {
  state.activeLoanVin = vin;
  document.getElementById("pay-loan-vin").value = vin;
  document.getElementById("pay-fecha").value = getTodayIso();
  refreshActiveLoanModalView(vin);
  document.getElementById("loan-payment-modal")?.classList.remove("hidden");
}

function refreshActiveLoanModalView(vin) {
  const loan = state.inHouseLoans.find((x) => x.vin === vin);
  if (!loan) return;

  document.getElementById("loan-modal-title").textContent =
    `${loan.vehiculoDescripcion} • Cliente: ${loan.cliente?.nombre || ""}`;
  document.getElementById("pay-kpi-financed").textContent = formatMXN(loan.montoFinanciado, 2);
  document.getElementById("pay-kpi-plan-desc").textContent = `Plazo pactado: ${loan.plazoMeses} meses`;
  document.getElementById("pay-kpi-monthly").textContent = formatMXN(loan.mensualidadFija, 2);
  document.getElementById("pay-kpi-payday").textContent = `Día de pago: ${loan.diaPago} de cada mes`;
  document.getElementById("pay-kpi-amortized").textContent = formatMXN(loan.totalAmortizado, 2);
  document.getElementById("pay-kpi-months-paid").textContent = `${loan.mesesPagados} de ${loan.plazoMeses} mensualidades`;
  document.getElementById("pay-kpi-remaining").textContent = formatMXN(loan.saldoRestante, 2);
  document.getElementById("pay-kpi-status-badge").textContent = `Estatus: ${loan.estatusCobranza}`;

  const suggestedPay = loan.saldoRestante > 0 ? Math.min(loan.mensualidadFija, loan.saldoRestante) : 0;
  document.getElementById("pay-monto").value = suggestedPay;

  document.getElementById("edit-loan-prox-venc").value = loan.proximoVencimiento || "";
  document.getElementById("edit-loan-pago-mes").value = String(Boolean(loan.pagoMesActual));
  document.getElementById("edit-loan-notas").value = loan.notasSeguimiento || "";

  const tbody = document.getElementById("tbody-loan-payments-history");
  const history = Array.isArray(loan.historialPagos) ? loan.historialPagos : [];
  const allowDelete = canDeleteRecords();

  if (history.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align:center; color:var(--text-muted); padding:1.25rem;">
          Aún no hay abonos individuales registrados en este crédito.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = history
    .map(
      (p, idx) => `
      <tr>
        <td>${p.fechaPago || "-"}</td>
        <td>Pago #${p.numeroMensualidad || idx + 1}</td>
        <td><span class="pill-role">${p.metodoPago || "Transferencia"}</span></td>
        <td>${p.nota || "-"}</td>
        <td><strong>${formatMXN(p.montoPagado, 2)}</strong></td>
        <td>
          ${
            allowDelete
              ? `<button type="button" class="btn-table-sm" data-del-payment-idx="${idx}">Eliminar</button>`
              : `<span class="kpi-foot">—</span>`
          }
        </td>
      </tr>
    `
    )
    .join("");

  tbody.querySelectorAll("[data-del-payment-idx]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = parseInt(btn.getAttribute("data-del-payment-idx"), 10);
      await removeLoanPaymentEntry(vin, idx);
    });
  });
}

async function registerLoanPayment(e) {
  e.preventDefault();
  if (!canEditOperations()) return;

  const vin = state.activeLoanVin;
  const loan = state.inHouseLoans.find((x) => x.vin === vin);
  if (!loan) return;

  const fechaPago = document.getElementById("pay-fecha").value;
  const montoPagado = round2(document.getElementById("pay-monto").value);
  const metodoPago = document.getElementById("pay-metodo").value;
  const markMonthCovered = document.getElementById("pay-marcar-mes").value === "true";
  const nota = document.getElementById("pay-nota").value.trim();

  const btn = document.getElementById("btn-submit-loan-payment");
  btn.disabled = true;

  try {
    const nowIso = new Date().toISOString();
    const currentHistory = Array.isArray(loan.historialPagos) ? [...loan.historialPagos] : [];
    currentHistory.push({
      paymentId: `pay_${Date.now()}`,
      numeroMensualidad: currentHistory.length + 1,
      montoPagado,
      fechaPago,
      metodoPago,
      nota,
      registradoPorUid: state.currentUser?.uid || "admin"
    });

    const nuevoTotalAmortizado = round2(Number(loan.totalAmortizado || 0) + montoPagado);
    const nuevoSaldoRestante = Math.max(0, round2(Number(loan.montoFinanciado || 0) - nuevoTotalAmortizado));
    const nuevosMesesPagados =
      loan.mensualidadFija > 0 ? round2(nuevoTotalAmortizado / loan.mensualidadFija) : currentHistory.length;

    let nuevoProximoVencimiento = loan.proximoVencimiento;
    let nuevoPagoMesActual = markMonthCovered;

    if (nuevoSaldoRestante <= 0) {
      nuevoPagoMesActual = true;
    } else if (markMonthCovered) {
      nuevoProximoVencimiento = computeNextMonthDueDate(loan.proximoVencimiento, loan.diaPago);
    }

    const nuevoEstatus = evaluateLoanSemaphore(nuevoSaldoRestante, nuevoPagoMesActual, nuevoProximoVencimiento);
    const sigueRetenido = nuevoSaldoRestante > 0 ? Boolean(loan.liquidacionRetenida) : false;

    await updateDoc(doc(db, "in_house_loans", vin), {
      totalAmortizado: nuevoTotalAmortizado,
      saldoRestante: nuevoSaldoRestante,
      mesesPagados: nuevosMesesPagados,
      pagoMesActual: nuevoPagoMesActual,
      proximoVencimiento: nuevoProximoVencimiento,
      estatusCobranza: nuevoEstatus,
      liquidacionRetenida: sigueRetenido,
      historialPagos: currentHistory,
      updatedAt: nowIso
    });

    if (nuevoSaldoRestante <= 0 && state.privateVehiclesMap[vin]) {
      await updateDoc(doc(db, "vehicles_private", vin), {
        liquidacionRetenida: false,
        updatedAt: nowIso
      });
    }

    document.getElementById("pay-nota").value = "";
  } catch (err) {
    alert("Error al registrar abono: " + err.message);
  } finally {
    btn.disabled = false;
  }
}

async function removeLoanPaymentEntry(vin, idxToRemove) {
  if (!canDeleteRecords()) return;
  const loan = state.inHouseLoans.find((x) => x.vin === vin);
  if (!loan) return;

  const removedItem = loan.historialPagos[idxToRemove];
  const updatedHistory = loan.historialPagos.filter((_, i) => i !== idxToRemove);
  const nuevoTotalAmortizado = Math.max(
    0,
    round2(Number(loan.totalAmortizado || 0) - Number(removedItem?.montoPagado || 0))
  );
  const nuevoSaldoRestante = Math.max(0, round2(Number(loan.montoFinanciado || 0) - nuevoTotalAmortizado));
  const nuevosMesesPagados =
    loan.mensualidadFija > 0 ? round2(nuevoTotalAmortizado / loan.mensualidadFija) : updatedHistory.length;

  const nuevoEstatus = evaluateLoanSemaphore(nuevoSaldoRestante, loan.pagoMesActual, loan.proximoVencimiento);

  await updateDoc(doc(db, "in_house_loans", vin), {
    totalAmortizado: nuevoTotalAmortizado,
    saldoRestante: nuevoSaldoRestante,
    mesesPagados: nuevosMesesPagados,
    estatusCobranza: nuevoEstatus,
    historialPagos: updatedHistory,
    updatedAt: new Date().toISOString()
  });
}

async function seedThreeRealAutopcionLoans() {
  const realLoans = [
    {
      vin: "3N1AB7AA3DL626653", vehiculoDescripcion: "NISSAN SENTRA SR CVT 2013",
      cliente: { nombre: "FLOR VANESSA REGINO ARELLANO", telefonoMovil: "951-201-24-38", direccionResidencia: "C. Educacion Mz 5 Lt 7 San Martin Mexicapan" },
      precioVentaFinal: 145000, montoEnganche: 100000, montoFinanciado: 45000, plazoMeses: 1, diaPago: 30,
      mensualidadFija: 45000, mesesPagados: 0, pagoMesActual: false, totalAmortizado: 0, saldoRestante: 45000,
      proximoVencimiento: "2026-11-28", liquidacionRetenida: true, activeInvestorIds: ["leonel"],
      notasSeguimiento: "Crédito a 1 mes sin intereses"
    },
    {
      vin: "VB10M1100M6E12978", vehiculoDescripcion: "BMW MOT R 1250 GS ADVENTURE 2021",
      cliente: { nombre: "LUIS ENRIQUE LUCAS GARZON", telefonoMovil: "951-179-10-60", direccionResidencia: "Av. Simbolos Patrios 343" },
      precioVentaFinal: 300000, montoEnganche: 100000, montoFinanciado: 200000, plazoMeses: 3, diaPago: 15,
      mensualidadFija: 66666.67, mesesPagados: 0, pagoMesActual: false, totalAmortizado: 0, saldoRestante: 200000,
      proximoVencimiento: "2026-11-15", liquidacionRetenida: true, activeInvestorIds: ["leonel"],
      notasSeguimiento: "Plazo 3 meses tasa 0%"
    },
    {
      vin: "KMHCM4NA5BU535956", vehiculoDescripcion: "DODGE ATTITUDE GL 2011",
      cliente: { nombre: "JULIO CESAR MATIAS ALCOCER", telefonoMovil: "951-569-53-15", direccionResidencia: "Av. Simbolos Patrios 343" },
      precioVentaFinal: 65000, montoEnganche: 40000, montoFinanciado: 25000, plazoMeses: 2, diaPago: 19,
      mensualidadFija: 12500, mesesPagados: 1, pagoMesActual: false, totalAmortizado: 12500, saldoRestante: 12500,
      proximoVencimiento: "2026-11-19", liquidacionRetenida: true, activeInvestorIds: ["pilo", "enrique"],
      notasSeguimiento: "1er mes pagado ($12,500), resta 2da mensualidad",
      historialPagos: [
        { paymentId: "pay_seed_1", numeroMensualidad: 1, montoPagado: 12500, fechaPago: "2026-10-19", metodoPago: "Efectivo", nota: "Mensualidad 1 de 2 cubierta" }
      ]
    }
  ];

  const nowIso = new Date().toISOString();
  for (const l of realLoans) {
    const estatusCobranza = evaluateLoanSemaphore(l.saldoRestante, l.pagoMesActual, l.proximoVencimiento);
    await setDoc(
      doc(db, "in_house_loans", l.vin),
      { ...l, estatusCobranza, historialPagos: l.historialPagos || [], updatedAt: nowIso },
      { merge: true }
    );
  }
}

export function bindSalesAndCreditEvents() {
  window.addEventListener("erp:open-sale", (ev) => {
    const vin = ev.detail?.vin;
    if (vin) openSaleLiquidationModal(vin);
  });

  document.getElementById("btn-close-sale-modal")?.addEventListener("click", () => {
    document.getElementById("sale-liquidation-modal")?.classList.add("hidden");
  });
  document.getElementById("btn-cancel-sale-modal")?.addEventListener("click", () => {
    document.getElementById("sale-liquidation-modal")?.classList.add("hidden");
  });

  document.getElementById("sale-tipo")?.addEventListener("change", () => {
    toggleSaleCreditBox();
    recalculateSaleWaterfallPreview();
  });

  [
    "sale-precio-final", "sale-enganche", "sale-comision-trad", "sale-comision-banco",
    "sale-override-profit", "sale-utilidad-neta", "sale-aporte-fijos",
    "sale-loan-plazo", "sale-loan-diapago"
  ].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", recalculateSaleWaterfallPreview);
    document.getElementById(id)?.addEventListener("change", recalculateSaleWaterfallPreview);
  });

  document.getElementById("form-sale-liquidation")?.addEventListener("submit", submitSaleLiquidationForm);

  document.getElementById("loan-search-input")?.addEventListener("input", renderInHouseLoansTable);
  document.getElementById("loan-filter-semaphore")?.addEventListener("change", renderInHouseLoansTable);
  document.getElementById("loan-filter-retention")?.addEventListener("change", renderInHouseLoansTable);

  document.getElementById("btn-seed-real-loans")?.addEventListener("click", async () => {
    const btn = document.getElementById("btn-seed-real-loans");
    btn.disabled = true;
    btn.textContent = "Cargando...";
    try {
      await seedThreeRealAutopcionLoans();
      btn.textContent = "3 Créditos Cargados";
    } catch (err) {
      alert("Error al sembrar créditos: " + err.message);
      btn.textContent = "Cargar 3 Créditos Base";
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById("btn-close-loan-modal")?.addEventListener("click", () => {
    document.getElementById("loan-payment-modal")?.classList.add("hidden");
  });

  document.getElementById("form-register-loan-payment")?.addEventListener("submit", registerLoanPayment);

  document.getElementById("form-edit-loan-params")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!canEditOperations()) return;
    const vin = state.activeLoanVin;
    const loan = state.inHouseLoans.find((x) => x.vin === vin);
    if (!loan) return;

    const proximoVencimiento = document.getElementById("edit-loan-prox-venc").value;
    const pagoMesActual = document.getElementById("edit-loan-pago-mes").value === "true";
    const notasSeguimiento = document.getElementById("edit-loan-notas").value.trim();
    const estatusCobranza = evaluateLoanSemaphore(loan.saldoRestante, pagoMesActual, proximoVencimiento);

    await updateDoc(doc(db, "in_house_loans", vin), {
      proximoVencimiento,
      pagoMesActual,
      notasSeguimiento,
      estatusCobranza,
      updatedAt: new Date().toISOString()
    });
  });

  document.getElementById("btn-open-manual-loan")?.addEventListener("click", () => {
    document.getElementById("form-manual-loan")?.reset();
    document.getElementById("ml-prox-venc").value = getTodayIso();
    document.getElementById("manual-loan-modal")?.classList.remove("hidden");
  });
  document.getElementById("btn-close-manual-loan")?.addEventListener("click", () => {
    document.getElementById("manual-loan-modal")?.classList.add("hidden");
  });
  document.getElementById("btn-cancel-manual-loan")?.addEventListener("click", () => {
    document.getElementById("manual-loan-modal")?.classList.add("hidden");
  });

  document.getElementById("form-manual-loan")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!canEditOperations()) return;

    const vin = cleanVin(document.getElementById("ml-vin").value);
    if (!isValidVin(vin)) {
      alert("El VIN debe contener exactamente 17 caracteres válidos.");
      return;
    }

    const vehiculoDescripcion = document.getElementById("ml-vehiculo").value.trim().toUpperCase();
    const nombre = document.getElementById("ml-cliente").value.trim().toUpperCase();
    const telefonoMovil = document.getElementById("ml-telefono").value.trim();
    const direccionResidencia = document.getElementById("ml-direccion").value.trim();
    const precioVentaFinal = round2(document.getElementById("ml-precio").value);
    const montoEnganche = round2(document.getElementById("ml-enganche").value);
    const montoFinanciado = Math.max(0, round2(precioVentaFinal - montoEnganche));
    const plazoMeses = Math.max(1, parseInt(document.getElementById("ml-plazo").value, 10) || 1);
    const diaPago = Math.min(31, Math.max(1, parseInt(document.getElementById("ml-diapago").value, 10) || 15));
    const mensualidadFija = round2(montoFinanciado / plazoMeses);
    const mesesPagados = Math.max(0, parseInt(document.getElementById("ml-meses-pagados").value, 10) || 0);
    const totalAmortizado = round2(mesesPagados * mensualidadFija);
    const saldoRestante = Math.max(0, round2(montoFinanciado - totalAmortizado));
    const proximoVencimiento = document.getElementById("ml-prox-venc").value;
    const notasSeguimiento = document.getElementById("ml-notas").value.trim();
    const estatusCobranza = evaluateLoanSemaphore(saldoRestante, false, proximoVencimiento);

    await setDoc(
      doc(db, "in_house_loans", vin),
      {
        vin,
        vehiculoDescripcion,
        cliente: { nombre, telefonoMovil, direccionResidencia },
        precioVentaFinal,
        montoEnganche,
        montoFinanciado,
        plazoMeses,
        diaPago,
        mensualidadFija,
        mesesPagados,
        pagoMesActual: false,
        totalAmortizado,
        saldoRestante,
        proximoVencimiento,
        estatusCobranza,
        liquidacionRetenida: saldoRestante > 0,
        activeInvestorIds: ["leonel"],
        notasSeguimiento,
        historialPagos: [],
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    );

    document.getElementById("manual-loan-modal")?.classList.add("hidden");
  });
}