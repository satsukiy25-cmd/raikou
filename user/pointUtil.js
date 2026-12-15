import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { 
    getFirestore, doc, getDoc, setDoc, updateDoc, increment, 
    collection, getDocs, query, orderBy, serverTimestamp 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// Firebase 設定情報
const firebaseConfig = {
  apiKey: "AIzaSyDfv_LL7WFRaAEfr8Y16kSngnTZqjIXZnI",
  authDomain: "openschool-aabd6.firebaseapp.com",
  projectId: "openschool-aabd6",
  storageBucket: "openschool-aabd6.firebasestorage.app",
  messagingSenderId: "556217312192",
  appId: "1:556217312192:web:4c6f8d454faa72ed1cde25",
  measurementId: "G-M3WP59K8H9"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

/**
 * 日時＋内容からわかりやすいFirestoreドキュメントIDを生成する共通関数
 * 例: "20261124_111530_来校ポイント獲得_PT学科"
 */
export function createReadableDocId(label) {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const ss = String(now.getSeconds()).padStart(2, "0");

    // FirestoreのドキュメントIDに使えない記号や括弧を整理
    const safeLabel = String(label || "record")
        .replace(/[\/\\.#$\[\]]/g, "_")
        .replace(/[（(]/g, "_")
        .replace(/[）)]/g, "")
        .replace(/\s+/g, "");

    return `${y}${m}${d}_${hh}${mm}${ss}_${safeLabel}`;
}

/**
 * ポイントの加算または減算と、履歴追加をまとめて実行する共通関数
 * @param {string} uid - ユーザーUID
 * @param {string} title - 履歴のタイトル（例: "来校ポイント獲得（PT学科）"）
 * @param {number} amount - 変動ポイント数（正の値で加算、負の値で減算）
 */
export async function updatePointsAndHistory(uid, title, amount) {
    if (!uid || amount === 0) return;

    const userRef = doc(db, "users", uid);
    
    // ① 保有ポイント更新
    await updateDoc(userRef, {
        points: increment(amount)
    });

    // ② 履歴追加（日時＋タイトルをドキュメント名にする）
    const readableId = createReadableDocId(title);
    const historyDocRef = doc(db, "users", uid, "point_history", readableId);
    await setDoc(historyDocRef, {
        title: title,
        amount: amount,
        createdAt: serverTimestamp()
    });
}

/**
 * ユーザーの保有ポイントと履歴データを取得する
 */
export async function getUserPointData(uid) {
    const userRef = doc(db, "users", uid);
    const userSnap = await getDoc(userRef);
    const points = userSnap.exists() ? (userSnap.data().points || 0) : 0;

    const historyRef = collection(db, "users", uid, "point_history");
    const q = query(historyRef, orderBy("createdAt", "desc"));
    const historySnap = await getDocs(q);

    const historyList = [];
    historySnap.forEach(docSnap => {
        historyList.push(docSnap.data());
    });

    return { points, historyList };
}