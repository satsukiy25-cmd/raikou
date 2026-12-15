import { auth, db } from "./adminUtil.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
    collection,
    doc,
    addDoc,
    getDocs,
    updateDoc,
    deleteDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const DEPT_ORDER = [
    "理学療法学科",
    "作業療法学科",
    "看護学科",
    "介護福祉学科",
    "情報システム学科"
];
const OPTION_LABELS = ["A", "B", "C", "D"];
const PAGE_SIZE = 5;

let allQuizzes = [];
let quizzesMap = {};
let currentFilter = "ALL";
let currentSearch = "";
let currentPage = 1;
const openQuizIds = new Set();

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

// 対象学科の次の出題順を自動計算（現在の最大値 + 1）
function getNextOrderForDepartment(department) {
    const deptOrders = allQuizzes
        .filter((q) => q.department === department)
        .map((q) => Number(q.order) || 0);
    if (deptOrders.length === 0) return 1;
    return Math.max(...deptOrders) + 1;
}

// 1. 初期読み込み
onAuthStateChanged(auth, () => {
    setupToolbarEvents();
    setupModalEvents();
    loadQuizzes();
});

// 2. クイズ一覧取得
async function loadQuizzes() {
    const listEl = document.getElementById("quiz-list");
    if (!listEl) return;

    try {
        const snapshot = await getDocs(collection(db, "quizzes"));
        allQuizzes = [];
        quizzesMap = {};

        snapshot.forEach((docSnap) => {
            const data = docSnap.data();
            const item = {
                id: docSnap.id,
                department: data.department || "理学療法学科",
                order: Number(data.order) || 1,
                question: data.question || "",
                options: Array.isArray(data.options) ? data.options : ["", "", "", ""],
                answer: Number(data.answer) || 0,
                explanation: data.explanation || "",
                active: data.active !== false
            };
            allQuizzes.push(item);
            quizzesMap[item.id] = item;
        });

        // 学科順 → 出題順でソート
        allQuizzes.sort((a, b) => {
            const deptDiff = DEPT_ORDER.indexOf(a.department) - DEPT_ORDER.indexOf(b.department);
            if (deptDiff !== 0) return deptDiff;
            return a.order - b.order;
        });

        updateTabCounts();
        renderQuizzes();
    } catch (error) {
        console.error("クイズ読み込みエラー:", error);
        listEl.innerHTML = '<p style="text-align: center; color: #EF4444;">データの読み込みに失敗しました。</p>';
    }
}

// 学科タブに件数バッジを反映
function updateTabCounts() {
    document.querySelectorAll(".filter-tab").forEach((tab) => {
        const dept = tab.dataset.filter;
        const count = dept === "ALL"
            ? allQuizzes.length
            : allQuizzes.filter((q) => q.department === dept).length;
        const label = dept === "ALL" ? "すべて" : dept;
        tab.textContent = `${label} (${count})`;
    });
}

