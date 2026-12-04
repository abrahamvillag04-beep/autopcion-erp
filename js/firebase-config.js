// js/firebase-config.js
// Conexión oficial a Firebase (Instancia primaria + secundaria para alta de usuarios sin cerrar sesión)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";

export const firebaseConfig = {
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
export const secondaryAuth = getAuth(secondaryApp);
export const db = getFirestore(app);
export const storage = getStorage(app);