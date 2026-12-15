import { auth, getUserPointData } from "./pointUtil.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

// 1. ログイン状態の確認
onAuthStateChanged(auth, async (user) => {
    if (user) {
        console.log("ログイン確認成功 UID:", user.uid);
        await renderPointPage(user.uid);
    } else {
        console.warn("未ログインのため login.html へ遷移します");
        alert("ログイン状態が確認できません。ログイン画面へ戻ります。");
        window.location.href = 'login.html';
    }
});

// 2. ポイントおよび履歴データの描画処理
async function renderPointPage(uid) {
    const pointsVal = document.getElementById('user-points');
    const historyList = document.getElementById('history-list');

    try {
        // pointUtil.js からデータを取得（createdAt の降順＝新しい順）
        const data = await getUserPointData(uid);
        
        const points = (data && data.points !== undefined) ? data.points : 0;
        const allHistory = (data && data.historyList) ? data.historyList : [];

        // 直近10件のみ抽出
        const historyData = allHistory.slice(0, 10);

        // ポイント数を画面に反映
        if (pointsVal) pointsVal.textContent = `${points} pt`;

        if (!historyList) return;

        // 履歴がない場合
        if (historyData.length === 0) {
            historyList.innerHTML = '<li class="empty-msg">まだポイント履歴はありません</li>';
            return;
        }

        // 履歴一覧を描画
        historyList.innerHTML = '';
        historyData.forEach(item => {
            let dateStr = '日時不明';
            if (item.createdAt && typeof item.createdAt.toDate === 'function') {
                const date = item.createdAt.toDate();
                dateStr = `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
            }

            const isPlus = item.amount >= 0;
            const amountText = isPlus ? `+${item.amount} pt` : `${item.amount} pt`;
            const amountClass = isPlus ? 'plus' : 'minus';

            const li = document.createElement('li');
            li.className = 'history-item';
            li.innerHTML = `
                <div class="history-info">
                    <strong>${item.title || 'ポイント変動'}</strong>
                    <small>${dateStr}</small>
                </div>
                <div class="history-amount ${amountClass}">${amountText}</div>
            `;
            historyList.appendChild(li);
        });

    } catch (error) {
        console.error("データ読み込みエラー詳細:", error);
        if (pointsVal) pointsVal.textContent = 'エラー';
        if (historyList) {
            historyList.innerHTML = `<li class="empty-msg" style="color:#EF4444; font-weight:bold;">【エラー】${error.message}</li>`;
        }
    }
}