// 3. 絞り込み・ページネーション後のリスト描画（admin_common.css のアコーディオン構造に準拠）
function renderQuizzes() {
    const listEl = document.getElementById("quiz-list");
    const countLabel = document.getElementById("quiz-count-label");
    const paginationBar = document.getElementById("pagination-bar");
    const pageInfoLabel = document.getElementById("page-info-label");
    const prevBtn = document.getElementById("prev-page-btn");
    const nextBtn = document.getElementById("next-page-btn");
    if (!listEl) return;

    const keyword = currentSearch.trim().toLowerCase();
    const filtered = allQuizzes.filter((item) => {
        if (currentFilter !== "ALL" && item.department !== currentFilter) return false;
        if (!keyword) return true;
        const haystack = [
            item.department,
            item.question,
            ...(item.options || []),
            item.explanation
        ].join(" ").toLowerCase();
        return haystack.includes(keyword);
    });

    if (countLabel) countLabel.textContent = String(filtered.length);

    if (filtered.length === 0) {
        listEl.innerHTML = '<p style="text-align: center; color: #94A3B8; padding: 24px 0;">該当するクイズはありません。</p>';
        if (paginationBar) paginationBar.style.display = "none";
        return;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    const startIdx = (currentPage - 1) * PAGE_SIZE;
    const pageItems = filtered.slice(startIdx, startIdx + PAGE_SIZE);

    if (paginationBar) {
        paginationBar.style.display = totalPages > 1 ? "flex" : "none";
    }
    if (pageInfoLabel) {
        pageInfoLabel.textContent = `${currentPage} / ${totalPages} ページ（全${filtered.length}件）`;
    }
    if (prevBtn) prevBtn.disabled = currentPage <= 1;
    if (nextBtn) nextBtn.disabled = currentPage >= totalPages;

    listEl.innerHTML = "";
    pageItems.forEach((item) => {
        const isOpen = openQuizIds.has(item.id);
        const optionsHtml = item.options.map((opt, idx) => {
            const isAns = idx === item.answer;
            return `<li class="${isAns ? "is-answer" : ""}">${OPTION_LABELS[idx]}. ${escapeHtml(opt)}${isAns ? "（正解）" : ""}</li>`;
        }).join("");

        const card = document.createElement("div");
        card.className = `quiz-item${isOpen ? " expanded" : ""}`;
        card.dataset.id = item.id;
        card.innerHTML = `
            <div class="quiz-summary" data-id="${item.id}" role="button" tabindex="0" aria-expanded="${isOpen}">
                <div class="quiz-summary-main">
                    <div class="quiz-header-badges">
                        <span class="badge-dept">${escapeHtml(item.department)}</span>
                        <span class="badge-order">第${item.order}問</span>
                        <span class="${item.active ? "badge-active" : "badge-disabled"}">
                            ${item.active ? "● 出題中" : "○ 非公開"}
                        </span>
                    </div>
                    <div class="quiz-question-preview">Q. ${escapeHtml(item.question)}</div>
                </div>
                <span class="accordion-arrow" aria-hidden="true">▼</span>
            </div>
            <div class="quiz-body">
                <ul class="quiz-options-preview">${optionsHtml}</ul>
                <div class="quiz-explanation-preview"><strong>解説：</strong>${escapeHtml(item.explanation || "（解説なし）")}</div>
                <div class="quiz-actions-row">
                    <button type="button" class="edit-btn" data-id="${item.id}">編集</button>
                    <button type="button" class="toggle-btn" data-id="${item.id}" data-active="${item.active}">
                        ${item.active ? "非公開にする" : "出題中にする"}
                    </button>
                    <button type="button" class="delete-btn" data-id="${item.id}">削除</button>
                </div>
            </div>
        `;
        listEl.appendChild(card);
    });

    setupCardEvents();
}

// 4. ツールバー（タブ・検索・一括開閉・ページ切り替え）イベント
function setupToolbarEvents() {
    const scrollArea = document.getElementById("quiz-scroll-area");

    document.querySelectorAll(".filter-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
            document.querySelectorAll(".filter-tab").forEach((t) => t.classList.remove("active"));
            tab.classList.add("active");
            currentFilter = tab.dataset.filter;
            currentPage = 1;
            if (scrollArea) scrollArea.scrollTop = 0;
            renderQuizzes();
        });
    });

    const searchInput = document.getElementById("quiz-search-input");
    searchInput?.addEventListener("input", (e) => {
        currentSearch = e.target.value;
        currentPage = 1;
        if (scrollArea) scrollArea.scrollTop = 0;
        renderQuizzes();
    });

    document.getElementById("expand-all-btn")?.addEventListener("click", () => {
        allQuizzes.forEach((q) => openQuizIds.add(q.id));
        renderQuizzes();
    });

    document.getElementById("collapse-all-btn")?.addEventListener("click", () => {
        openQuizIds.clear();
        renderQuizzes();
    });

    document.getElementById("prev-page-btn")?.addEventListener("click", () => {
        if (currentPage > 1) {
            currentPage--;
            if (scrollArea) scrollArea.scrollTop = 0;
            renderQuizzes();
        }
    });

    document.getElementById("next-page-btn")?.addEventListener("click", () => {
        currentPage++;
        if (scrollArea) scrollArea.scrollTop = 0;
        renderQuizzes();
    });
}

