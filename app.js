// app.js - AUTOPCION OAXACA ERP CLOUD (VERSIÓN DE PRODUCCIÓN SIN BOOTSTRAP PÚBLICO NI BUSCADOR PÚBLICO)
// Arquitectura & Desarrollo: AV | Abraham Villagomez
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  getStorage,
  ref as storageRef,
  uploadBytes,
  getDownloadURL
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";

// ============================================================================
// 1. CONFIGURACIÓN OFICIAL DE FIREBASE + INSTANCIA SECUNDARIA DE AUTH
// ============================================================================
const firebaseConfig = {
  apiKey: "AIzaSyAmVqChgm5khNGyQmxp9XNR4LK3mStHERM",
  authDomain: "autopcion-erp-a4ef1.firebaseapp.com",
  projectId: "autopcion-erp-a4ef1",
  storageBucket: "autopcion-erp-a4ef1.firebasestorage.app",
  messagingSenderId: "920652714281",
  appId: "1:920652714281:web:20a91c27aee285c9df6738"
};

const app = initializeApp(firebaseConfig);
const secondaryApp = initializeApp(firebaseConfig, "AdminUserCreatorApp");

export const auth = getAuth(app);
const secondaryAuth = getAuth(secondaryApp);
export const db = getFirestore(app);
export const storage = getStorage(app);

const MAX_PHOTOS_PER_VEHICLE = 7;
const MAX_DOCS_PER_MODULE = 15;

// ============================================================================
// 2. ESTADO REACTIVO GLOBAL DEL SISTEMA E INSTANCIAS DE GRÁFICOS
// ============================================================================
const state = {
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
  unsubPublicCatalog: null,
  unsubPrivateVehicles: null,
  unsubInHouseLoans: null,
  unsubUsers: null,
  unsubFixedCosts: null,
  unsubDossierExpenses: null
};

const formatMXN = (num, decimals = 0) =>
  new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(Number(num || 0));

const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

const cleanVin = (raw) =>
  String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-HJ-NPR-Z0-9]/g, "");

const isValidVin = (vin) => /^[A-HJ-NPR-Z0-9]{17}$/.test(vin);

function calcDaysBetween(startIso, endIso) {
  if (!startIso) return 0;
  const start = new Date(startIso + "T00:00:00");
  const end = endIso ? new Date(endIso + "T00:00:00") : new Date();
  if (isNaN(start.getTime())) return 0;
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
}

function normalizeDocSlotArray(rawSlotValue) {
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

function computeNextMonthDueDate(currentDueIso, diaPago) {
  const baseDate = currentDueIso ? new Date(currentDueIso + "T12:00:00") : new Date();
  const targetYear = baseDate.getFullYear();
  const targetMonth = baseDate.getMonth() + 1;
  const maxDayInNextMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const safeDay = Math.min(Math.max(1, Number(diaPago || 15)), maxDayInNextMonth);
  const nextDate = new Date(targetYear, targetMonth, safeDay, 12, 0, 0);
  return nextDate.toISOString().substring(0, 10);
}

function evaluateLoanSemaphore(saldoRestante, pagoMesActual, proximoVencimiento) {
  const todayIso = new Date().toISOString().substring(0, 10);
  if (round2(saldoRestante) <= 0) return "LIQUIDADO";
  if (pagoMesActual === true) return "AL DÍA";
  if (pagoMesActual === false && proximoVencimiento && todayIso > proximoVencimiento) {
    return "ATRASADO";
  }
  return "PENDIENTE MES";
}

function formatMonthLabel(yyyyMm) {
  if (!yyyyMm || !/^\d{4}-\d{2}$/.test(yyyyMm)) return yyyyMm || "Sin fecha";
  const [y, m] = yyyyMm.split("-");
  const monthNames = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
  ];
  const mIdx = Math.max(0, Math.min(11, parseInt(m, 10) - 1));
  return `${yyyyMm} (${monthNames[mIdx]} ${y})`;
}

function getMergedVehiclesList() {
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

function refreshAllErpViews() {
  renderInventoryMasterTable();
  renderSellerPortalView();
  renderInvestorPortalView();
  renderAccountantPortalView();
  renderExecutiveDashboardView();
  populateContractVinSelect();
}

// ============================================================================
// 3. ARRANQUE INMEDIATO SIN BLOQUEO DE DOMCONTENTLOADED
// ============================================================================
function hideSplashScreenNow() {
  const splash = document.getElementById("splash-screen");
  if (splash) {
    splash.classList.add("fade-out");
  }
}

function bootApplication() {
  if (state.booted) return;
  state.booted = true;

  const fy = document.getElementById("footer-year");
  if (fy) fy.textContent = new Date().getFullYear();

  const contractDateInput = document.getElementById("contract-issue-date");
  if (contractDateInput) {
    contractDateInput.value = new Date().toISOString().substring(0, 10);
  }

  setTimeout(hideSplashScreenNow, 800);

  bindUIEvents();
  loadSystemSettings();
  subscribeToPublicCatalog();
  initAuthListener();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootApplication);
} else {
  bootApplication();
}

// ============================================================================
// 4. CATÁLOGO PÚBLICO DIRECTO CON CARRUSEL DESLIZABLE DE 1 A 7 FOTOGRAFÍAS
// ============================================================================
function subscribeToPublicCatalog() {
  if (state.unsubPublicCatalog) {
    state.unsubPublicCatalog();
    state.unsubPublicCatalog = null;
  }

  state.unsubPublicCatalog = onSnapshot(
    collection(db, "vehicles_public"),
    (snapshot) => {
      hideSplashScreenNow();
      const allPublic = [];
      snapshot.forEach((docSnap) => {
        allPublic.push({ vin: docSnap.id, ...docSnap.data() });
      });
      state.publicVehicles = allPublic;
      renderPublicCatalog();
      refreshAllErpViews();

      const publicActiveCount = allPublic.filter(
        (v) => v.estatus === "En piso" || v.estatus === "Apartada"
      ).length;
      const statCount = document.getElementById("stat-public-count");
      if (statCount) statCount.textContent = String(publicActiveCount);
    },
    async () => {
      hideSplashScreenNow();
      await fetchPublicCatalogOnce();
    }
  );
}

async function fetchPublicCatalogOnce() {
  try {
    const snap = await getDocs(collection(db, "vehicles_public"));
    const allPublic = [];
    snap.forEach((docSnap) => {
      allPublic.push({ vin: docSnap.id, ...docSnap.data() });
    });
    state.publicVehicles = allPublic;
    renderPublicCatalog();
    refreshAllErpViews();
  } catch (e) {
    console.warn("Aviso al leer vehicles_public:", e.message);
    renderPublicCatalog();
  }
}

function renderPublicCatalog() {
  const grid = document.getElementById("public-catalog-grid");
  const counter = document.getElementById("public-inventory-counter");
  if (!grid) return;

  const visibleList = state.publicVehicles
    .filter((v) => v.estatus === "En piso" || v.estatus === "Apartada")
    .sort((a, b) => String(b.fechaIngreso || "").localeCompare(String(a.fechaIngreso || "")));

  if (counter) {
    counter.textContent = `${visibleList.length} ${
      visibleList.length === 1 ? "Unidad disponible" : "Unidades disponibles"
    }`;
  }

  if (visibleList.length === 0) {
    grid.innerHTML = `
      <div class="empty-catalog-box">
        <h3>Sin unidades publicadas en piso actualmente</h3>
        <p>Accede al panel corporativo para administrar el inventario.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = visibleList
    .map((v) => {
      const photos = Array.isArray(v.fotosUrls) ? v.fotosUrls.slice(0, MAX_PHOTOS_PER_VEHICLE) : [];
      const totalPhotos = photos.length;
      const currentIdx = state.carouselIndexMap[v.vin]
        ? state.carouselIndexMap[v.vin] % Math.max(1, totalPhotos)
        : 0;
      const activePhotoUrl = totalPhotos > 0 ? photos[currentIdx] : null;

      const statusClass = v.estatus === "Apartada" ? "apartada" : "en-piso";
      const kmFormatted = Number(v.kilometraje || 0).toLocaleString("es-MX") + " km";
      const priceFormatted = formatMXN(v.precioVentaFinal, 0);

      const waMessage = encodeURIComponent(
        `Hola Autopcion Oaxaca, solicito información sobre la unidad:\n` +
          `- Vehículo: ${v.marca} ${v.modelo} ${v.version} (${v.anio})\n` +
          `- Precio de lista: ${priceFormatted}\n` +
          `- Serie/VIN: ${v.vin}\n` +
          `¿Se encuentra disponible para agendar cita en piso?`
      );
      const waUrl = `https://wa.me/${state.settings.whatsappPhone}?text=${waMessage}`;

      const carouselControlsHtml =
        totalPhotos > 1
          ? `
            <button type="button" class="carousel-nav-btn prev" data-carousel-vin="${v.vin}" data-carousel-dir="-1" aria-label="Foto anterior">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                <polyline points="15 18 9 12 15 6"></polyline>
              </svg>
            </button>
            <button type="button" class="carousel-nav-btn next" data-carousel-vin="${v.vin}" data-carousel-dir="1" aria-label="Foto siguiente">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </button>
            <span class="carousel-counter-pill" id="carousel-counter-${v.vin}">${currentIdx + 1} / ${totalPhotos}</span>
            <div class="carousel-dots-bar" id="carousel-dots-${v.vin}">
              ${photos
                .map(
                  (_, idx) =>
                    `<span class="carousel-dot ${idx === currentIdx ? "active" : ""}"></span>`
                )
                .join("")}
            </div>
          `
          : totalPhotos === 1
          ? `<span class="carousel-counter-pill">1 / 1</span>`
          : "";

      return `
        <article class="vehicle-card">
          <div class="vehicle-thumb" data-swipe-vin="${v.vin}">
            <span class="badge-status ${statusClass}">${v.estatus}</span>
            <span class="badge-year">${v.anio || "-"}</span>
            ${
              activePhotoUrl
                ? `<img id="carousel-img-${v.vin}" class="carousel-img" src="${activePhotoUrl}" alt="${v.marca} ${v.modelo}" loading="lazy" />`
                : `<div class="vehicle-thumb-placeholder">AUTOPCION OAXACA<br/>${v.marca} ${v.modelo} ${v.anio}</div>`
            }
            ${carouselControlsHtml}
          </div>
          <div class="vehicle-body">
            <span class="vehicle-brand">${v.marca || "SEMINUEVO"}</span>
            <h3 class="vehicle-title">${v.modelo || ""} ${v.version || ""}</h3>
            <div class="vehicle-specs">
              <span class="spec-chip">${kmFormatted}</span>
              <span class="spec-chip">${v.color || "N/E"}</span>
              <span class="spec-chip">${v.llaves || "2 llaves"}</span>
            </div>
            <div class="vehicle-price-box">
              <span class="price-label">Precio de Lista</span>
              <strong class="price-amount">${priceFormatted}</strong>
            </div>
            <a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="btn-whatsapp-card">
              <span>Solicitar Información por WhatsApp</span>
            </a>
          </div>
        </article>
      `;
    })
    .join("");

  bindCarouselEvents(grid);
}

function stepVehicleCarousel(vin, direction) {
  const veh = state.publicVehicles.find((x) => x.vin === vin);
  if (!veh || !Array.isArray(veh.fotosUrls) || veh.fotosUrls.length <= 1) return;

  const photos = veh.fotosUrls.slice(0, MAX_PHOTOS_PER_VEHICLE);
  const total = photos.length;
  const current = state.carouselIndexMap[vin] || 0;
  const nextIdx = (current + direction + total) % total;
  state.carouselIndexMap[vin] = nextIdx;

  const imgEl = document.getElementById(`carousel-img-${vin}`);
  if (imgEl) imgEl.src = photos[nextIdx];

  const counterEl = document.getElementById(`carousel-counter-${vin}`);
  if (counterEl) counterEl.textContent = `${nextIdx + 1} / ${total}`;

  const dotsContainer = document.getElementById(`carousel-dots-${vin}`);
  if (dotsContainer) {
    Array.from(dotsContainer.children).forEach((dot, idx) => {
      dot.classList.toggle("active", idx === nextIdx);
    });
  }
}

function bindCarouselEvents(grid) {
  grid.querySelectorAll("[data-carousel-vin]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const vin = btn.getAttribute("data-carousel-vin");
      const dir = parseInt(btn.getAttribute("data-carousel-dir"), 10) || 1;
      stepVehicleCarousel(vin, dir);
    });
  });

  grid.querySelectorAll("[data-swipe-vin]").forEach((thumb) => {
    let startX = 0;
    thumb.addEventListener(
      "touchstart",
      (e) => {
        startX = e.changedTouches[0].screenX;
      },
      { passive: true }
    );
    thumb.addEventListener(
      "touchend",
      (e) => {
        const endX = e.changedTouches[0].screenX;
        const diff = endX - startX;
        if (Math.abs(diff) > 35) {
          const vin = thumb.getAttribute("data-swipe-vin");
          stepVehicleCarousel(vin, diff < 0 ? 1 : -1);
        }
      },
      { passive: true }
    );
  });
}

// ============================================================================
// 5. AUTENTICACIÓN Y CONEXIÓN RBAC A COLECCIONES SEGÚN EL ROL
// ============================================================================
function initAuthListener() {
  onAuthStateChanged(auth, async (user) => {
    hideSplashScreenNow();
    state.currentUser = user;
    const loginBtnText = document.getElementById("btn-open-login-text");

    if (!user) {
      state.userProfile = null;
      if (loginBtnText) loginBtnText.textContent = "Acceso Corporativo";
      showPublicView();
      return;
    }

    try {
      const userSnap = await getDoc(doc(db, "users", user.uid));
      if (!userSnap.exists()) {
        await signOut(auth);
        showLoginAlert("Acceso denegado: Esta cuenta no está autorizada en el directorio del ERP.");
        return;
      }

      const profile = userSnap.data();
      if (!profile.active) {
        await signOut(auth);
        showLoginAlert("Tu cuenta ha sido suspendida por el Administrador.");
        return;
      }

      state.userProfile = profile;
      if (loginBtnText) loginBtnText.textContent = "Ir al Panel ERP";

      subscribeToPublicCatalog();
      await loadSystemSettings();

      if (profile.role === "ADMIN_DIRECTOR" || profile.role === "CONTADORA") {
        subscribeToPrivateVehicles(null);
        subscribeToInHouseLoans(null);
        subscribeToFixedCosts();
      } else if (profile.role === "SOCIO_INVERSIONISTA" && profile.investorId) {
        subscribeToPrivateVehicles(profile.investorId);
        subscribeToInHouseLoans(profile.investorId);
      }

      if (profile.role === "ADMIN_DIRECTOR") {
        subscribeToUsersList();
      }

      enterErpShell(profile);
    } catch (err) {
      console.error("Error en RBAC:", err);
      showLoginAlert("Error verificando permisos: " + err.message);
    }
  });
}

function subscribeToPrivateVehicles(investorIdFilter = null) {
  if (state.unsubPrivateVehicles) state.unsubPrivateVehicles();

  const refOrQuery = investorIdFilter
    ? query(collection(db, "vehicles_private"), where("activeInvestorIds", "array-contains", investorIdFilter))
    : collection(db, "vehicles_private");

  state.unsubPrivateVehicles = onSnapshot(refOrQuery, (snap) => {
    const map = {};
    snap.forEach((d) => {
      map[d.id] = { vin: d.id, ...d.data() };
    });
    state.privateVehiclesMap = map;
    refreshAllErpViews();
    if (state.activeDossierVin) {
      renderDossierDocs();
    }
  });
}

function subscribeToInHouseLoans(investorIdFilter = null) {
  if (state.unsubInHouseLoans) state.unsubInHouseLoans();

  const refOrQuery = investorIdFilter
    ? query(collection(db, "in_house_loans"), where("activeInvestorIds", "array-contains", investorIdFilter))
    : collection(db, "in_house_loans");

  state.unsubInHouseLoans = onSnapshot(refOrQuery, (snap) => {
    const list = [];
    snap.forEach((d) => {
      const raw = d.data();
      const sem = evaluateLoanSemaphore(raw.saldoRestante, raw.pagoMesActual, raw.proximoVencimiento);
      list.push({ vin: d.id, ...raw, estatusCobranza: sem });
    });
    list.sort((a, b) => String(a.proximoVencimiento || "").localeCompare(String(b.proximoVencimiento || "")));
    state.inHouseLoans = list;
    renderInHouseLoansTable();
    if (state.activeLoanVin) {
      refreshActiveLoanModalView(state.activeLoanVin);
    }
  });
}

async function loadSystemSettings() {
  try {
    const snap = await getDoc(doc(db, "system_settings", "general"));
    if (snap.exists()) {
      state.settings = { ...state.settings, ...snap.data() };
    }
    syncSettingsToUI();
  } catch {
    syncSettingsToUI();
  }
}

function syncSettingsToUI() {
  const s = state.settings;
  const waLabel = document.getElementById("stat-whatsapp-num");
  if (waLabel) waLabel.textContent = `WhatsApp: +${s.whatsappPhone}`;
  const wfLabel = document.getElementById("stat-waterfall-pct");
  if (wfLabel) wfLabel.textContent = `Retención: ${s.waterfallRetentionPct}%`;

  const inWf = document.getElementById("set-waterfall-pct");
  if (inWf) inWf.value = s.waterfallRetentionPct ?? 30;
  const inMk = document.getElementById("set-markup-pct");
  if (inMk) inMk.value = s.defaultMinPriceMarkupPct ?? 10;
  const inAvg = document.getElementById("set-avg-margin");
  if (inAvg) inAvg.value = s.avgMarginPerCar ?? 30689.2;
  const inGoal = document.getElementById("set-monthly-goal");
  if (inGoal) inGoal.value = s.monthlyProfitGoal ?? 50000;
  const inWa = document.getElementById("set-whatsapp-phone");
  if (inWa) inWa.value = s.whatsappPhone ?? "5219512279347";

  const targetProfitKpi = document.getElementById("fc-kpi-target-profit");
  if (targetProfitKpi) targetProfitKpi.textContent = formatMXN(s.monthlyProfitGoal, 2);

  renderInvestorsCatalog();
  renderFixedCostsTable();
  refreshAllErpViews();
}

