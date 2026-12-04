// js/state-utils.js
// Estado global reactivo, constantes operativas, validadores y motor de rangos de fecha

export const MIN_PHOTOS_PER_VEHICLE = 5;
export const MAX_PHOTOS_PER_VEHICLE = 12;
export const MAX_DOCS_PER_MODULE = 15;

export const ROLES = {
  ADMIN: "ADMIN_DIRECTOR",
  GERENCIA: "GERENCIA",
  SOCIO: "SOCIO_INVERSIONISTA",
  VENDEDOR: "VENDEDOR",
  CONTADOR: "CONTADORA"
};

export const state = {
  booted: false,
  currentUser: null,
  userProfile: null,
  publicVehicles: [],
  privateVehiclesMap: {},
  inHouseLoans: [],
  carouselIndexMap: {},
  usersList: [],
  fixedCosts: [],
  activeDossierVin: null,
  activeDossierExpenses: [],
  activeSaleVin: null,
  activeLoanVin: null,
  isDocSheetEditable: false,
  charts: {
    monthlyTrend: null,
    investorsCapital: null,
    sellersPerformance: null,
    inventoryStatus: null
  },
  settings: {
    whatsappPhone: "5219512279347",
    waterfallRetentionPct: 30,
    defaultMinPriceMarkupPct: 10,
    avgMarginPerCar: 30689.2,
    monthlyProfitGoal: 50000,
    investorsCatalog: [
      { id: "leonel", nombre: "Leonel", active: true },
      { id: "grace", nombre: "Grace", active: true },
      { id: "pilo", nombre: "Pilo", active: true },
      { id: "enrique", nombre: "Enrique", active: true }
    ]
  },
  integrations: {
    telegramBotToken: "",
    telegramChatId: "",
    telegramEnabled: false
  },
  unsubPublicCatalog: null,
  unsubPrivateVehicles: null,
  unsubInHouseLoans: null,
  unsubUsers: null,
  unsubFixedCosts: null,
  unsubDossierExpenses: null
};

// Bus de callbacks para refrescar vistas sin dependencias circulares entre módulos
const refreshListeners = new Set();

export function registerRefreshListener(fn) {
  if (typeof fn === "function") refreshListeners.add(fn);
}

export function triggerAllViewsRefresh() {
  refreshListeners.forEach((fn) => {
    try {
      fn();
    } catch (err) {
      console.warn("Aviso al refrescar vista:", err.message);
    }
  });
}

// ============================================================================
// FORMATEO, REDONDEO Y VALIDACIÓN DE VIN
// ============================================================================
export const formatMXN = (num, decimals = 0) =>
  new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(Number(num || 0));

export const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

export const cleanVin = (raw) =>
  String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-HJ-NPR-Z0-9]/g, "");

export const isValidVin = (vin) => /^[A-HJ-NPR-Z0-9]{17}$/.test(vin);

export function getTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function calcDaysBetween(startIso, endIso) {
  if (!startIso) return 0;
  const start = new Date(startIso + "T00:00:00");
  const end = endIso ? new Date(endIso + "T00:00:00") : new Date();
  if (isNaN(start.getTime())) return 0;
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
}

export function normalizeDocSlotArray(rawSlotValue) {
  if (!rawSlotValue) return [];
  if (Array.isArray(rawSlotValue)) return rawSlotValue;
  if (typeof rawSlotValue === "string" && rawSlotValue.trim() !== "") {
    return [
      {
        id: "doc_legacy_1",
        name: "Documento Registrado #1",
        url: rawSlotValue,
        uploadedAt: "Registro previo"
      }
    ];
  }
  return [];
}

export function computeNextMonthDueDate(currentDueIso, diaPago) {
  const baseDate = currentDueIso ? new Date(currentDueIso + "T12:00:00") : new Date();
  const targetYear = baseDate.getFullYear();
  const targetMonth = baseDate.getMonth() + 1;
  const maxDayInNextMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const safeDay = Math.min(Math.max(1, Number(diaPago || 15)), maxDayInNextMonth);
  const nextDate = new Date(targetYear, targetMonth, safeDay, 12, 0, 0);
  return nextDate.toISOString().substring(0, 10);
}

export function evaluateLoanSemaphore(saldoRestante, pagoMesActual, proximoVencimiento) {
  const todayIso = getTodayIso();
  if (round2(saldoRestante) <= 0) return "LIQUIDADO";
  if (pagoMesActual === true) return "AL DÍA";
  if (pagoMesActual === false && proximoVencimiento && todayIso > proximoVencimiento) {
    return "ATRASADO";
  }
  return "PENDIENTE MES";
}