// 5. 各カード内イベント（アコーディオン開閉・編集・公開切替・削除）
function setupCardEvents() {
    document.querySelectorAll(".quiz-summary").forEach((summaryEl) => {
        const toggleAccordion = () => {
            const id = summaryEl.dataset.id;
            const card = summaryEl.closest(".quiz-item");
            if (!id || !card) return;

            if (openQuizIds.has(id)) {
                openQuizIds.delete(id);
                card.classList.remove("expanded");
                summaryEl.setAttribute("aria-expanded", "false");
            } else {
                openQuizIds.add(id);
                card.classList.add("expanded");
                summaryEl.setAttribute("aria-expanded", "true");
            }
        };

        summaryEl.addEventListener("click", toggleAccordion);
        summaryEl.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                toggleAccordion();
            }
        });
    });

    document.querySelectorAll(".edit-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const item = quizzesMap[e.currentTarget.dataset.id];
            if (item) openEditModal(item);
        });
    });

    document.querySelectorAll(".toggle-btn").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
            e.stopPropagation();
            const id = e.currentTarget.dataset.id;
            const currentActive = e.currentTarget.dataset.active === "true";
            try {
                await updateDoc(doc(db, "quizzes", id), { active: !currentActive });
                await loadQuizzes();
            } catch (error) {
                console.error("公開状態更新エラー:", error);
                alert("更新に失敗しました。");
            }
        });
    });

    document.querySelectorAll(".delete-btn").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
            e.stopPropagation();
            const id = e.currentTarget.dataset.id;
            const item = quizzesMap[id];
            if (!confirm(`【確認】\n「${item?.question || "このクイズ"}」を削除しますか？`)) return;
            try {
                await deleteDoc(doc(db, "quizzes", id));
                openQuizIds.delete(id);
                await loadQuizzes();
            } catch (error) {
                console.error("削除エラー:", error);
                alert("削除に失敗しました。");
            }
        });
    });
}

// 6. 新規クイズ登録（問題ID・出題順はシステム自動設定）
document.getElementById("add-quiz-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById("add-submit-btn");
    if (submitBtn) submitBtn.disabled = true;

    try {
        const department = document.getElementById("quiz-department").value;
        const nextOrder = getNextOrderForDepartment(department);
        const question = document.getElementById("quiz-question").value.trim();
        const options = [
            document.getElementById("quiz-option-0").value.trim(),
            document.getElementById("quiz-option-1").value.trim(),
            document.getElementById("quiz-option-2").value.trim(),
            document.getElementById("quiz-option-3").value.trim()
        ];
        const answer = Number(document.getElementById("quiz-answer").value);
        const explanation = document.getElementById("quiz-explanation").value.trim();

        await addDoc(collection(db, "quizzes"), {
            department,
            order: nextOrder,
            question,
            options,
            answer,
            explanation,
            active: true,
            createdAt: serverTimestamp()
        });

        alert(`クイズを登録しました！（${department} 第${nextOrder}問）`);
        e.target.reset();
        document.getElementById("quiz-department").value = department;
        await loadQuizzes();
    } catch (error) {
        console.error("クイズ登録エラー:", error);
        alert("クイズの登録に失敗しました。");
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
});

// 7. Excel(.xlsx) / CSV一括登録（問題ID・出題順は不要・自動連番）
function parseCsvLines(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        const next = text[i + 1];
        if (inQuotes) {
            if (ch === '"' && next === '"') {
                cell += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                cell += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ",") {
            row.push(cell);
            cell = "";
        } else if (ch === "\r" && next === "\n") {
            row.push(cell);
            rows.push(row);
            row = [];
            cell = "";
            i++;
        } else if (ch === "\n" || ch === "\r") {
            row.push(cell);
            rows.push(row);
            row = [];
            cell = "";
        } else {
            cell += ch;
        }
    }
    if (cell.length > 0 || row.length > 0) {
        row.push(cell);
        rows.push(row);
    }
    return rows;
}

