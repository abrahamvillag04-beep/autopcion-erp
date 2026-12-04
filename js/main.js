// js/main.js
// Orquestador principal de arranque y sincronización de módulos del ERP Autopcion Oaxaca
import { state, registerRefreshListener, getTodayIso } from "./state-utils.js";
import {
  hideSplashScreenNow,
  loadSystemSettings,
  initAuthListener,
  bindAuthAndNavigationEvents
} from "./auth-rbac.js";
import { subscribeToPublicCatalog } from "./public-catalog.js";
import { renderInventoryMasterTable, bindInventoryEvents } from "./inventory-core.js";
import { renderInHouseLoansTable, bindSalesAndCreditEvents } from "./sales-telegram.js";
import {
  renderExecutiveDashboardView,
  renderSellerPortalView,
  renderInvestorPortalView,
  renderAccountantPortalView,
  bindPortalsAndReportsEvents
} from "./portals-reports.js";
import {
  populateContractVinSelect,
  renderFixedCostsAndSettingsView,
  renderUsersAndInvestorsView,
  bindContractsAndAdminEvents
} from "./contracts-admin.js";

function bootErpApplication() {
  if (state.booted) return;
  state.booted = true;

  const fy = document.getElementById("footer-year");
  if (fy) fy.textContent = String(new Date().getFullYear());

  const todayIso = getTodayIso();
  const contractDateInput = document.getElementById("contract-issue-date");
  if (contractDateInput) contractDateInput.value = todayIso;

  ["dash-date-from", "dash-date-to", "acc-date-from", "acc-date-to"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = todayIso;
  });

  registerRefreshListener(() => {
    renderInventoryMasterTable();
    renderSellerPortalView();
    renderInHouseLoansTable();
    renderInvestorPortalView();
    renderAccountantPortalView();
    renderExecutiveDashboardView();
    renderFixedCostsAndSettingsView();
    renderUsersAndInvestorsView();
    populateContractVinSelect();
  });

  setTimeout(hideSplashScreenNow, 800);

  bindAuthAndNavigationEvents();
  bindInventoryEvents();
  bindSalesAndCreditEvents();
  bindPortalsAndReportsEvents();
  bindContractsAndAdminEvents();

  loadSystemSettings();
  subscribeToPublicCatalog();
  initAuthListener();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootErpApplication);
} else {
  bootErpApplication();
}

window.addEventListener("erp:open-contract", () => {
  const navBtn = document.querySelector('#erp-sidebar-nav .nav-item[data-view="contracts-engine"]');
  if (navBtn) navBtn.click();
});