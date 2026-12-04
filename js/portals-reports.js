// js/portals-reports.js
// Dashboard Ejecutivo (Chart.js + Filtros Fecha + CSV), Portal Vendedores, Portal Socios y Reporte Fiscal Contador
import {
  state,
  ROLES,
  MIN_PHOTOS_PER_VEHICLE,
  MAX_PHOTOS_PER_VEHICLE,
  normalizeDocSlotArray,
  formatMXN,
  round2,
  calcDaysBetween,
  formatMonthLabel,
  resolveDateFilterRange,
  isDateInRange,
  getMergedVehiclesList,
  canUploadPhotos
} from "./state-utils.js";

// ============================================================================
// 1. DASHBOARD EJECUTIVO + FILTROS HOY / SEMANA / MES / RANGO + EXPORTACIÓN CSV
// ============================================================================
function getDashboardPeriodData() {
  const merged = getMergedVehiclesList();
  const soldAll = merged.filter((u) => u.estatus === "Vendida");

  const mode = document.getElementById("dash-period-select")?.value || "ALL";
  const fromVal = document.getElementById("dash-date-from")?.value || "";
  const toVal = document.getElementById("dash-date-to")?.value || "";

  const range = resolveDateFilterRange(mode, fromVal, toVal);
  const soldInPeriod = soldAll.filter((u) =>
    isDateInRange(u.fechaVenta, range.startIso, range.endIso)
  );

  return { merged, soldAll, soldInPeriod, range, mode };
}

export function renderExecutiveDashboardView() {
  const mode = document.getElementById("dash-period-select")?.value || "ALL";
  document.getElementById("dash-custom-from-wrap")?.classList.toggle("hidden", mode !== "CUSTOM");
  document.getElementById("dash-custom-to-wrap")?.classList.toggle("hidden", mode !== "CUSTOM");

  const { merged, soldAll, soldInPeriod, range } = getDashboardPeriodData();

  const labelEl = document.getElementById("dash-period-active-label");
  if (labelEl) labelEl.textContent = range.label;

  const soldCount = soldInPeriod.length;
  const totalRevenue = round2(
    soldInPeriod.reduce((acc, u) => acc + Number(u.precioVentaFinal || 0), 0)
  );
  const totalCost = round2(soldInPeriod.reduce((acc, u) => acc + Number(u.costoTotal || 0), 0));
  const totalCommissions = round2(
    soldInPeriod.reduce((acc, u) => acc + Number(u.comisionTotalVendedor || 0), 0)
  );
  const netProfit = round2(
    soldInPeriod.reduce(
      (acc, u) =>
        acc +
        Number(
          u.utilidadNeta !== undefined
            ? u.utilidadNeta
            : u.precioVentaFinal - u.costoTotal - (u.comisionTotalVendedor || 0)
        ),
      0
    )
  );

  const wfPct = Number(state.settings.waterfallRetentionPct ?? 30) / 100;
  const retainedFixed = round2(
    soldInPeriod.reduce((acc, u) => {
      if (u.aporteGastosFijos !== undefined) return acc + Number(u.aporteGastosFijos);
      const util = Number(u.utilidadNeta || 0);
      return acc + (util > 0 ? round2(util * wfPct) : 0);
    }, 0)
  );

  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const elapsedDays = Math.max(1, now.getDate());

  const dailyCarsRate = soldCount / elapsedDays;
  const dailyRevenueRate = totalRevenue / elapsedDays;
  const projCarsEndMonth = dailyCarsRate * daysInMonth;
  const projSalesEndMonth = round2(dailyRevenueRate * daysInMonth);
  const projProfitEndMonth = round2((netProfit / elapsedDays) * daysInMonth);
  const progressPct = ((elapsedDays / daysInMonth) * 100).toFixed(1);

  const monthlyGoal = Number(state.settings.monthlyProfitGoal || 50000);
  const goalAchievementPctNum = monthlyGoal > 0 ? (netProfit / monthlyGoal) * 100 : 0;
  const goalAchievementPct = goalAchievementPctNum.toFixed(1);

  const totalMonthlyFixed = round2(
    state.fixedCosts.reduce((acc, c) => acc + Number(c.montoMensual || 0), 0)
  );
  const fixedCoveragePctNum =
    totalMonthlyFixed > 0 ? (retainedFixed / totalMonthlyFixed) * 100 : 100;
  const fixedCoveragePct = fixedCoveragePctNum.toFixed(1);

  const barGoalLabel = document.getElementById("dash-bar-goal-label");
  if (barGoalLabel) {
    barGoalLabel.textContent = `${goalAchievementPct}% (${formatMXN(netProfit, 0)} / ${formatMXN(monthlyGoal, 0)})`;
  }
  const barGoalFill = document.getElementById("dash-bar-goal-fill");
  if (barGoalFill) barGoalFill.style.width = `${Math.min(100, Math.max(0, goalAchievementPctNum))}%`;

  const barFixedLabel = document.getElementById("dash-bar-fixed-label");
  if (barFixedLabel) {
    barFixedLabel.textContent = `${fixedCoveragePct}% (${formatMXN(retainedFixed, 0)} / ${formatMXN(totalMonthlyFixed, 0)})`;
  }
  const barFixedFill = document.getElementById("dash-bar-fixed-fill");
  if (barFixedFill) barFixedFill.style.width = `${Math.min(100, Math.max(0, fixedCoveragePctNum))}%`;

  const setText = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };

  setText("dash-kpi-daily-rate", `${dailyCarsRate.toFixed(2)} autos/día`);
  setText("dash-kpi-daily-amount", `Aprox. ${formatMXN(dailyRevenueRate, 0)} diarios`);
  setText("dash-kpi-proj-cars", `${projCarsEndMonth.toFixed(1)} autos`);
  setText("dash-kpi-proj-sales", `${formatMXN(projSalesEndMonth, 0)} estimados al cierre`);
  setText("dash-kpi-proj-profit", formatMXN(projProfitEndMonth, 2));
  setText("dash-kpi-days-progress", `Avance del mes: ${progressPct}% (Día ${elapsedDays}/${daysInMonth})`);
  setText("dash-kpi-goal-pct", `${goalAchievementPct}% de la meta`);
  setText("dash-kpi-goal-status", `Meta configurada: ${formatMXN(monthlyGoal, 0)}`);
  setText("dash-kpi-sold-count", `${soldCount} ${soldCount === 1 ? "auto" : "autos"}`);
  setText("dash-kpi-total-revenue", formatMXN(totalRevenue, 2));
  setText(
    "dash-kpi-avg-ticket",
    `Precio promedio: ${formatMXN(soldCount > 0 ? totalRevenue / soldCount : 0, 2)}`
  );
  setText("dash-kpi-net-profit", formatMXN(netProfit, 2));

  const marginPct = totalRevenue > 0 ? ((netProfit / totalRevenue) * 100).toFixed(1) : "0.0";
  const avgProfitCar = soldCount > 0 ? netProfit / soldCount : 0;
  setText("dash-kpi-margin-pct", `Margen: ${marginPct}% | Prom: ${formatMXN(avgProfitCar, 0)}/auto`);
  setText("dash-kpi-retained-fixed", formatMXN(retainedFixed, 2));
  setText(
    "dash-kpi-fixed-coverage",
    `Cubre ${fixedCoveragePct}% de gastos fijos (${formatMXN(totalMonthlyFixed, 0)})`
  );
  setText("dash-kpi-total-commissions", formatMXN(totalCommissions, 2));
  setText(
    "dash-kpi-comm-pct",
    `${totalRevenue > 0 ? ((totalCommissions / totalRevenue) * 100).toFixed(1) : "0.0"}% sobre ventas`
  );

  const sellersRows = renderDashboardSellersTable(
    soldInPeriod,
    totalRevenue,
    totalCommissions,
    totalCost,
    netProfit
  );
  const monthlyRows = renderDashboardMonthlyHistoryTable(soldAll);
  renderDashboardSoldUnitsTable(soldInPeriod);
  renderDashboardCharts(merged, monthlyRows, sellersRows);
}