async function readSpreadsheetRows(file) {
    const fileName = file.name.toLowerCase();
    if (fileName.endsWith(".xlsx") || fileName.endsWith(".xls")) {
        if (typeof XLSX === "undefined") {
            throw new Error("Excel読み込みライブラリの読み込みに失敗しました。");
        }
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: "array" });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        return XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "" });
    } else {
        const rawText = (await file.text()).replace(/^\uFEFF/, "");
        return parseCsvLines(rawText);
    }
}

document.getElementById("csv-upload-btn")?.addEventListener("click", async () => {
    const fileInput = document.getElementById("quiz-csv-input");
    const file = fileInput?.files?.[0];
    if (!file) {
        alert("Excel（.xlsx）またはCSVファイルを選択してください。");
        return;
    }

    const uploadBtn = document.getElementById("csv-upload-btn");
    uploadBtn.disabled = true;
    uploadBtn.textContent = "登録中...";

    try {
        const rawRows = await readSpreadsheetRows(file);
        const rows = rawRows.filter((r) => Array.isArray(r) && r.some((c) => String(c ?? "").trim() !== ""));
        if (rows.length < 2) {
            alert("ファイルにデータ行が見つかりません。");
            return;
        }

        const nextOrderCounter = {};
        DEPT_ORDER.forEach((dept) => {
            nextOrderCounter[dept] = getNextOrderForDepartment(dept);
        });

        let successCount = 0;

        for (let i = 1; i < rows.length; i++) {
            const cols = rows[i];
            const department = String(cols[0] ?? "").trim();
            const question = String(cols[1] ?? "").trim();
            const options = [
                String(cols[2] ?? "").trim(),
                String(cols[3] ?? "").trim(),
                String(cols[4] ?? "").trim(),
                String(cols[5] ?? "").trim()
            ];
            const rawAns = String(cols[6] ?? "A").trim().toUpperCase();
            const ansIdx = OPTION_LABELS.includes(rawAns)
                ? OPTION_LABELS.indexOf(rawAns)
                : Math.max(0, Math.min(3, (Number(rawAns) || 1) - (Number(rawAns) >= 1 && Number(rawAns) <= 4 ? 1 : 0)));
            const explanation = String(cols[7] ?? "").trim();

            if (!department || !question) continue;

            if (typeof nextOrderCounter[department] !== "number") {
                nextOrderCounter[department] = getNextOrderForDepartment(department);
            }
            const assignedOrder = nextOrderCounter[department]++;

            await addDoc(collection(db, "quizzes"), {
                department,
                order: assignedOrder,
                question,
                options,
                answer: ansIdx,
                explanation,
                active: true,
                createdAt: serverTimestamp()
            });
            successCount++;
        }

        alert(`${successCount}件のクイズを一括登録しました！`);
        fileInput.value = "";
        await loadQuizzes();
    } catch (error) {
        console.error("一括登録エラー:", error);
        alert("ファイルの読み込みまたは登録に失敗しました。");
    } finally {
        uploadBtn.disabled = false;
        uploadBtn.textContent = "選択したファイルを一括登録";
    }
});

// 8. 編集モーダル処理
function openEditModal(item) {
    const modal = document.getElementById("edit-modal");
    if (!modal) return;

    document.getElementById("edit-quiz-id").value = item.id;
    document.getElementById("edit-quiz-department").value = item.department;
    document.getElementById("edit-quiz-order").value = String(item.order);
    document.getElementById("edit-quiz-question").value = item.question;
    document.getElementById("edit-quiz-option-0").value = item.options[0] || "";
    document.getElementById("edit-quiz-option-1").value = item.options[1] || "";
    document.getElementById("edit-quiz-option-2").value = item.options[2] || "";
    document.getElementById("edit-quiz-option-3").value = item.options[3] || "";
    document.getElementById("edit-quiz-answer").value = String(item.answer);
    document.getElementById("edit-quiz-explanation").value = item.explanation || "";

    modal.classList.add("open");
}

