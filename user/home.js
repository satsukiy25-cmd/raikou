import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { 
    getFirestore, 
    doc, 
    getDoc, 
    updateDoc,
    collection, 
    onSnapshot 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// 1. ユーザー用 Firebase 設定 (openschool-aabd6)
const userFirebaseConfig = {
  apiKey: "AIzaSyDfv_LL7WFRaAEfr8Y16kSngnTZqjIXZnI",
  authDomain: "openschool-aabd6.firebaseapp.com",
  projectId: "openschool-aabd6",
  storageBucket: "openschool-aabd6.firebasestorage.app",
  messagingSenderId: "556217312192",
  appId: "1:556217312192:web:4c6f8d454faa72ed1cde25",
  measurementId: "G-M3WP59K8H9"
};

// 2. 管理者用 Firebase 設定 (op-admin-c583f)
const adminFirebaseConfig = {
    apiKey: "AIzaSyDissDMuJJygcRfrfXCtDrgs91fVnzAdDo",
    authDomain: "op-admin-c583f.firebaseapp.com",
    projectId: "op-admin-c583f",
    storageBucket: "op-admin-c583f.firebasestorage.app",
    messagingSenderId: "149898826862",
    appId: "1:149898826862:web:3627cbae30360e557cc27f",
    measurementId: "G-NN7X59N07Z" 
};

// 各プロジェクトの初期化
const userApp = initializeApp(userFirebaseConfig);
const adminApp = initializeApp(adminFirebaseConfig, "adminApp");

const auth = getAuth(userApp);
const userDb = getFirestore(userApp);   // ユーザー情報用DB
const adminDb = getFirestore(adminApp); // イベント管理用DB

// 現在のアバター選択状態（モーダル編集用）
let currentUserUid = null;
let savedAvatar = { type: "emoji", value: "👤" };
let draftAvatar = { type: "emoji", value: "👤" };

// ==========================================
// 今日の日付文字列（YYYY-MM-DD・ローカル時間）を取得
// ==========================================
function getTodayDateString() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

// ==========================================
// Firestore Timestamp を "YYYY/MM/DD HH:mm" に変換
// ==========================================
function formatEventTimestamp(ts) {
    if (!ts) return null;
    const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
    if (Number.isNaN(d.getTime())) return null;

    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}/${mm}/${dd} ${hh}:${min}`;
}

// ==========================================
// イベント一覧ヘッダーの「最終更新日時」を更新
// ==========================================
function updateEventsLastUpdated(allEvents) {
    const label = document.getElementById("events-last-updated");
    if (!label) return;

    let latestMillis = 0;
    let latestTs = null;

    allEvents.forEach((ev) => {
        const ts = ev.updatedAt || ev.createdAt;
        if (!ts) return;
        const ms = typeof ts.toMillis === "function" ? ts.toMillis() : new Date(ts).getTime();
        if (ms > latestMillis) {
            latestMillis = ms;
            latestTs = ts;
        }
    });

    const formatted = formatEventTimestamp(latestTs);
    label.textContent = formatted ? `最終更新: ${formatted}` : "";
}

// ==========================================
// 現在の日本の年度（4月1日切り替え）を取得
// 1月〜3月は前年が年度、4月〜12月は当年が年度
// ==========================================
function getCurrentFiscalYear() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    return month >= 4 ? year : year - 1;
}

// ==========================================
// 学年の自動進級計算（4月1日を迎えた回数分繰り上げ）
// ==========================================
function promoteGrade(currentGrade, diffYears) {
    if (!currentGrade || diffYears <= 0) return currentGrade;

    const tableWithHighSchool = ["高校1年生", "高校2年生", "高校3年生", "社会人・既卒"];
    const tableShort = ["1年生", "2年生", "3年生", "社会人・既卒"];
    const g = currentGrade.trim();

    if (["高校1年生", "高校1年", "高1"].includes(g)) {
        return tableWithHighSchool[Math.min(0 + diffYears, 3)];
    }
    if (["高校2年生", "高校2年", "高2"].includes(g)) {
        return tableWithHighSchool[Math.min(1 + diffYears, 3)];
    }
    if (["高校3年生", "高校3年", "高3"].includes(g)) {
        return "社会人・既卒";
    }
    if (["1年生", "1年"].includes(g)) {
        return tableShort[Math.min(0 + diffYears, 3)];
    }
    if (["2年生", "2年"].includes(g)) {
        return tableShort[Math.min(1 + diffYears, 3)];
    }
    if (["3年生", "3年"].includes(g)) {
        return "社会人・既卒";
    }

    return currentGrade;
}

// ==========================================
// 年度が変わっていればFirestoreの学年を自動更新し最新値を返す
// ==========================================
async function syncUserGrade(userRef, data) {
    const currentFY = getCurrentFiscalYear();
    const savedGrade = data.grade || "";

    let baseFY = data.gradeFiscalYear;
    if (typeof baseFY !== "number") {
        if (data.createdAt && typeof data.createdAt.toDate === "function") {
            const created = data.createdAt.toDate();
            const y = created.getFullYear();
            const m = created.getMonth() + 1;
            baseFY = m >= 4 ? y : y - 1;
        } else {
            baseFY = currentFY;
        }
    }

    const diffYears = currentFY - baseFY;

    if (diffYears > 0 && savedGrade) {
        const updatedGrade = promoteGrade(savedGrade, diffYears);
        await updateDoc(userRef, {
            grade: updatedGrade,
            gradeFiscalYear: currentFY
        });
        return updatedGrade;
    }

    if (typeof data.gradeFiscalYear !== "number" && savedGrade) {
        await updateDoc(userRef, {
            gradeFiscalYear: currentFY
        });
    }

    return savedGrade;
}

// ==========================================
// アバター表示の描画処理
// ==========================================
function renderAvatarToElement(targetEl, avatar) {
    if (!targetEl) return;
    if (avatar && avatar.type === "image" && avatar.value) {
        targetEl.innerHTML = `<img src="${avatar.value}" alt="ユーザーアイコン">`;
    } else {
        targetEl.textContent = (avatar && avatar.value) ? avatar.value : "👤";
    }
}

// ==========================================
// 選択画像を160x160の軽量JPEG（DataURL）に圧縮リサイズ
// ==========================================
function resizeImageToDataUrl(file, maxSize = 160) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (event) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement("canvas");
                canvas.width = maxSize;
                canvas.height = maxSize;
                const ctx = canvas.getContext("2d");

                // 中央基準で正方形にクロップ描画
                const minSide = Math.min(img.width, img.height);
                const sx = (img.width - minSide) / 2;
                const sy = (img.height - minSide) / 2;

                ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, maxSize, maxSize);
                const compressedDataUrl = canvas.toDataURL("image/jpeg", 0.8);
                resolve(compressedDataUrl);
            };
            img.onerror = reject;
            img.src = event.target.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

// ==========================================
// アイコン変更モーダルのイベント設定
// ==========================================
function setupAvatarModalEvents() {
    const openBtn = document.getElementById("open-avatar-modal-btn");
    const modal = document.getElementById("avatar-modal");
    const closeBtn = document.getElementById("avatar-modal-close-btn");
    const previewEl = document.getElementById("avatar-preview-circle");
    const emojiGrid = document.getElementById("preset-emoji-grid");
    const fileInput = document.getElementById("avatar-file-input");
    const saveBtn = document.getElementById("avatar-save-btn");

    if (!openBtn || !modal) return;

    const updatePreviewAndSelection = () => {
        renderAvatarToElement(previewEl, draftAvatar);
        document.querySelectorAll(".preset-emoji-btn").forEach((btn) => {
            const isSelected = draftAvatar.type === "emoji" && btn.dataset.emoji === draftAvatar.value;
            btn.classList.toggle("selected", isSelected);
        });
    };

    const closeModal = () => {
        modal.style.display = "none";
    };

    openBtn.addEventListener("click", () => {
        draftAvatar = { ...savedAvatar };
        if (fileInput) fileInput.value = "";
        updatePreviewAndSelection();
        modal.style.display = "flex";
    });

    closeBtn?.addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
    });

    // プリセット絵文字ボタン選択
    emojiGrid?.addEventListener("click", (e) => {
        const btn = e.target.closest(".preset-emoji-btn");
        if (!btn) return;
        draftAvatar = {
            type: "emoji",
            value: btn.dataset.emoji
        };
        updatePreviewAndSelection();
    });

    // スマホ画像ファイル選択
    fileInput?.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
            const dataUrl = await resizeImageToDataUrl(file, 160);
            draftAvatar = {
                type: "image",
                value: dataUrl
            };
            updatePreviewAndSelection();
        } catch (err) {
            console.error("画像読み込みエラー:", err);
            alert("画像の読み込みに失敗しました。別の画像をお試しください。");
        }
    });

    // 保存ボタン押下時
    saveBtn?.addEventListener("click", async () => {
        if (!currentUserUid) return;
        saveBtn.disabled = true;
        saveBtn.textContent = "保存中...";

        try {
            const userRef = doc(userDb, "users", currentUserUid);
            await updateDoc(userRef, {
                avatarType: draftAvatar.type,
                avatarValue: draftAvatar.value
            });

            savedAvatar = { ...draftAvatar };
            renderAvatarToElement(document.getElementById("user-avatar-display"), savedAvatar);
            closeModal();
        } catch (error) {
            console.error("アイコン保存エラー:", error);
            alert("アイコンの保存に失敗しました。通信環境をご確認のうえ再度お試しください。");
        } finally {
            saveBtn.disabled = false;
            saveBtn.textContent = "このアイコンに決定する";
        }
    });
}

// ログイン状態の監視
onAuthStateChanged(auth, async (user) => {
    if (user) {
        currentUserUid = user.uid;

        // モーダル設定
        setupModalEvents();
        setupAvatarModalEvents();

        // ① 管理者DBのイベント情報をリアルタイムで監視・自動描画
        loadHomeEvents();

        // ② ユーザーDBからプロフィール・アイコン・ポイントを取得
        try {
            const userRef = doc(userDb, "users", user.uid);
            const userSnap = await getDoc(userRef);

            if (userSnap.exists()) {
                const data = userSnap.data();

                // 保存済みアイコンを反映
                savedAvatar = {
                    type: data.avatarType || "emoji",
                    value: data.avatarValue || "👤"
                };
                renderAvatarToElement(document.getElementById("user-avatar-display"), savedAvatar);

                // 4月1日経過チェック＆自動進級処理
                const latestGrade = await syncUserGrade(userRef, data);

                // 氏名
                const userNameElement = document.getElementById('user-name');
                if (userNameElement) {
                    userNameElement.textContent = `${data.name || 'ゲスト'} 様`;
                }

                // 学校名
                const userSchoolElement = document.getElementById('user-school');
                if (userSchoolElement) {
                    userSchoolElement.textContent = data.school || data.schoolName || '学校名未登録';
                }

                // 学年
                const userGradeElement = document.getElementById('user-grade');
                if (userGradeElement) {
                    userGradeElement.textContent = latestGrade ? ` ${latestGrade}` : '';
                }

                // ポイント
                const userPointsElement = document.getElementById('user-points');
                if (userPointsElement && data.points !== undefined) {
                    userPointsElement.textContent = `${data.points} pt`;
                }
            }
        } catch (error) {
            console.error("ユーザー情報の取得失敗:", error);
        }
    } else {
        window.location.href = 'login.html';
    }
});

// イベントのリアルタイム取得・描画処理（onSnapshot使用・期日過ぎは自動非表示）
function loadHomeEvents() {
    const listContainer = document.getElementById('home-event-list');
    if (!listContainer) return;

    const eventsRef = collection(adminDb, "events");

    onSnapshot(eventsRef, (querySnapshot) => {
        const todayStr = getTodayDateString();
        const allEvents = [];
        const visibleEvents = [];

        querySnapshot.forEach(docSnap => {
            const data = docSnap.data();
            const item = { id: docSnap.id, ...data };
            allEvents.push(item);

            // 公開中（active === true）かつ開催日が今日以降のものだけを表示対象にする
            if (data.active === true && (!data.date || data.date >= todayStr)) {
                visibleEvents.push(item);
            }
        });

        // 全イベントの最新更新日時をヘッダーに反映
        updateEventsLastUpdated(allEvents);

        if (visibleEvents.length === 0) {
            listContainer.innerHTML = `
                <li class="event-item" style="justify-content: center; color: #94A3B8;">
                    現在予定されているイベントはありません
                </li>
            `;
            return;
        }

        // 開催日が近い順（同じ日の場合は作成日時が新しい順）にソート
        visibleEvents.sort((a, b) => {
            const dateA = a.date || "9999-99-99";
            const dateB = b.date || "9999-99-99";
            if (dateA !== dateB) {
                return dateA.localeCompare(dateB);
            }
            const timeA = a.createdAt?.seconds || 0;
            const timeB = b.createdAt?.seconds || 0;
            return timeB - timeA;
        });

        listContainer.innerHTML = '';
        visibleEvents.forEach(event => {
            const li = document.createElement('li');
            li.className = 'event-item';
            li.style.cursor = 'pointer';
            
            li.innerHTML = `
                <time class="event-time" datetime="${event.date}">📅 ${event.date}</time>
                <div class="event-info">
                    <strong>
                        ${event.title} 
                        ${event.isNew ? '<span style="color:#EF4444; font-size:0.75rem; font-weight:bold;">🔥 NEW</span>' : ''}
                    </strong>
                    <small>${event.description || ''}</small>
                </div>
            `;

            li.addEventListener('click', () => {
                openEventModal(event);
            });

            listContainer.appendChild(li);
        });
    }, (error) => {
        console.error("イベントリアルタイム取得エラー:", error);
        listContainer.innerHTML = `
            <li class="event-item" style="justify-content: center; color: #EF4444;">
                データの読み込みに失敗しました
            </li>
        `;
    });
}

// イベント詳細モーダルを開く処理
function openEventModal(event) {
    const modal = document.getElementById('event-modal');
    if (!modal) return;

    document.getElementById('modal-event-date').textContent = `📅 ${event.date || ''}`;
    document.getElementById('modal-event-title').textContent = event.title || '無題のイベント';
    document.getElementById('modal-event-desc').textContent = event.description || '詳細情報はありません。';

    modal.style.display = 'flex';
}

// イベント詳細モーダルの閉じる処理登録
function setupModalEvents() {
    const modal = document.getElementById('event-modal');
    const closeBtn = document.getElementById('modal-close-btn');
    const okBtn = document.getElementById('modal-ok-btn');

    const closeModal = () => {
        if (modal) modal.style.display = 'none';
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (okBtn) okBtn.addEventListener('click', closeModal);

    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    }
}

// ログアウト処理
window.logout = async function() {
    if (confirm("ログアウトしますか？")) {
        try {
            await signOut(auth);
            window.location.href = 'login.html';
        } catch (error) {
            console.error("ログアウト処理エラー:", error);
            alert("ログアウトに失敗しました。");
        }
    }
};