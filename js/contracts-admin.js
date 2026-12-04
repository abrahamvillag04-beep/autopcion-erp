// js/contracts-admin.js
// Motor de Contratos en 1 Cuartilla, Gastos Fijos, Administración de 5 Roles y Bot de Telegram
import {
  createUserWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc,
  setDoc,
  updateDoc,
  deleteDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { db, secondaryAuth } from "./firebase-config.js";
import {
  state,
  formatMXN,
  round2,
  getTodayIso,
  getMergedVehiclesList,
  canEditOperations,
  canDeleteRecords
} from "./state-utils.js";
import { renderPublicCatalog } from "./public-catalog.js";
import { sendTelegramTestMessage } from "./sales-telegram.js";

// ============================================================================
// 1. MOTOR DE IMPRESIÓN DE CONTRATOS Y ACUSES (TAMAÑO CARTA / 1 CUARTILLA)
// ============================================================================
export function populateContractVinSelect() {
  const select = document.getElementById("contract-vin-select");
  if (!select) return;

  const prevVin = select.value;
  const merged = getMergedVehiclesList();
  merged.sort((a, b) => String(b.fechaIngreso || "").localeCompare(String(a.fechaIngreso || "")));

  select.innerHTML = `<option value="">Selecciona una unidad (${merged.length} registradas)...</option>`;
  merged.forEach((u) => {
    const opt = document.createElement("option");
    opt.value = u.vin;
    opt.textContent = `${u.vin} — ${u.marca || ""} ${u.modelo || ""} ${u.version || ""} (${u.anio || "-"}) [${u.estatus}]`;
    select.appendChild(opt);
  });

  if (prevVin && merged.some((u) => u.vin === prevVin)) {
    select.value = prevVin;
  } else if (merged.length > 0 && !prevVin) {
    select.value = merged[0].vin;
  }

  renderLegalDocumentSheet();
}

export function openContractEngineForVin(vin, templateType = "CONTRATO_ENTREGA") {
  const navBtn = document.querySelector('#erp-sidebar-nav .nav-item[data-view="contracts-engine"]');
  if (navBtn) navBtn.click();

  const vinSelect = document.getElementById("contract-vin-select");
  const tplSelect = document.getElementById("contract-template-select");
  if (vinSelect) vinSelect.value = vin;
  if (tplSelect) tplSelect.value = templateType;

  const folioEl = document.getElementById("contract-custom-folio");
  const partyEl = document.getElementById("contract-counterparty-override");
  if (folioEl) folioEl.value = "";
  if (partyEl) partyEl.value = "";

  renderLegalDocumentSheet();
}

export function renderLegalDocumentSheet() {
  const sheet = document.getElementById("printable-legal-sheet");
  if (!sheet) return;

  const vin = document.getElementById("contract-vin-select")?.value || "";
  const templateType = document.getElementById("contract-template-select")?.value || "CONTRATO_ENTREGA";
  const repName = (document.getElementById("contract-rep-name")?.value || "C. LEONEL ARREOLA LEÓN").trim();
  const issueDate = document.getElementById("contract-issue-date")?.value || getTodayIso();
  const customFolioInput = document.getElementById("contract-custom-folio");
  const counterpartyOverride = (document.getElementById("contract-counterparty-override")?.value || "").trim();
  const extraObs = (document.getElementById("contract-extra-observations")?.value || "").trim();

  const u = getMergedVehiclesList().find((item) => item.vin === vin);
  if (!u) {
    sheet.innerHTML = `
      <div style="text-align:center; padding: 4rem 1rem; color:#4b5563;">
        <h3>Selecciona una unidad (VIN) en el panel superior</h3>
        <p style="margin-top:0.5rem;">El documento se generará con los datos de la unidad y participaciones registradas.</p>
      </div>
    `;
    return;
  }

  const ym = issueDate.substring(0, 7).replace("-", "");
  const vinSuffix = u.vin.substring(Math.max(0, u.vin.length - 5));
  const prefixMap = {
    CONTRATO_ENTREGA: "CV",
    RECIBO_LIQUIDACION: "LIQ",
    ACUSE_COMISION: "COM",
    CONTRATO_INVERSION: "INV"
  };
  const autoFolio = `${prefixMap[templateType] || "DOC"}-${ym}-${vinSuffix}`;
  const folioFinal = (customFolioInput?.value || "").trim() || autoFolio;
  const fullVehicleName = `${u.marca || ""} ${u.modelo || ""} ${u.version || ""} ${u.anio || ""}`.trim();
  const kmText = `${Number(u.kilometraje || 0).toLocaleString("es-MX")} km`;

  if (templateType === "CONTRATO_ENTREGA") {
    const comprador = counterpartyOverride || u.clienteNombre || "ADQUIRIENTE / COMPRADOR TITULAR";
    const modalidadPago = u.tipoVenta || "Contado";

    sheet.innerHTML = `
      <div>
        <div class="legal-doc-header">
          <div>
            <div class="legal-brand-title"><span>AUT</span>OPCION OAXACA</div>
            <div class="legal-brand-sub">SEMINUEVOS CERTIFICADOS • INSTRUMENTO JURÍDICO COMERCIAL</div>
          </div>
          <div class="legal-doc-meta">
            <div><strong>FOLIO OPERACIÓN:</strong> ${folioFinal}</div>
            <div><strong>FECHA EMISIÓN:</strong> ${issueDate}</div>
            <div><strong>LUGAR:</strong> Santa Cruz Xoxocotlán, Oax.</div>
          </div>
        </div>
        <div class="legal-doc-banner">CONTRATO DE COMPRAVENTA DE VEHÍCULO USADO Y CHECKLIST DE ENTREGA FÍSICA</div>
        <div class="legal-section-title">I. IDENTIFICACIÓN DE LAS PARTES Y CONDICIONES COMERCIALES</div>
        <table class="legal-grid-table">
          <tbody>
            <tr>
              <th>EL VENDEDOR (POR AUTOPCIÓN)</th><td>${repName}</td>
              <th>EL COMPRADOR (ADQUIRIENTE)</th><td><strong>${comprador}</strong></td>
            </tr>
            <tr>
              <th>PRECIO VENTA FINAL CONVENIDO</th><td><strong>${formatMXN(u.precioVentaFinal, 2)} MXN</strong></td>
              <th>MODALIDAD DE LIQUIDACIÓN</th><td>${modalidadPago} ${u.montoEnganche ? `(Enganche: ${formatMXN(u.montoEnganche, 2)})` : ""}</td>
            </tr>
          </tbody>
        </table>
        <div class="legal-section-title">II. FICHA TÉCNICA DE IDENTIFICACIÓN DEL ACTIVO VEHICULAR</div>
        <table class="legal-grid-table">
          <tbody>
            <tr>
              <th>MARCA Y MODELO</th><td>${u.marca || ""} ${u.modelo || ""}</td>
              <th>VERSIÓN Y AÑO</th><td>${u.version || ""} (${u.anio || "-"})</td>
              <th>COLOR EXTERIOR</th><td>${u.color || "-"}</td>
            </tr>
            <tr>
              <th>VIN / N° DE SERIE</th><td style="font-family:monospace; font-weight:700;">${u.vin}</td>
              <th>KILOMETRAJE ACTUAL</th><td>${kmText}</td>
              <th>JUEGO DE LLAVES</th><td>${u.llaves || "2 llaves"}</td>
            </tr>
          </tbody>
        </table>
        <div class="legal-section-title">III. CHECKLIST DE INSPECCIÓN FÍSICA, MECÁNICA Y DOCUMENTAL DE ENTREGA</div>
        <table class="legal-grid-table">
          <thead>
            <tr><th>Rubro</th><th>Elemento Verificado</th><th>Estado</th><th>Detalle de Conformidad</th></tr>
          </thead>
          <tbody>
            <tr><td>Legal</td><td>Factura de origen y secuencia / refacturación fiscal</td><td><strong>CONFORME</strong></td><td>Original cotejado y expediente completo</td></tr>
            <tr><td>Legal</td><td>Tenencias, refrendos, baja o tarjeta de circulación</td><td><strong>CONFORME</strong></td><td>Sin adeudos ocultos</td></tr>
            <tr><td>Interior</td><td>Juego de llaves (${u.llaves || "2 llaves"}), aire acondicionado y mandos</td><td><strong>CONFORME</strong></td><td>Funcionamiento verificado</td></tr>
            <tr><td>Seguridad</td><td>Llanta de refacción, gato, herramienta y vestiduras</td><td><strong>CONFORME</strong></td><td>Kit completo y estética aprobada</td></tr>
            <tr><td>Mecánica</td><td>Niveles de motor, batería, frenos e iluminación</td><td><strong>CONFORME</strong></td><td>Revisión y prueba de manejo realizadas</td></tr>
            <tr><td>Carrocería</td><td>Neumáticos, carrocería, pintura, cristales y defensas</td><td><strong>CONFORME</strong></td><td>Revisado a entera satisfacción</td></tr>
          </tbody>
        </table>
        <div class="legal-section-title">IV. DECLARACIONES Y CLÁUSULAS CONTRACTUALES</div>
        <div class="legal-clauses-box">
          <p><strong>DECLARACIÓN I:</strong> EL VENDEDOR declara ser legítimo poseedor y contar con facultad y documentación en regla para enajenar el vehículo descrito en la Sección II, libre de gravamen o reporte de robo.</p>
          <p><strong>DECLARACIÓN II:</strong> EL COMPRADOR declara haber revisado física y mecánicamente la unidad y aceptarla en el estado de uso en que se encuentra a su entera satisfacción.</p>
          <p><strong>CLÁUSULA PRIMERA:</strong> EL VENDEDOR transmite la propiedad de la unidad por el precio convenido de <strong>${formatMXN(u.precioVentaFinal, 2)} MXN</strong> bajo la modalidad <strong>${modalidadPago}</strong>.</p>
          <p><strong>CLÁUSULA SEGUNDA:</strong> A partir de la firma y entrega material, EL COMPRADOR asume toda responsabilidad civil, penal, de tránsito o fiscal derivada del uso del vehículo, obligándose a realizar el cambio de propietario.</p>
          ${extraObs ? `<p><strong>OBSERVACIÓN ESPECIAL:</strong> ${extraObs}</p>` : ""}
        </div>
      </div>
      <div class="legal-signatures-row">
        <div class="legal-sig-box"><div>POR AUTOPCIÓN</div><div class="legal-sig-line">${repName}</div><div class="legal-sig-role">Representante Legal</div></div>
        <div class="legal-sig-box"><div>EL COMPRADOR</div><div class="legal-sig-line">${comprador}</div><div class="legal-sig-role">Adquiriente de Conformidad</div></div>
      </div>
    `;
    return;
  }

  if (templateType === "RECIBO_LIQUIDACION") {
    const wfPct = Number(state.settings.waterfallRetentionPct ?? 30);
    const comisionTotal = round2(Number(u.comisionTotalVendedor || 0));
    const utilidadNeta =
      u.utilidadNeta !== undefined
        ? round2(u.utilidadNeta)
        : round2(Number(u.precioVentaFinal || 0) - u.costoTotal - comisionTotal);
    const aporteFijos =
      u.aporteGastosFijos !== undefined
        ? round2(u.aporteGastosFijos)
        : utilidadNeta > 0
        ? round2(utilidadNeta * (wfPct / 100))
        : 0;
    const utilidadDistribuible =
      u.utilidadNetaDistribuible !== undefined
        ? round2(u.utilidadNetaDistribuible)
        : round2(utilidadNeta - aporteFijos);

    const activePartners = Object.values(u.participaciones || {}).filter(
      (p) => Number(p.aportacion || 0) > 0
    );
    const totalCap = round2(activePartners.reduce((a, p) => a + Number(p.aportacion || 0), 0));

    const partnerRowsHtml =
      activePartners.length > 0
        ? activePartners
            .map((p) => {
              const ap = round2(p.aportacion);
              const pct = totalCap > 0 ? ap / totalCap : 0;
              const gan =
                p.gananciaAsignada && p.gananciaAsignada !== 0
                  ? round2(p.gananciaAsignada)
                  : round2(utilidadDistribuible * pct);
              const dev = round2(ap + gan);
              const roi = ap > 0 ? ((gan / ap) * 100).toFixed(1) : "0.0";
              return `<tr><td><strong>${p.nombre}</strong></td><td>${formatMXN(ap, 2)}</td><td>${(pct * 100).toFixed(2)}%</td><td>${roi}%</td><td><strong>${formatMXN(gan, 2)}</strong></td><td><strong>${formatMXN(dev, 2)}</strong></td></tr>`;
            })
            .join("")
        : `<tr><td colspan="6" style="text-align:center;">Sin aportaciones individuales de socios registradas.</td></tr>`;

    const globalRoi = totalCap > 0 ? ((utilidadDistribuible / totalCap) * 100).toFixed(1) : "0.0";
    const sigBoxesHtml =
      activePartners.length > 0
        ? activePartners
            .map(
              (p) =>
                `<div class="legal-sig-box"><div>CONFORMIDAD DE LIQUIDACIÓN</div><div class="legal-sig-line">${p.nombre.toUpperCase()}</div><div class="legal-sig-role">Socio Accionista</div></div>`
            )
            .join("")
        : `<div class="legal-sig-box"><div>DIRECCIÓN GENERAL</div><div class="legal-sig-line">${repName}</div><div class="legal-sig-role">Administración</div></div>`;

    sheet.innerHTML = `
      <div>
        <div class="legal-doc-header">
          <div><div class="legal-brand-title"><span>AUT</span>OPCION OAXACA</div><div class="legal-brand-sub">RENDICIÓN DE CUENTAS • FONDO DE INVERSIÓN</div></div>
          <div class="legal-doc-meta"><div><strong>FOLIO:</strong> ${folioFinal}</div><div><strong>FECHA:</strong> ${issueDate}</div><div><strong>ESTATUS:</strong> ${u.estatus}</div></div>
        </div>
        <div class="legal-doc-banner">ACTA EJECUTIVA DE LIQUIDACIÓN Y FINIQUITO DE INVERSIÓN VEHICULAR</div>
        <div class="legal-section-title">1. DATOS DE LA UNIDAD</div>
        <table class="legal-grid-table">
          <tbody>
            <tr><th>VEHÍCULO</th><td><strong>${fullVehicleName}</strong></td><th>VIN</th><td style="font-family:monospace; font-weight:700;">${u.vin}</td><th>FECHA VENTA</th><td>${u.fechaVenta || issueDate}</td></tr>
            <tr><th>DÍAS INVENTARIO</th><td>${u.diasInv} días</td><th>VENDEDOR</th><td>${u.vendedor || "Directa"}</td><th>MODALIDAD</th><td>${u.tipoVenta || "Contado"}</td></tr>
          </tbody>
        </table>
        <div class="legal-section-title">2. DESGLOSE FINANCIERO Y CASCADA WATERFALL</div>
        <table class="legal-grid-table">
          <tbody>
            <tr><th>Precio Toma</th><td>${formatMXN(u.precioToma, 2)}</td><th>Precio Venta Final</th><td><strong>${formatMXN(u.precioVentaFinal, 2)}</strong></td></tr>
            <tr><th>Acondicionamiento</th><td>${formatMXN(u.acondicionamiento, 2)}</td><th>Costo Total Unidad</th><td><strong>${formatMXN(u.costoTotal, 2)}</strong></td></tr>
            <tr><th>Comisión Vendedor</th><td>${formatMXN(comisionTotal, 2)}</td><th>UTILIDAD NETA</th><td><strong>${formatMXN(utilidadNeta, 2)}</strong></td></tr>
            <tr><th>Retención Lote (${wfPct.toFixed(1)}%)</th><td>${formatMXN(aporteFijos, 2)}</td><th>UTILIDAD DISTRIBUIBLE</th><td><strong>${formatMXN(utilidadDistribuible, 2)}</strong></td></tr>
          </tbody>
        </table>
        <div class="legal-section-title">3. DISTRIBUCIÓN A SOCIOS INVERSIONISTAS</div>
        <table class="legal-grid-table">
          <thead><tr><th>Socio</th><th>Aportación</th><th>% Part.</th><th>ROI</th><th>Utilidad</th><th>Liquidación Total</th></tr></thead>
          <tbody>
            ${partnerRowsHtml}
            <tr><th>TOTALES</th><th>${formatMXN(totalCap, 2)}</th><th>100.00%</th><th>${globalRoi}%</th><th>${formatMXN(utilidadDistribuible, 2)}</th><th>${formatMXN(round2(totalCap + utilidadDistribuible), 2)}</th></tr>
          </tbody>
        </table>
        <div class="legal-clauses-box">
          <p><strong>FINIQUITO PATRIMONIAL:</strong> Los socios firmantes manifiestan conformidad con el desglose financiero, retención operativa (${wfPct}%) y montos asignados respecto a la unidad <strong>VIN ${u.vin}</strong>.</p>
          ${extraObs ? `<p><strong>OBSERVACIÓN:</strong> ${extraObs}</p>` : ""}
        </div>
      </div>
      <div class="legal-signatures-row">${sigBoxesHtml}</div>
    `;
    return;
  }

  if (templateType === "ACUSE_COMISION") {
    const asesor = counterpartyOverride || u.vendedor || "ASESOR COMERCIAL";
    const comTrad = round2(Number(u.comisionTradicional || 0));
    const comBanco = round2(Number(u.comisionBanco || 0));
    const comTotal = round2(comTrad + comBanco);

    sheet.innerHTML = `
      <div>
        <div class="legal-doc-header">
          <div><div class="legal-brand-title"><span>AUT</span>OPCION OAXACA</div><div class="legal-brand-sub">DIRECCIÓN COMERCIAL • LIQUIDACIÓN DE COMISIONES</div></div>
          <div class="legal-doc-meta"><div><strong>FOLIO:</strong> ${folioFinal}</div><div><strong>FECHA:</strong> ${issueDate}</div></div>
        </div>
        <div class="legal-doc-banner">ACUSE DE RECIBO Y PAGO DE COMISIÓN POR VENTA</div>
        <div class="legal-section-title">1. DATOS DE LA OPERACIÓN</div>
        <table class="legal-grid-table">
          <tbody>
            <tr><th>ASESOR</th><td><strong>${asesor}</strong></td><th>VEHÍCULO</th><td><strong>${fullVehicleName}</strong></td></tr>
            <tr><th>VIN</th><td style="font-family:monospace; font-weight:700;">${u.vin}</td><th>PRECIO VENTA</th><td><strong>${formatMXN(u.precioVentaFinal, 2)}</strong></td></tr>
          </tbody>
        </table>
        <div class="legal-section-title">2. DESGLOSE DE COMISIÓN</div>
        <table class="legal-grid-table">
          <thead><tr><th>Concepto</th><th>Detalle</th><th>Importe</th></tr></thead>
          <tbody>
            <tr><td>Comisión Tradicional</td><td>Venta de unidad (${u.tipoVenta || "Contado"})</td><td><strong>${formatMXN(comTrad, 2)}</strong></td></tr>
            <tr><td>Comisión Financiamiento</td><td>Bono por colocación</td><td><strong>${formatMXN(comBanco, 2)}</strong></td></tr>
            <tr><th colspan="2">TOTAL COMISIÓN A LIQUIDAR</th><th>${formatMXN(comTotal, 2)} MXN</th></tr>
          </tbody>
        </table>
        <div class="legal-clauses-box">
          <p>El asesor <strong>${asesor}</strong> recibe a entera conformidad la cantidad de <strong>${formatMXN(comTotal, 2)} MXN</strong> por la venta de la unidad <strong>VIN ${u.vin}</strong>.</p>
          ${extraObs ? `<p><strong>OBSERVACIÓN:</strong> ${extraObs}</p>` : ""}
        </div>
      </div>
      <div class="legal-signatures-row">
        <div class="legal-sig-box"><div>POR AUTOPCIÓN</div><div class="legal-sig-line">${repName}</div><div class="legal-sig-role">Dirección</div></div>
        <div class="legal-sig-box"><div>RECIBÍ DE CONFORMIDAD</div><div class="legal-sig-line">${asesor}</div><div class="legal-sig-role">Asesor Comercial</div></div>
      </div>
    `;
    return;
  }

  // CONTRATO_INVERSION
  const activePartners = Object.values(u.participaciones || {}).filter((p) => Number(p.aportacion || 0) > 0);
  const totalCap = round2(activePartners.reduce((a, p) => a + Number(p.aportacion || 0), 0));
  const wfPct = Number(state.settings.waterfallRetentionPct ?? 30);

  const invRowsHtml =
    activePartners.length > 0
      ? activePartners
          .map((p) => {
            const ap = round2(p.aportacion);
            const pct = totalCap > 0 ? ((ap / totalCap) * 100).toFixed(2) : "0.00";
            return `<tr><td><strong>${p.nombre}</strong></td><td><strong>${formatMXN(ap, 2)} MXN</strong></td><td>${pct}%</td><td style="height:26px;"></td></tr>`;
          })
          .join("")
      : `<tr><td colspan="4" style="text-align:center;">Sin aportaciones de socios registradas.</td></tr>`;

  sheet.innerHTML = `
    <div>
      <div class="legal-doc-header">
        <div><div class="legal-brand-title"><span>AUT</span>OPCION OAXACA</div><div class="legal-brand-sub">FONDO DE CAPITAL PRIVADO • INVERSIÓN CONJUNTA</div></div>
        <div class="legal-doc-meta"><div><strong>FOLIO:</strong> ${folioFinal}</div><div><strong>FECHA:</strong> ${issueDate}</div></div>
      </div>
      <div class="legal-doc-banner">CONTRATO DE INVERSIÓN CONJUNTA PARA ADQUISICIÓN VEHICULAR</div>
      <div class="legal-section-title">I. ACTIVO VEHICULAR</div>
      <table class="legal-grid-table">
        <tbody>
          <tr><th>VEHÍCULO</th><td><strong>${fullVehicleName}</strong></td><th>VIN</th><td style="font-family:monospace; font-weight:700;">${u.vin}</td><th>COSTO TOTAL</th><td><strong>${formatMXN(u.costoTotal, 2)}</strong></td></tr>
        </tbody>
      </table>
      <div class="legal-section-title">II. APORTACIONES DE CAPITAL</div>
      <table class="legal-grid-table">
        <thead><tr><th>Socio</th><th>Aportación</th><th>% Participación</th><th>Firma</th></tr></thead>
        <tbody>
          ${invRowsHtml}
          <tr><th>TOTAL POOL</th><th>${formatMXN(totalCap, 2)} MXN</th><th>100.00%</th><th></th></tr>
        </tbody>
      </table>
      <div class="legal-section-title">III. CLÁUSULAS Y CASCADA DE LIQUIDACIÓN</div>
      <div class="legal-clauses-box">
        <p><strong>1. RESGUARDO:</strong> Documentación y unidad permanecen bajo resguardo de AUTOPCIÓN OAXACA para su comercialización.</p>
        <p><strong>2. CASCADA WATERFALL:</strong> Al concretarse la venta, de la Utilidad Neta se retiene el <strong>${wfPct}%</strong> para gastos fijos del lote y el <strong>${100 - wfPct}%</strong> restante se distribuye proporcionalmente entre los socios junto con el reembolso de su capital.</p>
        ${extraObs ? `<p><strong>3. ACUERDO ADICIONAL:</strong> ${extraObs}</p>` : ""}
      </div>
    </div>
    <div class="legal-signatures-row">
      <div class="legal-sig-box"><div>POR AUTOPCIÓN</div><div class="legal-sig-line">${repName}</div><div class="legal-sig-role">Dirección General</div></div>
      <div class="legal-sig-box"><div>POR SOCIOS APORTANTES</div><div class="legal-sig-line">${counterpartyOverride || "SOCIOS INVERSIONISTAS"}</div><div class="legal-sig-role">Conformidad</div></div>
    </div>
  `;
}

// ============================================================================
// 2. GASTOS FIJOS, METAS Y CREDENCIALES DE TELEGRAM
// ============================================================================
function calculateMonthlyAndAnnual(montoOriginal, periodicidad) {
  const m = Number(montoOriginal || 0);
  if (periodicidad === "Semanal") {
    const anual = round2(m * 52);
    return { mensual: round2(anual / 12), anual };
  }
  if (periodicidad === "Anual") {
    return { mensual: round2(m / 12), anual: round2(m) };
  }
  return { mensual: round2(m), anual: round2(m * 12) };
}

export function renderFixedCostsAndSettingsView() {
  const s = state.settings;
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  const setText = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };

  setText("stat-whatsapp-num", `WhatsApp: +${s.whatsappPhone}`);
  setText("stat-waterfall-pct", `Retención: ${s.waterfallRetentionPct}%`);

  setVal("set-waterfall-pct", s.waterfallRetentionPct ?? 30);
  setVal("set-markup-pct", s.defaultMinPriceMarkupPct ?? 10);
  setVal("set-avg-margin", s.avgMarginPerCar ?? 30689.2);
  setVal("set-monthly-goal", s.monthlyProfitGoal ?? 50000);
  setVal("set-whatsapp-phone", s.whatsappPhone ?? "5219512279347");
  setText("fc-kpi-target-profit", formatMXN(s.monthlyProfitGoal, 2));

  // Cargar credenciales de Telegram si el usuario tiene permiso
  if (canEditOperations()) {
    const tgTokenEl = document.getElementById("tg-bot-token");
    const tgChatEl = document.getElementById("tg-chat-id");
    const tgEnabledEl = document.getElementById("tg-enabled");
    if (tgTokenEl && !tgTokenEl.value && state.integrations.telegramBotToken) {
      tgTokenEl.value = state.integrations.telegramBotToken;
    }
    if (tgChatEl && !tgChatEl.value && state.integrations.telegramChatId) {
      tgChatEl.value = state.integrations.telegramChatId;
    }
    if (tgEnabledEl) {
      tgEnabledEl.value = String(Boolean(state.integrations.telegramEnabled));
    }
  }

  const totalMonthly = round2(
    state.fixedCosts.reduce((acc, c) => acc + Number(c.montoMensual || 0), 0)
  );
  const totalAnnual = round2(
    state.fixedCosts.reduce((acc, c) => acc + Number(c.montoAnual || 0), 0)
  );
  const avgMargin = Number(s.avgMarginPerCar || 30689.2);
  const breakEvenCars = avgMargin > 0 ? (totalMonthly / avgMargin).toFixed(2) : "0.00";

  setText("fc-kpi-monthly", formatMXN(totalMonthly, 2));
  setText("fc-kpi-annual", formatMXN(totalAnnual, 2));
  setText("fc-kpi-breakeven", `${breakEvenCars} autos`);
  setText("stat-monthly-fixed-cost", formatMXN(totalMonthly, 2));
  setText("stat-breakeven-cars", `Punto equilibrio: ${breakEvenCars} autos/mes`);

  const tbody = document.getElementById("tbody-fixed-costs");
  if (!tbody) return;

  if (state.fixedCosts.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--text-muted); padding:2rem;">No hay gastos fijos registrados.</td></tr>`;
    return;
  }

  const allowDelete = canDeleteRecords();
  tbody.innerHTML =
    state.fixedCosts
      .map((c) => {
        const inc = totalMonthly > 0 ? ((Number(c.montoMensual || 0) / totalMonthly) * 100).toFixed(2) : "0.00";
        return `
          <tr>
            <td><strong>${c.concepto}</strong></td>
            <td>${c.periodicidad}</td>
            <td>${formatMXN(c.montoOriginal, 2)}</td>
            <td><strong>${formatMXN(c.montoMensual, 2)}</strong></td>
            <td>${formatMXN(c.montoAnual, 2)}</td>
            <td><span class="pill-role">${inc}%</span></td>
            <td>
              <button class="btn-table-sm" data-edit-fc="${c.id}">Editar</button>
              ${allowDelete ? `<button class="btn-table-sm" data-del-fc="${c.id}">Eliminar</button>` : ""}
            </td>
          </tr>
        `;
      })
      .join("");

  tbody.querySelectorAll("[data-edit-fc]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = state.fixedCosts.find((x) => x.id === btn.getAttribute("data-edit-fc"));
      if (!item) return;
      document.getElementById("fc-edit-id").value = item.id;
      document.getElementById("fc-concepto").value = item.concepto;
      document.getElementById("fc-periodicidad").value = item.periodicidad;
      document.getElementById("fc-monto").value = item.montoOriginal;
      document.getElementById("btn-save-fc").textContent = "Actualizar Gasto Fijo";
    });
  });

  tbody.querySelectorAll("[data-del-fc]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!canDeleteRecords()) return;
      await deleteDoc(doc(db, "fixed_costs", btn.getAttribute("data-del-fc")));
    });
  });
}

