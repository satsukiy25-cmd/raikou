import { auth, db } from "./adminUtil.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { 
    collection, 
    doc, 
    setDoc, 
    getDocs, 
    updateDoc, 
    deleteDoc, 
    serverTimestamp,
    query,
    orderBy 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// イベントデータをIDごとに保持するマップ
let eventsMap = {};

// 今日の日付文字列（YYYY-MM-DD・ローカル時間）を取得
function getTodayDateString() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

// 日付文字列を YYYY-MM-DD に正規化（スラッシュ区切りやゼロなし表記にも対応）
function normalizeDateString(rawDate) {
    if (!rawDate) return "";
    const str = String(rawDate).trim().replace(/\//g, "-");
    const match = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!match) return str;
    return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}

// 期限切れ判定（開催日が今日より前なら true）
function checkIsExpired(rawDate, todayStr) {
    const normalized = normalizeDateString(rawDate);
    if (!normalized) return false;
    return normalized < todayStr;
}

// 1. ログインチェック & 初期読み込み
onAuthStateChanged(auth, (user) => {
    setupModalEvents();
    loadEvents();

    // 画面を開きっぱなしにして日付をまたいだ場合も1分ごとに自動チェック
    setInterval(() => {
        loadEvents();
    }, 60 * 1000);
});

// 2. イベント一覧取得（期日過ぎは自動で active: false に更新）
async function loadEvents() {
    const listEl = document.getElementById('event-list');
    if (!listEl) return;

    try {
        const q = query(collection(db, "events"), orderBy("createdAt", "desc"));
        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) {
            listEl.innerHTML = '<p style="text-align: center; color: #94A3B8;">登録されているイベントはありません。</p>';
            return;
        }

        const todayStr = getTodayDateString();
        const autoClosePromises = [];
        const items = [];

        querySnapshot.forEach((docSnap) => {
            const data = docSnap.data();
            const id = docSnap.id;
            const isExpired = checkIsExpired(data.date, todayStr);
            let isActive = data.active !== false;

            // 期日を過ぎていて active が true のままなら自動で false に更新
            if (isExpired && isActive) {
                isActive = false;
                autoClosePromises.push(
                    updateDoc(doc(db, "events", id), {
                        active: false,
                        updatedAt: serverTimestamp()
                    })
                );
            }

            items.push({ id, ...data, active: isActive, isExpired });
        });

        // 自動非表示のFirestore更新を完了させる
        if (autoClosePromises.length > 0) {
            await Promise.all(autoClosePromises);
        }

        listEl.innerHTML = '';
        eventsMap = {};

        items.forEach((item) => {
            eventsMap[item.id] = item;

            const statusLabel = item.active
                ? '● 受付中（公開中）'
                : (item.isExpired ? '○ 終了（期日経過・自動非表示）' : '○ 終了（非表示）');

            const card = document.createElement('div');
            card.className = 'event-item';
            card.innerHTML = `
                <div class="event-info">
                    <h3>
                        ${item.title} 
                        ${item.isNew ? '<span class="badge-new">🔥 NEW</span>' : ''}
                    </h3>
                    <p>開催日: ${item.date}</p>
                    <p style="white-space: pre-wrap;">${item.description || ''}</p>
                    <span class="${item.active ? 'badge-active' : 'badge-disabled'}">
                        ${statusLabel}
                    </span>
                </div>
                <div class="event-actions">
                    <button type="button" class="edit-btn" data-id="${item.id}">編集</button>
                    <button type="button" class="toggle-btn" data-id="${item.id}" data-active="${item.active}" data-expired="${item.isExpired}">
                        ${item.active ? '終了にする' : '受付中にする'}
                    </button>
                    <button type="button" class="delete-btn" data-id="${item.id}" data-title="${item.title}">削除</button>
                </div>
            `;
            listEl.appendChild(card);
        });

        setupListButtonEvents();

    } catch (error) {
        console.error("イベント読み込みエラー:", error);
        listEl.innerHTML = '<p style="text-align: center; color: #EF4444;">データの読み込みに失敗しました。</p>';
    }
}

