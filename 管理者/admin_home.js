import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
    getFirestore,
    collection,
    doc,
    getDoc,
    setDoc,
    query,
    where,
    onSnapshot,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const adminFirebaseConfig = {
    apiKey: "AIzaSyDissDMuJJygcRfrfXCtDrgs91fVnzAdDo",
    authDomain: "op-admin-c583f.firebaseapp.com",
    projectId: "op-admin-c583f",
    storageBucket: "op-admin-c583f.firebasestorage.app",
    messagingSenderId: "149898826862",
    appId: "1:149898826862:web:3627cbae30360e557cc27f",
    measurementId: "G-NN7X59N07Z"
};

const DEFAULT_ADMIN_INVITE_CODE = "kcr2026admin";

const app = getApps().length > 0 ? getApp() : initializeApp(adminFirebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let currentUser = null;
let noticeTimer = null;
let unsubscribeInquiries = null;
let isInitialInquiryLoad = true;
const knownUnreadIds = new Set();

function hideDashboardNotice() {
    const dashboardNotice = document.getElementById("dashboard-notice");
    if (!dashboardNotice) return;
    dashboardNotice.className = "message-box";
    dashboardNotice.style.display = "none";
    if (noticeTimer) {
        clearTimeout(noticeTimer);
        noticeTimer = null;
    }
}

function showDashboardNotice(text, type = "success", autoHideMs = 8000) {
    const dashboardNotice = document.getElementById("dashboard-notice");
    const dashboardNoticeText = document.getElementById("dashboard-notice-text");
    if (!dashboardNotice || !dashboardNoticeText) return;

    dashboardNoticeText.textContent = text;
    dashboardNotice.className = `message-box ${type}`;
    dashboardNotice.style.display = "flex";

    window.scrollTo({ top: 0, behavior: "smooth" });

    if (noticeTimer) clearTimeout(noticeTimer);
    if (autoHideMs > 0) {
        noticeTimer = setTimeout(hideDashboardNotice, autoHideMs);
    }
}

function notifyBrowserAndSound(title, body) {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
            const ctx = new AudioCtx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(880, ctx.currentTime);
            gain.gain.setValueAtTime(0.08, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.35);
        }
    } catch (_) {
        // 自動再生制限時は無視
    }

    if ("Notification" in window && Notification.permission === "granted") {
        const n = new Notification(title, { body });
        n.onclick = () => {
            window.focus();
            window.location.href = "admin_inquiries.html";
        };
    }
}

function startInquiryWatcher() {
    if (unsubscribeInquiries) unsubscribeInquiries();

    if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
    }

    const q = query(collection(db, "inquiries"), where("status", "==", "unread"));
    unsubscribeInquiries = onSnapshot(q, (snapshot) => {
        const badgeEl = document.getElementById("inquiry-unread-badge");
        const unreadCount = snapshot.size;

        if (badgeEl) {
            if (unreadCount > 0) {
                badgeEl.textContent = `未対応 ${unreadCount}件`;
                badgeEl.style.display = "inline-block";
            } else {
                badgeEl.style.display = "none";
            }
        }

        let newlyArrivedItem = null;
        const currentIds = new Set();

        snapshot.forEach((docSnap) => {
            currentIds.add(docSnap.id);
            if (!isInitialInquiryLoad && !knownUnreadIds.has(docSnap.id)) {
                newlyArrivedItem = docSnap.data();
            }
        });

        knownUnreadIds.clear();
        currentIds.forEach((id) => knownUnreadIds.add(id));

        if (isInitialInquiryLoad) {
            isInitialInquiryLoad = false;
            if (unreadCount > 0) {
                showDashboardNotice(
                    `📩 未対応のお問い合わせが ${unreadCount}件 届いています。「お問い合わせ管理」から確認・回答できます。`,
                    "warning",
                    0
                );
            }
        } else if (newlyArrivedItem) {
            const sender = newlyArrivedItem.userName || "参加者";
            const subject = newlyArrivedItem.subject || "新しいお問い合わせ";
            showDashboardNotice(
                `🔔 新着お問い合わせ：${sender} 様「${subject}」（未対応 ${unreadCount}件）`,
                "warning",
                0
            );
            notifyBrowserAndSound("【来校ナビ】新しいお問い合わせ", `${sender} 様：${subject}`);
        }
    }, (error) => {
        console.error("お問い合わせ通知監視エラー:", error);
        showDashboardNotice(
            "⚠️ お問い合わせの通知読み込みに失敗しました（Firestoreの権限ルールをご確認ください）。",
            "error",
            0
        );
    });
}