// ============================================================================
// 6. FASE 5.2 + MOTOR GRÁFICO CHART.JS EN EL DASHBOARD DE DIRECCIÓN
// ============================================================================
function renderExecutiveDashboardView() {
  const merged = getMergedVehiclesList();
  const soldAll = merged.filter((u) => u.estatus === "Vendida");

  const periodSelect = document.getElementById("dash-period-select");
  if (!periodSelect) return;

  const currentSelection = periodSelect.value || "ALL";
  const monthsSet = new Set();
  const now = new Date();
  const currentMonthStr = now.toISOString().substring(0, 7);
  monthsSet.add(currentMonthStr);

  soldAll.forEach((u) => {
    if (u.fechaVenta && /^\d{4}-\d{2}/.test(u.fechaVenta)) {
      monthsSet.add(u.fechaVenta.substring(0, 7));
    }
  });

  const sortedMonths = Array.from(monthsSet).sort((a, b) => b.localeCompare(a));
  periodSelect.innerHTML = `<option value="ALL">Histórico Acumulado (Todos los meses)</option>`;
  sortedMonths.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m;
    opt.textContent = formatMonthLabel(m);
    periodSelect.appendChild(opt);
  });
  if (currentSelection === "ALL" || sortedMonths.includes(currentSelection)) {
    periodSelect.value = currentSelection;
  }

  const selectedPeriod = periodSelect.value;
  const soldInPeriod =
    selectedPeriod === "ALL"
      ? soldAll
      : soldAll.filter((u) => String(u.fechaVenta || "").startsWith(selectedPeriod));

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

  let daysInMonth = 30;
  let elapsedDays = 30;
  if (selectedPeriod !== "ALL" && /^\d{4}-\d{2}$/.test(selectedPeriod)) {
    const [yStr, mStr] = selectedPeriod.split("-");
    const yNum = parseInt(yStr, 10);
    const mNum = parseInt(mStr, 10);
    daysInMonth = new Date(yNum, mNum, 0).getDate();
    if (selectedPeriod === currentMonthStr) {
      elapsedDays = Math.max(1, now.getDate());
    } else {
      elapsedDays = daysInMonth;
    }
  } else {
    elapsedDays = Math.max(1, now.getDate());
  }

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
  if (barGoalFill) {
    barGoalFill.style.width = `${Math.min(100, Math.max(0, goalAchievementPctNum))}%`;
  }

  const barFixedLabel = document.getElementById("dash-bar-fixed-label");
  if (barFixedLabel) {
    barFixedLabel.textContent = `${fixedCoveragePct}% (${formatMXN(retainedFixed, 0)} / ${formatMXN(totalMonthlyFixed, 0)})`;
  }
  const barFixedFill = document.getElementById("dash-bar-fixed-fill");
  if (barFixedFill) {
    barFixedFill.style.width = `${Math.min(100, Math.max(0, fixedCoveragePctNum))}%`;
  }

  const elDailyRate = document.getElementById("dash-kpi-daily-rate");
  if (elDailyRate) elDailyRate.textContent = `${dailyCarsRate.toFixed(2)} autos/día`;
  const elDailyAmt = document.getElementById("dash-kpi-daily-amount");
  if (elDailyAmt) elDailyAmt.textContent = `Aprox. ${formatMXN(dailyRevenueRate, 0)} diarios`;

  const elProjCars = document.getElementById("dash-kpi-proj-cars");
  if (elProjCars) elProjCars.textContent = `${projCarsEndMonth.toFixed(1)} autos`;
  const elProjSales = document.getElementById("dash-kpi-proj-sales");
  if (elProjSales) elProjSales.textContent = `${formatMXN(projSalesEndMonth, 0)} en ventas`;

  const elProjProfit = document.getElementById("dash-kpi-proj-profit");
  if (elProjProfit) elProjProfit.textContent = formatMXN(projProfitEndMonth, 2);
  const elDaysProg = document.getElementById("dash-kpi-days-progress");
  if (elDaysProg) {
    elDaysProg.textContent =
      selectedPeriod === "ALL"
        ? "Base: Acumulado histórico"
        : `Avance del mes: ${progressPct}% (Día ${elapsedDays}/${daysInMonth})`;
  }

  const elGoalPct = document.getElementById("dash-kpi-goal-pct");
  if (elGoalPct) {
    elGoalPct.textContent = `${goalAchievementPct}% de la meta`;
    elGoalPct.style.color = goalAchievementPctNum >= 100 ? "#a7f3d0" : "#f3f4f6";
  }
  const elGoalStatus = document.getElementById("dash-kpi-goal-status");
  if (elGoalStatus) {
    elGoalStatus.textContent = `Meta configurada: ${formatMXN(monthlyGoal, 0)}`;
  }

  const elSoldCount = document.getElementById("dash-kpi-sold-count");
  if (elSoldCount) elSoldCount.textContent = `${soldCount} ${soldCount === 1 ? "auto" : "autos"}`;

  const elTotRev = document.getElementById("dash-kpi-total-revenue");
  if (elTotRev) elTotRev.textContent = formatMXN(totalRevenue, 2);
  const elAvgTicket = document.getElementById("dash-kpi-avg-ticket");
  if (elAvgTicket) {
    const avgTicket = soldCount > 0 ? totalRevenue / soldCount : 0;
    elAvgTicket.textContent = `Precio promedio: ${formatMXN(avgTicket, 2)}`;
  }

  const elNetProfit = document.getElementById("dash-kpi-net-profit");
  if (elNetProfit) elNetProfit.textContent = formatMXN(netProfit, 2);
  const elMarginPct = document.getElementById("dash-kpi-margin-pct");
  if (elMarginPct) {
    const marginPct = totalRevenue > 0 ? ((netProfit / totalRevenue) * 100).toFixed(1) : "0.0";
    const avgProfitCar = soldCount > 0 ? netProfit / soldCount : 0;
    elMarginPct.textContent = `Margen: ${marginPct}% | Prom: ${formatMXN(avgProfitCar, 0)}/auto`;
  }

  const elRetFixed = document.getElementById("dash-kpi-retained-fixed");
  if (elRetFixed) elRetFixed.textContent = formatMXN(retainedFixed, 2);
  const elFixedCov = document.getElementById("dash-kpi-fixed-coverage");
  if (elFixedCov) {
    elFixedCov.textContent = `Cubre ${fixedCoveragePct}% de gastos fijos (${formatMXN(totalMonthlyFixed, 0)})`;
  }

  const elTotComm = document.getElementById("dash-kpi-total-commissions");
  if (elTotComm) elTotComm.textContent = formatMXN(totalCommissions, 2);
  const elCommPct = document.getElementById("dash-kpi-comm-pct");
  if (elCommPct) {
    const cPct = totalRevenue > 0 ? ((totalCommissions / totalRevenue) * 100).toFixed(1) : "0.0";
    elCommPct.textContent = `Representa el ${cPct}% de las ventas`;
  }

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

      const labels =
        monthlyRows.length > 0 ? monthlyRows.map((r) => r.mes) : ["Sin ventas"];
      const ventasData =
        monthlyRows.length > 0 ? monthlyRows.map((r) => r.vendido) : [0];
      const costosData =
        monthlyRows.length > 0 ? monthlyRows.map((r) => r.costo) : [0];
      const gananciaData =
        monthlyRows.length > 0 ? monthlyRows.map((r) => r.ganancia) : [0];

      state.charts.monthlyTrend = new ChartLib(ctxTrend, {
        type: "bar",
        data: {
          labels,
          datasets: [
            {
              label: "Ventas Totales",
              data: ventasData,
              backgroundColor: "#475569",
              borderRadius: 4
            },
            {
              label: "Costo Total",
              data: costosData,
              backgroundColor: "#272b36",
              borderColor: "#383e4c",
              borderWidth: 1,
              borderRadius: 4
            },
            {
              label: "Ganancia Libre",
              data: gananciaData,
              backgroundColor: "#991b1b",
              borderRadius: 4
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              labels: { color: "#e5e7eb", font: { size: 11 } }
            }
          },
          scales: {
            x: {
              ticks: { color: commonTickColor },
              grid: { color: commonGridColor }
            },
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
            if (!capByInvestor[id]) {
              capByInvestor[id] = { nombre: partObj[id].nombre || id, capital: 0 };
            }
            capByInvestor[id].capital = round2(capByInvestor[id].capital + ap);
          }
        });
      });

      const invArray = Object.values(capByInvestor).filter((x) => x.capital > 0);
      const invLabels =
        invArray.length > 0 ? invArray.map((x) => x.nombre) : ["Sin capital registrado"];
      const invValues = invArray.length > 0 ? invArray.map((x) => x.capital) : [1];

      state.charts.investorsCapital = new ChartLib(ctxInv, {
        type: "doughnut",
        data: {
          labels: invLabels,
          datasets: [
            {
              data: invValues,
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
            legend: {
              position: "right",
              labels: { color: "#e5e7eb", font: { size: 11 } }
            }
          }
        }
      });
    }

    const ctxSellers = document.getElementById("chart-sellers-performance");
    if (ctxSellers) {
      if (state.charts.sellersPerformance) state.charts.sellersPerformance.destroy();

      const sellerLabels = sellersRows.map((s) => s.vendedor);
      const sellerSales = sellersRows.map((s) => s.vendido);
      const sellerProfits = sellersRows.map((s) => s.ganancia);

      state.charts.sellersPerformance = new ChartLib(ctxSellers, {
        type: "bar",
        data: {
          labels: sellerLabels,
          datasets: [
            {
              label: "Total Vendido",
              data: sellerSales,
              backgroundColor: "#475569",
              borderRadius: 4
            },
            {
              label: "Ganancia Generada",
              data: sellerProfits,
              backgroundColor: "#991b1b",
              borderRadius: 4
            }
          ]
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              labels: { color: "#e5e7eb", font: { size: 11 } }
            }
          },
          scales: {
            x: {
              ticks: {
                color: commonTickColor,
                callback: (val) => "$" + Number(val / 1000).toFixed(0) + "k"
              },
              grid: { color: commonGridColor }
            },
            y: {
              ticks: { color: "#e5e7eb" },
              grid: { display: false }
            }
          }
        }
      });
    }

    const ctxStatus = document.getElementById("chart-inventory-status");
    if (ctxStatus) {
      if (state.charts.inventoryStatus) state.charts.inventoryStatus.destroy();

      const statusCounts = {
        "En piso": 0,
        "En taller": 0,
        Apartada: 0,
        Vendida: 0
      };

      mergedVehicles.forEach((u) => {
        if (statusCounts[u.estatus] !== undefined) {
          statusCounts[u.estatus] += 1;
        }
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
            legend: {
              position: "right",
              labels: { color: "#e5e7eb", font: { size: 11 } }
            }
          }
        }
      });
    }
  } catch (chartErr) {
    console.warn("Aviso al renderizar gráficos:", chartErr.message);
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
    const mKey = u.fechaVenta && /^\d{4}-\d{2}/.test(u.fechaVenta) ? u.fechaVenta.substring(0, 7) : "Histórico";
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

// ============================================================================
// 7. FASE 5.1A: PORTAL DEL VENDEDOR (SIN COSTOS INTERNOS - AISLAMIENTO RBAC)
// ============================================================================
function renderSellerPortalView() {
  const tbody = document.getElementById("tbody-seller-catalog");
  if (!tbody) return;

  const availableUnits = state.publicVehicles
    .filter((v) => ["En piso", "En taller", "Apartada"].includes(v.estatus))
    .map((v) => ({
      ...v,
      diasInv: calcDaysBetween(v.fechaIngreso, null),
      fotosUrls: Array.isArray(v.fotosUrls) ? v.fotosUrls : []
    }));

  const pisoCount = availableUnits.filter((v) => v.estatus === "En piso").length;
  const tallerCount = availableUnits.filter((v) => v.estatus === "En taller").length;
  const apartadasCount = availableUnits.filter((v) => v.estatus === "Apartada").length;
  const avgDays =
    availableUnits.length > 0
      ? Math.round(availableUnits.reduce((a, v) => a + v.diasInv, 0) / availableUnits.length)
      : 0;

  const elPiso = document.getElementById("seller-kpi-piso");
  if (elPiso) elPiso.textContent = String(pisoCount);
  const elTaller = document.getElementById("seller-kpi-taller");
  if (elTaller) elTaller.textContent = String(tallerCount);
  const elAp = document.getElementById("seller-kpi-apartadas");
  if (elAp) elAp.textContent = String(apartadasCount);
  const elAvg = document.getElementById("seller-kpi-avg-days");
  if (elAvg) elAvg.textContent = `${avgDays} días`;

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
          No hay unidades disponibles con ese criterio en el catálogo de piso.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtered
    .map((v) => {
      const thumb = v.fotosUrls.length > 0 ? v.fotosUrls[0] : null;
      const daysClass = v.diasInv > 90 ? "danger" : v.diasInv > 60 ? "warn" : "normal";
      const fichaText =
        `AUTOPCION OAXACA SEMINUEVOS\n` +
        `Unidad: ${v.marca || ""} ${v.modelo || ""} ${v.version || ""} (${v.anio || "-"})\n` +
        `Kilometraje: ${Number(v.kilometraje || 0).toLocaleString("es-MX")} km | Color: ${v.color || "-"}\n` +
        `Llaves: ${v.llaves || "2 llaves"} | VIN: ${v.vin}\n` +
        `Precio de Lista: ${formatMXN(v.precioVentaFinal, 0)}`;
      const waShareUrl = `https://wa.me/?text=${encodeURIComponent(fichaText)}`;

      return `
        <tr>
          <td>
            <div class="inv-cell-vehicle">
              ${
                thumb
                  ? `<img src="${thumb}" class="inv-mini-thumb" alt="${v.modelo}" />`
                  : `<div class="inv-mini-thumb">${v.fotosUrls.length} fotos</div>`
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
            <small style="color:var(--text-muted);">Ingreso: ${v.fechaIngreso || "-"}</small>
          </td>
          <td><span class="badge-days ${daysClass}">${v.diasInv} días</span></td>
          <td><strong>${formatMXN(v.precioVentaMinimoTopado, 0)}</strong></td>
          <td style="color:#a7f3d0;"><strong>${formatMXN(v.precioVentaFinal, 0)}</strong></td>
          <td>
            <a href="${waShareUrl}" target="_blank" rel="noopener noreferrer" class="btn-table-sm">
              Enviar Ficha WhatsApp
            </a>
          </td>
        </tr>
      `;
    })
    .join("");
}

// ============================================================================
// 8. FASE 5.1B: PORTAL DE SOCIOS INVERSIONISTAS Y MATRIZ DEL FONDO (ROI)
// ============================================================================
function populateInvestorScopeSelector() {
  const select = document.getElementById("investor-scope-select");
  const selectorBox = document.getElementById("investor-selector-box");
  if (!select) return;

  const profile = state.userProfile;
  const investors = state.settings.investorsCatalog || [];

  if (profile && profile.role === "SOCIO_INVERSIONISTA" && profile.investorId) {
    const myInvestor = investors.find((i) => i.id === profile.investorId) || {
      id: profile.investorId,
      nombre: profile.displayName || profile.investorId.toUpperCase()
    };
    select.innerHTML = `<option value="${myInvestor.id}">${myInvestor.nombre}</option>`;
    select.value = myInvestor.id;
    if (selectorBox) selectorBox.classList.add("hidden");
    const titleEl = document.getElementById("investor-portal-title");
    if (titleEl) titleEl.textContent = `Portal Patrimonial de Socio • ${myInvestor.nombre}`;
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
    if (prevVal === "ALL" || investors.some((i) => i.id === prevVal)) {
      select.value = prevVal;
    }
    const titleEl = document.getElementById("investor-portal-title");
    if (titleEl) titleEl.textContent = "Portal de Socios Inversionistas y Rendimiento del Fondo";
  }
}

function renderInvestorPortalView() {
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
      gananciaHistorica: 0,
      unidadesActivasCount: 0,
      unidadesVendidasCount: 0
    };
  });

  const unitRowsForScope = [];

  merged.forEach((u) => {
    const partMap = u.participaciones || {};
    const isSold = u.estatus === "Vendida";
    const isActiveUnit = ["En piso", "En taller", "Apartada"].includes(u.estatus);

    const wfPct = Number(state.settings.waterfallRetentionPct ?? 30) / 100;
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
          gananciaHistorica: 0,
          unidadesActivasCount: 0,
          unidadesVendidasCount: 0
        };
      }

      const pct = u.totalCapitalSocios > 0 ? ap / u.totalCapitalSocios : Number(p.porcentajeParticipacion || 0);
      const gan = isSold
        ? p.gananciaAsignada !== undefined && p.gananciaAsignada !== 0
          ? round2(p.gananciaAsignada)
          : round2(utilDist * pct)
        : 0;

      const st = statsByPartner[invId];
      st.inversionTotalHistorica = round2(st.inversionTotalHistorica + ap);
      if (isActiveUnit) {
        st.capitalActivo = round2(st.capitalActivo + ap);
        st.unidadesActivasCount += 1;
      } else if (isSold) {
        st.capitalVendido = round2(st.capitalVendido + ap);
        st.gananciaHistorica = round2(st.gananciaHistorica + gan);
        st.unidadesVendidasCount += 1;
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
              ? (((statsByPartner[scope]?.inversionTotalHistorica || 0) / grandTotalHistorical) * 100)
              : 0
        };

  const roiSoldPct =
    targetStats.capitalVendido > 0
      ? ((targetStats.gananciaHistorica / targetStats.capitalVendido) * 100).toFixed(2)
      : "0.00";

  const elHistCap = document.getElementById("invp-kpi-historical-cap");
  if (elHistCap) elHistCap.textContent = formatMXN(targetStats.inversionTotalHistorica, 2);
  const elSharePool = document.getElementById("invp-kpi-share-pool");
  if (elSharePool) elSharePool.textContent = `${Number(targetStats.sharePoolPct).toFixed(2)}% del fondo total`;

  const elActCap = document.getElementById("invp-kpi-active-cap");
  if (elActCap) elActCap.textContent = formatMXN(targetStats.capitalActivo, 2);
  const elSoldCap = document.getElementById("invp-kpi-sold-cap");
  if (elSoldCap) elSoldCap.textContent = formatMXN(targetStats.capitalVendido, 2);
  const elTotProf = document.getElementById("invp-kpi-total-profit");
  if (elTotProf) elTotProf.textContent = formatMXN(targetStats.gananciaHistorica, 2);
  const elRoiPct = document.getElementById("invp-kpi-roi-pct");
  if (elRoiPct) elRoiPct.textContent = `Retorno (ROI): ${roiSoldPct}%`;

  const summaryCard = document.getElementById("investor-fund-summary-card");
  if (summaryCard) {
    summaryCard.classList.toggle(
      "hidden",
      state.userProfile?.role === "SOCIO_INVERSIONISTA"
    );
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
// 9. FASE 5.1C: REPORTE FISCAL CONTADORA Y EXPORTACIÓN A EXCEL / CSV
// ============================================================================
function getFilteredAccountantRows() {
  const merged = getMergedVehiclesList();
  const searchVal = (document.getElementById("acc-search-input")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("acc-filter-status")?.value || "ALL";
  const docsFilter = document.getElementById("acc-filter-docs")?.value || "ALL";

  return merged.filter((u) => {
    if (statusFilter !== "ALL" && u.estatus !== statusFilter) return false;

    const facturasList = normalizeDocSlotArray(u.expedienteStorage?.facturaFiscalUrl);
    const hasInvoiceDoc = facturasList.length > 0 || Boolean(u.facturaFiscalFolio);

    if (docsFilter === "WITH_INVOICE" && !hasInvoiceDoc) return false;
    if (docsFilter === "MISSING_INVOICE" && hasInvoiceDoc) return false;

    const text = `${u.vin} ${u.marca} ${u.modelo} ${u.version} ${u.anio} ${u.clienteNombre || ""} ${u.facturaFiscalFolio || ""}`.toLowerCase();
    return !searchVal || text.includes(searchVal);
  });
}

function renderAccountantPortalView() {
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

  const elUnits = document.getElementById("acc-kpi-total-units");
  if (elUnits) elUnits.textContent = String(filtered.length);
  const elToma = document.getElementById("acc-kpi-total-toma");
  if (elToma) elToma.textContent = formatMXN(totalToma, 2);
  const elVenta = document.getElementById("acc-kpi-total-venta");
  if (elVenta) elVenta.textContent = formatMXN(totalVenta, 2);
  const elDes = document.getElementById("acc-kpi-total-desembolso");
  if (elDes) elDes.textContent = formatMXN(totalDesembolso, 2);
  const elBonos = document.getElementById("acc-kpi-total-bonos");
  if (elBonos) elBonos.textContent = `Bonos financieros: ${formatMXN(totalBonos, 2)}`;

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" style="text-align:center; padding:2rem; color:var(--text-muted);">
          No hay registros fiscales que coincidan con los filtros seleccionados.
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
            <div><strong>${u.estatus}</strong></div>
            <small style="color:var(--text-muted);">${u.tipoVenta || "En inventario"}</small>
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
              <button type="button" class="btn-table-sm" data-acc-dossier="${u.vin}">
                Bóveda Docs
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll("[data-acc-dossier]").forEach((btn) => {
    btn.addEventListener("click", () => {
      openDossierModal(btn.getAttribute("data-acc-dossier"));
      document.querySelector('.dossier-tab[data-dtab="tab-docs"]')?.click();
    });
  });
}

function exportAccountantReportToCSV() {
  const rows = getFilteredAccountantRows();
  if (rows.length === 0) {
    alert("No hay filas para exportar con el filtro actual.");
    return;
  }

  const headers = [
    "VIN",
    "Marca",
    "Modelo",
    "Version",
    "Anio",
    "Estatus",
    "Modalidad_Venta",
    "Fecha_Venta",
    "Nombre_Cliente",
    "Folio_Factura_Fiscal",
    "Precio_Toma",
    "Gastos_Acondicionamiento",
    "Costo_Total",
    "Precio_Venta_Final",
    "Monto_Enganche",
    "Desembolso_Financiamiento",
    "Bono_Financiamiento",
    "Archivos_Toma",
    "Archivos_Contrato",
    "Archivos_Factura"
  ];

  const escapeCsv = (val) => {
    const str = String(val ?? "").replace(/"/g, '""');
    return `"${str}"`;
  };

  const csvLines = [headers.join(",")];
  rows.forEach((u) => {
    const tomaDocs = normalizeDocSlotArray(u.expedienteStorage?.tomaUnidadUrl).length;
    const contratoDocs = normalizeDocSlotArray(u.expedienteStorage?.contratoVentaUrl).length;
    const facturaDocs = normalizeDocSlotArray(u.expedienteStorage?.facturaFiscalUrl).length;
    const bonoTotal = round2(Number(u.ingresoExtraBonoBanco || 0) + Number(u.comisionBanco || 0));

    csvLines.push(
      [
        escapeCsv(u.vin),
        escapeCsv(u.marca),
        escapeCsv(u.modelo),
        escapeCsv(u.version),
        escapeCsv(u.anio),
        escapeCsv(u.estatus),
        escapeCsv(u.tipoVenta || ""),
        escapeCsv(u.fechaVenta || ""),
        escapeCsv(u.clienteNombre || ""),
        escapeCsv(u.facturaFiscalFolio || ""),
        round2(u.precioToma),
        round2(u.acondicionamiento),
        round2(u.costoTotal),
        round2(u.precioVentaFinal),
        round2(u.montoEnganche || 0),
        round2(u.desembolsoFinanciamiento || 0),
        bonoTotal,
        tomaDocs,
        contratoDocs,
        facturaDocs
      ].join(",")
    );
  });

  const blob = new Blob(["\uFEFF" + csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `REPORTE_FISCAL_AUTOPCION_${new Date().toISOString().substring(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ============================================================================
// 10. FASE 6: MOTOR DE IMPRESIÓN DE LOS 4 DOCUMENTOS LEGALES Y ACUSES
// ============================================================================
function populateContractVinSelect() {
  const select = document.getElementById("contract-vin-select");
  if (!select) return;

  const prevVin = select.value;
  const merged = getMergedVehiclesList();
  merged.sort((a, b) => String(b.fechaIngreso || "").localeCompare(String(a.fechaIngreso || "")));

  select.innerHTML = `<option value="">Selecciona una unidad del inventario (${merged.length} registradas)...</option>`;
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

function openContractEngineForVin(vin, templateType = "CONTRATO_ENTREGA") {
  const navBtn = document.querySelector('#erp-sidebar-nav .nav-item[data-view="contracts-engine"]');
  if (navBtn) navBtn.click();

  const vinSelect = document.getElementById("contract-vin-select");
  const tplSelect = document.getElementById("contract-template-select");
  if (vinSelect) vinSelect.value = vin;
  if (tplSelect) tplSelect.value = templateType;

  document.getElementById("contract-custom-folio").value = "";
  document.getElementById("contract-counterparty-override").value = "";
  renderLegalDocumentSheet();
}

function renderLegalDocumentSheet() {
  const sheet = document.getElementById("printable-legal-sheet");
  if (!sheet) return;

  const vin = document.getElementById("contract-vin-select")?.value || "";
  const templateType = document.getElementById("contract-template-select")?.value || "CONTRATO_ENTREGA";
  const repName =
    (document.getElementById("contract-rep-name")?.value || "C. LEONEL ARREOLA LEÓN").trim();
  const issueDate =
    document.getElementById("contract-issue-date")?.value || new Date().toISOString().substring(0, 10);
  const customFolioInput = document.getElementById("contract-custom-folio");
  const counterpartyOverride = (
    document.getElementById("contract-counterparty-override")?.value || ""
  ).trim();
  const extraObs = (document.getElementById("contract-extra-observations")?.value || "").trim();

  const merged = getMergedVehiclesList();
  const u = merged.find((item) => item.vin === vin);

  if (!u) {
    sheet.innerHTML = `
      <div style="text-align:center; padding: 4rem 1rem; color:#4b5563;">
        <h3>Selecciona una unidad (VIN) en el panel superior</h3>
        <p style="margin-top:0.5rem;">El documento oficial se generará automáticamente con los datos técnicos, financieros y de socios registrados en Firestore.</p>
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

        <div class="legal-doc-banner">
          CONTRATO DE COMPRAVENTA DE VEHÍCULO USADO Y CHECKLIST DE ENTREGA FÍSICA
        </div>

        <div class="legal-section-title">I. IDENTIFICACIÓN DE LAS PARTES Y CONDICIONES COMERCIALES</div>
        <table class="legal-grid-table">
          <tbody>
            <tr>
              <th>EL VENDEDOR (POR AUTOPCIÓN)</th>
              <td>${repName}</td>
              <th>EL COMPRADOR (ADQUIRIENTE)</th>
              <td><strong>${comprador}</strong></td>
            </tr>
            <tr>
              <th>PRECIO VENTA FINAL CONVENIDO</th>
              <td><strong>${formatMXN(u.precioVentaFinal, 2)} MXN</strong></td>
              <th>MODALIDAD DE LIQUIDACIÓN</th>
              <td>${modalidadPago} ${u.montoEnganche ? `(Enganche: ${formatMXN(u.montoEnganche, 2)})` : ""}</td>
            </tr>
          </tbody>
        </table>

        <div class="legal-section-title">II. FICHA TÉCNICA DE IDENTIFICACIÓN DEL ACTIVO VEHICULAR</div>
        <table class="legal-grid-table">
          <tbody>
            <tr>
              <th>MARCA Y MODELO</th>
              <td>${u.marca || ""} ${u.modelo || ""}</td>
              <th>VERSIÓN Y AÑO</th>
              <td>${u.version || ""} (${u.anio || "-"})</td>
              <th>COLOR EXTERIOR</th>
              <td>${u.color || "-"}</td>
            </tr>
            <tr>
              <th>VIN / N° DE SERIE</th>
              <td style="font-family:monospace; font-weight:700;">${u.vin}</td>
              <th>KILOMETRAJE ACTUAL</th>
              <td>${kmText}</td>
              <th>JUEGO DE LLAVES</th>
              <td>${u.llaves || "2 llaves"}</td>
            </tr>
          </tbody>
        </table>

        <div class="legal-section-title">III. CHECKLIST DE INSPECCIÓN FÍSICA, MECÁNICA Y DOCUMENTAL DE ENTREGA</div>
        <table class="legal-grid-table">
          <thead>
            <tr>
              <th>Rubro de Inspección</th>
              <th>Elemento / Componente Verificado</th>
              <th>Estado</th>
              <th>Detalle de Entrega y Conformidad</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Documentación Legal</td>
              <td>Factura de origen y secuencia / refacturación fiscal de la unidad</td>
              <td><strong>CONFORME</strong></td>
              <td>Original cotejado y expediente completo</td>
            </tr>
            <tr>
              <td>Documentación Legal</td>
              <td>Historial de tenencias, refrendos, baja o tarjeta de circulación</td>
              <td><strong>CONFORME</strong></td>
              <td>Sin adeudos ocultos; listo para trámite del comprador</td>
            </tr>
            <tr>
              <td>Equipamiento Interior</td>
              <td>Juego de llaves (${u.llaves || "2 llaves"}), aire acondicionado, pantallas y vidrios</td>
              <td><strong>CONFORME</strong></td>
              <td>Funcionamiento eléctrico y mandos verificados</td>
            </tr>
            <tr>
              <td>Equipamiento y Seguridad</td>
              <td>Herramienta de emergencia (llanta de refacción, gato, llave) y vestiduras</td>
              <td><strong>CONFORME</strong></td>
              <td>Kit en cajuela y estética interior aprobada</td>
            </tr>
            <tr>
              <td>Mecánica y Fluidos</td>
              <td>Niveles de motor (aceite, refrigerante, frenos), batería e iluminación</td>
              <td><strong>CONFORME</strong></td>
              <td>Revisión mecánica y prueba de manejo realizada</td>
            </tr>
            <tr>
              <td>Carrocería y Ruedas</td>
              <td>Estado de neumáticos, carrocería, pintura, cristales, espejos y defensas</td>
              <td><strong>CONFORME</strong></td>
              <td>Revisado visualmente a entera satisfacción</td>
            </tr>
          </tbody>
        </table>

        <div class="legal-section-title">IV. DECLARACIONES Y CLÁUSULAS CONTRACTUALES</div>
        <div class="legal-clauses-box">
          <p><strong>DECLARACIÓN I (PROPIEDAD LEGÍTIMA):</strong> Declara EL VENDEDOR ser legítimo poseedor y contar con plena facultad legal y documentación fiscal en regla para enajenar el vehículo descrito en la Sección II, libre de gravamen o reporte de robo.</p>
          <p><strong>DECLARACIÓN II (ACEPTACIÓN FÍSICA Y MECÁNICA):</strong> Declara EL COMPRADOR haber revisado física, estética, eléctrica y mecánicamente la unidad objeto de este contrato, aceptándola en el estado de uso en que se encuentra a su entera satisfacción.</p>
          <p><strong>CLÁUSULA PRIMERA (TRANSMISIÓN DE DOMINIO Y PRECIO):</strong> EL VENDEDOR transmite la propiedad del vehículo a favor de EL COMPRADOR por el precio convenido de <strong>${formatMXN(u.precioVentaFinal, 2)} MXN</strong> bajo la modalidad <strong>${modalidadPago}</strong>.</p>
          <p><strong>CLÁUSULA SEGUNDA (RESPONSABILIDAD CIVIL Y ADMINISTRATIVA):</strong> A partir de la firma y entrega material de la unidad, EL COMPRADOR asume toda responsabilidad civil, penal, de tránsito o fiscal derivada del uso del vehículo, obligándose a realizar el cambio de propietario ante la autoridad correspondiente.</p>
          ${extraObs ? `<p><strong>OBSERVACIÓN ESPECIAL / PACTOS ADICIONALES:</strong> ${extraObs}</p>` : ""}
        </div>
      </div>

      <div class="legal-signatures-row">
        <div class="legal-sig-box">
          <div>POR AUTOPCIÓN (EL VENDEDOR)</div>
          <div class="legal-sig-line">${repName}</div>
          <div class="legal-sig-role">Representante Legal Autorizado</div>
        </div>
        <div class="legal-sig-box">
          <div>EL COMPRADOR (RECIBE DE CONFORMIDAD)</div>
          <div class="legal-sig-line">${comprador}</div>
          <div class="legal-sig-role">Adquiriente / Propietario Aceptante</div>
        </div>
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

    const partObj = u.participaciones || {};
    const activePartners = Object.values(partObj).filter((p) => Number(p.aportacion || 0) > 0);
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
              return `
                <tr>
                  <td><strong>${p.nombre}</strong></td>
                  <td>${formatMXN(ap, 2)}</td>
                  <td>${(pct * 100).toFixed(2)}%</td>
                  <td>${roi}%</td>
                  <td><strong>${formatMXN(gan, 2)}</strong></td>
                  <td><strong>${formatMXN(dev, 2)}</strong></td>
                </tr>
              `;
            })
            .join("")
        : `<tr><td colspan="6" style="text-align:center;">Sin aportaciones individuales de socios registradas para esta unidad.</td></tr>`;

    const globalRoi = totalCap > 0 ? ((utilidadDistribuible / totalCap) * 100).toFixed(1) : "0.0";
    const sigBoxesHtml =
      activePartners.length > 0
        ? activePartners
            .map(
              (p) => `
              <div class="legal-sig-box">
                <div>CONFORMIDAD DE LIQUIDACIÓN</div>
                <div class="legal-sig-line">${p.nombre.toUpperCase()}</div>
                <div class="legal-sig-role">Socio Accionista • Recibí Capital + Rendimiento</div>
              </div>
            `
            )
            .join("")
        : `
            <div class="legal-sig-box">
              <div>DIRECCIÓN GENERAL</div>
              <div class="legal-sig-line">${repName}</div>
              <div class="legal-sig-role">Administración Autopcion</div>
            </div>
          `;

    sheet.innerHTML = `
      <div>
        <div class="legal-doc-header">
          <div>
            <div class="legal-brand-title"><span>AUT</span>OPCION OAXACA</div>
            <div class="legal-brand-sub">RENDICIÓN DE CUENTAS • FONDO PATRIMONIAL DE INVERSIÓN</div>
          </div>
          <div class="legal-doc-meta">
            <div><strong>FOLIO LIQUIDACIÓN:</strong> ${folioFinal}</div>
            <div><strong>FECHA EMISIÓN:</strong> ${issueDate}</div>
            <div><strong>ESTATUS UNIDAD:</strong> ${u.estatus}</div>
          </div>
        </div>

        <div class="legal-doc-banner">
          ACTA EJECUTIVA DE LIQUIDACIÓN Y FINIQUITO DE INVERSIÓN VEHICULAR
        </div>

        <div class="legal-section-title">1. DATOS DE LA UNIDAD COMERCIALIZADA</div>
        <table class="legal-grid-table">
          <tbody>
            <tr>
              <th>VEHÍCULO</th>
              <td><strong>${fullVehicleName}</strong></td>
              <th>VIN / SERIE</th>
              <td style="font-family:monospace; font-weight:700;">${u.vin}</td>
              <th>FECHA VENTA</th>
              <td>${u.fechaVenta || issueDate}</td>
            </tr>
            <tr>
              <th>DÍAS INVENTARIO</th>
              <td>${u.diasInv} días</td>
              <th>ASESOR COMERCIAL</th>
              <td>${u.vendedor || "Directa"}</td>
              <th>MODALIDAD VENTA</th>
              <td>${u.tipoVenta || "Contado"}</td>
            </tr>
          </tbody>
        </table>

        <div class="legal-section-title">2. DESGLOSE FINANCIERO Y CASCADA DE RETENCIÓN OPERATIVA (WATERFALL)</div>
        <table class="legal-grid-table">
          <tbody>
            <tr>
              <th>Precio Toma (Compra Base)</th>
              <td>${formatMXN(u.precioToma, 2)}</td>
              <th>(+) Precio Venta Final Cerrado</th>
              <td><strong>${formatMXN(u.precioVentaFinal, 2)}</strong></td>
            </tr>
            <tr>
              <th>(+) Gastos Acondicionamiento</th>
              <td>${formatMXN(u.acondicionamiento, 2)}</td>
              <th>(-) Costo Total de la Unidad</th>
              <td>${formatMXN(u.costoTotal, 2)}</td>
            </tr>
            <tr>
              <th>(=) Costo Total Unidad</th>
              <td><strong>${formatMXN(u.costoTotal, 2)}</strong></td>
              <th>(-) Comisión Total Vendedor</th>
              <td>${formatMXN(comisionTotal, 2)}</td>
            </tr>
            <tr>
              <th>Capital Total Aportado Socios</th>
              <td>${formatMXN(totalCap, 2)}</td>
              <th>(=) UTILIDAD NETA DE LA UNIDAD</th>
              <td><strong>${formatMXN(utilidadNeta, 2)}</strong></td>
            </tr>
            <tr>
              <th>Cuota Retención Gastos Fijos (%)</th>
              <td>${wfPct.toFixed(1)}%</td>
              <th>(-) Aporte a Gastos Fijos del Lote</th>
              <td>${formatMXN(aporteFijos, 2)}</td>
            </tr>
            <tr>
              <th>Estado de Dispersión</th>
              <td>${u.liquidacionRetenida ? "RETENIDA POR CRÉDITO CASA" : "LIBERADA PARA PAGO"}</td>
              <th>(=) UTILIDAD NETA DISTRIBUIBLE A SOCIOS</th>
              <td><strong>${formatMXN(utilidadDistribuible, 2)}</strong></td>
            </tr>
          </tbody>
        </table>

        <div class="legal-section-title">3. DISTRIBUCIÓN PROPORCIONAL DE UTILIDADES Y REEMBOLSO DE CAPITAL A ACCIONISTAS</div>
        <table class="legal-grid-table">
          <thead>
            <tr>
              <th>Socio Accionista</th>
              <th>Aportación Capital</th>
              <th>% Participación</th>
              <th>Retorno (ROI)</th>
              <th>Utilidad Ganada</th>
              <th>Monto Total a Liquidar</th>
            </tr>
          </thead>
          <tbody>
            ${partnerRowsHtml}
            <tr>
              <th>TOTALES CONSOLIDADOS</th>
              <th>${formatMXN(totalCap, 2)}</th>
              <th>100.00%</th>
              <th>${globalRoi}%</th>
              <th>${formatMXN(utilidadDistribuible, 2)}</th>
              <th>${formatMXN(round2(totalCap + utilidadDistribuible), 2)}</th>
            </tr>
          </tbody>
        </table>

        <div class="legal-clauses-box">
          <p><strong>DECLARACIÓN DE FINIQUITO PATRIMONIAL:</strong> Los socios inversionistas firmantes manifiestan su entera conformidad con el estado de resultados, el descuento de gastos de reacondicionamiento, la retención operativa del lote (${wfPct}%) y los montos de capital más utilidad detallados en la Sección 3, otorgando el finiquito más amplio que en derecho proceda respecto a la unidad <strong>VIN ${u.vin}</strong>.</p>
          ${extraObs ? `<p><strong>NOTA DE AUDITORÍA / DISPERSIÓN:</strong> ${extraObs}</p>` : ""}
        </div>
      </div>

      <div class="legal-signatures-row">
        ${sigBoxesHtml}
      </div>
    `;
    return;
  }

  if (templateType === "ACUSE_COMISION") {
    const asesor = counterpartyOverride || u.vendedor || "ASESOR COMERCIAL";
    const comTrad = round2(Number(u.comisionTradicional || 0));
    const comBanco = round2(Number(u.comisionBanco || 0));
    const comTotal = round2(comTrad + comBanco);
    const pctSobreVenta =
      u.precioVentaFinal > 0 ? ((comTotal / u.precioVentaFinal) * 100).toFixed(2) : "0.00";

    sheet.innerHTML = `
      <div>
        <div class="legal-doc-header">
          <div>
            <div class="legal-brand-title"><span>AUT</span>OPCION OAXACA</div>
            <div class="legal-brand-sub">DIRECCIÓN COMERCIAL • LIQUIDACIÓN DE COMISIONES DE VENTA</div>
          </div>
          <div class="legal-doc-meta">
            <div><strong>FOLIO COMISIÓN:</strong> ${folioFinal}</div>
            <div><strong>FECHA EMISIÓN:</strong> ${issueDate}</div>
            <div><strong>ESTATUS UNIDAD:</strong> ${u.estatus}</div>
          </div>
        </div>

        <div class="legal-doc-banner">
          ACUSE DE RECIBO Y PAGO DE COMISIÓN POR VENTA DE ACTIVO VEHICULAR
        </div>

        <div class="legal-section-title">1. FICHA TÉCNICA VEHICULAR Y DATOS DEL ASESOR COMERCIAL</div>
        <table class="legal-grid-table">
          <tbody>
            <tr>
              <th>ASESOR / VENDEDOR</th>
              <td><strong>${asesor}</strong></td>
              <th>VEHÍCULO COMERCIALIZADO</th>
              <td><strong>${fullVehicleName}</strong></td>
            </tr>
            <tr>
              <th>VIN / N° DE SERIE</th>
              <td style="font-family:monospace; font-weight:700;">${u.vin}</td>
              <th>COLOR / KILOMETRAJE</th>
              <td>${u.color || "-"} • ${kmText}</td>
            </tr>
            <tr>
              <th>FECHA DE CIERRE DE VENTA</th>
              <td>${u.fechaVenta || issueDate}</td>
              <th>MODALIDAD DE OPERACIÓN</th>
              <td>${u.tipoVenta || "Contado"} (Días en inventario: ${u.diasInv})</td>
            </tr>
            <tr>
              <th>CLIENTE COMPRADOR</th>
              <td>${u.clienteNombre || "Registrado en expediente"}</td>
              <th>PRECIO VENTA FINAL CERRADO</th>
              <td><strong>${formatMXN(u.precioVentaFinal, 2)} MXN</strong></td>
            </tr>
          </tbody>
        </table>

        <div class="legal-section-title">2. LIQUIDACIÓN Y DESGLOSE FINANCIERO DE COMISIÓN</div>
        <table class="legal-grid-table">
          <thead>
            <tr>
              <th>Concepto de Honorario / Comisión</th>
              <th>Detalle de la Operación</th>
              <th>Referencia</th>
              <th>Importe (MXN)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Comisión Tradicional de Venta</strong></td>
              <td>Enajenación de unidad (${u.tipoVenta || "Contado"}) • Precio: ${formatMXN(u.precioVentaFinal, 2)}</td>
              <td>Piso de Ventas</td>
              <td><strong>${formatMXN(comTrad, 2)}</strong></td>
            </tr>
            <tr>
              <td><strong>Comisión por Financiamiento / Bono Banco</strong></td>
              <td>Participación de bono por colocación de crédito automotriz</td>
              <td>Financiera / Banco</td>
              <td><strong>${formatMXN(comBanco, 2)}</strong></td>
            </tr>
            <tr>
              <td><strong>(-) Retenciones o Deducciones Aplicadas</strong></td>
              <td>Anticipos previos o ajustes operativos</td>
              <td>Administración</td>
              <td>$0.00</td>
            </tr>
            <tr>
              <th colspan="2">TOTAL COMISIÓN NETA A LIQUIDAR AL ASESOR</th>
              <th>${pctSobreVenta}% s/ Venta</th>
              <th>${formatMXN(comTotal, 2)} MXN</th>
            </tr>
          </tbody>
        </table>

        <div class="legal-section-title">3. DECLARACIÓN DE FINIQUITO Y CONFORMIDAD DE PAGO</div>
        <div class="legal-clauses-box">
          <p>El suscrito asesor comisionista <strong>${asesor}</strong> manifiesta recibir a su entera conformidad y satisfacción la cantidad total de <strong>${formatMXN(comTotal, 2)} MXN</strong> consignada en el presente instrumento, por concepto de liquidación íntegra de comisiones comerciales y bonos correspondientes a la venta del vehículo con serie <strong>${u.vin}</strong>.</p>
          <p>Asimismo, declara no reservarse acción ni derecho mercantil, civil o laboral alguno respecto a esta operación en contra de <strong>AUTOPCIÓN OAXACA</strong> ni de sus representantes legales. Expedido en Santa Cruz Xoxocotlán, Oaxaca, a ${issueDate}.</p>
          ${extraObs ? `<p><strong>OBSERVACIONES DE PAGO:</strong> ${extraObs}</p>` : ""}
        </div>
      </div>

      <div class="legal-signatures-row">
        <div class="legal-sig-box">
          <div>POR AUTOPCIÓN (ENTREGA)</div>
          <div class="legal-sig-line">${repName}</div>
          <div class="legal-sig-role">Dirección General / Administración</div>
        </div>
        <div class="legal-sig-box">
          <div>RECIBÍ DE CONFORMIDAD</div>
          <div class="legal-sig-line">${asesor}</div>
          <div class="legal-sig-role">Firma y Aceptación de Liquidación de Comisión</div>
        </div>
      </div>
    `;
    return;
  }

  // Plantilla 4: CONTRATO_INVERSION
  const partObj = u.participaciones || {};
  const activePartners = Object.values(partObj).filter((p) => Number(p.aportacion || 0) > 0);
  const totalCap = round2(activePartners.reduce((a, p) => a + Number(p.aportacion || 0), 0));
  const wfPct = Number(state.settings.waterfallRetentionPct ?? 30);

  const invRowsHtml =
    activePartners.length > 0
      ? activePartners
          .map((p) => {
            const ap = round2(p.aportacion);
            const pct = totalCap > 0 ? ((ap / totalCap) * 100).toFixed(2) : "0.00";
            return `
              <tr>
                <td><strong>${p.nombre}</strong></td>
                <td><strong>${formatMXN(ap, 2)} MXN</strong></td>
                <td>${pct}%</td>
                <td style="height:28px;"></td>
              </tr>
            `;
          })
          .join("")
      : `<tr><td colspan="4" style="text-align:center;">Sin aportaciones de socios registradas en esta unidad.</td></tr>`;

  sheet.innerHTML = `
    <div>
      <div class="legal-doc-header">
        <div>
          <div class="legal-brand-title"><span>AUT</span>OPCION OAXACA</div>
          <div class="legal-brand-sub">FONDO DE CAPITAL PRIVADO • INVERSIÓN CONJUNTA EN ACTIVOS VEHICULARES</div>
        </div>
        <div class="legal-doc-meta">
          <div><strong>FOLIO INVERSIÓN:</strong> ${folioFinal}</div>
          <div><strong>FECHA EMISIÓN:</strong> ${issueDate}</div>
          <div><strong>LUGAR:</strong> Santa Cruz Xoxocotlán, Oax.</div>
        </div>
      </div>

      <div class="legal-doc-banner">
        CONTRATO DE INVERSIÓN CONJUNTA PARA ADQUISICIÓN Y COMERCIALIZACIÓN VEHICULAR
      </div>

      <div class="legal-section-title">I. IDENTIFICACIÓN DEL ACTIVO VEHICULAR OBJETO DE LA INVERSIÓN</div>
      <table class="legal-grid-table">
        <tbody>
          <tr>
            <th>MARCA Y MODELO</th>
            <td><strong>${u.marca || ""} ${u.modelo || ""}</strong></td>
            <th>VERSIÓN Y AÑO</th>
            <td>${u.version || ""} (${u.anio || "-"})</td>
            <th>COLOR</th>
            <td>${u.color || "-"}</td>
          </tr>
          <tr>
            <th>VIN / N° DE SERIE</th>
            <td style="font-family:monospace; font-weight:700;">${u.vin}</td>
            <th>KILOMETRAJE</th>
            <td>${kmText}</td>
            <th>FECHA INGRESO</th>
            <td>${u.fechaIngreso || issueDate}</td>
          </tr>
          <tr>
            <th>PRECIO DE TOMA (COMPRA)</th>
            <td>${formatMXN(u.precioToma, 2)}</td>
            <th>ACONDICIONAMIENTO</th>
            <td>${formatMXN(u.acondicionamiento, 2)}</td>
            <th>COSTO TOTAL UNIDAD</th>
            <td><strong>${formatMXN(u.costoTotal, 2)}</strong></td>
          </tr>
        </tbody>
      </table>

      <div class="legal-section-title">II. ESTRUCTURA DE APORTACIÓN DE CAPITAL Y PORCENTAJE DE PARTICIPACIÓN</div>
      <table class="legal-grid-table">
        <thead>
          <tr>
            <th>Inversionista / Socio Aportante</th>
            <th>Monto Aportado (MXN)</th>
            <th>% Participación</th>
            <th>Firma Autógrafa de Aceptación</th>
          </tr>
        </thead>
        <tbody>
          ${invRowsHtml}
          <tr>
            <th>CAPITAL TOTAL DEL POOL EN LA UNIDAD</th>
            <th>${formatMXN(totalCap, 2)} MXN</th>
            <th>100.00%</th>
            <th></th>
          </tr>
        </tbody>
      </table>

      <div class="legal-section-title">III. CLÁUSULAS LEGALES, CASCADA FINANCIERA Y TÉRMINOS DE OPERACIÓN</div>
      <div class="legal-clauses-box">
        <p><strong>1. TITULARIDAD Y RESGUARDO DOCUMENTAL:</strong> El presente instrumento regula una operación estrictamente financiera de asociación en participación por unidad. La documentación original, llaves y custodia física del vehículo permanecen bajo resguardo de <strong>AUTOPCIÓN OAXACA</strong> para su exhibición y venta comercial.</p>
        <p><strong>2. RIESGO MERCANTIL Y SINIESTRALIDAD:</strong> Toda inversión automotriz está sujeta a condiciones de mercado y depreciación. En caso de siniestro o pérdida total, regirá el dictamen e indemnización que cubra la póliza o recuperación aplicable, prorrateándose conforme a los porcentajes de la Sección II.</p>
        <p><strong>3. CASCADA DE LIQUIDACIÓN Y DISTRIBUCIÓN DE UTILIDADES (WATERFALL):</strong> Al concretarse la venta y cobro total de la unidad, del Precio de Venta Final se descontará el Costo Total de Adquisición (Precio de Toma más gastos de placas, refacturación, hojalatería, mecánica y estética) y la Comisión del Vendedor. De existir Utilidad Neta positiva, se retendrá el <strong>${wfPct}%</strong> por concepto de absorción de gastos fijos del lote, y el <strong>${100 - wfPct}%</strong> restante (Utilidad Neta Distribuible) se repartirá proporcionalmente al porcentaje de participación de cada socio junto con el reembolso íntegro de su capital aportado.</p>
        <p><strong>4. PLAZOS, CRÉDITO CASA Y LIQUIDEZ:</strong> La devolución del capital y el pago de rendimientos quedan supeditados a la enajenación y liquidación total del precio por parte del comprador final. No proceden retiros anticipados de capital mientras el activo permanezca en piso, taller o en proceso de cobranza.</p>
        ${extraObs ? `<p><strong>5. ACUERDO PARTICULAR DE LA UNIDAD:</strong> ${extraObs}</p>` : ""}
      </div>
    </div>

    <div class="legal-signatures-row">
      <div class="legal-sig-box">
        <div>POR AUTOPCIÓN (OPERADOR Y RESGUARDO)</div>
        <div class="legal-sig-line">${repName}</div>
        <div class="legal-sig-role">Dirección General / Administración Patrimonial</div>
      </div>
      <div class="legal-sig-box">
        <div>POR EL POOL DE INVERSIONISTAS</div>
        <div class="legal-sig-line">${counterpartyOverride || "REPRESENTANTE DE SOCIOS APORTANTES"}</div>
        <div class="legal-sig-role">Conformidad con Aportaciones y Reglas de Cascada</div>
      </div>
    </div>
  `;
}

// ============================================================================
// 11. FASE 3 Y 4.1: TABLA MAESTRA DE INVENTARIO + ACCESO A LIQUIDACIÓN Y CONTRATOS
// ============================================================================
function renderInventoryMasterTable() {
  const tbody = document.getElementById("tbody-inventory-master");
  if (!tbody) return;

  const searchVal = (document.getElementById("inv-search-input")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("inv-filter-status")?.value || "ALL";
  const auditFilter = document.getElementById("inv-filter-audit")?.value || "ALL";

  const merged = getMergedVehiclesList();

  const activeUnits = merged.filter((u) =>
    ["En piso", "En taller", "Apartada"].includes(u.estatus)
  );
  const soldUnits = merged.filter((u) => u.estatus === "Vendida");

  const totalActiveCost = round2(activeUnits.reduce((acc, u) => acc + u.costoTotal, 0));
  const totalListValue = round2(
    activeUnits.reduce((acc, u) => acc + Number(u.precioVentaFinal || 0), 0)
  );
  const totalSoldProfit = round2(
    soldUnits.reduce((acc, u) => acc + Number(u.utilidadNeta || 0), 0)
  );
  const mismatchCount = merged.filter((u) => u.hasMismatch).length;
  const avgDays =
    activeUnits.length > 0
      ? Math.round(activeUnits.reduce((acc, u) => acc + u.diasInv, 0) / activeUnits.length)
      : 0;

  const elActiveCost = document.getElementById("inv-kpi-active-cost");
  if (elActiveCost) elActiveCost.textContent = formatMXN(totalActiveCost, 2);
  const elActiveUnits = document.getElementById("inv-kpi-active-units");
  if (elActiveUnits) elActiveUnits.textContent = `${activeUnits.length} unidades activas en lote`;
  const elListVal = document.getElementById("inv-kpi-list-value");
  if (elListVal) elListVal.textContent = formatMXN(totalListValue, 2);
  const elProjMargin = document.getElementById("inv-kpi-projected-margin");
  if (elProjMargin) {
    elProjMargin.textContent = `Margen bruto potencial: ${formatMXN(totalListValue - totalActiveCost, 0)}`;
  }
  const elMismatch = document.getElementById("inv-kpi-mismatch-count");
  if (elMismatch) {
    elMismatch.textContent = `${mismatchCount} ${mismatchCount === 1 ? "alerta" : "alertas"}`;
    elMismatch.style.color = mismatchCount > 0 ? "#fca5a5" : "#e5e7eb";
  }
  const elSoldProfit = document.getElementById("inv-kpi-sold-profit");
  if (elSoldProfit) elSoldProfit.textContent = formatMXN(totalSoldProfit, 2);
  const elAvgDays = document.getElementById("inv-kpi-avg-days");
  if (elAvgDays) elAvgDays.textContent = `Rotación promedio: ${avgDays} días`;

  const filtered = merged.filter((u) => {
    if (statusFilter === "ACTIVE_ONLY") {
      if (!["En piso", "En taller", "Apartada"].includes(u.estatus)) return false;
    } else if (statusFilter !== "ALL" && u.estatus !== statusFilter) {
      return false;
    }

    if (auditFilter === "MISMATCH" && !u.hasMismatch) return false;
    if (auditFilter === "AGED_60" && u.diasInv < 60) return false;
    if (auditFilter === "NO_PHOTOS" && u.fotosUrls.length > 0) return false;
    if (auditFilter === "RETENTION" && !u.liquidacionRetenida) return false;

    const text = `${u.vin} ${u.marca} ${u.modelo} ${u.version} ${u.anio} ${u.color} ${u.clienteNombre || ""}`.toLowerCase();
    return !searchVal || text.includes(searchVal);
  });

  filtered.sort((a, b) => String(b.fechaIngreso || "").localeCompare(String(a.fechaIngreso || "")));

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align:center; padding: 2.2rem; color: var(--text-muted);">
          No hay unidades registradas con los filtros seleccionados. Usa <strong>"+ Alta de Nueva Unidad"</strong> o <strong>"Cargar 5 Unidades Base de Autopcion"</strong>.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtered
    .map((u) => {
      const thumb = u.fotosUrls.length > 0 ? u.fotosUrls[0] : null;
      const daysClass = u.diasInv > 90 ? "danger" : u.diasInv > 60 ? "warn" : "normal";

      const partObj = u.participaciones || {};
      const activePartnersSummary = Object.values(partObj)
        .filter((p) => Number(p.aportacion || 0) > 0)
        .map((p) => `${p.nombre}: ${(Number(p.porcentajeParticipacion || 0) * 100).toFixed(0)}%`)
        .join(" | ");

      const isSold = u.estatus === "Vendida";
      const saleSummaryHtml = isSold
        ? `<div style="font-size:0.74rem; color:#a7f3d0;">Venta: <strong>${formatMXN(u.precioVentaFinal, 0)}</strong> (${u.tipoVenta || "Contado"})</div>
           <div style="font-size:0.72rem; color:var(--text-muted);">Utilidad: ${formatMXN(u.utilidadNeta || 0, 2)} | Vend: ${u.vendedor || "-"}</div>
           ${
             u.liquidacionRetenida
               ? `<span class="alert-chip-mismatch">Retenida (Crédito Casa)</span>`
               : `<span class="ok-chip-funded">Liquidación Liberada</span>`
           }`
        : `<div style="font-size:0.75rem; color:var(--text-muted);">Mín: ${formatMXN(u.precioVentaMinimoTopado, 0)}</div>
           <div><strong>Lista: ${formatMXN(u.precioVentaFinal, 0)}</strong></div>`;

      return `
        <tr>
          <td>
            <div class="inv-cell-vehicle">
              ${
                thumb
                  ? `<img src="${thumb}" class="inv-mini-thumb" alt="${u.modelo}" />`
                  : `<div class="inv-mini-thumb">${u.fotosUrls.length}/${MAX_PHOTOS_PER_VEHICLE} fotos</div>`
              }
              <div>
                <span class="vin-mono">${u.vin}</span>
                <div><strong>${u.marca || ""} ${u.modelo || ""} ${u.version || ""} (${u.anio || "-"})</strong></div>
                <small style="color:var(--text-muted);">${u.color || ""} • ${Number(u.kilometraje || 0).toLocaleString("es-MX")} km • ${u.llaves || "2 llaves"}</small>
              </div>
            </div>
          </td>
          <td>
            <div><strong>${u.estatus}</strong></div>
            <span class="badge-days ${daysClass}">${u.diasInv} días inv.</span>
          </td>
          <td>
            <div>Toma: ${formatMXN(u.precioToma, 0)}</div>
            <small style="color:var(--text-muted);">Acond: ${formatMXN(u.acondicionamiento, 2)}</small>
          </td>
          <td><strong>${formatMXN(u.costoTotal, 2)}</strong></td>
          <td>
            <div>Cap. Socios: <strong>${formatMXN(u.totalCapitalSocios, 2)}</strong></div>
            <small style="color:var(--text-muted); display:block;">${activePartnersSummary || "Sin socios asignados"}</small>
            ${
              u.hasMismatch
                ? `<span class="alert-chip-mismatch">Descuadre: ${
                    u.diffCosto > 0
                      ? "Faltan " + formatMXN(u.diffCosto, 2)
                      : "Sobran " + formatMXN(Math.abs(u.diffCosto), 2)
                  }</span>`
                : `<span class="ok-chip-funded">Capital Cuadrado</span>`
            }
          </td>
          <td>${saleSummaryHtml}</td>
          <td>
            <button class="btn-table-sm" data-edit-vin="${u.vin}">Ficha / Fondeo</button>
            <button class="btn-table-sm" data-dossier-vin="${u.vin}">Expediente (${u.fotosUrls.length})</button>
            <button class="btn-table-sm" data-contract-vin="${u.vin}">Contratos / PDF</button>
            <button class="btn-table-sm btn-sale-action" data-sale-vin="${u.vin}">
              ${isSold ? "Ver / Editar Liquidación" : "Cerrar Venta / Liquidar"}
            </button>
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll("[data-edit-vin]").forEach((btn) => {
    btn.addEventListener("click", () => openVehicleModal(btn.getAttribute("data-edit-vin")));
  });

  tbody.querySelectorAll("[data-dossier-vin]").forEach((btn) => {
    btn.addEventListener("click", () => openDossierModal(btn.getAttribute("data-dossier-vin")));
  });

  tbody.querySelectorAll("[data-contract-vin]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetVin = btn.getAttribute("data-contract-vin");
      const unitObj = merged.find((x) => x.vin === targetVin);
      const defaultTpl = unitObj?.estatus === "Vendida" ? "RECIBO_LIQUIDACION" : "CONTRATO_INVERSION";
      openContractEngineForVin(targetVin, defaultTpl);
    });
  });

  tbody.querySelectorAll("[data-sale-vin]").forEach((btn) => {
    btn.addEventListener("click", () => openSaleLiquidationModal(btn.getAttribute("data-sale-vin")));
  });
}

// ============================================================================
// 12. FASE 4.1: MOTOR DE CIERRE COMERCIAL Y CASCADA WATERFALL (30%)
// ============================================================================
function openSaleLiquidationModal(vin) {
  state.activeSaleVin = vin;
  const pub = state.publicVehicles.find((v) => v.vin === vin) || {};
  const priv = state.privateVehiclesMap[vin] || {};
  const alertBox = document.getElementById("sale-form-alert");
  alertBox.classList.add("hidden");

  document.getElementById("sale-vin").value = vin;
  document.getElementById("sale-modal-title").textContent = `Cierre Comercial y Cascada • ${pub.marca || ""} ${pub.modelo || ""} (${vin})`;

  const todayIso = new Date().toISOString().substring(0, 10);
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

  const isManualOverride = Boolean(priv.manualProfitOverride);
  document.getElementById("sale-override-profit").checked = isManualOverride;

  const wfPct = Number(state.settings.waterfallRetentionPct ?? 30);
  document.getElementById("sale-wf-pct-label").textContent = String(wfPct);

  document.getElementById("sale-loan-plazo").value = 3;
  document.getElementById("sale-loan-diapago").value = 15;
  document.getElementById("sale-loan-prox-venc").value = computeNextMonthDueDate(todayIso, 15);
  document.getElementById("sale-loan-notas").value = "";
  document.getElementById("sale-audit-notes").value = priv.notasLiquidacion || "";

  toggleSaleCreditBox();
  recalculateSaleWaterfallPreview();

  document.getElementById("sale-liquidation-modal").classList.remove("hidden");
}

function toggleSaleCreditBox() {
  const tipo = document.getElementById("sale-tipo")?.value || "Contado";
  const box = document.getElementById("sale-credit-config-box");
  if (box) {
    box.classList.toggle("hidden", tipo !== "Crédito Casa");
  }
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

    const fechaVenta = document.getElementById("sale-fecha").value;
    const tipoVenta = document.getElementById("sale-tipo").value;
    const vendedor = document.getElementById("sale-vendedor").value.trim();
    const facturaFiscalFolio = document.getElementById("sale-factura-folio").value.trim();
    const clienteNombre = document.getElementById("sale-cliente-nombre").value.trim().toUpperCase();
    const clienteTelefono = document.getElementById("sale-cliente-tel").value.trim();
    const clienteDireccion = document.getElementById("sale-cliente-dir").value.trim();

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

    await updateDoc(doc(db, "vehicles_public", vin), {
      estatus: "Vendida",
      precioVentaFinal,
      updatedAt: nowIso
    });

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
            vehiculoDescripcion: `${pub.marca || ""} ${pub.modelo || ""} ${pub.version || ""} ${pub.anio || ""}`.trim(),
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
          vehiculoDescripcion: `${pub.marca || ""} ${pub.modelo || ""} ${pub.version || ""} ${pub.anio || ""}`.trim(),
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

    document.getElementById("sale-liquidation-modal").classList.add("hidden");
  } catch (err) {
    alertBox.textContent = "Error al guardar la liquidación: " + err.message;
    alertBox.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
}

// ============================================================================
// 13. FASE 4.2: TABLA Y MOTOR DE CRÉDITO CASA TASA 0% (REGLA 5)
// ============================================================================
function renderInHouseLoansTable() {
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
          No hay contratos de Crédito Casa con ese filtro. Usa el botón <strong>"Cargar 3 Créditos Base de Autopcion"</strong> o <strong>"+ Registrar Crédito Casa Manual"</strong>.
        </td>
      </tr>
    `;
    return;
  }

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
            <button class="btn-table-sm btn-sale-action" data-manage-loan="${l.vin}">
              Abonar / Cobranza
            </button>
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll("[data-manage-loan]").forEach((btn) => {
    btn.addEventListener("click", () => openLoanPaymentModal(btn.getAttribute("data-manage-loan")));
  });
}

function openLoanPaymentModal(vin) {
  state.activeLoanVin = vin;
  document.getElementById("pay-loan-vin").value = vin;
  document.getElementById("pay-fecha").value = new Date().toISOString().substring(0, 10);
  refreshActiveLoanModalView(vin);
  document.getElementById("loan-payment-modal").classList.remove("hidden");
}

function refreshActiveLoanModalView(vin) {
  const loan = state.inHouseLoans.find((x) => x.vin === vin);
  if (!loan) return;

  document.getElementById("loan-modal-title").textContent = `${loan.vehiculoDescripcion} • Cliente: ${loan.cliente?.nombre || ""}`;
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

  if (history.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align:center; color:var(--text-muted); padding:1.25rem;">
          Aún no hay abonos individuales registrados en la bitácora de este crédito.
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
          <button type="button" class="btn-table-sm" data-del-payment-idx="${idx}">Eliminar</button>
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
    const newEntry = {
      paymentId: `pay_${Date.now()}`,
      numeroMensualidad: currentHistory.length + 1,
      montoPagado,
      fechaPago,
      metodoPago,
      nota,
      registradoPorUid: state.currentUser?.uid || "admin"
    };
    currentHistory.push(newEntry);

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

    const nuevoEstatus = evaluateLoanSemaphore(
      nuevoSaldoRestante,
      nuevoPagoMesActual,
      nuevoProximoVencimiento
    );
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

  const nuevoEstatus = evaluateLoanSemaphore(
    nuevoSaldoRestante,
    loan.pagoMesActual,
    loan.proximoVencimiento
  );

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
      vin: "3N1AB7AA3DL626653",
      vehiculoDescripcion: "NISSAN SENTRA SR CVT 2013",
      cliente: {
        nombre: "FLOR VANESSA REGINO ARELLANO",
        telefonoMovil: "951-201-24-38",
        direccionResidencia: "C. Educacion Mz 5 Lt 7 San Martin Mexicapan"
      },
      precioVentaFinal: 145000,
      montoEnganche: 100000,
      montoFinanciado: 45000,
      plazoMeses: 1,
      diaPago: 30,
      mensualidadFija: 45000,
      mesesPagados: 0,
      pagoMesActual: false,
      totalAmortizado: 0,
      saldoRestante: 45000,
      proximoVencimiento: "2026-11-28",
      liquidacionRetenida: true,
      activeInvestorIds: ["leonel"],
      notasSeguimiento: "Crédito a 1 mes sin intereses"
    },
    {
      vin: "VB10M1100M6E12978",
      vehiculoDescripcion: "BMW MOT R 1250 GS ADVENTURE 2021",
      cliente: {
        nombre: "LUIS ENRIQUE LUCAS GARZON",
        telefonoMovil: "951-179-10-60",
        direccionResidencia: "Av. Simbolos Patrios 343"
      },
      precioVentaFinal: 300000,
      montoEnganche: 100000,
      montoFinanciado: 200000,
      plazoMeses: 3,
      diaPago: 15,
      mensualidadFija: 66666.67,
      mesesPagados: 0,
      pagoMesActual: false,
      totalAmortizado: 0,
      saldoRestante: 200000,
      proximoVencimiento: "2026-11-15",
      liquidacionRetenida: true,
      activeInvestorIds: ["leonel"],
      notasSeguimiento: "Plazo 3 meses tasa 0%"
    },
    {
      vin: "KMHCM4NA5BU535956",
      vehiculoDescripcion: "DODGE ATTITUDE GL 2011",
      cliente: {
        nombre: "JULIO CESAR MATIAS ALCOCER",
        telefonoMovil: "951-569-53-15",
        direccionResidencia: "Av. Simbolos Patrios 343"
      },
      precioVentaFinal: 65000,
      montoEnganche: 40000,
      montoFinanciado: 25000,
      plazoMeses: 2,
      diaPago: 19,
      mensualidadFija: 12500,
      mesesPagados: 1,
      pagoMesActual: false,
      totalAmortizado: 12500,
      saldoRestante: 12500,
      proximoVencimiento: "2026-11-19",
      liquidacionRetenida: true,
      activeInvestorIds: ["pilo", "enrique"],
      notasSeguimiento: "1er mes pagado ($12,500), resta 2da mensualidad",
      historialPagos: [
        {
          paymentId: "pay_seed_1",
          numeroMensualidad: 1,
          montoPagado: 12500,
          fechaPago: "2026-10-19",
          metodoPago: "Efectivo",
          nota: "Mensualidad 1 de 2 cubierta"
        }
      ]
    }
  ];

  const nowIso = new Date().toISOString();
  for (const l of realLoans) {
    const estatusCobranza = evaluateLoanSemaphore(l.saldoRestante, l.pagoMesActual, l.proximoVencimiento);
    await setDoc(
      doc(db, "in_house_loans", l.vin),
      {
        ...l,
        estatusCobranza,
        historialPagos: l.historialPagos || [],
        updatedAt: nowIso
      },
      { merge: true }
    );
  }
}

// ============================================================================
// 14. MODAL DE ALTA / EDICIÓN DE UNIDAD Y MATRIZ DE CAPITAL DE SOCIOS (FASE 3)
// ============================================================================
function buildInvestorInputsInModal(existingParticipaciones = {}) {
  const container = document.getElementById("investors-contribution-grid");
  if (!container) return;

  const activeInvestors = (state.settings.investorsCatalog || []).filter((i) => i.active);
  container.innerHTML = activeInvestors
    .map((inv) => {
      const currentVal = existingParticipaciones[inv.id]?.aportacion ?? 0;
      return `
        <div class="form-field">
          <label for="inv-cap-${inv.id}">Aportación ${inv.nombre} (MXN)</label>
          <input type="number" step="0.01" min="0" id="inv-cap-${inv.id}" data-investor-id="${inv.id}" data-investor-name="${inv.nombre}" class="investor-cap-input" value="${currentVal}" />
          <small id="inv-pct-${inv.id}" class="field-hint">Participación: 0.00%</small>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll(".investor-cap-input").forEach((inp) => {
    inp.addEventListener("input", recalculateVehicleFormMath);
  });
}

function recalculateVehicleFormMath() {
  const toma = round2(document.getElementById("veh-precio-toma")?.value);
  const placas = round2(document.getElementById("veh-gasto-placas")?.value);
  const refac = round2(document.getElementById("veh-gasto-refacturacion")?.value);
  const hojal = round2(document.getElementById("veh-gasto-hojalateria")?.value);
  const meca = round2(document.getElementById("veh-gasto-mecanico")?.value);
  const estet = round2(document.getElementById("veh-gasto-estetica")?.value);

  const costoTotal = round2(toma + placas + refac + hojal + meca + estet);
  const costoInput = document.getElementById("veh-costo-total");
  if (costoInput) costoInput.value = costoTotal;

  const isOverrideMin = document.getElementById("veh-override-minimo")?.checked;
  const minInput = document.getElementById("veh-precio-minimo");
  if (minInput && !isOverrideMin) {
    const markupPct = Number(state.settings.defaultMinPriceMarkupPct ?? 10) / 100;
    minInput.value = round2(costoTotal * (1 + markupPct));
  }

  const capInputs = Array.from(document.querySelectorAll(".investor-cap-input"));
  const totalCapital = round2(capInputs.reduce((acc, el) => acc + round2(el.value), 0));

  capInputs.forEach((el) => {
    const invId = el.getAttribute("data-investor-id");
    const val = round2(el.value);
    const pct = totalCapital > 0 ? ((val / totalCapital) * 100).toFixed(2) : "0.00";
    const badge = document.getElementById(`inv-pct-${invId}`);
    if (badge) badge.textContent = `Participación: ${pct}%`;
  });

  const tipoAdq = document.getElementById("veh-tipo-adquisicion")?.value || "Propia";
  const banner = document.getElementById("capital-mismatch-banner");
  if (!banner) return;

  if (tipoAdq === "Consignación") {
    banner.className = "mismatch-banner ok";
    banner.textContent = "Unidad en Consignación: No requiere capital propio de socios.";
    banner.classList.remove("hidden");
    return;
  }

  const diff = round2(costoTotal - totalCapital);
  banner.classList.remove("hidden");
  if (Math.abs(diff) < 0.01) {
    banner.className = "mismatch-banner ok";
    banner.textContent = `Capital Cuadrado: La suma de socios (${formatMXN(totalCapital, 2)}) coincide exactamente con el Costo Total.`;
  } else if (diff > 0) {
    banner.className = "mismatch-banner error";
    banner.textContent = `ALERTA DE CAPTURA: El Costo Total es ${formatMXN(costoTotal, 2)} pero los socios suman ${formatMXN(totalCapital, 2)}. Faltan ${formatMXN(diff, 2)} por asignar.`;
  } else {
    banner.className = "mismatch-banner error";
    banner.textContent = `ALERTA DE CAPTURA: Los socios aportaron ${formatMXN(totalCapital, 2)}, lo cual excede el Costo Total (${formatMXN(costoTotal, 2)}) por ${formatMXN(Math.abs(diff), 2)}.`;
  }
}

function openVehicleModal(vinToEdit = null) {
  const modal = document.getElementById("vehicle-form-modal");
  const form = document.getElementById("form-vehicle-master");
  const alertBox = document.getElementById("vehicle-form-alert");
  alertBox.classList.add("hidden");
  form.reset();

  const vinInput = document.getElementById("veh-vin");
  const todayIso = new Date().toISOString().substring(0, 10);

  if (vinToEdit) {
    const pub = state.publicVehicles.find((v) => v.vin === vinToEdit) || {};
    const priv = state.privateVehiclesMap[vinToEdit] || {};

    document.getElementById("vehicle-modal-title").textContent = `Editar Unidad • VIN ${vinToEdit}`;
    vinInput.value = vinToEdit;
    vinInput.readOnly = true;
    updateVinBadge(vinToEdit);

    document.getElementById("veh-tipo-adquisicion").value = priv.tipoAdquisicion || "Propia";
    document.getElementById("veh-estatus").value = pub.estatus || priv.estatus || "En piso";
    document.getElementById("veh-fecha-ingreso").value = pub.fechaIngreso || todayIso;
    document.getElementById("veh-marca").value = pub.marca || "";
    document.getElementById("veh-modelo").value = pub.modelo || "";
    document.getElementById("veh-version").value = pub.version || "";
    document.getElementById("veh-anio").value = pub.anio || 2021;
    document.getElementById("veh-km").value = pub.kilometraje || 0;
    document.getElementById("veh-color").value = pub.color || "";
    document.getElementById("veh-llaves").value = pub.llaves || "2 llaves";
    document.getElementById("veh-tradein-vin").value = priv.vinTomadoACuenta || "";

    document.getElementById("veh-precio-toma").value = priv.precioToma || 0;
    document.getElementById("veh-gasto-placas").value = priv.gastoPlacas || 0;
    document.getElementById("veh-gasto-refacturacion").value = priv.gastoRefacturacion || 0;
    document.getElementById("veh-gasto-hojalateria").value = priv.gastoHojalateria || 0;
    document.getElementById("veh-gasto-mecanico").value = priv.gastoMecanico || 0;
    document.getElementById("veh-gasto-estetica").value = priv.esteticaAutomotriz || 0;

    document.getElementById("veh-override-minimo").checked = Boolean(priv.manualMinPriceOverride);
    document.getElementById("veh-precio-minimo").value =
      pub.precioVentaMinimoTopado || priv.precioVentaMinimoTopado || 0;
    document.getElementById("veh-precio-lista").value =
      pub.precioVentaFinal || priv.precioVentaFinal || 0;

    document.getElementById("chk-factura-orig").checked = Boolean(priv.checklistLegal?.facturaOriginal);
    document.getElementById("chk-repuve").checked = Boolean(priv.checklistLegal?.repuveLimpio);
    document.getElementById("chk-tenencias").checked = Boolean(priv.checklistLegal?.tenenciasAlDia);
    document.getElementById("chk-inspeccion").checked = Boolean(priv.checklistLegal?.inspeccionMecanica);

    document.getElementById("veh-apartado-cliente").value = priv.apartado?.cliente || "";
    document.getElementById("veh-apartado-monto").value = priv.apartado?.monto || 0;
    document.getElementById("veh-apartado-vence").value = priv.apartado?.vencimiento || "";
    document.getElementById("veh-notas").value = priv.notasGenerales || "";

    buildInvestorInputsInModal(priv.participaciones || {});
  } else {
    document.getElementById("vehicle-modal-title").textContent = "Alta de Nueva Unidad en Inventario";
    vinInput.readOnly = false;
    updateVinBadge("");
    document.getElementById("veh-fecha-ingreso").value = todayIso;
    buildInvestorInputsInModal({});
  }

  recalculateVehicleFormMath();
  modal.classList.remove("hidden");
}

function updateVinBadge(rawVin) {
  const vin = cleanVin(rawVin);
  const badge = document.getElementById("vin-validation-badge");
  if (!badge) return;
  if (isValidVin(vin)) {
    badge.textContent = `VIN Válido (${vin.length}/17 caracteres)`;
    badge.className = "field-hint valid";
  } else {
    badge.textContent = `${vin.length} / 17 caracteres (Sin letras I, O, Q)`;
    badge.className = "field-hint invalid";
  }
}

async function saveVehicleMasterForm(e) {
  e.preventDefault();
  const alertBox = document.getElementById("vehicle-form-alert");
  alertBox.classList.add("hidden");

  const vin = cleanVin(document.getElementById("veh-vin").value);
  if (!isValidVin(vin)) {
    alertBox.textContent = "El VIN debe tener exactamente 17 caracteres alfanuméricos válidos (norma ISO 3779).";
    alertBox.classList.remove("hidden");
    return;
  }

  const btn = document.getElementById("btn-save-vehicle-master");
  btn.disabled = true;

  try {
    const nowIso = new Date().toISOString();
    const existingPub = state.publicVehicles.find((v) => v.vin === vin) || {};
    const existingPriv = state.privateVehiclesMap[vin] || {};

    const marca = document.getElementById("veh-marca").value.trim().toUpperCase();
    const modelo = document.getElementById("veh-modelo").value.trim().toUpperCase();
    const version = document.getElementById("veh-version").value.trim().toUpperCase();
    const anio = parseInt(document.getElementById("veh-anio").value, 10) || 2021;
    const kilometraje = parseInt(document.getElementById("veh-km").value, 10) || 0;
    const color = document.getElementById("veh-color").value.trim().toUpperCase();
    const llaves = document.getElementById("veh-llaves").value;
    const estatus = document.getElementById("veh-estatus").value;
    const fechaIngreso = document.getElementById("veh-fecha-ingreso").value;
    const tipoAdquisicion = document.getElementById("veh-tipo-adquisicion").value;
    const vinTomadoACuenta = cleanVin(document.getElementById("veh-tradein-vin").value) || null;

    const precioToma = round2(document.getElementById("veh-precio-toma").value);
    const gastoPlacas = round2(document.getElementById("veh-gasto-placas").value);
    const gastoRefacturacion = round2(document.getElementById("veh-gasto-refacturacion").value);
    const gastoHojalateria = round2(document.getElementById("veh-gasto-hojalateria").value);
    const gastoMecanico = round2(document.getElementById("veh-gasto-mecanico").value);
    const esteticaAutomotriz = round2(document.getElementById("veh-gasto-estetica").value);

    const costoTotal = round2(
      precioToma + gastoPlacas + gastoRefacturacion + gastoHojalateria + gastoMecanico + esteticaAutomotriz
    );
    const precioVentaMinimoTopado = round2(document.getElementById("veh-precio-minimo").value);
    const precioVentaFinal = round2(document.getElementById("veh-precio-lista").value);
    const manualMinPriceOverride = Boolean(document.getElementById("veh-override-minimo").checked);

    const capInputs = Array.from(document.querySelectorAll(".investor-cap-input"));
    const totalCapitalSocios = round2(capInputs.reduce((acc, el) => acc + round2(el.value), 0));
    const participaciones = {};
    const activeInvestorIds = [];

    for (const el of capInputs) {
      const invId = el.getAttribute("data-investor-id");
      const invName = el.getAttribute("data-investor-name");
      const ap = round2(el.value);
      const pct = totalCapitalSocios > 0 ? Number((ap / totalCapitalSocios).toFixed(6)) : 0;

      if (ap > 0) activeInvestorIds.push(invId);

      participaciones[invId] = {
        investorId: invId,
        nombre: invName,
        aportacion: ap,
        porcentajeParticipacion: pct,
        gananciaAsignada: existingPriv.participaciones?.[invId]?.gananciaAsignada || 0,
        devolucionTotal: existingPriv.participaciones?.[invId]?.devolucionTotal || ap
      };

      const invDocRef = doc(db, "investments", `${vin}_${invId}`);
      if (ap > 0) {
        await setDoc(
          invDocRef,
          {
            id: `${vin}_${invId}`,
            vin,
            vehiculoDescripcion: `${marca} ${modelo} ${version} ${anio}`,
            estatusUnidad: estatus,
            investorId: invId,
            investorNombre: invName,
            aportacion: ap,
            porcentajeParticipacion: pct,
            gananciaSocio: existingPriv.participaciones?.[invId]?.gananciaAsignada || 0,
            devolucionTotal: existingPriv.participaciones?.[invId]?.devolucionTotal || ap,
            liquidado: estatus === "Vendida" && !existingPriv.liquidacionRetenida,
            updatedAt: nowIso
          },
          { merge: true }
        );
      }
    }

    await setDoc(
      doc(db, "vehicles_public", vin),
      {
        vin,
        marca,
        modelo,
        version,
        anio,
        kilometraje,
        color,
        llaves,
        estatus,
        fechaIngreso,
        precioVentaMinimoTopado,
        precioVentaFinal,
        fotosUrls: existingPub.fotosUrls || [],
        updatedAt: nowIso
      },
      { merge: true }
    );

    await setDoc(
      doc(db, "vehicles_private", vin),
      {
        vin,
        estatus,
        tipoAdquisicion,
        vinTomadoACuenta,
        precioToma,
        gastoPlacas,
        gastoRefacturacion,
        gastoHojalateria,
        gastoMecanico,
        esteticaAutomotriz,
        costoTotal,
        precioVentaMinimoTopado,
        manualMinPriceOverride,
        precioVentaFinal,
        totalCapitalSocios,
        diferenciaAcondicionamientoLote: round2(costoTotal - totalCapitalSocios),
        activeInvestorIds,
        participaciones,
        checklistLegal: {
          facturaOriginal: document.getElementById("chk-factura-orig").checked,
          repuveLimpio: document.getElementById("chk-repuve").checked,
          tenenciasAlDia: document.getElementById("chk-tenencias").checked,
          inspeccionMecanica: document.getElementById("chk-inspeccion").checked
        },
        apartado: {
          cliente: document.getElementById("veh-apartado-cliente").value.trim(),
          monto: round2(document.getElementById("veh-apartado-monto").value),
          vencimiento: document.getElementById("veh-apartado-vence").value || null
        },
        notasGenerales: document.getElementById("veh-notas").value.trim(),
        expedienteStorage: existingPriv.expedienteStorage || {},
        updatedAt: nowIso
      },
      { merge: true }
    );

    document.getElementById("vehicle-form-modal").classList.add("hidden");
  } catch (err) {
    alertBox.textContent = "Error al guardar unidad: " + err.message;
    alertBox.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
}

// ============================================================================
// 15. FASE 3 (PASO 3.2): EXPEDIENTE DIGITAL (GASTOS, 1-7 FOTOS WEBP Y MULTI-ARCHIVOS)
// ============================================================================
function openDossierModal(vin) {
  state.activeDossierVin = vin;
  const pub = state.publicVehicles.find((v) => v.vin === vin) || {};
  document.getElementById("dossier-vin-kicker").textContent = `EXPEDIENTE DIGITAL • VIN ${vin}`;
  document.getElementById("dossier-vehicle-title").textContent = `${pub.marca || ""} ${pub.modelo || ""} ${pub.version || ""} (${pub.anio || ""})`;

  if (state.unsubDossierExpenses) state.unsubDossierExpenses();
  const q = query(collection(db, "vehicle_expenses"), where("vin", "==", vin));
  state.unsubDossierExpenses = onSnapshot(q, (snap) => {
    const list = [];
    snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
    list.sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || "")));
    state.activeDossierExpenses = list;
    renderDossierExpenses();
  });

  renderDossierPhotos();
  renderDossierDocs();
  document.getElementById("dossier-modal").classList.remove("hidden");
}

function renderDossierExpenses() {
  const tbody = document.getElementById("tbody-vehicle-expenses");
  if (!tbody) return;

  if (state.activeDossierExpenses.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" style="text-align:center; color:var(--text-muted); padding:1.5rem;">
          No hay comprobantes individuales registrados en la bitácora de esta unidad.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = state.activeDossierExpenses
    .map(
      (exp) => `
      <tr>
        <td>${exp.fecha || "-"}</td>
        <td><span class="pill-role">${exp.categoria}</span></td>
        <td>${exp.descripcion}</td>
        <td><strong>${formatMXN(exp.monto, 2)}</strong></td>
        <td>
          <button class="btn-table-sm" data-del-exp="${exp.id}">Eliminar</button>
        </td>
      </tr>
    `
    )
    .join("");

  tbody.querySelectorAll("[data-del-exp]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-del-exp");
      await deleteDoc(doc(db, "vehicle_expenses", id));
      await syncExpensesTotalsToVehicle(state.activeDossierVin);
    });
  });
}

async function syncExpensesTotalsToVehicle(vin) {
  const snap = await getDocs(query(collection(db, "vehicle_expenses"), where("vin", "==", vin)));
  const sums = { PLACAS: 0, REFACTURACION: 0, HOJALATERIA: 0, MECANICO: 0, ESTETICA: 0 };
  snap.forEach((d) => {
    const data = d.data();
    if (sums[data.categoria] !== undefined) {
      sums[data.categoria] = round2(sums[data.categoria] + Number(data.monto || 0));
    }
  });

  const priv = state.privateVehiclesMap[vin] || {};
  const precioToma = Number(priv.precioToma || 0);
  const costoTotal = round2(
    precioToma + sums.PLACAS + sums.REFACTURACION + sums.HOJALATERIA + sums.MECANICO + sums.ESTETICA
  );

  const markupPct = Number(state.settings.defaultMinPriceMarkupPct ?? 10) / 100;
  const nuevoMinimo = priv.manualMinPriceOverride
    ? priv.precioVentaMinimoTopado
    : round2(costoTotal * (1 + markupPct));

  await updateDoc(doc(db, "vehicles_private", vin), {
    gastoPlacas: sums.PLACAS,
    gastoRefacturacion: sums.REFACTURACION,
    gastoHojalateria: sums.HOJALATERIA,
    gastoMecanico: sums.MECANICO,
    esteticaAutomotriz: sums.ESTETICA,
    costoTotal,
    precioVentaMinimoTopado: nuevoMinimo,
    diferenciaAcondicionamientoLote: round2(costoTotal - Number(priv.totalCapitalSocios || 0)),
    updatedAt: new Date().toISOString()
  });

  await updateDoc(doc(db, "vehicles_public", vin), {
    precioVentaMinimoTopado: nuevoMinimo,
    updatedAt: new Date().toISOString()
  });
}

function compressImageToWebP(file, maxWidth = 1600, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error("No se pudo comprimir la imagen."));
          },
          "image/webp",
          quality
        );
      };
      img.onerror = reject;
      img.src = ev.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function renderDossierPhotos() {
  const grid = document.getElementById("dossier-photos-grid");
  const statusEl = document.getElementById("photo-upload-status");
  if (!grid || !state.activeDossierVin) return;

  const pub = state.publicVehicles.find((v) => v.vin === state.activeDossierVin) || {};
  const urls = Array.isArray(pub.fotosUrls) ? pub.fotosUrls : [];

  if (statusEl) {
    statusEl.textContent = `Fotografías cargadas actualmente: ${urls.length} de ${MAX_PHOTOS_PER_VEHICLE} permitidas.`;
  }

  if (urls.length === 0) {
    grid.innerHTML = `
      <div class="empty-catalog-box" style="grid-column: 1 / -1; padding: 2rem;">
        <h4>Sin fotografías cargadas para este VIN</h4>
        <p>Puedes cargar entre 1 y 7 fotografías por unidad para activar el carrusel deslizable en el Catálogo Público.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = urls
    .map(
      (url, idx) => `
      <div class="photo-item-card">
        <img src="${url}" alt="Fotografía ${idx + 1}" />
        <div class="photo-item-actions">
          <span class="field-hint">${idx === 0 ? "Portada (Foto 1)" : `Foto ${idx + 1} de ${urls.length}`}</span>
          <div>
            ${
              idx > 0
                ? `<button type="button" class="btn-table-sm" data-make-cover-idx="${idx}" title="Fijar como portada">Portada</button>`
                : ""
            }
            <button type="button" class="btn-table-sm" data-remove-photo-idx="${idx}">Quitar</button>
          </div>
        </div>
      </div>
    `
    )
    .join("");

  grid.querySelectorAll("[data-make-cover-idx]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = parseInt(btn.getAttribute("data-make-cover-idx"), 10);
      const selected = urls[idx];
      const reordered = [selected, ...urls.filter((_, i) => i !== idx)];
      await updateDoc(doc(db, "vehicles_public", state.activeDossierVin), {
        fotosUrls: reordered,
        updatedAt: new Date().toISOString()
      });
      renderDossierPhotos();
    });
  });

  grid.querySelectorAll("[data-remove-photo-idx]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = parseInt(btn.getAttribute("data-remove-photo-idx"), 10);
      const updatedUrls = urls.filter((_, i) => i !== idx);
      await updateDoc(doc(db, "vehicles_public", state.activeDossierVin), {
        fotosUrls: updatedUrls,
        updatedAt: new Date().toISOString()
      });
      renderDossierPhotos();
    });
  });
}