function renderDashboardCharts(mergedVehicles, monthlyRows, sellersRows) {
  try {
    const ChartLib = window.Chart;
    if (!ChartLib) return;

    const commonGridColor = "rgba(56, 62, 76, 0.35)";
    const commonTickColor = "#9ca3af";

    const ctxTrend = document.getElementById("chart-monthly-trend");
    if (ctxTrend) {
      if (state.charts.monthlyTrend) state.charts.monthlyTrend.destroy();
      state.charts.monthlyTrend = new ChartLib(ctxTrend, {
        type: "bar",
        data: {
          labels: monthlyRows.length > 0 ? monthlyRows.map((r) => r.mes) : ["Sin ventas"],
          datasets: [
            {
              label: "Ventas Totales",
              data: monthlyRows.length > 0 ? monthlyRows.map((r) => r.vendido) : [0],
              backgroundColor: "#475569",
              borderRadius: 4
            },
            {
              label: "Costo Total",
              data: monthlyRows.length > 0 ? monthlyRows.map((r) => r.costo) : [0],
              backgroundColor: "#272b36",
              borderColor: "#383e4c",
              borderWidth: 1,
              borderRadius: 4
            },
            {
              label: "Ganancia Libre",
              data: monthlyRows.length > 0 ? monthlyRows.map((r) => r.ganancia) : [0],
              backgroundColor: "#991b1b",
              borderRadius: 4
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: "#e5e7eb", font: { size: 11 } } } },
          scales: {
            x: { ticks: { color: commonTickColor }, grid: { color: commonGridColor } },
            y: {
              ticks: {
                color: commonTickColor,
                callback: (val) => "$" + Number(val / 1000).toFixed(0) + "k"
              },
              grid: { color: commonGridColor }
            }
          }
        }
      });
    }

    const ctxInv = document.getElementById("chart-investors-capital");
    if (ctxInv) {
      if (state.charts.investorsCapital) state.charts.investorsCapital.destroy();
      const capByInvestor = {};
      (state.settings.investorsCatalog || []).forEach((inv) => {
        capByInvestor[inv.id] = { nombre: inv.nombre, capital: 0 };
      });
      mergedVehicles.forEach((u) => {
        const partObj = u.participaciones || {};
        Object.keys(partObj).forEach((id) => {
          const ap = round2(partObj[id]?.aportacion || 0);
          if (ap > 0) {
            if (!capByInvestor[id]) capByInvestor[id] = { nombre: partObj[id].nombre || id, capital: 0 };
            capByInvestor[id].capital = round2(capByInvestor[id].capital + ap);
          }
        });
      });
      const invArray = Object.values(capByInvestor).filter((x) => x.capital > 0);
      state.charts.investorsCapital = new ChartLib(ctxInv, {
        type: "doughnut",
        data: {
          labels: invArray.length > 0 ? invArray.map((x) => x.nombre) : ["Sin capital"],
          datasets: [
            {
              data: invArray.length > 0 ? invArray.map((x) => x.capital) : [1],
              backgroundColor: ["#991b1b", "#475569", "#64748b", "#334155", "#7f1d1d"],
              borderColor: "#1c1f26",
              borderWidth: 2
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "62%",
          plugins: {
            legend: { position: "right", labels: { color: "#e5e7eb", font: { size: 11 } } }
          }
        }
      });
    }

    const ctxSellers = document.getElementById("chart-sellers-performance");
    if (ctxSellers) {
      if (state.charts.sellersPerformance) state.charts.sellersPerformance.destroy();
      state.charts.sellersPerformance = new ChartLib(ctxSellers, {
        type: "bar",
        data: {
          labels: sellersRows.map((s) => s.vendedor),
          datasets: [
            {
              label: "Total Vendido",
              data: sellersRows.map((s) => s.vendido),
              backgroundColor: "#475569",
              borderRadius: 4
            },
            {
              label: "Ganancia Generada",
              data: sellersRows.map((s) => s.ganancia),
              backgroundColor: "#991b1b",
              borderRadius: 4
            }
          ]
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: "#e5e7eb", font: { size: 11 } } } },
          scales: {
            x: {
              ticks: {
                color: commonTickColor,
                callback: (val) => "$" + Number(val / 1000).toFixed(0) + "k"
              },
              grid: { color: commonGridColor }
            },
            y: { ticks: { color: "#e5e7eb" }, grid: { display: false } }
          }
        }
      });
    }

    const ctxStatus = document.getElementById("chart-inventory-status");
    if (ctxStatus) {
      if (state.charts.inventoryStatus) state.charts.inventoryStatus.destroy();
      const statusCounts = { "En piso": 0, "En taller": 0, Apartada: 0, Vendida: 0 };
      mergedVehicles.forEach((u) => {
        if (statusCounts[u.estatus] !== undefined) statusCounts[u.estatus] += 1;
      });
      state.charts.inventoryStatus = new ChartLib(ctxStatus, {
        type: "doughnut",
        data: {
          labels: ["En piso", "En taller", "Apartada", "Vendida"],
          datasets: [
            {
              data: [
                statusCounts["En piso"],
                statusCounts["En taller"],
                statusCounts["Apartada"],
                statusCounts["Vendida"]
              ],
              backgroundColor: ["#475569", "#92400e", "#b45309", "#991b1b"],
              borderColor: "#1c1f26",
              borderWidth: 2
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "60%",
          plugins: {
            legend: { position: "right", labels: { color: "#e5e7eb", font: { size: 11 } } }
          }
        }
      });
    }
  } catch (err) {
    console.warn("Aviso renderizando gráficos:", err.message);
  }
}

