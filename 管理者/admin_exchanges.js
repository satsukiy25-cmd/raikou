import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { 
    getFirestore, 
    collection, 
    getDocs 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// ユーザー用 Firebase 設定 (openschool-aabd6)
const userFirebaseConfig = {
    apiKey: "AIzaSyDfv_LL7WFRaAEfr8Y16kSngnTZqjIXZnI",
    authDomain: "openschool-aabd6.firebaseapp.com",
    projectId: "openschool-aabd6",
    storageBucket: "openschool-aabd6.firebasestorage.app",
    messagingSenderId: "556217312192",
    appId: "1:556217312192:web:4c6f8d454faa72ed1cde25",
    measurementId: "G-M3WP59K8H9"
};

// admin.js 側とアプリ名が衝突しないよう名前付きで初期化
const userApp = initializeApp(userFirebaseConfig, "userDbAppForExchanges");
const userDb = getFirestore(userApp);

let allExchangeRecords = [];
let filteredRecords = [];

document.addEventListener("DOMContentLoaded", () => {
    setupFilterEvents();
    loadAllExchangeHistories();
});

// 1. 全ユーザーのプロフィールと交換履歴を取得
async function loadAllExchangeHistories() {
    const tbody = document.getElementById("exchange-tbody");
    if (tbody) {
        tbody.innerHTML = '<tr><td colspan="6" class="table-empty-cell">交換履歴データを読み込んでいます...</td></tr>';
    }

    try {
        const usersSnap = await getDocs(collection(userDb, "users"));
        const userPromises = [];

        usersSnap.forEach((userDoc) => {
            const uid = userDoc.id;
            const userData = userDoc.data();

            const p = getDocs(collection(userDb, "users", uid, "exchangeTickets")).then((ticketsSnap) => {
                const exchanges = [];

                ticketsSnap.forEach((ticketDoc) => {
                    const ticket = ticketDoc.data();

                    const dateObj = ticket.exchangedAt?.toDate ? ticket.exchangedAt.toDate() : null;
                    const timestampMs = dateObj ? dateObj.getTime() : 0;
                    const dateKey = dateObj ? formatDateKey(dateObj) : "日付不明";
                    const dateDisplay = dateObj ? formatDateTime(dateObj) : "日時不明";

                    exchanges.push({
                        id: ticketDoc.id,
                        uid: uid,
                        schoolName: extractSchoolName(userData),
                        grade: extractGrade(userData),
                        userName: extractUserName(userData),
                        rewardTitle: ticket.title || "商品名不明",
                        pointsSpent: Number(ticket.points) || 0,
                        dateKey: dateKey,
                        dateDisplay: dateDisplay,
                        timestampMs: timestampMs
                    });
                });

                return exchanges;
            });

            userPromises.push(p);
        });

        const nestedExchanges = await Promise.all(userPromises);
        allExchangeRecords = nestedExchanges.flat();

        // 新しい交換日時順に並び替え
        allExchangeRecords.sort((a, b) => b.timestampMs - a.timestampMs);

        populateFilterOptions();
        applyFilters();

    } catch (error) {
        console.error("交換履歴取得エラー:", error);
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="6" class="table-empty-cell" style="color: #EF4444;">データの取得に失敗しました（${escapeHtml(error.message)}）</td></tr>`;
        }
    }
}

// 学校名・学年・氏名の抽出
function extractSchoolName(u) {
    return u.highSchool || u.school || u.schoolName || "未登録";
}

function extractGrade(u) {
    return u.grade || "-";
}

function extractUserName(u) {
    return u.name || u.fullName || u.username || u.displayName || u.nickname || "名前未登録";
}

// 2. 学校名・商品名・交換日セレクトボックスの選択肢を自動生成
function populateFilterOptions() {
    // 学校名
    const schoolSelect = document.getElementById("filter-school");
    if (schoolSelect) {
        const currentVal = schoolSelect.value;
        const uniqueSchools = [...new Set(allExchangeRecords.map((r) => r.schoolName))].sort((a, b) => a.localeCompare(b, "ja"));

        schoolSelect.innerHTML = '<option value="">すべての学校</option>';
        uniqueSchools.forEach((school) => {
            const opt = document.createElement("option");
            opt.value = school;
            opt.textContent = school;
            schoolSelect.appendChild(opt);
        });
        if (uniqueSchools.includes(currentVal)) schoolSelect.value = currentVal;
    }

    // 商品名
    const rewardSelect = document.getElementById("filter-reward");
    if (rewardSelect) {
        const currentVal = rewardSelect.value;
        const uniqueRewards = [...new Set(allExchangeRecords.map((r) => r.rewardTitle))].sort((a, b) => a.localeCompare(b, "ja"));

        rewardSelect.innerHTML = '<option value="">すべての商品</option>';
        uniqueRewards.forEach((title) => {
            const opt = document.createElement("option");
            opt.value = title;
            opt.textContent = title;
            rewardSelect.appendChild(opt);
        });
        if (uniqueRewards.includes(currentVal)) rewardSelect.value = currentVal;
    }

    // 交換日
    const dateSelect = document.getElementById("filter-date");
    if (dateSelect) {
        const currentVal = dateSelect.value;
        const uniqueDates = [...new Set(allExchangeRecords.map((r) => r.dateKey))].filter((d) => d !== "日付不明");
        uniqueDates.sort((a, b) => b.localeCompare(a));

        dateSelect.innerHTML = '<option value="">すべての日程</option>';
        uniqueDates.forEach((d) => {
            const opt = document.createElement("option");
            opt.value = d;
            opt.textContent = d.replace(/-/g, "/");
            dateSelect.appendChild(opt);
        });
        if (uniqueDates.includes(currentVal)) dateSelect.value = currentVal;
    }
}

// 3. 絞り込みイベント設定
function setupFilterEvents() {
    document.getElementById("filter-school")?.addEventListener("change", applyFilters);
    document.getElementById("filter-reward")?.addEventListener("change", applyFilters);
    document.getElementById("filter-date")?.addEventListener("change", applyFilters);
    document.getElementById("filter-name")?.addEventListener("input", applyFilters);

    document.getElementById("reset-filter-btn")?.addEventListener("click", () => {
        const schoolEl = document.getElementById("filter-school");
        const rewardEl = document.getElementById("filter-reward");
        const dateEl = document.getElementById("filter-date");
        const nameEl = document.getElementById("filter-name");

        if (schoolEl) schoolEl.value = "";
        if (rewardEl) rewardEl.value = "";
        if (dateEl) dateEl.value = "";
        if (nameEl) nameEl.value = "";
        applyFilters();
    });

    document.getElementById("reload-btn")?.addEventListener("click", () => {
        loadAllExchangeHistories();
    });

    document.getElementById("csv-export-btn")?.addEventListener("click", () => {
        exportToCsv();
    });
}

// 4. フィルタ適用と描画更新
function applyFilters() {
    const selectedSchool = document.getElementById("filter-school")?.value || "";
    const selectedReward = document.getElementById("filter-reward")?.value || "";
    const selectedDate = document.getElementById("filter-date")?.value || "";
    const nameKeyword = (document.getElementById("filter-name")?.value || "").trim().toLowerCase();

    filteredRecords = allExchangeRecords.filter((rec) => {
        if (selectedSchool && rec.schoolName !== selectedSchool) return false;
        if (selectedReward && rec.rewardTitle !== selectedReward) return false;
        if (selectedDate && rec.dateKey !== selectedDate) return false;
        if (nameKeyword && !rec.userName.toLowerCase().includes(nameKeyword)) return false;
        return true;
    });

    const countEl = document.getElementById("result-count");
    if (countEl) {
        countEl.textContent = `${filteredRecords.length}件表示`;
    }

    renderRewardRanking(filteredRecords);
    renderExchangeTable(filteredRecords);
}

// 5. 景品交換ランキングの集計・描画
function renderRewardRanking(records) {
    const listEl = document.getElementById("reward-ranking-list");
    if (!listEl) return;

    if (records.length === 0) {
        listEl.innerHTML = '<p style="font-size: 0.82rem; color: #94A3B8; margin: 4px 0;">該当する交換データがありません</p>';
        return;
    }

    // 商品名ごとに交換回数・合計消費ptを集計
    const summaryMap = {};
    records.forEach((r) => {
        if (!summaryMap[r.rewardTitle]) {
            summaryMap[r.rewardTitle] = { title: r.rewardTitle, count: 0, totalPoints: 0 };
        }
        summaryMap[r.rewardTitle].count += 1;
        summaryMap[r.rewardTitle].totalPoints += r.pointsSpent;
    });

    // 件数の多い順にソート（同数の場合は消費ptの多い順）
    const rankedItems = Object.values(summaryMap).sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return b.totalPoints - a.totalPoints;
    });

    listEl.innerHTML = "";

    let currentRank = 1;
    rankedItems.forEach((item, index) => {
        // 同数なら同じ順位にする
        if (index > 0 && item.count < rankedItems[index - 1].count) {
            currentRank = index + 1;
        }

        const rankClass = currentRank <= 3 ? `rank-${currentRank}` : "";
        const rankLabel = currentRank === 1 ? "👑1" : `${currentRank}位`;

        const row = document.createElement("div");
        row.className = `ranking-item ${rankClass}`;
        row.innerHTML = `
            <div class="ranking-left">
                <span class="rank-badge">${rankLabel}</span>
                <span class="ranking-name">${escapeHtml(item.title)}</span>
            </div>
            <div class="ranking-right">
                <span class="ranking-pt">計 ${item.totalPoints} pt</span>
                <span class="ranking-count">${item.count} 個</span>
            </div>
        `;
        listEl.appendChild(row);
    });
}

// 6. 交換履歴テーブルの描画
function renderExchangeTable(records) {
    const tbody = document.getElementById("exchange-tbody");
    if (!tbody) return;

    if (records.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="table-empty-cell">該当する交換履歴はありません</td></tr>';
        return;
    }

    tbody.innerHTML = "";

    records.forEach((rec) => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td class="td-school">${escapeHtml(rec.schoolName)}</td>
            <td class="td-grade">${escapeHtml(rec.grade)}</td>
            <td class="td-name">${escapeHtml(rec.userName)}</td>
            <td><span class="reward-tag">${escapeHtml(rec.rewardTitle)}</span></td>
            <td class="td-points">${rec.pointsSpent} pt</td>
            <td class="td-date">${escapeHtml(rec.dateDisplay)}</td>
        `;
        tbody.appendChild(tr);
    });
}

// 7. CSVエクスポート（表と同じ列順で出力）
function exportToCsv() {
    if (filteredRecords.length === 0) {
        alert("出力するデータがありません。");
        return;
    }

    const headers = ["学校名", "学年", "氏名", "商品名", "消費pt", "交換日時"];
    const rows = filteredRecords.map((r) => [
        r.schoolName,
        r.grade,
        r.userName,
        r.rewardTitle,
        r.pointsSpent,
        r.dateDisplay
    ]);

    const csvContent = [headers, ...rows]
        .map((row) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
        .join("\r\n");

    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    const todayStr = formatDateKey(new Date());
    link.href = url;
    link.download = `交換履歴_${todayStr}.csv`;
    link.click();

    URL.revokeObjectURL(url);
}

// 日付フォーマットヘルパー
function formatDateKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function formatDateTime(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${y}/${m}/${day} ${hh}:${mm}`;
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}