function setupModalEvents() {
    const modal = document.getElementById("edit-modal");
    const closeBtn = document.getElementById("close-modal-btn");
    const editForm = document.getElementById("edit-quiz-form");

    const closeModal = () => modal?.classList.remove("open");

    closeBtn?.addEventListener("click", closeModal);
    modal?.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
    });

    editForm?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const id = document.getElementById("edit-quiz-id").value;
        if (!id) return;

        const saveBtn = document.getElementById("edit-submit-btn");
        if (saveBtn) saveBtn.disabled = true;

        try {
            await updateDoc(doc(db, "quizzes", id), {
                department: document.getElementById("edit-quiz-department").value,
                order: Number(document.getElementById("edit-quiz-order").value) || 1,
                question: document.getElementById("edit-quiz-question").value.trim(),
                options: [
                    document.getElementById("edit-quiz-option-0").value.trim(),
                    document.getElementById("edit-quiz-option-1").value.trim(),
                    document.getElementById("edit-quiz-option-2").value.trim(),
                    document.getElementById("edit-quiz-option-3").value.trim()
                ],
                answer: Number(document.getElementById("edit-quiz-answer").value),
                explanation: document.getElementById("edit-quiz-explanation").value.trim()
            });

            alert("クイズを更新しました！");
            closeModal();
            await loadQuizzes();
        } catch (error) {
            console.error("クイズ更新エラー:", error);
            alert("更新に失敗しました。");
        } finally {
            if (saveBtn) saveBtn.disabled = false;
        }
    });
}

// 9. プルダウン選択付きExcelテンプレート（.xlsx）ダウンロード処理
document.getElementById("csv-template-btn")?.addEventListener("click", async () => {
    if (typeof ExcelJS === "undefined") {
        alert("Excel生成ライブラリの読み込み中です。数秒後にもう一度お試しください。");
        return;
    }

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("クイズ登録テンプレート");

    sheet.columns = [
        { header: "対象学科", key: "department", width: 22 },
        { header: "問題文", key: "question", width: 46 },
        { header: "選択肢A", key: "optA", width: 22 },
        { header: "選択肢B", key: "optB", width: 22 },
        { header: "選択肢C", key: "optC", width: 22 },
        { header: "選択肢D", key: "optD", width: 22 },
        { header: "正解(A〜D)", key: "answer", width: 14 },
        { header: "解説文", key: "explanation", width: 48 }
    ];

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF19365B" }
    };
    headerRow.alignment = { vertical: "middle", horizontal: "center" };
    headerRow.height = 26;

    sheet.addRow([
        "理学療法学科",
        "ケガや病気のあと、「立つ・歩く」などの基本動作を取り戻すサポートをする専門職は？",
        "理学療法士",
        "薬剤師",
        "管理栄養士",
        "歯科衛生士",
        "A",
        "理学療法士は、運動や物理的な刺激を使って基本動作の回復を支えるプロです。"
    ]);
    sheet.addRow([
        "情報システム学科",
        "Webページの骨組みや文章構造を作るために使われるマークアップ言語はどれ？",
        "Excel",
        "HTML",
        "Photoshop",
        "PowerPoint",
        "B",
        "HTMLはWebページの見出しや段落、リンクなどの構造を記述する基本の言語です。"
    ]);

    const deptListFormula = `"${DEPT_ORDER.join(",")}"`;
    const answerListFormula = `"A,B,C,D"`;

    for (let r = 2; r <= 101; r++) {
        sheet.getCell(`A${r}`).dataValidation = {
            type: "list",
            allowBlank: true,
            formulae: [deptListFormula],
            showErrorMessage: true,
            errorTitle: "入力エラー",
            error: "プルダウンから対象学科を選択してください。"
        };

        sheet.getCell(`G${r}`).dataValidation = {
            type: "list",
            allowBlank: true,
            formulae: [answerListFormula],
            showErrorMessage: true,
            errorTitle: "入力エラー",
            error: "A, B, C, D のいずれかをプルダウンから選択してください。"
        };
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    a.download = "quiz_template.xlsx";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
});