function renderDashboardSellersTable(soldInPeriod, totalRev, totalComm, totalCost, totalProfit) {
  const tbody = document.getElementById("tbody-dash-sellers");
  const sellersMap = {};
  ["Armando", "Grace", "Leonel"].forEach((name) => {
    sellersMap[name] = { vendedor: name, autos: 0, vendido: 0, comision: 0, costo: 0, ganancia: 0 };
  });

  soldInPeriod.forEach((u) => {
    const rawName = (u.vendedor || "").trim() || "Venta Directa / Sin Asignar";
    if (!sellersMap[rawName]) {
      sellersMap[rawName] = { vendedor: rawName, autos: 0, vendido: 0, comision: 0, costo: 0, ganancia: 0 };
    }
    const item = sellersMap[rawName];
    const util =
      u.utilidadNeta !== undefined
        ? Number(u.utilidadNeta)
        : Number(u.precioVentaFinal || 0) - Number(u.costoTotal || 0) - Number(u.comisionTotalVendedor || 0);

    item.autos += 1;
    item.vendido = round2(item.vendido + Number(u.precioVentaFinal || 0));
    item.comision = round2(item.comision + Number(u.comisionTotalVendedor || 0));
    item.costo = round2(item.costo + Number(u.costoTotal || 0));
    item.ganancia = round2(item.ganancia + util);
  });

  const rows = Object.values(sellersMap).sort((a, b) => b.autos - a.autos || b.vendido - a.vendido);
  const topSeller = rows.find((r) => r.autos > 0);
  const topBadge = document.getElementById("dash-top-seller-badge");
  if (topBadge) {
    topBadge.textContent = topSeller
      ? `Líder: ${topSeller.vendedor} (${topSeller.autos} autos • ${formatMXN(topSeller.vendido, 0)})`
      : "Líder: Sin cierres en periodo";
  }

  if (tbody) {
    const totalMarginPct = totalRev > 0 ? ((totalProfit / totalRev) * 100).toFixed(1) : "0.0";
    tbody.innerHTML =
      rows
        .map((r) => {
          const mPct = r.vendido > 0 ? ((r.ganancia / r.vendido) * 100).toFixed(1) : "0.0";
          return `
            <tr>
              <td><strong>${r.vendedor}</strong></td>
              <td>${r.autos}</td>
              <td>${formatMXN(r.vendido, 0)}</td>
              <td>${formatMXN(r.comision, 0)}</td>
              <td>${formatMXN(r.costo, 0)}</td>
              <td><strong>${formatMXN(r.ganancia, 2)}</strong></td>
              <td><span class="pill-role">${mPct}%</span></td>
            </tr>
          `;
        })
        .join("") +
      `
        <tr class="table-total-row">
          <td>TOTAL DEL EQUIPO</td>
          <td>${soldInPeriod.length}</td>
          <td>${formatMXN(totalRev, 0)}</td>
          <td>${formatMXN(totalComm, 0)}</td>
          <td>${formatMXN(totalCost, 0)}</td>
          <td>${formatMXN(totalProfit, 2)}</td>
          <td><span class="pill-role">${totalMarginPct}%</span></td>
        </tr>
      `;
  }

  return rows;
}

