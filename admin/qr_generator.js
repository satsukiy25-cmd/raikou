import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { 
    getFirestore, 
    collection, 
    doc, 
    setDoc,
    updateDoc, 
    onSnapshot, 
    writeBatch, 
    serverTimestamp 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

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

const adminApp = initializeApp(adminFirebaseConfig, "adminAppForQrGenerator");
const adminDb = getFirestore(adminApp);

const DEFAULT_DEPARTMENTS = [
    { id: "PT", code: "PT", dept: "PT学科", sub: "理学療法学科", points: 50, order: 1 },
    { id: "OT", code: "OT", dept: "OT学科", sub: "作業療法学科", points: 50, order: 2 },
    { id: "NS", code: "NS", dept: "NS学科", sub: "看護学科", points: 50, order: 3 },
    { id: "CW", code: "CW", dept: "CW学科", sub: "介護福祉学科", points: 50, order: 4 },
    { id: "IS", code: "IS", dept: "IS学科", sub: "情報システム学科", points: 50, order: 5 }
];

// ポイント交換用の固定QRデータ
const EXCHANGE_QR_TEXT = "KCR_POINT_EXCHANGE_OK";

let savedQrMap = {};
let savedExchangeData = null;
let activeDisplayedDocId = null;
let isSeedingDefaults = false;
let isSavingExchange = false;

document.addEventListener("DOMContentLoaded", () => {
    watchSavedQrCodes();
    setupEvents();
});

// 半角英数字のみの固定ペイロード（文字化け防止・毎回同一データ）
function buildFixedDeptPayload(deptCode) {
    return JSON.stringify({ dept: String(deptCode || "").trim().toUpperCase() });
}

// 初回保存用にQRコード画像をPNGのDataURLとして生成
function generateQrPngDataUrl(rawText, size = 300) {
    const tempDiv = document.createElement("div");
    new QRCode(tempDiv, {
        text: rawText,
        width: size,
        height: size,
        colorDark: "#17243A",
        colorLight: "#FFFFFF",
        correctLevel: QRCode.CorrectLevel.M
    });

    const canvas = tempDiv.querySelector("canvas");
    if (canvas) {
        return canvas.toDataURL("image/png");
    }

    const img = tempDiv.querySelector("img");
    return img ? img.src : "";
}

// 1. 管理者DB (qr_codes) を監視してプルダウンと表示を更新
function watchSavedQrCodes() {
    const selectEl = document.getElementById("dept-select");
    const genBtn = document.getElementById("generate-qr-btn");

    onSnapshot(collection(adminDb, "qr_codes"), async (snapshot) => {
        if (snapshot.empty && !isSeedingDefaults) {
            isSeedingDefaults = true;
            await seedDefaultQrCodes();
            isSeedingDefaults = false;
            return;
        }

        const items = [];
        const newMap = {};
        let exchangeDoc = null;

        snapshot.forEach((docSnap) => {
            const data = { id: docSnap.id, ...docSnap.data() };
            if (docSnap.id === "EXCHANGE" || data.type === "exchange") {
                exchangeDoc = data;
                return;
            }
            items.push(data);
            newMap[docSnap.id] = data;
        });

        items.sort((a, b) => (Number(a.order) || 999) - (Number(b.order) || 999));
        savedQrMap = newMap;
        savedExchangeData = exchangeDoc;

        if (selectEl) {
            const prevSelected = selectEl.value;
            selectEl.innerHTML = '<option value="">-- 学科を選択してください --</option>';

            items.forEach((item) => {
                const opt = document.createElement("option");
                opt.value = item.id;
                const baseLabel = item.sub ? `${item.dept}（${item.sub}）` : item.dept;
                const badge = item.qrImageUrl ? "【DB保存済】" : "【未生成】";
                opt.textContent = `${baseLabel} ${badge}`;
                selectEl.appendChild(opt);
            });

            if (prevSelected && savedQrMap[prevSelected]) {
                selectEl.value = prevSelected;
            }
        }

        if (genBtn) {
            genBtn.disabled = false;
        }

        // すでに選択・表示中の学科があればDB保存済み画像をそのまま表示
        if (activeDisplayedDocId && savedQrMap[activeDisplayedDocId]?.qrImageUrl) {
            renderSavedQrCard(savedQrMap[activeDisplayedDocId]);
        }

        // 受付用・景品交換QRの読み込み（未保存なら初回のみ生成＆保存）
        await ensureAndRenderExchangeQr(exchangeDoc);

    }, (error) => {
        console.error("QRコードDB取得エラー:", error);
        if (selectEl) {
            selectEl.innerHTML = '<option value="">データベース読み込みエラー</option>';
        }
        const resultCard = document.getElementById("qr-result-card");
        if (resultCard) {
            resultCard.innerHTML = `<p class="warning-placeholder">データベースの読み込みに失敗しました（${escapeHtml(error.message)}）</p>`;
        }
    });
}

async function seedDefaultQrCodes() {
    const batch = writeBatch(adminDb);
    DEFAULT_DEPARTMENTS.forEach((item) => {
        const ref = doc(adminDb, "qr_codes", item.id);
        batch.set(ref, {
            code: item.code,
            dept: item.dept,
            sub: item.sub,
            points: item.points,
            payload: buildFixedDeptPayload(item.code),
            qrImageUrl: "",
            order: item.order,
            updatedAt: serverTimestamp()
        });
    });
    await batch.commit();
}

function showSelectWarning() {
    const selectEl = document.getElementById("dept-select");
    const errorMsgEl = document.getElementById("select-error-msg");
    const resultCard = document.getElementById("qr-result-card");

    selectEl?.classList.add("is-error");
    errorMsgEl?.classList.add("visible");
    selectEl?.focus();

    if (resultCard) {
        resultCard.innerHTML = `
            <p class="warning-placeholder">
                ⚠️ 学科が選択されていません。<br>
                上のメニューバーから学科を選択してください。
            </p>
        `;
    }
}

function clearSelectWarning() {
    const selectEl = document.getElementById("dept-select");
    const errorMsgEl = document.getElementById("select-error-msg");

    selectEl?.classList.remove("is-error");
    errorMsgEl?.classList.remove("visible");
}

function setupEvents() {
    const selectEl = document.getElementById("dept-select");
    const genBtn = document.getElementById("generate-qr-btn");

    selectEl?.addEventListener("change", () => {
        if (selectEl.value) {
            clearSelectWarning();
        }
    });

    // 「QRコード生成」ボタン：DBに保存済みなら使い回し、未保存なら初回のみ生成＆DB保存
    genBtn?.addEventListener("click", async () => {
        const selectedId = selectEl?.value || "";

        if (!selectedId) {
            activeDisplayedDocId = null;
            showSelectWarning();
            return;
        }

        clearSelectWarning();

        const targetData = savedQrMap[selectedId];
        if (!targetData) {
            const resultCard = document.getElementById("qr-result-card");
            if (resultCard) {
                resultCard.innerHTML = '<p class="warning-placeholder">⚠️ 選択した学科のデータが見つかりませんでした。</p>';
            }
            return;
        }

        activeDisplayedDocId = selectedId;

        // ① すでにDBにQR画像が保存されていれば、再生成せずそのまま使い回す
        if (targetData.qrImageUrl) {
            renderSavedQrCard(targetData);
            return;
        }

        // ② まだDBに保存されていない場合のみ、1回だけ生成してDBへ保存する
        genBtn.disabled = true;
        genBtn.textContent = "生成・保存中...";

        try {
            const deptCode = targetData.code || targetData.id;
            const fixedPayload = buildFixedDeptPayload(deptCode);
            const dataUrl = generateQrPngDataUrl(fixedPayload, 300);

            await updateDoc(doc(adminDb, "qr_codes", selectedId), {
                payload: fixedPayload,
                qrImageUrl: dataUrl,
                updatedAt: serverTimestamp()
            });
        } catch (err) {
            console.error("QRコード初回保存エラー:", err);
            alert("QRコードの保存に失敗しました: " + err.message);
        } finally {
            genBtn.disabled = false;
            genBtn.textContent = "QRコード生成";
        }
    });

    document.getElementById("save-exchange-qr-btn")?.addEventListener("click", () => {
        const box = document.getElementById("exchange-qr-box");
        if (box) {
            downloadLabeledQrPng(box, "ポイント景品交換", "受付専用QRコード", "受付用_景品交換QR.png");
        }
    });

    document.getElementById("print-exchange-qr-btn")?.addEventListener("click", () => {
        document.body.classList.add("exchange-print-mode");
        window.print();
        document.body.classList.remove("exchange-print-mode");
    });
}

// DBに保存済みのQRコード画像を表示（QRコードの下に学科名を記載）
function renderSavedQrCard(item) {
    const resultCard = document.getElementById("qr-result-card");
    if (!resultCard) return;

    const points = Number(item.points) || 50;

    let statusText = "データベース保存済みQRコードを使用中";
    if (item.updatedAt?.toDate) {
        const d = item.updatedAt.toDate();
        statusText = `DB保存済みQRコード（初回作成: ${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}）`;
    }

    resultCard.innerHTML = `
        <span class="qr-dept-badge">${escapeHtml(item.code || "QR")}</span>
        <div class="qr-sheet">
            <div class="qr-box" id="target-qr-box">
                <img src="${item.qrImageUrl}" alt="${escapeHtml(item.dept)} QRコード">
            </div>
            <p class="qr-bottom-title">${escapeHtml(item.dept)}</p>
            ${item.sub ? `<p class="qr-bottom-sub">${escapeHtml(item.sub)}</p>` : ""}
        </div>
        <div class="qr-points-row">
            <span>獲得ポイント：+${points} pt</span>
            <button type="button" class="edit-pt-link" id="edit-target-pt-btn">変更</button>
        </div>
        <div class="qr-db-status">✔ ${statusText}</div>
        <div class="qr-result-actions">
            <button type="button" class="btn-save-img" id="save-target-qr-btn">📥 画像を保存</button>
            <button type="button" class="btn-print-one" id="print-target-qr-btn">🖨️ 印刷する</button>
        </div>
    `;

    const qrBox = document.getElementById("target-qr-box");

    document.getElementById("save-target-qr-btn")?.addEventListener("click", () => {
        downloadLabeledQrPng(qrBox, item.dept, item.sub || "", `来校QR_${item.dept}.png`);
    });

    document.getElementById("print-target-qr-btn")?.addEventListener("click", () => {
        document.body.classList.remove("exchange-print-mode");
        window.print();
    });

    // ポイント変更時もQRコード画像は作り直さず、ポイント数値だけを更新
    document.getElementById("edit-target-pt-btn")?.addEventListener("click", async () => {
        const input = prompt(`「${item.dept}」の獲得ポイントを入力してください（現在: ${points} pt）`, String(points));
        if (input === null) return;
        const newPt = Number(input);
        if (!newPt || newPt < 1) {
            alert("1以上の数値を入力してください。");
            return;
        }
        try {
            await updateDoc(doc(adminDb, "qr_codes", item.id), {
                points: newPt
            });
        } catch (err) {
            console.error("ポイント更新エラー:", err);
            alert("更新に失敗しました: " + err.message);
        }
    });
}

// 受付用・景品交換QRもDBに保存済みなら使い回し、未保存なら初回のみ生成＆DB保存
async function ensureAndRenderExchangeQr(exchangeDoc) {
    const box = document.getElementById("exchange-qr-box");
    if (!box) return;

    if (exchangeDoc?.qrImageUrl) {
        box.innerHTML = `<img src="${exchangeDoc.qrImageUrl}" alt="ポイント景品交換 QRコード">`;
        return;
    }

    if (isSavingExchange) return;
    isSavingExchange = true;

    try {
        const dataUrl = generateQrPngDataUrl(EXCHANGE_QR_TEXT, 300);
        box.innerHTML = `<img src="${dataUrl}" alt="ポイント景品交換 QRコード">`;

        await setDoc(doc(adminDb, "qr_codes", "EXCHANGE"), {
            type: "exchange",
            dept: "ポイント景品交換",
            payload: EXCHANGE_QR_TEXT,
            qrImageUrl: dataUrl,
            updatedAt: serverTimestamp()
        }, { merge: true });
    } catch (err) {
        console.error("景品交換QR保存エラー:", err);
    } finally {
        isSavingExchange = false;
    }
}

// QRコードの下に学科名を記載したPNG画像を生成してダウンロード
function downloadLabeledQrPng(qrContainer, deptTitle, deptSub, filename) {
    const sourceImg = qrContainer.querySelector("img");
    if (!sourceImg || !sourceImg.src) return;

    const img = new Image();
    img.onload = () => {
        const outCanvas = document.createElement("canvas");
        const width = 420;
        const height = 470;
        outCanvas.width = width;
        outCanvas.height = height;

        const ctx = outCanvas.getContext("2d");

        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, width, height);

        ctx.strokeStyle = "#CBD5E1";
        ctx.lineWidth = 4;
        ctx.strokeRect(12, 12, width - 24, height - 24);

        const qrSize = 300;
        const qrX = (width - qrSize) / 2;
        const qrY = 36;
        ctx.drawImage(img, qrX, qrY, qrSize, qrSize);

        ctx.fillStyle = "#0F172A";
        ctx.font = "bold 32px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(deptTitle, width / 2, 385);

        if (deptSub) {
            ctx.fillStyle = "#475569";
            ctx.font = "bold 20px sans-serif";
            ctx.fillText(deptSub, width / 2, 422);
        }

        const link = document.createElement("a");
        link.href = outCanvas.toDataURL("image/png");
        link.download = filename;
        link.click();
    };
    img.src = sourceImg.src;
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}