export function formatMonthLabel(yyyyMm) {
  if (!yyyyMm || !/^\d{4}-\d{2}$/.test(yyyyMm)) return yyyyMm || "Sin fecha";
  const [y, m] = yyyyMm.split("-");
  const monthNames = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
  ];
  const mIdx = Math.max(0, Math.min(11, parseInt(m, 10) - 1));
  return `${yyyyMm} (${monthNames[mIdx]} ${y})`;
}

// ============================================================================
// MOTOR DE FILTRADO TEMPORAL (HOY, SEMANA, MES, MES ESPECÍFICO, RANGO)
// ============================================================================
export function resolveDateFilterRange(mode, customFrom = "", customTo = "") {
  const today = new Date();
  const todayIso = getTodayIso();

  if (mode === "TODAY") {
    return { startIso: todayIso, endIso: todayIso, label: `Hoy (${todayIso})` };
  }

  if (mode === "WEEK") {
    const dayOfWeek = today.getDay(); // 0=Dom, 1=Lun...
    const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - diffToMonday);
    const startIso = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
    return { startIso, endIso: todayIso, label: `Semana actual (${startIso} a ${todayIso})` };
  }

  if (mode === "MONTH") {
    const startIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
    return { startIso, endIso: todayIso, label: `Mes actual (${startIso} a ${todayIso})` };
  }

  if (mode === "CUSTOM") {
    const s = customFrom || "2000-01-01";
    const e = customTo || todayIso;
    return { startIso: s, endIso: e, label: `Periodo (${s} a ${e})` };
  }

  if (/^\d{4}-\d{2}$/.test(mode)) {
    const [yStr, mStr] = mode.split("-");
    const lastDay = new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate();
    return {
      startIso: `${mode}-01`,
      endIso: `${mode}-${String(lastDay).padStart(2, "0")}`,
      label: formatMonthLabel(mode)
    };
  }

  return { startIso: null, endIso: null, label: "Histórico Acumulado" };
}

export function isDateInRange(dateIso, startIso, endIso) {
  if (!startIso && !endIso) return true;
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}/.test(dateIso)) return false;
  const clean = dateIso.substring(0, 10);
  if (startIso && clean < startIso) return false;
  if (endIso && clean > endIso) return false;
  return true;
}

// ============================================================================
// CONSOLIDACIÓN DE INVENTARIO PÚBLICO + PRIVADO
// ============================================================================
export function getMergedVehiclesList() {
  return state.publicVehicles.map((pub) => {
    const priv = state.privateVehiclesMap[pub.vin] || {};
    const precioToma = Number(priv.precioToma || 0);
    const gastoPlacas = Number(priv.gastoPlacas || 0);
    const gastoRefacturacion = Number(priv.gastoRefacturacion || 0);
    const gastoHojalateria = Number(priv.gastoHojalateria || 0);
    const gastoMecanico = Number(priv.gastoMecanico || 0);
    const esteticaAutomotriz = Number(priv.esteticaAutomotriz || 0);

    const acondicionamiento = round2(
      gastoPlacas + gastoRefacturacion + gastoHojalateria + gastoMecanico + esteticaAutomotriz
    );
    const costoTotal = round2(precioToma + acondicionamiento);
    const totalCapitalSocios = Number(priv.totalCapitalSocios || 0);
    const tipoAdq = priv.tipoAdquisicion || "Propia";

    const diffCosto = round2(costoTotal - totalCapitalSocios);
    const hasMismatch = tipoAdq !== "Consignación" && Math.abs(diffCosto) >= 1;
    const diasInv = calcDaysBetween(pub.fechaIngreso, priv.fechaVenta || null);

    return {
      ...pub,
      ...priv,
      vin: pub.vin,
      estatus: pub.estatus || priv.estatus || "En piso",
      precioToma,
      acondicionamiento,
      costoTotal,
      totalCapitalSocios,
      diffCosto,
      hasMismatch,
      diasInv,
      fotosUrls: Array.isArray(pub.fotosUrls) ? pub.fotosUrls : []
    };
  });
}

// Utilidad de permisos en interfaz
export function canEditOperations() {
  const role = state.userProfile?.role;
  return role === ROLES.ADMIN || role === ROLES.GERENCIA;
}

export function canDeleteRecords() {
  return state.userProfile?.role === ROLES.ADMIN;
}

export function canUploadPhotos() {
  const role = state.userProfile?.role;
  return role === ROLES.ADMIN || role === ROLES.GERENCIA || role === ROLES.VENDEDOR;
}