function renderDashboardMonthlyHistoryTable(soldAll) {
  const tbody = document.getElementById("tbody-dash-monthly-history");
  const byMonth = {};

  soldAll.forEach((u) => {
    const mKey =
      u.fechaVenta && /^\d{4}-\d{2}/.test(u.fechaVenta) ? u.fechaVenta.substring(0, 7) : "Histórico";
    if (!byMonth[mKey]) {
      byMonth[mKey] = { mes: mKey, autos: 0, vendido: 0, costo: 0, comisiones: 0, ganancia: 0 };
    }
    const util =
      u.utilidadNeta !== undefined
        ? Number(u.utilidadNeta)
        : Number(u.precioVentaFinal || 0) - Number(u.costoTotal || 0) - Number(u.comisionTotalVendedor || 0);

    byMonth[mKey].autos += 1;
    byMonth[mKey].vendido = round2(byMonth[mKey].vendido + Number(u.precioVentaFinal || 0));
    byMonth[mKey].costo = round2(byMonth[mKey].costo + Number(u.costoTotal || 0));
    byMonth[mKey].comisiones = round2(byMonth[mKey].comisiones + Number(u.comisionTotalVendedor || 0));
    byMonth[mKey].ganancia = round2(byMonth[mKey].ganancia + util);
  });

  const rows = Object.values(byMonth).sort((a, b) => a.mes.localeCompare(b.mes));
  if (!tbody) return rows;

  if (rows.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align:center; color:var(--text-muted); padding:1.5rem;">
          Aún no hay ventas cerradas registradas.
        </td>
      </tr>
    `;
    return rows;
  }

  const totAutos = rows.reduce((a, r) => a + r.autos, 0);
  const totVendido = round2(rows.reduce((a, r) => a + r.vendido, 0));
  const totComm = round2(rows.reduce((a, r) => a + r.comisiones, 0));
  const totGan = round2(rows.reduce((a, r) => a + r.ganancia, 0));
  const totPct = totVendido > 0 ? ((totGan / totVendido) * 100).toFixed(1) : "0.0";

  tbody.innerHTML =
    rows
      .map((r) => {
        const pct = r.vendido > 0 ? ((r.ganancia / r.vendido) * 100).toFixed(1) : "0.0";
        return `
          <tr>
            <td><strong>${formatMonthLabel(r.mes)}</strong></td>
            <td>${r.autos}</td>
            <td>${formatMXN(r.vendido, 0)}</td>
            <td>${formatMXN(r.comisiones, 0)}</td>
            <td><strong>${formatMXN(r.ganancia, 2)}</strong></td>
            <td><span class="pill-role">${pct}%</span></td>
          </tr>
        `;
      })
      .join("") +
    `
      <tr class="table-total-row">
        <td>TOTAL ACUMULADO</td>
        <td>${totAutos}</td>
        <td>${formatMXN(totVendido, 0)}</td>
        <td>${formatMXN(totComm, 0)}</td>
        <td>${formatMXN(totGan, 2)}</td>
        <td><span class="pill-role">${totPct}%</span></td>
      </tr>
    `;

  return rows;
}

function renderDashboardSoldUnitsTable(soldInPeriod) {
  const tbody = document.getElementById("tbody-dash-sold-units");
  if (!tbody) return;

  if (soldInPeriod.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10" style="text-align:center; color:var(--text-muted); padding:1.5rem;">
          No hay unidades vendidas en el periodo seleccionado.
        </td>
      </tr>
    `;
    return;
  }

  const sorted = [...soldInPeriod].sort((a, b) =>
    String(b.fechaVenta || "").localeCompare(String(a.fechaVenta || ""))
  );

  tbody.innerHTML = sorted
    .map((u) => {
      const util =
        u.utilidadNeta !== undefined
          ? Number(u.utilidadNeta)
          : round2(Number(u.precioVentaFinal || 0) - u.costoTotal - Number(u.comisionTotalVendedor || 0));
      const marginVentaPct =
        u.precioVentaFinal > 0 ? ((util / u.precioVentaFinal) * 100).toFixed(1) : "0.0";
      const roiCostoPct = u.costoTotal > 0 ? ((util / u.costoTotal) * 100).toFixed(1) : "0.0";

      return `
        <tr>
          <td>
            <span class="vin-mono">${u.vin}</span>
            <div><strong>${u.marca || ""} ${u.modelo || ""} ${u.version || ""} (${u.anio || "-"})</strong></div>
          </td>
          <td>${u.fechaVenta || "-"}</td>
          <td>
            <div><strong>${u.vendedor || "Directa"}</strong></div>
            <small style="color:var(--text-muted);">${u.tipoVenta || "Contado"}</small>
          </td>
          <td>${formatMXN(u.precioToma, 0)}</td>
          <td>${formatMXN(u.acondicionamiento, 2)}</td>
          <td><strong>${formatMXN(u.costoTotal, 2)}</strong></td>
          <td>${formatMXN(u.comisionTotalVendedor || 0, 0)}</td>
          <td><strong>${formatMXN(u.precioVentaFinal, 0)}</strong></td>
          <td style="color:#a7f3d0;"><strong>${formatMXN(util, 2)}</strong></td>
          <td>
            <span class="pill-role">Margen: ${marginVentaPct}%</span>
            <small style="display:block; color:var(--text-muted); margin-top:2px;">ROI: ${roiCostoPct}%</small>
          </td>
        </tr>
      `;
    })
    .join("");
}

