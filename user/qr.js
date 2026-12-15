import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { 
    getFirestore, 
    doc, 
    getDoc, 
    setDoc, 
    updateDoc, 
    serverTimestamp 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { auth, db, updatePointsAndHistory, createReadableDocId } from "./pointUtil.js";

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

const adminApp = initializeApp(adminFirebaseConfig, "adminAppForQrReader");
const adminDb = getFirestore(adminApp);

const DEPT_MASTER = {
    PT: { code: "PT", dept: "PT学科", sub: "理学療法学科" },
    OT: { code: "OT", dept: "OT学科", sub: "作業療法学科" },
    NS: { code: "NS", dept: "NS学科", sub: "看護学科" },
    CW: { code: "CW", dept: "CW学科", sub: "介護福祉学科" },
    IS: { code: "IS", dept: "IS学科", sub: "情報システム学科" }
};

let currentUserId = null;
let html5QrCode = null;

// 1. ログイン状態の確認
onAuthStateChanged(auth, (user) => {
    if (user) {
        currentUserId = user.uid;
        startCamera();
    } else {
        window.location.href = 'login.html';
    }
});

// 2. カメラ起動処理
async function startCamera() {
    if (html5QrCode && html5QrCode.isScanning) {
        try {
            await html5QrCode.stop();
        } catch (e) {
            console.warn("既存カメラ停止時の軽微なエラー:", e);
        }
    }

    html5QrCode = new Html5Qrcode("qr-reader");

    const config = { 
        fps: 10, 
        qrbox: { width: 220, height: 220 } 
    };

    try {
        await html5QrCode.start(
            { facingMode: "environment" },
            config,
            onScanSuccess,
            onScanFailure
        );
    } catch (err) {
        console.warn("facingModeでの起動に失敗。利用可能なカメラIDを検出します:", err);

        try {
            const devices = await Html5Qrcode.getCameras();
            if (devices && devices.length > 0) {
                const backCamera = devices.find(device => {
                    const label = device.label.toLowerCase();
                    return label.includes('back') || label.includes('rear') || label.includes('背面');
                }) || devices[devices.length - 1];

                await html5QrCode.start(
                    backCamera.id,
                    config,
                    onScanSuccess,
                    onScanFailure
                );
            } else {
                throw new Error("利用可能なカメラが見つかりません。");
            }
        } catch (fallbackErr) {
            console.error("カメラ起動の最終エラー:", fallbackErr);
            alert("カメラを起動できませんでした。\nブラウザのカメラ権限を「許可」にするか、HTTPS/localhost環境でアクセスしているかご確認ください。");
        }
    }
}

// 読み取った文字列から学科コード・学科名を判定（文字化けQRにも対応）
function parseQrDepartment(rawText) {
    const cleaned = String(rawText || "").trim().replace(/[“”]/g, '"');
    let rawDept = "";
    let parsedPoints = null;

    try {
        const obj = JSON.parse(cleaned);
        if (obj.dept) rawDept = String(obj.dept).trim();
        if (obj.points) parsedPoints = Number(obj.points);
    } catch (_) {
        // JSONが文字化けで壊れている場合も正規表現で学科コードを救出
        const match = cleaned.match(/"dept"\s*:\s*"([^"]+)"/i) || cleaned.match(/\b(PT|OT|NS|CW|IS)\b/i);
        if (match) {
            rawDept = match[1];
        }
    }

    const upper = rawDept.toUpperCase();
    for (const code of Object.keys(DEPT_MASTER)) {
        if (upper.startsWith(code)) {
            return {
                code: code,
                deptName: DEPT_MASTER[code].dept,
                subName: DEPT_MASTER[code].sub,
                points: parsedPoints
            };
        }
    }

    if (rawDept) {
        return {
            code: upper,
            deptName: rawDept,
            subName: "",
            points: parsedPoints
        };
    }

    return null;
}

// 3. QRコード読み取り成功時処理
async function onScanSuccess(decodedText) {
    if (!decodedText || !decodedText.trim()) {
        return;
    }

    if (html5QrCode && html5QrCode.isScanning) {
        await html5QrCode.stop();
    }

    console.log("🔍 読み取った生のデータ:", decodedText);

    const parsed = parseQrDepartment(decodedText);
    if (!parsed || !parsed.deptName) {
        alert(`❌ 読み取りエラー\n\n学科QRコードとして認識できませんでした。\n【読み取った値】\n"${decodedText}"`);
        window.location.href = 'home.html';
        return;
    }

    if (!currentUserId) return;

    try {
        let getPoints = parsed.points || 50;
        let deptName = parsed.deptName;

        // 管理者DB (qr_codes) から最新のポイント設定を取得
        if (parsed.code) {
            try {
                const qrDocSnap = await getDoc(doc(adminDb, "qr_codes", parsed.code));
                if (qrDocSnap.exists()) {
                    const qrData = qrDocSnap.data();
                    if (qrData.points) getPoints = Number(qrData.points);
                    if (qrData.dept) deptName = qrData.dept;
                }
            } catch (adminReadErr) {
                console.warn("管理者DBのポイント設定取得をスキップ:", adminReadErr);
            }
        }

        const today = new Date();
        const dateStr = `${today.getFullYear()}年${today.getMonth() + 1}月${today.getDate()}日`;

        // ユーザー情報を取得（管理者側の来校履歴に氏名・学校名などを記録するため）
        let userProfile = {};
        try {
            const userSnap = await getDoc(doc(db, "users", currentUserId));
            if (userSnap.exists()) {
                userProfile = userSnap.data();
            }
        } catch (uErr) {
            console.warn("ユーザープロフィール取得エラー:", uErr);
        }

        // ① ユーザー側：ポイント加算＆ポイント履歴に反映
        const historyTitle = `来校ポイント獲得（${deptName}）`;
        await updatePointsAndHistory(currentUserId, historyTitle, getPoints);

        // ユーザー側の最新来校日を更新
        await updateDoc(doc(db, "users", currentUserId), {
            visitDate: dateStr
        });

        // ② 管理者側：来校履歴（visit_history）に反映
        const userName = userProfile.name || "未設定";
        const visitLogId = createReadableDocId(`${userName}_${deptName}`);
        await setDoc(doc(adminDb, "visit_history", visitLogId), {
            userId: currentUserId,
            userName: userName,
            email: userProfile.email || "",
            schoolName: userProfile.schoolName || "",
            grade: userProfile.grade || "",
            deptCode: parsed.code || "",
            dept: deptName,
            points: getPoints,
            visitDate: dateStr,
            createdAt: serverTimestamp()
        });

        alert(`🎉 ご来校ありがとうございます！\n${deptName} で ${getPoints} pt を獲得しました！`);
        window.location.href = 'point.html';

    } catch (error) {
        console.error("ポイント付与・履歴保存エラー:", error);
        alert("ポイントの加算または履歴の記録に失敗しました。");
        window.location.href = 'home.html';
    }
}

// 4. フレーム読み取りエラー用
function onScanFailure(error) {}

// 5. キャンセルボタン押下時のカメラ停止処理
document.addEventListener('DOMContentLoaded', () => {
    const cancelBtn = document.getElementById('cancel-btn');
    if (cancelBtn) {
        cancelBtn.addEventListener('click', async () => {
            if (html5QrCode && html5QrCode.isScanning) {
                await html5QrCode.stop();
            }
        });
    }
});