// 3. イベント新規追加
document.getElementById('add-event-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();

    const title = document.getElementById('event-title').value.trim();
    const date = document.getElementById('event-date').value;
    const description = document.getElementById('event-desc').value.trim();
    const isNew = document.getElementById('event-is-new').checked;

    const todayStr = getTodayDateString();
    const isFutureOrToday = !checkIsExpired(date, todayStr);

    const now = new Date();
    const customDocId = now.getFullYear().toString() +
        String(now.getMonth() + 1).padStart(2, '0') +
        String(now.getDate()).padStart(2, '0') + '_' +
        String(now.getHours()).padStart(2, '0') +
        String(now.getMinutes()).padStart(2, '0') +
        String(now.getSeconds()).padStart(2, '0');

    try {
        await setDoc(doc(db, "events", customDocId), {
            title,
            date,
            description,
            isNew,
            active: isFutureOrToday,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        });

        alert(
            isFutureOrToday
                ? `イベント「${title}」を追加しました！`
                : `イベント「${title}」を登録しました（過去日のため自動的に非表示となっています）。`
        );
        e.target.reset();
        await loadEvents();

    } catch (error) {
        console.error("イベント追加エラー:", error);
        alert("イベントの登録に失敗しました。");
    }
});

// 4. 一覧内のボタン操作（編集・ステータス変更・削除）
function setupListButtonEvents() {
    document.querySelectorAll('.edit-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const id = e.currentTarget.getAttribute('data-id');
            const eventData = eventsMap[id];
            if (eventData) {
                openEditModal(eventData);
            }
        });
    });

    document.querySelectorAll('.toggle-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const id = e.currentTarget.getAttribute('data-id');
            const currentActive = e.currentTarget.getAttribute('data-active') === 'true';
            const isExpired = e.currentTarget.getAttribute('data-expired') === 'true';

            if (!currentActive && isExpired) {
                alert("開催日がすでに過ぎているため、公開できません。\n再公開する場合は「編集」から開催日を今日以降に変更してください。");
                return;
            }

            try {
                await updateDoc(doc(db, "events", id), {
                    active: !currentActive,
                    updatedAt: serverTimestamp()
                });
                await loadEvents();
            } catch (error) {
                console.error("更新エラー:", error);
            }
        });
    });

    document.querySelectorAll('.delete-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const id = e.currentTarget.getAttribute('data-id');
            const title = e.currentTarget.getAttribute('data-title');

            if (!confirm(`【確認】\n「${title}」を削除しますか？`)) return;

            try {
                await deleteDoc(doc(db, "events", id));
                await loadEvents();
            } catch (error) {
                console.error("削除エラー:", error);
            }
        });
    });
}

// 5. 編集モーダルを開く
function openEditModal(eventData) {
    const modal = document.getElementById('edit-modal');
    if (!modal) return;

    document.getElementById('edit-event-id').value = eventData.id;
    document.getElementById('edit-event-title').value = eventData.title || '';
    document.getElementById('edit-event-date').value = normalizeDateString(eventData.date);
    document.getElementById('edit-event-desc').value = eventData.description || '';
    document.getElementById('edit-event-is-new').checked = Boolean(eventData.isNew);

    modal.classList.add('open');
}

// 6. 編集モーダルの閉じる処理 & 保存処理
function setupModalEvents() {
    const modal = document.getElementById('edit-modal');
    const closeBtn = document.getElementById('close-modal-btn');
    const editForm = document.getElementById('edit-event-form');

    const closeModal = () => {
        if (modal) modal.classList.remove('open');
    };

    closeBtn?.addEventListener('click', closeModal);

    modal?.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeModal();
        }
    });

    editForm?.addEventListener('submit', async (e) => {
        e.preventDefault();

        const id = document.getElementById('edit-event-id').value;
        const title = document.getElementById('edit-event-title').value.trim();
        const date = document.getElementById('edit-event-date').value;
        const description = document.getElementById('edit-event-desc').value.trim();
        const isNew = document.getElementById('edit-event-is-new').checked;

        if (!id) return;

        const todayStr = getTodayDateString();
        const isFutureOrToday = !checkIsExpired(date, todayStr);

        try {
            await updateDoc(doc(db, "events", id), {
                title,
                date,
                description,
                isNew,
                active: isFutureOrToday,
                updatedAt: serverTimestamp()
            });

            alert(`イベント「${title}」を更新しました！`);
            closeModal();
            await loadEvents();

        } catch (error) {
            console.error("イベント更新エラー:", error);
            alert("イベントの更新に失敗しました。");
        }
    });
}