// ============================================================================
// 3. ADMINISTRACIÓN DE LOS 5 ROLES Y CATÁLOGO DE SOCIOS
// ============================================================================
export function renderUsersAndInvestorsView() {
  const investors = state.settings.investorsCatalog || [];
  const select = document.getElementById("new-user-investor-id");
  if (select) {
    select.innerHTML =
      `<option value="ALL">Todos los Socios (Auditoría Global)</option>` +
      investors
        .filter((i) => i.active)
        .map((i) => `<option value="${i.id}">${i.nombre} (${i.id})</option>`)
        .join("");
  }

  const tbodyInv = document.getElementById("tbody-investors-catalog");
  if (tbodyInv) {
    tbodyInv.innerHTML = investors
      .map(
        (inv) => `
        <tr>
          <td><code>${inv.id}</code></td>
          <td><strong>${inv.nombre}</strong></td>
          <td><span class="${inv.active ? "pill-active" : "pill-inactive"}">${inv.active ? "Activo" : "Inactivo"}</span></td>
          <td><button class="btn-table-sm" data-toggle-inv="${inv.id}">${inv.active ? "Desactivar" : "Activar"}</button></td>
        </tr>
      `
      )
      .join("");

    tbodyInv.querySelectorAll("[data-toggle-inv]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const invId = btn.getAttribute("data-toggle-inv");
        const updated = (state.settings.investorsCatalog || []).map((item) =>
          item.id === invId ? { ...item, active: !item.active } : item
        );
        await setDoc(
          doc(db, "system_settings", "general"),
          { investorsCatalog: updated, updatedAt: new Date().toISOString() },
          { merge: true }
        );
        state.settings.investorsCatalog = updated;
        renderUsersAndInvestorsView();
      });
    });
  }

  const tbodyUsers = document.getElementById("tbody-users-list");
  if (!tbodyUsers) return;

  tbodyUsers.innerHTML = state.usersList
    .map((u) => {
      const isMe = state.currentUser && u.uid === state.currentUser.uid;
      return `
        <tr>
          <td><strong>${u.displayName || "-"}</strong></td>
          <td>${u.email}</td>
          <td><span class="pill-role">${u.role}</span></td>
          <td>${u.investorId ? String(u.investorId).toUpperCase() : "—"}</td>
          <td><span class="${u.active ? "pill-active" : "pill-inactive"}">${u.active ? "Activo" : "Suspendido"}</span></td>
          <td>
            ${
              isMe
                ? `<span class="kpi-foot">Sesión actual</span>`
                : `<button class="btn-table-sm" data-toggle-uid="${u.uid}" data-current-active="${u.active}">
                     ${u.active ? "Suspender" : "Reactivar"}
                   </button>`
            }
          </td>
        </tr>
      `;
    })
    .join("");

  tbodyUsers.querySelectorAll("[data-toggle-uid]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const uid = btn.getAttribute("data-toggle-uid");
      const currentActive = btn.getAttribute("data-current-active") === "true";
      await updateDoc(doc(db, "users", uid), {
        active: !currentActive,
        updatedAt: new Date().toISOString()
      });
    });
  });
}

