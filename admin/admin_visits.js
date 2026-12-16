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
const userApp = initializeApp(userFirebaseConfig, "userDbAppForVisits");
const userDb = getFirestore(userApp);

let allVisitRecords = [];
let filteredRecords = [];

document.addEventListener("DOMContentLoaded", () => {
    setupFilterEvents();
    loadAllVisitHistories();
});

// 1. 全ユーザーのプロフィールと来校履歴を取得
async function loadAllVisitHistories() {
    const tbody = document.getElementById("visit-tbody");
    if (tbody) {
        tbody.innerHTML = '<tr><td colspan="5" class="table-empty-cell">来校履歴データを読み込んでいます...</td></tr>';
    }

    try {
        const usersSnap = await getDocs(collection(userDb, "users"));
        const userPromises = [];

        usersSnap.forEach((userDoc) => {
            const uid = userDoc.id;
            const userData = userDoc.data();

            const p = getDocs(collection(userDb, "users", uid, "point_history")).then((historySnap) => {
                const visits = [];

                historySnap.forEach((histDoc) => {
                    const hist = histDoc.data();
                    const title = String(hist.title || "");

                    if (title.includes("来校ポイント獲得") || title.includes("来校")) {
                        const deptMatch = title.match(/[（(]([^）)]+)[）)]/);
                        const deptName = deptMatch ? deptMatch[1].trim() : "学科指定なし";

                        const dateObj = hist.createdAt?.toDate ? hist.createdAt.toDate() : null;
                        const timestampMs = dateObj ? dateObj.getTime() : 0;
                        const dateKey = dateObj ? formatDateKey(dateObj) : "日付不明";
                        const dateDisplay = dateObj ? formatDateTime(dateObj) : "日時不明";

                        visits.push({
                            id: histDoc.id,
                            uid: uid,
                            schoolName: extractSchoolName(userData),
                            grade: extractGrade(userData),
                            userName: extractUserName(userData),
                            email: userData.email || "",
                            dept: deptName,
                            pointsEarned: Number(hist.amount) || 0,
                            dateKey: dateKey,
                            dateDisplay: dateDisplay,
                            timestampMs: timestampMs
                        });
                    }
                });

                return visits;
            });

            userPromises.push(p);
        });

        const nestedVisits = await Promise.all(userPromises);
        allVisitRecords = nestedVisits.flat();

        // 新しい来校日時順に並び替え
        allVisitRecords.sort((a, b) => b.timestampMs - a.timestampMs);

        populateFilterOptions();
        applyFilters();

    } catch (error) {
        console.error("来校履歴取得エラー:", error);
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="5" class="table-empty-cell" style="color: #EF4444;">データの取得に失敗しました（${escapeHtml(error.message)}）</td></tr>`;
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

// 2. 学科・学年・学校名・日付セレクトボックスの選択肢を自動生成
function populateFilterOptions() {
    // 学科
    const deptSelect = document.getElementById("filter-dept");
    if (deptSelect) {
        const currentVal = deptSelect.value;
        const uniqueDepts = [...new Set(allVisitRecords.map((r) => r.dept))].sort((a, b) => a.localeCompare(b, "ja"));

        deptSelect.innerHTML = '<option value="">すべての学科</option>';
        uniqueDepts.forEach((dept) => {
            const opt = document.createElement("option");
            opt.value = dept;
            opt.textContent = dept;
            deptSelect.appendChild(opt);
        });
        if (uniqueDepts.includes(currentVal)) deptSelect.value = currentVal;
    }

    // 学年
    const gradeSelect = document.getElementById("filter-grade");
    if (gradeSelect) {
        const currentVal = gradeSelect.value;
        const uniqueGrades = [...new Set(allVisitRecords.map((r) => r.grade))].sort((a, b) => a.localeCompare(b, "ja"));

        gradeSelect.innerHTML = '<option value="">すべての学年</option>';
        uniqueGrades.forEach((grade) => {
            const opt = document.createElement("option");
            opt.value = grade;
            opt.textContent = grade;
            gradeSelect.appendChild(opt);
        });
        if (uniqueGrades.includes(currentVal)) gradeSelect.value = currentVal;
    }

    // 学校名
    const schoolSelect = document.getElementById("filter-school");
    if (schoolSelect) {
        const currentVal = schoolSelect.value;
        const uniqueSchools = [...new Set(allVisitRecords.map((r) => r.schoolName))].sort((a, b) => a.localeCompare(b, "ja"));

        schoolSelect.innerHTML = '<option value="">すべての学校</option>';
        uniqueSchools.forEach((school) => {
            const opt = document.createElement("option");
            opt.value = school;
            opt.textContent = school;
            schoolSelect.appendChild(opt);
        });
        if (uniqueSchools.includes(currentVal)) schoolSelect.value = currentVal;
    }

    // 日付
    const dateSelect = document.getElementById("filter-date");
    if (dateSelect) {
        const currentVal = dateSelect.value;
        const uniqueDates = [...new Set(allVisitRecords.map((r) => r.dateKey))].filter((d) => d !== "日付不明");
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
    document.getElementById("filter-dept")?.addEventListener("change", applyFilters);
    document.getElementById("filter-grade")?.addEventListener("change", applyFilters);
    document.getElementById("filter-school")?.addEventListener("change", applyFilters);
    document.getElementById("filter-date")?.addEventListener("change", applyFilters);
    document.getElementById("filter-name")?.addEventListener("input", applyFilters);

    document.getElementById("reset-filter-btn")?.addEventListener("click", () => {
        const deptEl = document.getElementById("filter-dept");
        const gradeEl = document.getElementById("filter-grade");
        const schoolEl = document.getElementById("filter-school");
        const dateEl = document.getElementById("filter-date");
        const nameEl = document.getElementById("filter-name");

        if (deptEl) deptEl.value = "";
        if (gradeEl) gradeEl.value = "";
        if (schoolEl) schoolEl.value = "";
        if (dateEl) dateEl.value = "";
        if (nameEl) nameEl.value = "";
        applyFilters();
    });

    document.getElementById("reload-btn")?.addEventListener("click", () => {
        loadAllVisitHistories();
    });

    document.getElementById("csv-export-btn")?.addEventListener("click", () => {
        exportToCsv();
    });
}

// 4. フィルタ適用と描画更新
function applyFilters() {
    const selectedDept = document.getElementById("filter-dept")?.value || "";
    const selectedGrade = document.getElementById("filter-grade")?.value || "";
    const selectedSchool = document.getElementById("filter-school")?.value || "";
    const selectedDate = document.getElementById("filter-date")?.value || "";
    const nameKeyword = (document.getElementById("filter-name")?.value || "").trim().toLowerCase();

    filteredRecords = allVisitRecords.filter((rec) => {
        if (selectedDept && rec.dept !== selectedDept) return false;
        if (selectedGrade && rec.grade !== selectedGrade) return false;
        if (selectedSchool && rec.schoolName !== selectedSchool) return false;
        if (selectedDate && rec.dateKey !== selectedDate) return false;
        if (nameKeyword && !rec.userName.toLowerCase().includes(nameKeyword)) return false;
        return true;
    });

    updateSummaryStats(filteredRecords);
    renderVisitTable(filteredRecords);
}

// 5. サマリー数値と学科別内訳の更新
function updateSummaryStats(records) {
    const totalVisitsEl = document.getElementById("stat-total-visits");
    const uniqueUsersEl = document.getElementById("stat-unique-users");
    const breakdownEl = document.getElementById("dept-breakdown-list");
    const countEl = document.getElementById("result-count");

    const uniqueUserIds = new Set(records.map((r) => r.uid));

    if (totalVisitsEl) {
        totalVisitsEl.innerHTML = `${records.length}<span>件</span>`;
    }
    if (uniqueUsersEl) {
        uniqueUsersEl.innerHTML = `${uniqueUserIds.size}<span>名</span>`;
    }
    if (countEl) {
        countEl.textContent = `${records.length}件表示`;
    }

    if (breakdownEl) {
        if (records.length === 0) {
            breakdownEl.innerHTML = '<span style="font-size: 0.8rem; color: #94A3B8;">該当データなし</span>';
            return;
        }

        const deptCounts = {};
        records.forEach((r) => {
            deptCounts[r.dept] = (deptCounts[r.dept] || 0) + 1;
        });

        breakdownEl.innerHTML = "";
        Object.entries(deptCounts)
            .sort((a, b) => b[1] - a[1])
            .forEach(([dept, count]) => {
                const badge = document.createElement("span");
                badge.className = "dept-stat-badge";
                badge.innerHTML = `${escapeHtml(dept)} <strong>${count}件</strong>`;
                breakdownEl.appendChild(badge);
            });
    }
}

// 6. 来校履歴テーブルの描画（学校名・学年・氏名・学科・日時）
function renderVisitTable(records) {
    const tbody = document.getElementById("visit-tbody");
    if (!tbody) return;

    if (records.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="table-empty-cell">該当する来校履歴はありません</td></tr>';
        return;
    }

    tbody.innerHTML = "";

    records.forEach((rec) => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td class="td-school">${escapeHtml(rec.schoolName)}</td>
            <td class="td-grade">${escapeHtml(rec.grade)}</td>
            <td class="td-name">${escapeHtml(rec.userName)}</td>
            <td><span class="dept-tag">${escapeHtml(rec.dept)}</span></td>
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

    const headers = ["学校名", "学年", "氏名", "学科", "日時"];
    const rows = filteredRecords.map((r) => [
        r.schoolName,
        r.grade,
        r.userName,
        r.dept,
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
    link.download = `来校履歴_${todayStr}.csv`;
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