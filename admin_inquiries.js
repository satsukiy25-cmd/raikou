import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
    getFirestore,
    collection,
    doc,
    getDoc,
    addDoc,
    onSnapshot,
    query,
    where,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// 1. ユーザー用 Firebase 設定 (openschool-aabd6) - ログイン＆プロフィール用
const userFirebaseConfig = {
    apiKey: "AIzaSyDfv_LL7WFRaAEfr8Y16kSngnTZqjIXZnI",
    authDomain: "openschool-aabd6.firebaseapp.com",
    projectId: "openschool-aabd6",
    storageBucket: "openschool-aabd6.firebasestorage.app",
    messagingSenderId: "556217312192",
    appId: "1:556217312192:web:4c6f8d454faa72ed1cde25",
    measurementId: "G-M3WP59K8H9"
};

// 2. 管理者用 Firebase 設定 (op-admin-c583f) - お問い合わせ送受信・履歴用
const adminFirebaseConfig = {
    apiKey: "AIzaSyDissDMuJJygcRfrfXCtDrgs91fVnzAdDo",
    authDomain: "op-admin-c583f.firebaseapp.com",
    projectId: "op-admin-c583f",
    storageBucket: "op-admin-c583f.firebasestorage.app",
    messagingSenderId: "149898826862",
    appId: "1:149898826862:web:3627cbae30360e557cc27f",
    measurementId: "G-NN7X59N07Z"
};

// 各プロジェクトの初期化（重複初期化を防止）
const userApp = getApps().some(a => a.name === "[DEFAULT]") ? getApp() : initializeApp(userFirebaseConfig);
const adminApp = getApps().some(a => a.name === "adminApp") ? getApp("adminApp") : initializeApp(adminFirebaseConfig, "adminApp");

const auth = getAuth(userApp);
const userDb = getFirestore(userApp);   // ユーザープロフィール用DB
const adminDb = getFirestore(adminApp); // お問い合わせ保存・取得用DB

let currentUser = null;
let userProfile = {};
let unsubscribeInquiries = null;

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function formatDate(ts) {
    if (!ts || typeof ts.toDate !== "function") return "送信中...";
    const d = ts.toDate();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}/${mm}/${dd} ${hh}:${min}`;
}

function showNotice(text, type = "success") {
    const noticeEl = document.getElementById("contact-notice");
    if (!noticeEl) return;
    noticeEl.textContent = text;
    noticeEl.className = `contact-notice ${type}`;
    window.scrollTo({ top: 0, behavior: "smooth" });
}

// 1. ログイン状態確認＆プロフィール自動入力（ユーザー用 auth / userDb を使用）
onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }
    currentUser = user;

    const nameInput = document.getElementById("contact-name");
    const emailInput = document.getElementById("contact-email");

    if (emailInput && user.email) {
        emailInput.value = user.email;
    }

    try {
        const userSnap = await getDoc(doc(userDb, "users", user.uid));
        if (userSnap.exists()) {
            userProfile = userSnap.data();
            if (nameInput && userProfile.name) {
                nameInput.value = userProfile.name;
            }
        } else if (nameInput && user.displayName) {
            nameInput.value = user.displayName;
        }
    } catch (err) {
        console.error("ユーザープロフィール取得エラー:", err);
    }

    subscribeMyInquiries();
});

// 2. お問い合わせ送信処理（管理者用 adminDb を使用）
document.getElementById("contact-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!currentUser) return;

    const submitBtn = document.getElementById("contact-submit-btn");
    const name = document.getElementById("contact-name").value.trim();
    const email = document.getElementById("contact-email").value.trim();
    const category = document.getElementById("contact-category").value;
    const subject = document.getElementById("contact-subject").value.trim();
    const message = document.getElementById("contact-message").value.trim();

    if (!name || !email || !subject || !message) {
        showNotice("必須項目をすべて入力してください。", "error");
        return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "送信中...";

    try {
        await addDoc(collection(adminDb, "inquiries"), {
            uid: currentUser.uid,
            userName: name,
            userEmail: email,
            department: userProfile.department || userProfile.desiredDepartment || "",
            grade: userProfile.grade || "",
            category,
            subject,
            message,
            status: "unread",
            adminReply: "",
            createdAt: serverTimestamp()
        });

        showNotice("✅ お問い合わせを送信しました。担当者より順次確認いたします。", "success");
        document.getElementById("contact-subject").value = "";
        document.getElementById("contact-message").value = "";
    } catch (error) {
        console.error("お問い合わせ送信エラー:", error);
        showNotice("送信に失敗しました。通信環境をご確認のうえ再度お試しください。", "error");
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "送信する";
    }
});

// 3. 自分の送信履歴・返信のリアルタイム監視（リロード不要で即反映）
function subscribeMyInquiries() {
    const historyEl = document.getElementById("inquiry-history-list");
    if (!historyEl || !currentUser) return;

    if (unsubscribeInquiries) unsubscribeInquiries();

    const q = query(collection(adminDb, "inquiries"), where("uid", "==", currentUser.uid));

    unsubscribeInquiries = onSnapshot(q, (snap) => {
        if (snap.empty) {
            historyEl.innerHTML = '<p style="font-size: 0.85rem; color: #94A3B8; text-align: center; margin: 12px 0;">まだ送信したお問い合わせはありません。</p>';
            return;
        }

        const list = [];
        snap.forEach((docSnap) => {
            list.push({ id: docSnap.id, ...docSnap.data() });
        });

        // 新しい順に並び替え（複合インデックス不要にするためクライアント側でソート）
        list.sort((a, b) => {
            const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : Date.now();
            const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : Date.now();
            return tb - ta;
        });

        historyEl.innerHTML = list.map((item) => {
            const isReplied = item.status === "replied" || Boolean(item.adminReply);
            const statusLabel = isReplied ? "回答済み" : "受付中";
            const statusClass = isReplied ? "status-replied" : "status-unread";
            const replyHtml = item.adminReply
                ? `<div class="history-reply"><strong>🏫 学校からの回答：</strong><br>${escapeHtml(item.adminReply)}</div>`
                : "";

            return `
                <div class="history-item">
                    <div class="history-top">
                        <span class="history-cat">${escapeHtml(item.category || "お問い合わせ")}</span>
                        <span class="history-status ${statusClass}">${statusLabel}</span>
                    </div>
                    <div class="history-subject">${escapeHtml(item.subject)}</div>
                    <div class="history-body">${escapeHtml(item.message)}</div>
                    ${replyHtml}
                    <div class="history-date">送信日時：${formatDate(item.createdAt)}</div>
                </div>
            `;
        }).join("");
    }, (error) => {
        console.error("送信履歴読み込みエラー:", error);
        historyEl.innerHTML = '<p style="font-size: 0.85rem; color: #EF4444; text-align: center;">履歴の読み込みに失敗しました。</p>';
    });
}