export function bindContractsAndAdminEvents() {
  window.addEventListener("erp:open-contract", (ev) => {
    const { vin, templateType } = ev.detail || {};
    if (vin) openContractEngineForVin(vin, templateType || "CONTRATO_INVERSION");
  });

  [
    "contract-vin-select", "contract-template-select", "contract-rep-name",
    "contract-issue-date", "contract-custom-folio", "contract-counterparty-override",
    "contract-extra-observations"
  ].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", renderLegalDocumentSheet);
    document.getElementById(id)?.addEventListener("input", renderLegalDocumentSheet);
  });

  document.getElementById("btn-toggle-doc-edit")?.addEventListener("click", () => {
    state.isDocSheetEditable = !state.isDocSheetEditable;
    const sheet = document.getElementById("printable-legal-sheet");
    const btn = document.getElementById("btn-toggle-doc-edit");
    if (sheet) sheet.setAttribute("contenteditable", String(state.isDocSheetEditable));
    if (btn) {
      btn.textContent = state.isDocSheetEditable
        ? "Bloquear Edición Libre en Hoja"
        : "Habilitar Edición Libre en Hoja";
    }
  });

  document.getElementById("btn-open-vin-dossier-from-doc")?.addEventListener("click", () => {
    const vin = document.getElementById("contract-vin-select")?.value;
    if (!vin) {
      alert("Selecciona primero una unidad (VIN).");
      return;
    }
    window.dispatchEvent(new CustomEvent("erp:open-dossier", { detail: { vin, mode: "docsOnly" } }));
  });

  document.getElementById("btn-print-legal-doc")?.addEventListener("click", () => {
    window.print();
  });

  document.getElementById("form-system-settings")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!canEditOperations()) return;

    const payload = {
      waterfallRetentionPct: Number(document.getElementById("set-waterfall-pct").value),
      defaultMinPriceMarkupPct: Number(document.getElementById("set-markup-pct").value),
      avgMarginPerCar: Number(document.getElementById("set-avg-margin").value),
      monthlyProfitGoal: Number(document.getElementById("set-monthly-goal").value),
      whatsappPhone: document.getElementById("set-whatsapp-phone").value.replace(/\D/g, ""),
      updatedAt: new Date().toISOString()
    };

    await setDoc(doc(db, "system_settings", "general"), payload, { merge: true });
    state.settings = { ...state.settings, ...payload };
    renderFixedCostsAndSettingsView();
    renderPublicCatalog();
    alert("Parámetros financieros y metas actualizados.");
  });

  document.getElementById("form-telegram-settings")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!canDeleteRecords()) return;

    const alertBox = document.getElementById("telegram-alert-box");
    alertBox?.classList.add("hidden");

    const telegramBotToken = document.getElementById("tg-bot-token").value.trim().replace(/^bot/i, "");
    const telegramChatId = document.getElementById("tg-chat-id").value.trim();
    const telegramEnabled = document.getElementById("tg-enabled").value === "true";

    await setDoc(
      doc(db, "system_settings", "private_integrations"),
      { telegramBotToken, telegramChatId, telegramEnabled, updatedAt: new Date().toISOString() },
      { merge: true }
    );

    state.integrations = { telegramBotToken, telegramChatId, telegramEnabled };
    if (alertBox) {
      alertBox.textContent = "Credenciales de Telegram guardadas correctamente.";
      alertBox.className = "alert-box success";
      alertBox.classList.remove("hidden");
    }
  });

  document.getElementById("btn-test-telegram")?.addEventListener("click", async () => {
    const alertBox = document.getElementById("telegram-alert-box");
    alertBox?.classList.add("hidden");

    const token = document.getElementById("tg-bot-token")?.value || state.integrations.telegramBotToken;
    const chatId = document.getElementById("tg-chat-id")?.value || state.integrations.telegramChatId;

    try {
      await sendTelegramTestMessage(token, chatId);
      if (alertBox) {
        alertBox.textContent = "Mensaje de prueba enviado con éxito al grupo de Telegram.";
        alertBox.className = "alert-box success";
        alertBox.classList.remove("hidden");
      }
    } catch (err) {
      if (alertBox) {
        alertBox.textContent = "Error al enviar prueba a Telegram: " + err.message;
        alertBox.className = "alert-box";
        alertBox.classList.remove("hidden");
      }
    }
  });

  document.getElementById("form-fixed-cost")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!canEditOperations()) return;

    const editId = document.getElementById("fc-edit-id").value;
    const concepto = document.getElementById("fc-concepto").value.trim();
    const periodicidad = document.getElementById("fc-periodicidad").value;
    const montoOriginal = round2(document.getElementById("fc-monto").value);
    const { mensual, anual } = calculateMonthlyAndAnnual(montoOriginal, periodicidad);
    const docId = editId || `cost_${Date.now()}`;

    await setDoc(doc(db, "fixed_costs", docId), {
      id: docId, concepto, periodicidad, montoOriginal,
      montoMensual: mensual, montoAnual: anual, activo: true,
      updatedAt: new Date().toISOString()
    });

    e.target.reset();
    document.getElementById("fc-edit-id").value = "";
    document.getElementById("btn-save-fc").textContent = "+ Guardar Gasto Fijo";
  });

  document.getElementById("btn-seed-default-costs")?.addEventListener("click", async () => {
    if (!canDeleteRecords()) return;
    const baseCosts = [
      { id: "cost_01", concepto: "Luz", periodicidad: "Mensual", montoOriginal: 4000 },
      { id: "cost_02", concepto: "Sueldo Armando", periodicidad: "Mensual", montoOriginal: 0 },
      { id: "cost_03", concepto: "Sueldo Grace", periodicidad: "Mensual", montoOriginal: 0 },
      { id: "cost_04", concepto: "Lavador", periodicidad: "Mensual", montoOriginal: 0 },
      { id: "cost_05", concepto: "Aseo oficina", periodicidad: "Semanal", montoOriginal: 700 },
      { id: "cost_06", concepto: "Celular", periodicidad: "Mensual", montoOriginal: 270 },
      { id: "cost_07", concepto: "Artículos de belleza automotriz", periodicidad: "Mensual", montoOriginal: 0 },
      { id: "cost_08", concepto: "Artículos de aseo oficina", periodicidad: "Mensual", montoOriginal: 0 },
      { id: "cost_09", concepto: "Marketing", periodicidad: "Mensual", montoOriginal: 0 },
      { id: "cost_10", concepto: "Permiso socio ANCA", periodicidad: "Anual", montoOriginal: 0 },
      { id: "cost_11", concepto: "Contador", periodicidad: "Mensual", montoOriginal: 0 },
      { id: "cost_12", concepto: "Agua purificada", periodicidad: "Semanal", montoOriginal: 225 }
    ];
    const nowIso = new Date().toISOString();
    for (const item of baseCosts) {
      const { mensual, anual } = calculateMonthlyAndAnnual(item.montoOriginal, item.periodicidad);
      await setDoc(doc(db, "fixed_costs", item.id), {
        ...item, montoMensual: mensual, montoAnual: anual, activo: true, updatedAt: nowIso
      });
    }
  });

  document.getElementById("new-user-role")?.addEventListener("change", (e) => {
    document
      .getElementById("field-investor-link")
      ?.classList.toggle("hidden", e.target.value !== "SOCIO_INVERSIONISTA");
  });

  document.getElementById("form-create-user")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!canDeleteRecords()) return;

    const alertBox = document.getElementById("user-form-alert");
    alertBox?.classList.add("hidden");

    const displayName = document.getElementById("new-user-name").value.trim();
    const email = document.getElementById("new-user-email").value.trim();
    const password = document.getElementById("new-user-password").value;
    const role = document.getElementById("new-user-role").value;
    const investorId =
      role === "SOCIO_INVERSIONISTA" ? document.getElementById("new-user-investor-id").value : null;

    const btn = document.getElementById("btn-create-user");
    btn.disabled = true;

    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
      const newUid = cred.user.uid;
      await signOut(secondaryAuth);

      const nowIso = new Date().toISOString();
      await setDoc(doc(db, "users", newUid), {
        uid: newUid, email, displayName, role, investorId,
        sellerName: role === "VENDEDOR" ? displayName : null,
        active: true, createdAt: nowIso, updatedAt: nowIso
      });

      e.target.reset();
      document.getElementById("field-investor-link")?.classList.add("hidden");
      if (alertBox) {
        alertBox.textContent = `Usuario ${displayName} (${role}) creado correctamente.`;
        alertBox.className = "alert-box success";
        alertBox.classList.remove("hidden");
      }
    } catch (err) {
      if (alertBox) {
        alertBox.textContent = "Error al crear usuario: " + err.message;
        alertBox.className = "alert-box";
        alertBox.classList.remove("hidden");
      }
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById("form-add-investor")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!canDeleteRecords()) return;

    const id = document
      .getElementById("new-investor-id")
      .value.trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    const nombre = document.getElementById("new-investor-name").value.trim();
    if (!id || !nombre) return;

    const currentList = state.settings.investorsCatalog || [];
    if (currentList.some((x) => x.id === id)) {
      alert("Ya existe un socio con ese ID.");
      return;
    }

    const updated = [...currentList, { id, nombre, active: true }];
    await setDoc(
      doc(db, "system_settings", "general"),
      { investorsCatalog: updated, updatedAt: new Date().toISOString() },
      { merge: true }
    );
    state.settings.investorsCatalog = updated;
    e.target.reset();
    renderUsersAndInvestorsView();
  });
}