function formatTimestamp(ts) {
    if (!ts || typeof ts.toDate !== "function") {
        return "初回ログイン";
    }
    const d = ts.toDate();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}/${mm}/${dd} ${hh}:${min}`;
}

function initAdminHome() {
    document.getElementById("dashboard-notice-close")?.addEventListener("click", hideDashboardNotice);

    onAuthStateChanged(auth, async (user) => {
        if (!user) {
            window.location.href = "admin_login.html";
            return;
        }
        currentUser = user;
        startInquiryWatcher();

        const nameEl = document.getElementById("admin-name");
        const deptEl = document.getElementById("admin-dept");
        const emailEl = document.getElementById("admin-email");
        const prevLoginEl = document.getElementById("admin-prev-login");

        if (emailEl) emailEl.textContent = user.email || "";

        try {
            const adminSnap = await getDoc(doc(db, "admins", user.uid));
            if (adminSnap.exists()) {
                const data = adminSnap.data();
                if (nameEl) nameEl.textContent = `${data.name || user.displayName || "管理者"} さん`;
                if (deptEl) deptEl.textContent = data.department || "教職員";
                if (prevLoginEl) prevLoginEl.textContent = formatTimestamp(data.previousLoginAt);
            } else {
                if (nameEl) nameEl.textContent = `${user.displayName || "管理者"} さん`;
                if (deptEl) deptEl.textContent = "教職員";
                if (prevLoginEl) prevLoginEl.textContent = "初回ログイン";
            }
        } catch (error) {
            console.error("管理者情報の取得エラー:", error);
            if (prevLoginEl) prevLoginEl.textContent = "取得エラー";
        }
    });

    // ログアウト処理
    document.getElementById("admin-logout-btn")?.addEventListener("click", async () => {
        if (unsubscribeInquiries) unsubscribeInquiries();
        await signOut(auth);
        window.location.href = "admin_login.html";
    });

    // パスコード確認・変更モーダル処理
    const passcodeModal = document.getElementById("passcode-modal");
    const openPasscodeBtn = document.getElementById("open-passcode-modal-btn");
    const closePasscodeBtn = document.getElementById("close-passcode-modal-btn");
    const currentDisplay = document.getElementById("current-passcode-display");
    const toggleCurrentBtn = document.getElementById("toggle-current-passcode-btn");
    const newPasscodeInput = document.getElementById("new-passcode-input");
    const toggleNewBtn = document.getElementById("toggle-new-passcode-btn");
    const passcodeForm = document.getElementById("passcode-form");
    const savePasscodeBtn = document.getElementById("save-passcode-btn");
    const passcodeMsg = document.getElementById("passcode-msg");

    function showPasscodeMsg(text, type) {
        if (!passcodeMsg) return;
        passcodeMsg.textContent = text;
        passcodeMsg.className = `message-box ${type}`;
    }

    function resetPasscodeVisibility() {
        if (currentDisplay) currentDisplay.type = "password";
        if (toggleCurrentBtn) toggleCurrentBtn.textContent = "👁️ 表示";
        if (newPasscodeInput) newPasscodeInput.type = "password";
        if (toggleNewBtn) toggleNewBtn.textContent = "👁️ 表示";
    }

    toggleCurrentBtn?.addEventListener("click", () => {
        const isHidden = currentDisplay.type === "password";
        currentDisplay.type = isHidden ? "text" : "password";
        toggleCurrentBtn.textContent = isHidden ? "🙈 隠す" : "👁️ 表示";
    });

    toggleNewBtn?.addEventListener("click", () => {
        const isHidden = newPasscodeInput.type === "password";
        newPasscodeInput.type = isHidden ? "text" : "password";
        toggleNewBtn.textContent = isHidden ? "🙈 隠す" : "👁️ 表示";
    });

    async function loadCurrentPasscode() {
        if (!currentDisplay) return;
        currentDisplay.value = "";
        try {
            const snap = await getDoc(doc(db, "settings", "admin"));
            if (snap.exists() && snap.data().inviteCode) {
                currentDisplay.value = snap.data().inviteCode;
            } else {
                currentDisplay.value = DEFAULT_ADMIN_INVITE_CODE;
            }
        } catch (err) {
            console.error("パスコード読み込みエラー:", err);
            currentDisplay.value = DEFAULT_ADMIN_INVITE_CODE;
        }
    }

    openPasscodeBtn?.addEventListener("click", async () => {
        if (passcodeMsg) {
            passcodeMsg.textContent = "";
            passcodeMsg.className = "message-box";
        }
        if (newPasscodeInput) newPasscodeInput.value = "";
        resetPasscodeVisibility();
        passcodeModal?.classList.add("open");
        await loadCurrentPasscode();
    });

    closePasscodeBtn?.addEventListener("click", () => {
        passcodeModal?.classList.remove("open");
        resetPasscodeVisibility();
    });

    passcodeModal?.addEventListener("click", (e) => {
        if (e.target === passcodeModal) {
            passcodeModal.classList.remove("open");
            resetPasscodeVisibility();
        }
    });

    passcodeForm?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const newCode = newPasscodeInput.value.trim();

        if (newCode.length < 4) {
            showPasscodeMsg("パスコードは4文字以上で入力してください。", "error");
            return;
        }
        if (/\s/.test(newCode)) {
            showPasscodeMsg("パスコードにスペース（空白）は使用できません。", "error");
            return;
        }

        savePasscodeBtn.disabled = true;
        savePasscodeBtn.textContent = "保存中...";

        try {
            await setDoc(
                doc(db, "settings", "admin"),
                {
                    inviteCode: newCode,
                    updatedAt: serverTimestamp(),
                    updatedBy: currentUser?.email || "admin"
                },
                { merge: true }
            );

            newPasscodeInput.value = "";
            resetPasscodeVisibility();
            passcodeModal?.classList.remove("open");
            showDashboardNotice("✅ 管理者登録パスコードを変更しました。", "success");
        } catch (err) {
            console.error("パスコード保存エラー:", err);
            showPasscodeMsg("保存に失敗しました。Firestoreの権限設定をご確認ください。", "error");
        } finally {
            savePasscodeBtn.disabled = false;
            savePasscodeBtn.textContent = "パスコードを変更する";
        }
    });
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAdminHome);
} else {
    initAdminHome();
}