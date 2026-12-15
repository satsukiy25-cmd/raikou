import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { 
    getFirestore, 
    doc, 
    collection, 
    query, 
    where, 
    orderBy, 
    onSnapshot, 
    runTransaction, 
    serverTimestamp 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { auth, db as userDb } from "./pointUtil.js";

// 受付共通QRコードの認証文字列
const EXCHANGE_QR_CODE = "KCR_POINT_EXCHANGE_OK";

// 管理者用 Firebase 設定 (op-admin-c583f)
const adminFirebaseConfig = {
    apiKey: "AIzaSyDissDMuJJygcRfrfXCtDrgs91fVnzAdDo",
    authDomain: "op-admin-c583f.firebaseapp.com",
    projectId: "op-admin-c583f",
    storageBucket: "op-admin-c583f.firebasestorage.app",
    messagingSenderId: "149898826862",
    appId: "1:149898826862:web:3627cbae30360e557cc27f",
    measurementId: "G-NN7X59N07Z" 
};

// 管理者用プロジェクト初期化
const adminApp = initializeApp(adminFirebaseConfig, "adminApp");
const adminDb = getFirestore(adminApp);

let currentUser = null;
let currentUserPoints = 0;
let activeRewards = [];
let selectedReward = null;

// カメラ・QRスキャン制御用変数
let videoStream = null;
let isScanning = false;
let isProcessingExchange = false;
let animationFrameId = null;
const scanCanvas = document.createElement("canvas");
const scanCtx = scanCanvas.getContext("2d", { willReadFrequently: true });

// 1. ログイン監視
onAuthStateChanged(auth, (user) => {
    if (user) {
        currentUser = user;
        setupQrModalEvents();
        watchUserPoints(user.uid);
        watchRewards();
        watchExchangeTickets(user.uid);
    } else {
        window.location.href = "login.html";
    }
});

// 2. ユーザーの保有ポイントをリアルタイム監視
function watchUserPoints(uid) {
    const userRef = doc(userDb, "users", uid);
    onSnapshot(userRef, (docSnap) => {
        if (docSnap.exists()) {
            const data = docSnap.data();
            currentUserPoints = Number(data.points) || 0;

            const pointsEl = document.getElementById("user-points");
            if (pointsEl) {
                pointsEl.textContent = `${currentUserPoints} pt`;
            }

            renderRewards();
        }
    }, (error) => {
        console.error("ユーザーポイント取得エラー:", error);
    });
}

// 3. 管理者DBの景品一覧をリアルタイム監視
function watchRewards() {
    const q = query(collection(adminDb, "exchanges"), where("active", "==", true));

    onSnapshot(q, (querySnapshot) => {
        const items = [];
        querySnapshot.forEach((docSnap) => {
            items.push({ id: docSnap.id, ...docSnap.data() });
        });

        items.sort((a, b) => (Number(a.points) || 0) - (Number(b.points) || 0));
        activeRewards = items;

        renderRewards();
    }, (error) => {
        console.error("景品一覧取得エラー:", error);
        const listEl = document.getElementById("reward-list");
        if (listEl) {
            listEl.innerHTML = '<p style="text-align: center; color: #EF4444;">景品情報の読み込みに失敗しました</p>';
        }
    });
}

// 4. 景品カードの描画
function renderRewards() {
    const listEl = document.getElementById("reward-list");
    if (!listEl) return;

    if (activeRewards.length === 0) {
        listEl.innerHTML = '<p style="text-align: center; color: #94A3B8;">現在交換できる景品はありません</p>';
        return;
    }

    listEl.innerHTML = "";

    activeRewards.forEach((reward) => {
        const cost = Number(reward.points) || 0;
        const canExchange = currentUserPoints >= cost;
        const shortage = cost - currentUserPoints;

        const mediaHtml = reward.imageUrl
            ? `<img src="${reward.imageUrl}" alt="${reward.title}" class="reward-image">`
            : `<div class="reward-icon-box">🎁</div>`;

        const card = document.createElement("div");
        card.className = "reward-card";
        card.innerHTML = `
            <div class="reward-card-body">
                ${mediaHtml}
                <div class="reward-details">
                    <h3>${reward.title}</h3>
                    <span class="reward-cost">${cost} pt</span>
                    <p class="reward-desc">${reward.description || ""}</p>
                </div>
            </div>
            <button type="button" class="exchange-btn ${canExchange ? "available" : "insufficient"}" ${canExchange ? "" : "disabled"}>
                ${canExchange ? "この景品と交換する" : `あと ${shortage} pt 不足しています`}
            </button>
        `;

        if (canExchange) {
            const btn = card.querySelector(".exchange-btn");
            btn.addEventListener("click", () => openQrScannerModal(reward));
        }

        listEl.appendChild(card);
    });
}

// 5. QRカメラモーダルの開閉とイベント設定
function setupQrModalEvents() {
    const modal = document.getElementById("qr-modal");
    const cancelBtn = document.getElementById("qr-cancel-btn");

    cancelBtn?.addEventListener("click", closeQrScannerModal);
    modal?.addEventListener("click", (e) => {
        if (e.target === modal) closeQrScannerModal();
    });
}

async function openQrScannerModal(reward) {
    selectedReward = reward;
    isProcessingExchange = false;

    const modal = document.getElementById("qr-modal");
    const summaryEl = document.getElementById("qr-target-summary");
    const statusEl = document.getElementById("qr-status-msg");
    const videoEl = document.getElementById("qr-video");

    if (!modal || !summaryEl || !statusEl || !videoEl) return;

    const cost = Number(reward.points) || 0;
    const afterPoints = currentUserPoints - cost;

    summaryEl.innerHTML = `
        交換景品：<strong>${reward.title}</strong><br>
        消費：<strong>${cost} pt</strong>（交換後残高：<strong>${afterPoints} pt</strong>）
    `;

    statusEl.className = "qr-status-msg";
    statusEl.textContent = "カメラを起動しています...";
    modal.classList.add("open");

    try {
        videoStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "environment" },
            audio: false
        });

        videoEl.srcObject = videoStream;
        await videoEl.play();

        statusEl.textContent = "受付の交換用QRコードを枠内に映してください";
        isScanning = true;
        scanQrLoop();

    } catch (error) {
        console.error("カメラ起動エラー:", error);
        statusEl.className = "qr-status-msg error";
        statusEl.textContent = "カメラを起動できませんでした。ブラウザのカメラ許可設定をご確認ください。";
    }
}