function downloadCsvFile(filename, headers, rowsData) {
  const escapeCsv = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const lines = [headers.map(escapeCsv).join(",")];
  rowsData.forEach((r) => lines.push(r.map(escapeCsv).join(",")));
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportDashboardPeriodCSV() {
  const { soldInPeriod, range } = getDashboardPeriodData();
  if (soldInPeriod.length === 0) {
    alert("No hay ventas cerradas en el periodo seleccionado para exportar.");
    return;
  }

  const wfPct = Number(state.settings.waterfallRetentionPct ?? 30) / 100;
  const headers = [
    "Periodo", "VIN", "Marca", "Modelo", "Version", "Anio", "Fecha_Venta",
    "Modalidad_Pago", "Vendedor", "Precio_Toma", "Acondicionamiento",
    "Costo_Total", "Comision_Vendedor", "Precio_Venta_Final",
    "Utilidad_Neta", "Retencion_Lote", "Utilidad_Distribuible_Socios"
  ];

  const rows = soldInPeriod.map((u) => {
    const util =
      u.utilidadNeta !== undefined
        ? round2(u.utilidadNeta)
        : round2(Number(u.precioVentaFinal || 0) - u.costoTotal - Number(u.comisionTotalVendedor || 0));
    const ret =
      u.aporteGastosFijos !== undefined
        ? round2(u.aporteGastosFijos)
        : util > 0
        ? round2(util * wfPct)
        : 0;
    const dist =
      u.utilidadNetaDistribuible !== undefined
        ? round2(u.utilidadNetaDistribuible)
        : round2(util - ret);

    return [
      range.label, u.vin, u.marca, u.modelo, u.version, u.anio, u.fechaVenta,
      u.tipoVenta || "Contado", u.vendedor || "Directa", round2(u.precioToma),
      round2(u.acondicionamiento), round2(u.costoTotal),
      round2(u.comisionTotalVendedor || 0), round2(u.precioVentaFinal),
      util, ret, dist
    ];
  });

  downloadCsvFile(`REPORTE_DIRECCION_${range.label.replace(/[^a-zA-Z0-9_-]/g, "_")}.csv`, headers, rows);
}

// ============================================================================
// 2. PORTAL DEL VENDEDOR (PRECIOS MÍNIMOS + GESTIÓN DE 5 A 12 FOTOS)
// ============================================================================
export function renderSellerPortalView() {
  const tbody = document.getElementById("tbody-seller-catalog");
  if (!tbody) return;

  const availableUnits = state.publicVehicles
    .filter((v) => ["En piso", "En taller", "Apartada"].includes(v.estatus))
    .map((v) => ({
      ...v,
      diasInv: calcDaysBetween(v.fechaIngreso, null),
      fotosUrls: Array.isArray(v.fotosUrls) ? v.fotosUrls : []
    }));

  const setText = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };

  setText("seller-kpi-piso", String(availableUnits.filter((v) => v.estatus === "En piso").length));
  setText("seller-kpi-taller", String(availableUnits.filter((v) => v.estatus === "En taller").length));
  setText("seller-kpi-apartadas", String(availableUnits.filter((v) => v.estatus === "Apartada").length));
  const avgDays =
    availableUnits.length > 0
      ? Math.round(availableUnits.reduce((a, v) => a + v.diasInv, 0) / availableUnits.length)
      : 0;
  setText("seller-kpi-avg-days", `${avgDays} días`);

  const searchVal = (document.getElementById("seller-search-input")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("seller-filter-status")?.value || "ALL";
  const sortVal = document.getElementById("seller-filter-sort")?.value || "DAYS_DESC";

  const filtered = availableUnits.filter((v) => {
    if (statusFilter !== "ALL" && v.estatus !== statusFilter) return false;
    const text = `${v.vin} ${v.marca} ${v.modelo} ${v.version} ${v.anio} ${v.color}`.toLowerCase();
    return !searchVal || text.includes(searchVal);
  });

  filtered.sort((a, b) => {
    if (sortVal === "PRICE_ASC") return (a.precioVentaFinal || 0) - (b.precioVentaFinal || 0);
    if (sortVal === "PRICE_DESC") return (b.precioVentaFinal || 0) - (a.precioVentaFinal || 0);
    if (sortVal === "YEAR_DESC") return (b.anio || 0) - (a.anio || 0);
    return b.diasInv - a.diasInv;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" style="text-align:center; padding:2rem; color:var(--text-muted);">
          No hay unidades disponibles con ese criterio.
        </td>
      </tr>
    `;
    return;
  }

  const allowPhotos = canUploadPhotos();
  tbody.innerHTML = filtered
    .map((v) => {
      const thumb = v.fotosUrls.length > 0 ? v.fotosUrls[0] : null;
      const daysClass = v.diasInv > 90 ? "danger" : v.diasInv > 60 ? "warn" : "normal";
      const photoCountLabel = `${v.fotosUrls.length}/${MAX_PHOTOS_PER_VEHICLE} fotos`;

      return `
        <tr>
          <td>
            <div class="inv-cell-vehicle">
              ${
                thumb
                  ? `<img src="${thumb}" class="inv-mini-thumb" alt="${v.modelo}" />`
                  : `<div class="inv-mini-thumb">${photoCountLabel}</div>`
              }
              <span class="vin-mono">${v.vin}</span>
            </div>
          </td>
          <td>
            <strong>${v.marca || ""} ${v.modelo || ""}</strong>
            <div style="font-size:0.76rem; color:var(--text-muted);">${v.version || ""}</div>
          </td>
          <td>
            <div><strong>${v.anio || "-"}</strong> • ${Number(v.kilometraje || 0).toLocaleString("es-MX")} km</div>
            <small style="color:var(--text-muted);">${v.color || "-"}</small>
          </td>
          <td>${v.llaves || "2 llaves"}</td>
          <td>
            <div><strong>${v.estatus}</strong></div>
            <small style="color:var(--text-muted);">${photoCountLabel}</small>
          </td>
          <td><span class="badge-days ${daysClass}">${v.diasInv} días</span></td>
          <td><strong>${formatMXN(v.precioVentaMinimoTopado, 0)}</strong></td>
          <td style="color:#a7f3d0;"><strong>${formatMXN(v.precioVentaFinal, 0)}</strong></td>
          <td>
            ${
              allowPhotos
                ? `<button type="button" class="btn-table-sm btn-sale-action" data-seller-photos="${v.vin}">
                     Fotos (${v.fotosUrls.length}/${MAX_PHOTOS_PER_VEHICLE})
                   </button>`
                : `<span class="kpi-foot">—</span>`
            }
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll("[data-seller-photos]").forEach((btn) => {
    btn.addEventListener("click", () => {
      window.dispatchEvent(
        new CustomEvent("erp:open-dossier", {
          detail: { vin: btn.getAttribute("data-seller-photos"), mode: "photosOnly" }
        })
      );
    });
  });
}

// ============================================================================
// 3. PORTAL DE SOCIOS INVERSIONISTAS (AUDITORÍA SOLO LECTURA)
// ============================================================================
function populateInvestorScopeSelector() {
  const select = document.getElementById("investor-scope-select");
  const selectorBox = document.getElementById("investor-selector-box");
  if (!select) return;

  const profile = state.userProfile;
  const investors = state.settings.investorsCatalog || [];

  if (profile && profile.role === ROLES.SOCIO && profile.investorId && profile.investorId !== "ALL") {
    const myInvestor = investors.find((i) => i.id === profile.investorId) || {
      id: profile.investorId,
      nombre: profile.displayName || profile.investorId.toUpperCase()
    };
    select.innerHTML = `<option value="${myInvestor.id}">${myInvestor.nombre}</option>`;
    select.value = myInvestor.id;
    if (selectorBox) selectorBox.classList.add("hidden");
    const titleEl = document.getElementById("investor-portal-title");
    if (titleEl) titleEl.textContent = `Auditoría de Socio • ${myInvestor.nombre} (Solo Lectura)`;
  } else {
    if (selectorBox) selectorBox.classList.remove("hidden");
    const prevVal = select.value || "ALL";
    select.innerHTML = `<option value="ALL">Fondo Consolidado (Todos los Socios)</option>`;
    investors.forEach((inv) => {
      const opt = document.createElement("option");
      opt.value = inv.id;
      opt.textContent = `Socio: ${inv.nombre} (${inv.id})`;
      select.appendChild(opt);
    });
    if (prevVal === "ALL" || investors.some((i) => i.id === prevVal)) select.value = prevVal;
    const titleEl = document.getElementById("investor-portal-title");
    if (titleEl) titleEl.textContent = "Portal de Socios Inversionistas (Auditoría)";
  }
}

export function renderInvestorPortalView() {
  populateInvestorScopeSelector();
  const select = document.getElementById("investor-scope-select");
  if (!select) return;

  const scope = select.value || "ALL";
  const unitStatusFilter = document.getElementById("invp-filter-unit-status")?.value || "ALL";
  const merged = getMergedVehiclesList();
  const investors = state.settings.investorsCatalog || [];

  const statsByPartner = {};
  investors.forEach((inv) => {
    statsByPartner[inv.id] = {
      id: inv.id,
      nombre: inv.nombre,
      inversionTotalHistorica: 0,
      capitalActivo: 0,
      capitalVendido: 0,
      gananciaHistorica: 0
    };
  });

  const unitRowsForScope = [];
  const wfPct = Number(state.settings.waterfallRetentionPct ?? 30) / 100;

  merged.forEach((u) => {
    const partMap = u.participaciones || {};
    const isSold = u.estatus === "Vendida";
    const isActiveUnit = ["En piso", "En taller", "Apartada"].includes(u.estatus);

    const utilNeta =
      u.utilidadNeta !== undefined
        ? Number(u.utilidadNeta)
        : isSold
        ? round2(Number(u.precioVentaFinal || 0) - u.costoTotal - Number(u.comisionTotalVendedor || 0))
        : 0;
    const utilDist =
      u.utilidadNetaDistribuible !== undefined
        ? Number(u.utilidadNetaDistribuible)
        : utilNeta > 0
        ? round2(utilNeta * (1 - wfPct))
        : utilNeta;

    Object.keys(partMap).forEach((invId) => {
      const p = partMap[invId];
      const ap = round2(p.aportacion || 0);
      if (ap <= 0) return;

      if (!statsByPartner[invId]) {
        statsByPartner[invId] = {
          id: invId,
          nombre: p.nombre || invId,
          inversionTotalHistorica: 0,
          capitalActivo: 0,
          capitalVendido: 0,
          gananciaHistorica: 0
        };
      }

      const pct =
        u.totalCapitalSocios > 0 ? ap / u.totalCapitalSocios : Number(p.porcentajeParticipacion || 0);
      const gan = isSold
        ? p.gananciaAsignada !== undefined && p.gananciaAsignada !== 0
          ? round2(p.gananciaAsignada)
          : round2(utilDist * pct)
        : 0;

      const st = statsByPartner[invId];
      st.inversionTotalHistorica = round2(st.inversionTotalHistorica + ap);
      if (isActiveUnit) st.capitalActivo = round2(st.capitalActivo + ap);
      else if (isSold) {
        st.capitalVendido = round2(st.capitalVendido + ap);
        st.gananciaHistorica = round2(st.gananciaHistorica + gan);
      }

      if (scope === "ALL" || scope === invId) {
        unitRowsForScope.push({
          vin: u.vin,
          vehiculo: `${u.marca || ""} ${u.modelo || ""} ${u.version || ""} (${u.anio || "-"})`,
          estatus: u.estatus,
          isSold,
          isActiveUnit,
          costoTotalUnidad: u.costoTotal,
          investorId: invId,
          investorNombre: p.nombre || invId,
          aportacion: ap,
          porcentajeParticipacion: pct,
          gananciaAsignada: gan,
          devolucionTotal: isSold ? round2(ap + gan) : ap,
          liquidacionRetenida: Boolean(u.liquidacionRetenida)
        });
      }
    });
  });

  const allPartnerStats = Object.values(statsByPartner);
  const grandTotalHistorical = round2(
    allPartnerStats.reduce((a, s) => a + s.inversionTotalHistorica, 0)
  );
  const grandTotalActive = round2(allPartnerStats.reduce((a, s) => a + s.capitalActivo, 0));
  const grandTotalSold = round2(allPartnerStats.reduce((a, s) => a + s.capitalVendido, 0));
  const grandTotalProfit = round2(allPartnerStats.reduce((a, s) => a + s.gananciaHistorica, 0));

  const targetStats =
    scope === "ALL"
      ? {
          inversionTotalHistorica: grandTotalHistorical,
          capitalActivo: grandTotalActive,
          capitalVendido: grandTotalSold,
          gananciaHistorica: grandTotalProfit,
          sharePoolPct: 100
        }
      : {
          ...(statsByPartner[scope] || {
            inversionTotalHistorica: 0,
            capitalActivo: 0,
            capitalVendido: 0,
            gananciaHistorica: 0
          }),
          sharePoolPct:
            grandTotalHistorical > 0
              ? ((statsByPartner[scope]?.inversionTotalHistorica || 0) / grandTotalHistorical) * 100
              : 0
        };

  const roiSoldPct =
    targetStats.capitalVendido > 0
      ? ((targetStats.gananciaHistorica / targetStats.capitalVendido) * 100).toFixed(2)
      : "0.00";

  const setText = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };

  setText("invp-kpi-historical-cap", formatMXN(targetStats.inversionTotalHistorica, 2));
  setText("invp-kpi-share-pool", `${Number(targetStats.sharePoolPct).toFixed(2)}% del fondo total`);
  setText("invp-kpi-active-cap", formatMXN(targetStats.capitalActivo, 2));
  setText("invp-kpi-sold-cap", formatMXN(targetStats.capitalVendido, 2));
  setText("invp-kpi-total-profit", formatMXN(targetStats.gananciaHistorica, 2));
  setText("invp-kpi-roi-pct", `Retorno (ROI): ${roiSoldPct}%`);

  const summaryCard = document.getElementById("investor-fund-summary-card");
  if (summaryCard) {
    const isSinglePartner =
      state.userProfile?.role === ROLES.SOCIO &&
      state.userProfile?.investorId &&
      state.userProfile?.investorId !== "ALL";
    summaryCard.classList.toggle("hidden", Boolean(isSinglePartner));
  }

  const tbodyFund = document.getElementById("tbody-investor-fund-summary");
  if (tbodyFund) {
    const grandRoi = grandTotalSold > 0 ? ((grandTotalProfit / grandTotalSold) * 100).toFixed(2) : "0.00";
    tbodyFund.innerHTML =
      allPartnerStats
        .map((s) => {
          const partPct =
            grandTotalHistorical > 0
              ? ((s.inversionTotalHistorica / grandTotalHistorical) * 100).toFixed(2)
              : "0.00";
          const roi =
            s.capitalVendido > 0 ? ((s.gananciaHistorica / s.capitalVendido) * 100).toFixed(2) : "0.00";
          return `
            <tr>
              <td><strong>${s.nombre}</strong></td>
              <td>${formatMXN(s.inversionTotalHistorica, 2)}</td>
              <td><span class="pill-role">${partPct}%</span></td>
              <td>${formatMXN(s.capitalActivo, 2)}</td>
              <td>${formatMXN(s.capitalVendido, 2)}</td>
              <td style="color:#a7f3d0;"><strong>${formatMXN(s.gananciaHistorica, 2)}</strong></td>
              <td><strong>${roi}%</strong></td>
            </tr>
          `;
        })
        .join("") +
      `
        <tr class="table-total-row">
          <td>TOTAL FONDO DE INVERSIÓN</td>
          <td>${formatMXN(grandTotalHistorical, 2)}</td>
          <td><span class="pill-role">100.00%</span></td>
          <td>${formatMXN(grandTotalActive, 2)}</td>
          <td>${formatMXN(grandTotalSold, 2)}</td>
          <td style="color:#a7f3d0;">${formatMXN(grandTotalProfit, 2)}</td>
          <td>${grandRoi}%</td>
        </tr>
      `;
  }

  const tbodyUnits = document.getElementById("tbody-investor-units-detail");
  if (!tbodyUnits) return;

  const filteredUnits = unitRowsForScope.filter((r) => {
    if (unitStatusFilter === "ACTIVE") return r.isActiveUnit;
    if (unitStatusFilter === "SOLD") return r.isSold;
    return true;
  });

  if (filteredUnits.length === 0) {
    tbodyUnits.innerHTML = `
      <tr>
        <td colspan="8" style="text-align:center; padding:1.75rem; color:var(--text-muted);">
          No hay participaciones registradas para el filtro seleccionado.
        </td>
      </tr>
    `;
    return;
  }

  tbodyUnits.innerHTML = filteredUnits
    .map((r) => {
      let dispBadge = `<span class="semaphore-badge al-dia">CAPITAL EN PISO</span>`;
      if (r.isSold) {
        dispBadge = r.liquidacionRetenida
          ? `<span class="semaphore-badge pendiente">RETENIDO (CRÉDITO CASA)</span>`
          : `<span class="semaphore-badge liquidado">LIQUIDADO / DISPERSADO</span>`;
      }

      return `
        <tr>
          <td>
            <span class="vin-mono">${r.vin}</span>
            <div><strong>${r.vehiculo}</strong></div>
            ${scope === "ALL" ? `<small style="color:var(--text-muted);">Socio: ${r.investorNombre}</small>` : ""}
          </td>
          <td><strong>${r.estatus}</strong></td>
          <td>${formatMXN(r.costoTotalUnidad, 2)}</td>
          <td><strong>${formatMXN(r.aportacion, 2)}</strong></td>
          <td><span class="pill-role">${(r.porcentajeParticipacion * 100).toFixed(1)}%</span></td>
          <td style="color:#a7f3d0;"><strong>${r.isSold ? formatMXN(r.gananciaAsignada, 2) : "En curso"}</strong></td>
          <td><strong>${formatMXN(r.devolucionTotal, 2)}</strong></td>
          <td>${dispBadge}</td>
        </tr>
      `;
    })
    .join("");
}

// ============================================================================
// 4. REPORTE FISCAL CONTADOR (EXCLUSIVO UNIDADES VENDIDAS + FECHAS + CSV)
// ============================================================================
function getFilteredAccountantRows() {
  const mode = document.getElementById("acc-period-select")?.value || "ALL";
  document.getElementById("acc-custom-from-wrap")?.classList.toggle("hidden", mode !== "CUSTOM");
  document.getElementById("acc-custom-to-wrap")?.classList.toggle("hidden", mode !== "CUSTOM");

  const fromVal = document.getElementById("acc-date-from")?.value || "";
  const toVal = document.getElementById("acc-date-to")?.value || "";
  const range = resolveDateFilterRange(mode, fromVal, toVal);

  const searchVal = (document.getElementById("acc-search-input")?.value || "").trim().toLowerCase();
  const docsFilter = document.getElementById("acc-filter-docs")?.value || "ALL";

  const soldOnly = getMergedVehiclesList().filter((u) => u.estatus === "Vendida");

  return soldOnly.filter((u) => {
    if (!isDateInRange(u.fechaVenta, range.startIso, range.endIso)) return false;

    const facturasList = normalizeDocSlotArray(u.expedienteStorage?.facturaFiscalUrl);
    const hasInvoiceDoc = facturasList.length > 0 || Boolean(u.facturaFiscalFolio);

    if (docsFilter === "WITH_INVOICE" && !hasInvoiceDoc) return false;
    if (docsFilter === "MISSING_INVOICE" && hasInvoiceDoc) return false;

    const text = `${u.vin} ${u.marca} ${u.modelo} ${u.version} ${u.anio} ${u.clienteNombre || ""} ${u.facturaFiscalFolio || ""}`.toLowerCase();
    return !searchVal || text.includes(searchVal);
  });
}

export function renderAccountantPortalView() {
  const tbody = document.getElementById("tbody-accountant-report");
  if (!tbody) return;

  const filtered = getFilteredAccountantRows();

  const totalToma = round2(filtered.reduce((a, u) => a + Number(u.precioToma || 0), 0));
  const totalVenta = round2(filtered.reduce((a, u) => a + Number(u.precioVentaFinal || 0), 0));
  const totalDesembolso = round2(
    filtered.reduce((a, u) => a + Number(u.desembolsoFinanciamiento || 0), 0)
  );
  const totalBonos = round2(
    filtered.reduce((a, u) => a + Number(u.ingresoExtraBonoBanco || 0) + Number(u.comisionBanco || 0), 0)
  );

  const setText = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };

  setText("acc-kpi-total-units", String(filtered.length));
  setText("acc-kpi-total-toma", formatMXN(totalToma, 2));
  setText("acc-kpi-total-venta", formatMXN(totalVenta, 2));
  setText("acc-kpi-total-desembolso", formatMXN(totalDesembolso, 2));
  setText("acc-kpi-total-bonos", `Bonos financieros: ${formatMXN(totalBonos, 2)}`);

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" style="text-align:center; padding:2rem; color:var(--text-muted);">
          No hay unidades vendidas en el periodo o filtro seleccionado.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtered
    .map((u) => {
      const tomaDocs = normalizeDocSlotArray(u.expedienteStorage?.tomaUnidadUrl);
      const facturaDocs = normalizeDocSlotArray(u.expedienteStorage?.facturaFiscalUrl);
      const contratoDocs = normalizeDocSlotArray(u.expedienteStorage?.contratoVentaUrl);
      const bonoTotal = round2(Number(u.ingresoExtraBonoBanco || 0) + Number(u.comisionBanco || 0));

      return `
        <tr>
          <td>
            <span class="vin-mono">${u.vin}</span>
            <div><strong>${u.marca || ""} ${u.modelo || ""} ${u.version || ""} (${u.anio || "-"})</strong></div>
          </td>
          <td>
            <div><strong>${u.fechaVenta || "-"}</strong></div>
            <small style="color:var(--text-muted);">${u.tipoVenta || "Contado"}</small>
          </td>
          <td><strong>${u.clienteNombre || "—"}</strong></td>
          <td>${formatMXN(u.precioToma, 2)}</td>
          <td><strong>${formatMXN(u.precioVentaFinal, 2)}</strong></td>
          <td>${u.montoEnganche ? formatMXN(u.montoEnganche, 2) : "—"}</td>
          <td>${u.desembolsoFinanciamiento ? formatMXN(u.desembolsoFinanciamiento, 2) : "—"}</td>
          <td>${bonoTotal > 0 ? formatMXN(bonoTotal, 2) : "—"}</td>
          <td>
            <div style="font-size:0.74rem; margin-bottom:4px;">
              Folio: <strong>${u.facturaFiscalFolio || "Sin folio"}</strong>
            </div>
            <div>
              ${
                tomaDocs.length > 0
                  ? `<a href="${tomaDocs[0].url}" target="_blank" rel="noopener noreferrer" class="btn-table-sm">Toma (${tomaDocs.length})</a>`
                  : ""
              }
              ${
                contratoDocs.length > 0
                  ? `<a href="${contratoDocs[0].url}" target="_blank" rel="noopener noreferrer" class="btn-table-sm">Contrato (${contratoDocs.length})</a>`
                  : ""
              }
              ${
                facturaDocs.length > 0
                  ? `<a href="${facturaDocs[0].url}" target="_blank" rel="noopener noreferrer" class="btn-table-sm">Factura (${facturaDocs.length})</a>`
                  : ""
              }
              <button type="button" class="btn-table-sm" data-acc-dossier="${u.vin}">Bóveda</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll("[data-acc-dossier]").forEach((btn) => {
    btn.addEventListener("click", () => {
      window.dispatchEvent(
        new CustomEvent("erp:open-dossier", {
          detail: { vin: btn.getAttribute("data-acc-dossier"), mode: "docsOnly" }
        })
      );
    });
  });
}

function exportAccountantReportToCSV() {
  const rows = getFilteredAccountantRows();
  if (rows.length === 0) {
    alert("No hay unidades vendidas para exportar con el filtro actual.");
    return;
  }

  const headers = [
    "VIN", "Marca", "Modelo", "Version", "Anio", "Fecha_Venta",
    "Modalidad_Venta", "Nombre_Cliente", "Folio_Factura_Fiscal",
    "Precio_Toma", "Gastos_Acondicionamiento", "Costo_Total",
    "Precio_Venta_Final", "Monto_Enganche", "Desembolso_Financiamiento",
    "Bono_Financiamiento", "Archivos_Toma", "Archivos_Contrato", "Archivos_Factura"
  ];

  const data = rows.map((u) => {
    const tomaDocs = normalizeDocSlotArray(u.expedienteStorage?.tomaUnidadUrl).length;
    const contratoDocs = normalizeDocSlotArray(u.expedienteStorage?.contratoVentaUrl).length;
    const facturaDocs = normalizeDocSlotArray(u.expedienteStorage?.facturaFiscalUrl).length;
    const bonoTotal = round2(Number(u.ingresoExtraBonoBanco || 0) + Number(u.comisionBanco || 0));

    return [
      u.vin, u.marca, u.modelo, u.version, u.anio, u.fechaVenta || "",
      u.tipoVenta || "", u.clienteNombre || "", u.facturaFiscalFolio || "",
      round2(u.precioToma), round2(u.acondicionamiento), round2(u.costoTotal),
      round2(u.precioVentaFinal), round2(u.montoEnganche || 0),
      round2(u.desembolsoFinanciamiento || 0), bonoTotal,
      tomaDocs, contratoDocs, facturaDocs
    ];
  });

  downloadCsvFile(`REPORTE_FISCAL_VENTAS_AUTOPCION_${new Date().toISOString().substring(0, 10)}.csv`, headers, data);
}

export function bindPortalsAndReportsEvents() {
  ["dash-period-select", "dash-date-from", "dash-date-to"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", renderExecutiveDashboardView);
  });
  document.getElementById("btn-export-dashboard-csv")?.addEventListener("click", exportDashboardPeriodCSV);

  document.getElementById("seller-search-input")?.addEventListener("input", renderSellerPortalView);
  document.getElementById("seller-filter-status")?.addEventListener("change", renderSellerPortalView);
  document.getElementById("seller-filter-sort")?.addEventListener("change", renderSellerPortalView);

  document.getElementById("investor-scope-select")?.addEventListener("change", renderInvestorPortalView);
  document.getElementById("invp-filter-unit-status")?.addEventListener("change", renderInvestorPortalView);

  ["acc-period-select", "acc-date-from", "acc-date-to", "acc-filter-docs"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", renderAccountantPortalView);
  });
  document.getElementById("acc-search-input")?.addEventListener("input", renderAccountantPortalView);
  document.getElementById("btn-export-accountant-csv")?.addEventListener("click", exportAccountantReportToCSV);
}