function renderDossierDocs() {
  const container = document.getElementById("dossier-docs-list");
  if (!container || !state.activeDossierVin) return;

  const priv = state.privateVehiclesMap[state.activeDossierVin] || {};
  const docsMap = priv.expedienteStorage || {};

  const slots = [
    { key: "tomaUnidadUrl", label: "1. Expediente Toma de Unidad (Compra / INE / Contrato)" },
    { key: "facturaFiscalUrl", label: "2. Factura Fiscal / Secuencia de Facturas / Endosos" },
    { key: "contratoVentaUrl", label: "3. Contrato de Venta Firmado / Pagarés / Entrega" },
    { key: "repuveDocUrl", label: "4. Constancia REPUVE / Tenencias / Baja de Placas" }
  ];

  container.innerHTML = slots
    .map((s) => {
      const filesList = normalizeDocSlotArray(docsMap[s.key]);
      return `
        <div class="doc-slot-card">
          <div class="doc-slot-header">
            <strong>${s.label}</strong>
            <span class="doc-slot-count">${filesList.length} / ${MAX_DOCS_PER_MODULE} archivos</span>
          </div>
          ${
            filesList.length === 0
              ? `<span class="field-hint">Sin documentos cargados en este módulo. Puedes subir hasta ${MAX_DOCS_PER_MODULE} archivos.</span>`
              : `<div class="doc-files-list">
                   ${filesList
                     .map(
                       (fileObj, idx) => `
                       <div class="doc-file-row">
                         <span class="doc-file-name" title="${fileObj.name || `Documento #${idx + 1}`}">
                           ${idx + 1}. ${fileObj.name || `Archivo_${idx + 1}`}
                         </span>
                         <div class="doc-file-actions">
                           <a href="${fileObj.url}" target="_blank" rel="noopener noreferrer" class="doc-file-link">
                             Abrir
                           </a>
                           <button type="button" class="btn-table-sm" data-del-doc-slot="${s.key}" data-del-doc-idx="${idx}">
                             Quitar
                           </button>
                         </div>
                       </div>
                     `
                     )
                     .join("")}
                 </div>`
          }
        </div>
      `;
    })
    .join("");

  container.querySelectorAll("[data-del-doc-slot]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const slotKey = btn.getAttribute("data-del-doc-slot");
      const idx = parseInt(btn.getAttribute("data-del-doc-idx"), 10);
      const currentPriv = state.privateVehiclesMap[state.activeDossierVin] || {};
      const currentMap = { ...(currentPriv.expedienteStorage || {}) };
      const list = normalizeDocSlotArray(currentMap[slotKey]);
      currentMap[slotKey] = list.filter((_, i) => i !== idx);

      await updateDoc(doc(db, "vehicles_private", state.activeDossierVin), {
        expedienteStorage: currentMap,
        updatedAt: new Date().toISOString()
      });
      renderDossierDocs();
    });
  });
}

// ============================================================================
// 16. SEMBRADOR DE 5 UNIDADES REALES DE AUTOPCION
// ============================================================================
async function seedFiveRealAutopcionVehicles() {
  const realUnits = [
    {
      vin: "3N1CK3CD9GL216677",
      marca: "NISSAN",
      modelo: "MARCH",
      version: "SENSE TM",
      anio: 2016,
      kilometraje: 138749,
      color: "ROJO",
      llaves: "1 llave",
      estatus: "Vendida",
      fechaIngreso: "2026-09-01",
      fechaVenta: "2026-10-13",
      tipoVenta: "Contado",
      vendedor: "Armando",
      clienteNombre: "PASCIANO ORTIZ GASPAR",
      precioToma: 95000,
      gastoPlacas: 0,
      gastoRefacturacion: 0,
      gastoHojalateria: 0,
      gastoMecanico: 200,
      esteticaAutomotriz: 600,
      precioVentaMinimoTopado: 105380,
      precioVentaFinal: 125000,
      comisionTradicional: 3000,
      comisionBanco: 0,
      socios: { leonel: 35000, grace: 0, pilo: 0, enrique: 60000 }
    },
    {
      vin: "JM1DKDD78K1404803",
      marca: "MAZDA",
      modelo: "CX3",
      version: "GRAND TOURING",
      anio: 2019,
      kilometraje: 58868,
      color: "SOUL RED",
      llaves: "2 llaves",
      estatus: "Vendida",
      fechaIngreso: "2026-08-22",
      fechaVenta: "2026-10-11",
      tipoVenta: "Contado",
      vendedor: "Grace",
      clienteNombre: "JACOBO RODRIGUEZ CORTEZ",
      precioToma: 205000,
      gastoPlacas: 0,
      gastoRefacturacion: 0,
      gastoHojalateria: 0,
      gastoMecanico: 0,
      esteticaAutomotriz: 350,
      precioVentaMinimoTopado: 225885,
      precioVentaFinal: 275000,
      comisionTradicional: 5000,
      comisionBanco: 0,
      socios: { leonel: 200000, grace: 0, pilo: 0, enrique: 0 }
    },
    {
      vin: "JM1DKDC7XM1517107",
      marca: "MAZDA",
      modelo: "CX3",
      version: "ISP 2AM",
      anio: 2021,
      kilometraje: 78000,
      color: "ROJO BRILLANTE",
      llaves: "2 llaves",
      estatus: "En piso",
      fechaIngreso: "2026-08-21",
      fechaVenta: null,
      precioToma: 225000,
      gastoPlacas: 0,
      gastoRefacturacion: 0,
      gastoHojalateria: 400,
      gastoMecanico: 0,
      esteticaAutomotriz: 0,
      precioVentaMinimoTopado: 247940,
      precioVentaFinal: 285000,
      comisionTradicional: 0,
      comisionBanco: 0,
      socios: { leonel: 0, grace: 225000, pilo: 0, enrique: 0 }
    },
    {
      vin: "WAUAYAGA8KA080630",
      marca: "AUDI",
      modelo: "Q2",
      version: "STR SEL",
      anio: 2019,
      kilometraje: 54000,
      color: "AZUL",
      llaves: "2 llaves",
      estatus: "En piso",
      fechaIngreso: "2026-08-18",
      fechaVenta: null,
      precioToma: 245000,
      gastoPlacas: 0,
      gastoRefacturacion: 0,
      gastoHojalateria: 0,
      gastoMecanico: 0,
      esteticaAutomotriz: 6480,
      precioVentaMinimoTopado: 276628,
      precioVentaFinal: 295000,
      comisionTradicional: 0,
      comisionBanco: 0,
      socios: { leonel: 0, grace: 245000, pilo: 0, enrique: 0 }
    },
    {
      vin: "93Y9S2NF1RJ743977",
      marca: "RENAULT",
      modelo: "OROCH",
      version: "OUTSIDER TM",
      anio: 2024,
      kilometraje: 60990,
      color: "GRIS PARDO",
      llaves: "2 llaves",
      estatus: "En piso",
      fechaIngreso: "2026-08-11",
      fechaVenta: null,
      precioToma: 265000,
      gastoPlacas: 936,
      gastoRefacturacion: 0,
      gastoHojalateria: 0,
      gastoMecanico: 1800,
      esteticaAutomotriz: 600,
      precioVentaMinimoTopado: 295170,
      precioVentaFinal: 370000,
      comisionTradicional: 0,
      comisionBanco: 0,
      socios: { leonel: 265000, grace: 0, pilo: 0, enrique: 0 }
    }
  ];

  const nowIso = new Date().toISOString();
  for (const u of realUnits) {
    const existingPub = state.publicVehicles.find((item) => item.vin === u.vin) || {};
    const costoTotal = round2(
      u.precioToma + u.gastoPlacas + u.gastoRefacturacion + u.gastoHojalateria + u.gastoMecanico + u.esteticaAutomotriz
    );
    const totalCapitalSocios = round2(
      u.socios.leonel + u.socios.grace + u.socios.pilo + u.socios.enrique
    );

    const isSold = u.estatus === "Vendida";
    const comisionTotalVendedor = round2((u.comisionTradicional || 0) + (u.comisionBanco || 0));
    const utilidadNeta = isSold ? round2(u.precioVentaFinal - costoTotal - comisionTotalVendedor) : 0;
    const aporteGastosFijos = isSold && utilidadNeta > 0 ? round2(utilidadNeta * 0.3) : 0;
    const utilidadNetaDistribuible = isSold ? round2(utilidadNeta - aporteGastosFijos) : 0;

    const participaciones = {};
    const activeInvestorIds = [];
    ["leonel", "grace", "pilo", "enrique"].forEach((id) => {
      const ap = u.socios[id] || 0;
      const pct = totalCapitalSocios > 0 ? Number((ap / totalCapitalSocios).toFixed(6)) : 0;
      const gan = isSold && ap > 0 ? round2(utilidadNetaDistribuible * pct) : 0;
      if (ap > 0) activeInvestorIds.push(id);
      participaciones[id] = {
        investorId: id,
        nombre: id.charAt(0).toUpperCase() + id.slice(1),
        aportacion: ap,
        porcentajeParticipacion: pct,
        gananciaAsignada: gan,
        devolucionTotal: round2(ap + gan)
      };
    });

    await setDoc(
      doc(db, "vehicles_public", u.vin),
      {
        vin: u.vin,
        marca: u.marca,
        modelo: u.modelo,
        version: u.version,
        anio: u.anio,
        kilometraje: u.kilometraje,
        color: u.color,
        llaves: u.llaves,
        estatus: u.estatus,
        fechaIngreso: u.fechaIngreso,
        precioVentaMinimoTopado: u.precioVentaMinimoTopado,
        precioVentaFinal: u.precioVentaFinal,
        fotosUrls: existingPub.fotosUrls || [],
        updatedAt: nowIso
      },
      { merge: true }
    );

    await setDoc(
      doc(db, "vehicles_private", u.vin),
      {
        vin: u.vin,
        estatus: u.estatus,
        tipoAdquisicion: "Propia",
        fechaVenta: u.fechaVenta || null,
        tipoVenta: u.tipoVenta || null,
        vendedor: u.vendedor || null,
        clienteNombre: u.clienteNombre || null,
        precioToma: u.precioToma,
        gastoPlacas: u.gastoPlacas,
        gastoRefacturacion: u.gastoRefacturacion,
        gastoHojalateria: u.gastoHojalateria,
        gastoMecanico: u.gastoMecanico,
        esteticaAutomotriz: u.esteticaAutomotriz,
        costoTotal,
        precioVentaMinimoTopado: u.precioVentaMinimoTopado,
        precioVentaFinal: u.precioVentaFinal,
        comisionTradicional: u.comisionTradicional || 0,
        comisionBanco: u.comisionBanco || 0,
        comisionTotalVendedor,
        utilidadNeta,
        aporteGastosFijos,
        utilidadNetaDistribuible,
        liquidacionRetenida: false,
        totalCapitalSocios,
        diferenciaAcondicionamientoLote: round2(costoTotal - totalCapitalSocios),
        activeInvestorIds,
        participaciones,
        checklistLegal: {
          facturaOriginal: true,
          repuveLimpio: true,
          tenenciasAlDia: true,
          inspeccionMecanica: true
        },
        updatedAt: nowIso
      },
      { merge: true }
    );
  }
}

// ============================================================================
// 17. MÓDULOS DE FASE 2 (USUARIOS Y GASTOS FIJOS)
// ============================================================================
function subscribeToUsersList() {
  if (state.unsubUsers) state.unsubUsers();
  state.unsubUsers = onSnapshot(collection(db, "users"), (snap) => {
    const list = [];
    snap.forEach((d) => list.push(d.data()));
    list.sort((a, b) => String(a.displayName || "").localeCompare(String(b.displayName || "")));
    state.usersList = list;
    renderUsersTable();
  });
}

function renderUsersTable() {
  const tbody = document.getElementById("tbody-users-list");
  if (!tbody) return;

  tbody.innerHTML = state.usersList
    .map((u) => {
      const isMe = state.currentUser && u.uid === state.currentUser.uid;
      return `
        <tr>
          <td><strong>${u.displayName || "-"}</strong></td>
          <td>${u.email}</td>
          <td><span class="pill-role">${u.role}</span></td>
          <td>${u.investorId ? u.investorId.toUpperCase() : "—"}</td>
          <td>
            <span class="${u.active ? "pill-active" : "pill-inactive"}">
              ${u.active ? "Activo" : "Suspendido"}
            </span>
          </td>
          <td>
            ${
              isMe
                ? `<span class="kpi-foot">Sesión actual</span>`
                : `<button class="btn-table-sm" data-toggle-uid="${u.uid}" data-current-active="${u.active}">
                     ${u.active ? "Dar de Baja" : "Reactivar"}
                   </button>`
            }
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll("[data-toggle-uid]").forEach((btn) => {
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

function renderInvestorsCatalog() {
  const investors = state.settings.investorsCatalog || [];
  const select = document.getElementById("new-user-investor-id");
  if (select) {
    select.innerHTML = investors
      .filter((i) => i.active)
      .map((i) => `<option value="${i.id}">${i.nombre} (${i.id})</option>`)
      .join("");
  }

  const tbody = document.getElementById("tbody-investors-catalog");
  if (!tbody) return;

  tbody.innerHTML = investors
    .map(
      (inv) => `
      <tr>
        <td><code>${inv.id}</code></td>
        <td><strong>${inv.nombre}</strong></td>
        <td>
          <span class="${inv.active ? "pill-active" : "pill-inactive"}">
            ${inv.active ? "Activo" : "Inactivo"}
          </span>
        </td>
        <td>
          <button class="btn-table-sm" data-toggle-inv="${inv.id}">
            ${inv.active ? "Desactivar" : "Activar"}
          </button>
        </td>
      </tr>
    `
    )
    .join("");

  tbody.querySelectorAll("[data-toggle-inv]").forEach((btn) => {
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
      renderInvestorsCatalog();
      renderInvestorPortalView();
      renderExecutiveDashboardView();
    });
  });
}

function subscribeToFixedCosts() {
  if (state.unsubFixedCosts) state.unsubFixedCosts();
  state.unsubFixedCosts = onSnapshot(collection(db, "fixed_costs"), (snap) => {
    const items = [];
    snap.forEach((d) => items.push({ id: d.id, ...d.data() }));
    items.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    state.fixedCosts = items;
    renderFixedCostsTable();
    renderExecutiveDashboardView();
  });
}

function calculateMonthlyAndAnnual(montoOriginal, periodicidad) {
  const m = Number(montoOriginal || 0);
  if (periodicidad === "Semanal") {
    const anual = round2(m * 52);
    const mensual = round2(anual / 12);
    return { mensual, anual };
  }
  if (periodicidad === "Anual") {
    return { mensual: round2(m / 12), anual: round2(m) };
  }
  return { mensual: round2(m), anual: round2(m * 12) };
}

function renderFixedCostsTable() {
  const tbody = document.getElementById("tbody-fixed-costs");
  const totalMonthly = round2(
    state.fixedCosts.reduce((acc, c) => acc + Number(c.montoMensual || 0), 0)
  );
  const totalAnnual = round2(
    state.fixedCosts.reduce((acc, c) => acc + Number(c.montoAnual || 0), 0)
  );

  const avgMargin = Number(state.settings.avgMarginPerCar || 30689.2);
  const breakEvenCars = avgMargin > 0 ? (totalMonthly / avgMargin).toFixed(2) : "0.00";

  const kpiM = document.getElementById("fc-kpi-monthly");
  if (kpiM) kpiM.textContent = formatMXN(totalMonthly, 2);
  const kpiA = document.getElementById("fc-kpi-annual");
  if (kpiA) kpiA.textContent = formatMXN(totalAnnual, 2);
  const kpiBE = document.getElementById("fc-kpi-breakeven");
  if (kpiBE) kpiBE.textContent = `${breakEvenCars} autos`;

  const dashFC = document.getElementById("stat-monthly-fixed-cost");
  if (dashFC) dashFC.textContent = formatMXN(totalMonthly, 2);
  const dashBE = document.getElementById("stat-breakeven-cars");
  if (dashBE) dashBE.textContent = `Punto equilibrio: ${breakEvenCars} autos/mes`;

  if (!tbody) return;
  if (state.fixedCosts.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align:center; color: var(--text-muted); padding: 2rem;">
          Aún no hay gastos fijos registrados. Usa el botón <strong>"Cargar 12 Gastos Base de Autopcion"</strong>.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = state.fixedCosts
    .map((c) => {
      const incidencia =
        totalMonthly > 0 ? ((Number(c.montoMensual || 0) / totalMonthly) * 100).toFixed(2) : "0.00";
      return `
        <tr>
          <td><strong>${c.concepto}</strong></td>
          <td>${c.periodicidad}</td>
          <td>${formatMXN(c.montoOriginal, 2)}</td>
          <td><strong>${formatMXN(c.montoMensual, 2)}</strong></td>
          <td>${formatMXN(c.montoAnual, 2)}</td>
          <td><span class="pill-role">${incidencia}%</span></td>
          <td>
            <button class="btn-table-sm" data-edit-fc="${c.id}">Editar</button>
            <button class="btn-table-sm" data-del-fc="${c.id}">Eliminar</button>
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
      const id = btn.getAttribute("data-del-fc");
      await deleteDoc(doc(db, "fixed_costs", id));
    });
  });
}

// ============================================================================
// 18. NAVEGACIÓN POR ROL Y EVENTOS DE INTERFAZ (SIN MODO BOOTSTRAP PÚBLICO)
// ============================================================================
function enterErpShell(profile) {
  hideSplashScreenNow();
  document.getElementById("login-modal").classList.add("hidden");
  document.getElementById("public-view").classList.add("hidden");
  document.getElementById("erp-shell").classList.remove("hidden");

  const initials = (profile.displayName || profile.email || "AV")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .substring(0, 2)
    .toUpperCase();

  document.getElementById("erp-user-avatar").textContent = initials;
  document.getElementById("erp-user-name").textContent = profile.displayName || profile.email;
  document.getElementById("erp-user-role-badge").textContent = profile.role;

  const navButtons = document.querySelectorAll("#erp-sidebar-nav .nav-item");
  navButtons.forEach((btn) => {
    const allowedRoles = (btn.getAttribute("data-roles") || "").split(",");
    btn.classList.toggle("hidden", !allowedRoles.includes(profile.role));
  });

  const defaultViewByRole = {
    ADMIN_DIRECTOR: "dashboard",
    VENDEDOR: "seller-portal",
    SOCIO_INVERSIONISTA: "investor-portal",
    CONTADORA: "accountant-portal"
  };
  const targetView = defaultViewByRole[profile.role] || "dashboard";
  const targetNavBtn = document.querySelector(`#erp-sidebar-nav .nav-item[data-view="${targetView}"]`);
  if (targetNavBtn) {
    targetNavBtn.click();
  }
}

function showPublicView() {
  hideSplashScreenNow();
  document.getElementById("erp-shell").classList.add("hidden");
  document.getElementById("public-view").classList.remove("hidden");
  fetchPublicCatalogOnce();
}

function switchErpTab(viewKey, titleText) {
  document.getElementById("erp-view-title").textContent = titleText;
  document.querySelectorAll(".erp-view-section").forEach((sec) => sec.classList.add("hidden"));

  const mapViews = {
    dashboard: "view-dashboard",
    "inventory-master": "view-inventory-master",
    "seller-portal": "view-seller-portal",
    "in-house-credit": "view-in-house-credit",
    "investor-portal": "view-investor-portal",
    "accountant-portal": "view-accountant-portal",
    "contracts-engine": "view-contracts-engine",
    "users-rbac": "view-users-rbac",
    "fixed-costs": "view-fixed-costs"
  };

  if (mapViews[viewKey]) {
    document.getElementById(mapViews[viewKey]).classList.remove("hidden");
    refreshAllErpViews();
  }
}

function bindUIEvents() {
  document.getElementById("dash-period-select")?.addEventListener("change", renderExecutiveDashboardView);

  document.getElementById("inv-search-input")?.addEventListener("input", renderInventoryMasterTable);
  document.getElementById("inv-filter-status")?.addEventListener("change", renderInventoryMasterTable);
  document.getElementById("inv-filter-audit")?.addEventListener("change", renderInventoryMasterTable);

  document.getElementById("seller-search-input")?.addEventListener("input", renderSellerPortalView);
  document.getElementById("seller-filter-status")?.addEventListener("change", renderSellerPortalView);
  document.getElementById("seller-filter-sort")?.addEventListener("change", renderSellerPortalView);

  document.getElementById("investor-scope-select")?.addEventListener("change", renderInvestorPortalView);
  document.getElementById("invp-filter-unit-status")?.addEventListener("change", renderInvestorPortalView);

  document.getElementById("acc-search-input")?.addEventListener("input", renderAccountantPortalView);
  document.getElementById("acc-filter-status")?.addEventListener("change", renderAccountantPortalView);
  document.getElementById("acc-filter-docs")?.addEventListener("change", renderAccountantPortalView);
  document.getElementById("btn-export-accountant-csv")?.addEventListener("click", exportAccountantReportToCSV);

  document.getElementById("loan-search-input")?.addEventListener("input", renderInHouseLoansTable);
  document.getElementById("loan-filter-semaphore")?.addEventListener("change", renderInHouseLoansTable);
  document.getElementById("loan-filter-retention")?.addEventListener("change", renderInHouseLoansTable);

  [
    "contract-vin-select",
    "contract-template-select",
    "contract-rep-name",
    "contract-issue-date",
    "contract-custom-folio",
    "contract-counterparty-override",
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
    openDossierModal(vin);
    document.querySelector('.dossier-tab[data-dtab="tab-docs"]')?.click();
  });

  document.getElementById("btn-print-legal-doc")?.addEventListener("click", () => {
    window.print();
  });

  document.querySelectorAll("#erp-sidebar-nav .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#erp-sidebar-nav .nav-item").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      switchErpTab(btn.getAttribute("data-view"), btn.querySelector(".nav-label")?.textContent || "Módulo");
    });
  });

  document.getElementById("btn-go-inventory")?.addEventListener("click", () => {
    document.querySelector('#erp-sidebar-nav .nav-item[data-view="inventory-master"]')?.click();
  });

  document.getElementById("btn-go-credit")?.addEventListener("click", () => {
    document.querySelector('#erp-sidebar-nav .nav-item[data-view="in-house-credit"]')?.click();
  });

  document.getElementById("btn-open-new-vehicle")?.addEventListener("click", () => openVehicleModal(null));
  document.getElementById("btn-close-vehicle-modal")?.addEventListener("click", () => {
    document.getElementById("vehicle-form-modal").classList.add("hidden");
  });
  document.getElementById("btn-cancel-vehicle-modal")?.addEventListener("click", () => {
    document.getElementById("vehicle-form-modal").classList.add("hidden");
  });

  document.getElementById("veh-vin")?.addEventListener("input", (e) => {
    e.target.value = cleanVin(e.target.value);
    updateVinBadge(e.target.value);
  });

  [
    "veh-precio-toma",
    "veh-gasto-placas",
    "veh-gasto-refacturacion",
    "veh-gasto-hojalateria",
    "veh-gasto-mecanico",
    "veh-gasto-estetica",
    "veh-tipo-adquisicion",
    "veh-override-minimo"
  ].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", recalculateVehicleFormMath);
    document.getElementById(id)?.addEventListener("change", recalculateVehicleFormMath);
  });

  document.getElementById("btn-autofill-leonel")?.addEventListener("click", () => {
    const costoTotal = round2(document.getElementById("veh-costo-total")?.value);
    document.querySelectorAll(".investor-cap-input").forEach((inp) => {
      inp.value = inp.getAttribute("data-investor-id") === "leonel" ? costoTotal : 0;
    });
    recalculateVehicleFormMath();
  });

  document.getElementById("form-vehicle-master")?.addEventListener("submit", saveVehicleMasterForm);

  document.getElementById("btn-seed-real-inventory")?.addEventListener("click", async () => {
    const btn = document.getElementById("btn-seed-real-inventory");
    btn.disabled = true;
    btn.textContent = "Cargando 5 unidades...";
    try {
      await seedFiveRealAutopcionVehicles();
      btn.textContent = "5 Unidades Base Cargadas";
    } catch (err) {
      alert("Error al cargar inventario: " + err.message);
      btn.textContent = "Cargar 5 Unidades Base de Autopcion";
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById("btn-close-sale-modal")?.addEventListener("click", () => {
    document.getElementById("sale-liquidation-modal").classList.add("hidden");
  });
  document.getElementById("btn-cancel-sale-modal")?.addEventListener("click", () => {
    document.getElementById("sale-liquidation-modal").classList.add("hidden");
  });

  document.getElementById("sale-tipo")?.addEventListener("change", () => {
    toggleSaleCreditBox();
    recalculateSaleWaterfallPreview();
  });

  [
    "sale-precio-final",
    "sale-enganche",
    "sale-comision-trad",
    "sale-comision-banco",
    "sale-override-profit",
    "sale-utilidad-neta",
    "sale-aporte-fijos",
    "sale-loan-plazo",
    "sale-loan-diapago"
  ].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", recalculateSaleWaterfallPreview);
    document.getElementById(id)?.addEventListener("change", recalculateSaleWaterfallPreview);
  });

  document.getElementById("form-sale-liquidation")?.addEventListener("submit", submitSaleLiquidationForm);

  document.getElementById("btn-seed-real-loans")?.addEventListener("click", async () => {
    const btn = document.getElementById("btn-seed-real-loans");
    btn.disabled = true;
    btn.textContent = "Cargando 3 créditos...";
    try {
      await seedThreeRealAutopcionLoans();
      btn.textContent = "3 Créditos Base Cargados";
    } catch (err) {
      alert("Error al sembrar créditos: " + err.message);
      btn.textContent = "Cargar 3 Créditos Base de Autopcion";
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById("btn-close-loan-modal")?.addEventListener("click", () => {
    document.getElementById("loan-payment-modal").classList.add("hidden");
  });

  document.getElementById("form-register-loan-payment")?.addEventListener("submit", registerLoanPayment);

  document.getElementById("form-edit-loan-params")?.addEventListener("submit", async (e) => {
    e.preventDefault();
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
    document.getElementById("ml-prox-venc").value = new Date().toISOString().substring(0, 10);
    document.getElementById("manual-loan-modal").classList.remove("hidden");
  });
  document.getElementById("btn-close-manual-loan")?.addEventListener("click", () => {
    document.getElementById("manual-loan-modal").classList.add("hidden");
  });
  document.getElementById("btn-cancel-manual-loan")?.addEventListener("click", () => {
    document.getElementById("manual-loan-modal").classList.add("hidden");
  });

  document.getElementById("form-manual-loan")?.addEventListener("submit", async (e) => {
    e.preventDefault();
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

    document.getElementById("manual-loan-modal").classList.add("hidden");
  });

  document.getElementById("btn-close-dossier-modal")?.addEventListener("click", () => {
    document.getElementById("dossier-modal").classList.add("hidden");
  });

  document.querySelectorAll(".dossier-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".dossier-tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll(".dossier-tab-pane").forEach((p) => p.classList.add("hidden"));
      tab.classList.add("active");
      const targetId = tab.getAttribute("data-dtab");
      document.getElementById(targetId)?.classList.remove("hidden");
    });
  });

  document.getElementById("form-add-expense")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.activeDossierVin) return;

    const categoria = document.getElementById("exp-categoria").value;
    const monto = round2(document.getElementById("exp-monto").value);
    const descripcion = document.getElementById("exp-descripcion").value.trim();
    const expId = `exp_${state.activeDossierVin}_${Date.now()}`;

    await setDoc(doc(db, "vehicle_expenses", expId), {
      id: expId,
      vin: state.activeDossierVin,
      categoria,
      monto,
      descripcion,
      fecha: new Date().toISOString().substring(0, 10),
      registradoPorUid: state.currentUser?.uid || "admin"
    });

    await syncExpensesTotalsToVehicle(state.activeDossierVin);
    e.target.reset();
  });

  document.getElementById("input-upload-photos")?.addEventListener("change", async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !state.activeDossierVin) return;

    const statusEl = document.getElementById("photo-upload-status");
    const pub = state.publicVehicles.find((v) => v.vin === state.activeDossierVin) || {};
    const currentUrls = Array.isArray(pub.fotosUrls) ? [...pub.fotosUrls] : [];

    if (currentUrls.length >= MAX_PHOTOS_PER_VEHICLE) {
      statusEl.textContent = `Límite alcanzado: La unidad ya cuenta con el máximo de ${MAX_PHOTOS_PER_VEHICLE} fotografías.`;
      statusEl.className = "field-hint invalid mt-10";
      e.target.value = "";
      return;
    }

    const availableSlots = MAX_PHOTOS_PER_VEHICLE - currentUrls.length;
    const filesToUpload = files.slice(0, availableSlots);

    statusEl.className = "field-hint mt-10";
    statusEl.textContent = `Procesando y subiendo ${filesToUpload.length} fotografía(s) en formato WebP...`;

    try {
      for (const file of filesToUpload) {
        const webpBlob = await compressImageToWebP(file);
        const fileName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9]/g, "_")}.webp`;
        const fileRef = storageRef(storage, `vehicles_photos/${state.activeDossierVin}/${fileName}`);
        await uploadBytes(fileRef, webpBlob, { contentType: "image/webp" });
        const downloadUrl = await getDownloadURL(fileRef);
        currentUrls.push(downloadUrl);
      }

      await updateDoc(doc(db, "vehicles_public", state.activeDossierVin), {
        fotosUrls: currentUrls,
        updatedAt: new Date().toISOString()
      });

      statusEl.className = "field-hint valid mt-10";
      statusEl.textContent = `Carga completada: ${currentUrls.length} de ${MAX_PHOTOS_PER_VEHICLE} fotografías activas en el carrusel.`;
      renderDossierPhotos();
    } catch (err) {
      statusEl.className = "field-hint invalid mt-10";
      statusEl.textContent = "Error al subir fotografías: " + err.message;
    } finally {
      e.target.value = "";
    }
  });

  document.getElementById("form-upload-dossier-doc")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.activeDossierVin) return;

    const slotKey = document.getElementById("doc-slot-type").value;
    const fileInput = document.getElementById("input-dossier-file");
    const files = Array.from(fileInput.files || []);
    if (!files.length) return;

    const statusEl = document.getElementById("doc-upload-status");
    const priv = state.privateVehiclesMap[state.activeDossierVin] || {};
    const currentDocsMap = { ...(priv.expedienteStorage || {}) };
    const existingList = normalizeDocSlotArray(currentDocsMap[slotKey]);

    if (existingList.length + files.length > MAX_DOCS_PER_MODULE) {
      statusEl.className = "field-hint invalid mt-10";
      statusEl.textContent = `Este módulo admite hasta ${MAX_DOCS_PER_MODULE} archivos (actualmente tiene ${existingList.length}).`;
      return;
    }

    const btn = document.getElementById("btn-upload-doc");
    btn.disabled = true;
    btn.textContent = `Subiendo ${files.length} archivo(s)...`;
    statusEl.className = "field-hint mt-10";
    statusEl.textContent = `Subiendo ${files.length} documento(s) a Firebase Storage...`;

    try {
      const updatedList = [...existingList];
      const todayStr = new Date().toISOString().substring(0, 10);

      for (const file of files) {
        const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const storagePath = `vehicles_dossiers/${state.activeDossierVin}/${slotKey}_${Date.now()}_${cleanName}`;
        const docRef = storageRef(storage, storagePath);
        await uploadBytes(docRef, file);
        const url = await getDownloadURL(docRef);

        updatedList.push({
          id: `doc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: file.name,
          url,
          uploadedAt: todayStr
        });
      }

      currentDocsMap[slotKey] = updatedList;

      await updateDoc(doc(db, "vehicles_private", state.activeDossierVin), {
        expedienteStorage: currentDocsMap,
        updatedAt: new Date().toISOString()
      });

      fileInput.value = "";
      statusEl.className = "field-hint valid mt-10";
      statusEl.textContent = `Se agregaron ${files.length} archivo(s) correctamente. Total en módulo: ${updatedList.length} / ${MAX_DOCS_PER_MODULE}.`;
      renderDossierDocs();
    } catch (err) {
      statusEl.className = "field-hint invalid mt-10";
      statusEl.textContent = "Error al subir documento(s): " + err.message;
    } finally {
      btn.disabled = false;
      btn.textContent = "Subir Archivo(s) al Módulo";
    }
  });

  document.getElementById("new-user-role")?.addEventListener("change", (e) => {
    document
      .getElementById("field-investor-link")
      ?.classList.toggle("hidden", e.target.value !== "SOCIO_INVERSIONISTA");
  });

  document.getElementById("form-create-user")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const alertBox = document.getElementById("user-form-alert");
    alertBox.classList.add("hidden");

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
        uid: newUid,
        email,
        displayName,
        role,
        investorId,
        sellerName: role === "VENDEDOR" ? displayName : null,
        active: true,
        createdAt: nowIso,
        updatedAt: nowIso
      });

      e.target.reset();
      document.getElementById("field-investor-link")?.classList.add("hidden");
      alertBox.textContent = `Usuario ${displayName} (${role}) creado correctamente.`;
      alertBox.className = "alert-box success";
      alertBox.classList.remove("hidden");
    } catch (err) {
      alertBox.textContent = "Error al crear usuario: " + err.message;
      alertBox.className = "alert-box";
      alertBox.classList.remove("hidden");
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById("form-add-investor")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document
      .getElementById("new-investor-id")
      .value.trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    const nombre = document.getElementById("new-investor-name").value.trim();
    if (!id || !nombre) return;

    const currentList = state.settings.investorsCatalog || [];
    if (currentList.some((x) => x.id === id)) {
      alert("Ya existe un socio con ese identificador.");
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
    renderInvestorsCatalog();
    renderInvestorPortalView();
    renderExecutiveDashboardView();
  });

  document.getElementById("form-system-settings")?.addEventListener("submit", async (e) => {
    e.preventDefault();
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
    syncSettingsToUI();
    renderPublicCatalog();
    alert("Parámetros financieros y metas actualizados.");
  });

  document.getElementById("form-fixed-cost")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const editId = document.getElementById("fc-edit-id").value;
    const concepto = document.getElementById("fc-concepto").value.trim();
    const periodicidad = document.getElementById("fc-periodicidad").value;
    const montoOriginal = round2(document.getElementById("fc-monto").value);

    const { mensual, anual } = calculateMonthlyAndAnnual(montoOriginal, periodicidad);
    const docId = editId || `cost_${Date.now()}`;

    await setDoc(doc(db, "fixed_costs", docId), {
      id: docId,
      concepto,
      periodicidad,
      montoOriginal,
      montoMensual: mensual,
      montoAnual: anual,
      activo: true,
      updatedAt: new Date().toISOString()
    });

    e.target.reset();
    document.getElementById("fc-edit-id").value = "";
    document.getElementById("btn-save-fc").textContent = "+ Guardar Gasto Fijo";
  });

  document.getElementById("btn-seed-default-costs")?.addEventListener("click", async () => {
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
        ...item,
        montoMensual: mensual,
        montoAnual: anual,
        activo: true,
        updatedAt: nowIso
      });
    }
  });

  // Eventos de Login Corporativo (Exclusivamente Inicio de Sesión Autorizado)
  document.getElementById("btn-open-login")?.addEventListener("click", () => {
    if (state.currentUser && state.userProfile) {
      enterErpShell(state.userProfile);
    } else {
      hideLoginAlert();
      document.getElementById("login-modal").classList.remove("hidden");
    }
  });

  document.getElementById("btn-close-login")?.addEventListener("click", () => {
    document.getElementById("login-modal").classList.add("hidden");
  });

  document.getElementById("form-login")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    hideLoginAlert();

    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;
    const submitBtn = document.getElementById("btn-submit-login");
    submitBtn.disabled = true;

    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err) {
      showLoginAlert("Credenciales inválidas o acceso no autorizado.");
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById("btn-collapse-sidebar")?.addEventListener("click", () => {
    document.getElementById("erp-sidebar")?.classList.toggle("collapsed");
  });

  document.getElementById("btn-switch-to-public")?.addEventListener("click", showPublicView);

  document.getElementById("btn-logout")?.addEventListener("click", async () => {
    await signOut(auth);
    showPublicView();
  });
}

function showLoginAlert(msg) {
  const box = document.getElementById("login-alert");
  if (!box) return;
  box.textContent = msg;
  box.classList.remove("hidden");
}

function hideLoginAlert() {
  const box = document.getElementById("login-alert");
  if (!box) return;
  box.classList.add("hidden");
}