function closeQrScannerModal() {
    isScanning = false;
    isProcessingExchange = false;
    selectedReward = null;

    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }

    if (videoStream) {
        videoStream.getTracks().forEach((track) => track.stop());
        videoStream = null;
    }

    const videoEl = document.getElementById("qr-video");
    if (videoEl) {
        videoEl.srcObject = null;
    }

    const modal = document.getElementById("qr-modal");
    if (modal) {
        modal.classList.remove("open");
    }
}

// 6. フレームごとのQRコード解析ループ
function scanQrLoop() {
    if (!isScanning) return;

    const videoEl = document.getElementById("qr-video");
    const statusEl = document.getElementById("qr-status-msg");

    if (videoEl && videoEl.readyState === videoEl.HAVE_ENOUGH_DATA && !isProcessingExchange) {
        scanCanvas.width = videoEl.videoWidth;
        scanCanvas.height = videoEl.videoHeight;
        scanCtx.drawImage(videoEl, 0, 0, scanCanvas.width, scanCanvas.height);

        const imageData = scanCtx.getImageData(0, 0, scanCanvas.width, scanCanvas.height);

        if (typeof window.jsQR === "function") {
            const code = window.jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: "dontInvert"
            });

            if (code && code.data) {
                const scannedText = code.data.trim();

                if (scannedText === EXCHANGE_QR_CODE) {
                    handleValidQrDetected();
                    return;
                } else {
                    if (statusEl) {
                        statusEl.className = "qr-status-msg error";
                        statusEl.textContent = "⚠️ ポイント交換用のQRコードではありません。受付のQRコードをかざしてください。";
                    }
                }
            }
        }
    }

    animationFrameId = requestAnimationFrame(scanQrLoop);
}

