import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// Firebase Console (op-admin-c583f) からコピーした設定情報
const firebaseConfig = {
  apiKey: "AIzaSyDissDMuJJygcRfrfXCtDrgs91fVnzAdDo",
  authDomain: "op-admin-c583f.firebaseapp.com",
  projectId: "op-admin-c583f",
  storageBucket: "op-admin-c583f.firebasestorage.app",
  messagingSenderId: "149898826862",
  appId: "1:149898826862:web:3627cbae30360e557cc27f",
  measurementId: "G-NN7X59N07Z"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);