// 7. 正しいQRコード読み取り後の交換確定処理
async function handleValidQrDetected() {
    if (isProcessingExchange || !selectedReward || !currentUser) return;
    isProcessingExchange = true;
    isScanning = false;

    const statusEl = document.getElementById("qr-status-msg");
    if (statusEl) {
        statusEl.className = "qr-status-msg success";
        statusEl.textContent = "✅ QRコードを確認しました！交換処理中...";
    }

    const targetReward = selectedReward;

    try {
        await executeExchange(currentUser.uid, targetReward);
        closeQrScannerModal();
        alert(`🎉「${targetReward.title}」との交換が完了しました！\n受付スタッフに画面をご提示のうえ、景品をお受け取りください。`);
    } catch (error) {
        console.error("ポイント交換エラー:", error);
        alert(error.message || "ポイント交換に失敗しました。");
        closeQrScannerModal();
    }
}

// 8. トランザクションによるポイント減算・交換完了記録・ポイント使用履歴の記録
async function executeExchange(uid, reward) {
    const userRef = doc(userDb, "users", uid);
    const ticketRef = doc(collection(userDb, "users", uid, "exchangeTickets"));
    const historyRef = doc(collection(userDb, "users", uid, "point_history"));
    const cost = Number(reward.points) || 0;

    await runTransaction(userDb, async (transaction) => {
        const userSnap = await transaction.get(userRef);
        if (!userSnap.exists()) {
            throw new Error("ユーザー情報が見つかりません。");
        }

        const latestPoints = Number(userSnap.data().points) || 0;
        if (latestPoints < cost) {
            throw new Error("ポイントが不足しています。");
        }

        // ① 保有ポイントを減算
        transaction.update(userRef, {
            points: latestPoints - cost
        });

        // ② 交換完了記録を作成（最初から完了状態にする）
        transaction.set(ticketRef, {
            rewardId: reward.id,
            title: reward.title,
            points: cost,
            used: true,
            exchangedAt: serverTimestamp(),
            usedAt: serverTimestamp()
        });

        // ③ ポイント使用履歴（point_history）にマイナス履歴を追加
        transaction.set(historyRef, {
            title: `景品交換（${reward.title}）`,
            amount: -cost,
            createdAt: serverTimestamp()
        });
    });
}

// 9. 交換済み景品一覧のリアルタイム監視
function watchExchangeTickets(uid) {
    const q = query(
        collection(userDb, "users", uid, "exchangeTickets"),
        orderBy("exchangedAt", "desc")
    );

    onSnapshot(q, (querySnapshot) => {
        const listEl = document.getElementById("ticket-list");
        if (!listEl) return;

        if (querySnapshot.empty) {
            listEl.innerHTML = '<p style="text-align: center; color: #94A3B8; font-size: 0.85rem;">交換済みの景品はありません</p>';
            return;
        }

        listEl.innerHTML = "";
        querySnapshot.forEach((docSnap) => {
            const ticket = docSnap.data();

            let dateText = "たった今";
            if (ticket.exchangedAt?.toDate) {
                const d = ticket.exchangedAt.toDate();
                dateText = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
            }

            const card = document.createElement("div");
            card.className = "ticket-card";
            card.innerHTML = `
                <div class="ticket-info">
                    <h4>${ticket.title}</h4>
                    <p class="ticket-meta">交換日時: ${dateText}（${ticket.points} pt）</p>
                </div>
                <span class="ticket-completed-badge">交換完了</span>
            `;

            listEl.appendChild(card);
        });
    }, (error) => {
        console.error("交換履歴取得エラー:", error);
    });
}