import { auth, db } from "./adminUtil.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
    collection,
    doc,
    onSnapshot,
    updateDoc,
    deleteDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const PAGE_SIZE = 10;

let allInquiries = [];
let inquiriesMap = {};
let currentStatusFilter = "ALL";
let currentSearch = "";
let currentPage = 1;
let currentAdminEmail = "";
let unsubscribeList = null;
let isFirstSnapshot = true;
const knownIds = new Set();
const openInquiryIds = new Set();

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function formatDate(ts) {
    if (!ts || typeof ts.toDate !== "function") return "日時不明";
    const d = ts.toDate();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}/${mm}/${dd} ${hh}:${min}`;
}

function showAdminNotice(text, type = "success") {
    const el = document.getElementById("inquiry-admin-notice");
    if (!el) return;
    el.textContent = text;
    el.className = `message-box ${type}`;
    el.style.display = "block";
    setTimeout(() => {
        el.style.display = "none";
    }, 6000);
}

// 1. 認証確認＆リアルタイム一覧購読
onAuthStateChanged(auth, (user) => {
    if (!user) {
        window.location.href = "admin_login.html";
        return;
    }
    currentAdminEmail = user.email || "admin";
    setupToolbarEvents();
    subscribeInquiries();
});

// 2. お問い合わせ一覧リアルタイム取得
function subscribeInquiries() {
    const listEl = document.getElementById("inquiry-list");
    if (!listEl) return;

    if (unsubscribeList) unsubscribeList();

    unsubscribeList = onSnapshot(collection(db, "inquiries"), (snapshot) => {
        allInquiries = [];
        inquiriesMap = {};
        let newArrival = null;

        snapshot.forEach((docSnap) => {
            const data = docSnap.data();
            const isReplied = data.status === "replied" || Boolean(data.adminReply);
            const item = {
                id: docSnap.id,
                uid: data.uid || "",
                userName: data.userName || "名前未設定",
                userEmail: data.userEmail || "",
                department: data.department || "",
                grade: data.grade || "",
                category: data.category || "お問い合わせ",
                subject: data.subject || "（件名なし）",
                message: data.message || "",
                status: isReplied ? "replied" : "unread",
                adminReply: data.adminReply || "",
                repliedBy: data.repliedBy || "",
                repliedAt: data.repliedAt || null,
                createdAt: data.createdAt || null
            };
            allInquiries.push(item);
            inquiriesMap[item.id] = item;

            if (!isFirstSnapshot && !knownIds.has(docSnap.id) && item.status === "unread") {
                newArrival = item;
            }
        });

        knownIds.clear();
        allInquiries.forEach((i) => knownIds.add(i.id));

        if (!isFirstSnapshot && newArrival) {
            showAdminNotice(`🔔 新しいお問い合わせが届きました：${newArrival.userName} 様「${newArrival.subject}」`, "warning");
        }
        isFirstSnapshot = false;

        // 未対応を優先しつつ、送信日時の新しい順にソート
        allInquiries.sort((a, b) => {
            if (a.status !== b.status) {
                return a.status === "unread" ? -1 : 1;
            }
            const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
            const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
            return tb - ta;
        });

        updateTabCounts();
        renderInquiries();
    }, (error) => {
        console.error("お問い合わせ読み込みエラー:", error);
        listEl.innerHTML = '<p style="text-align: center; color: #EF4444; padding: 24px 0;">データの読み込みに失敗しました。</p>';
    });
}

// タブに件数バッジを反映
function updateTabCounts() {
    document.querySelectorAll("#status-filter-tabs .filter-tab").forEach((tab) => {
        const filter = tab.dataset.filter;
        let count = 0;
        let label = "すべて";
        if (filter === "ALL") {
            count = allInquiries.length;
            label = "すべて";
        } else if (filter === "unread") {
            count = allInquiries.filter((i) => i.status === "unread").length;
            label = "未対応";
        } else if (filter === "replied") {
            count = allInquiries.filter((i) => i.status === "replied").length;
            label = "回答済み";
        }
        tab.textContent = `${label} (${count})`;
    });
}

// 3. リスト描画
function renderInquiries() {
    const listEl = document.getElementById("inquiry-list");
    const countLabel = document.getElementById("inquiry-count-label");
    const paginationBar = document.getElementById("pagination-bar");
    const pageInfoLabel = document.getElementById("page-info-label");
    const prevBtn = document.getElementById("prev-page-btn");
    const nextBtn = document.getElementById("next-page-btn");
    if (!listEl) return;

    const keyword = currentSearch.trim().toLowerCase();
    const filtered = allInquiries.filter((item) => {
        if (currentStatusFilter !== "ALL" && item.status !== currentStatusFilter) return false;
        if (!keyword) return true;
        const haystack = [
            item.userName,
            item.userEmail,
            item.department,
            item.category,
            item.subject,
            item.message,
            item.adminReply
        ].join(" ").toLowerCase();
        return haystack.includes(keyword);
    });

    if (countLabel) countLabel.textContent = String(filtered.length);

    if (filtered.length === 0) {
        listEl.innerHTML = '<p style="text-align: center; color: #94A3B8; padding: 24px 0;">該当するお問い合わせはありません。</p>';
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
        const isOpen = openInquiryIds.has(item.id);
        const isReplied = item.status === "replied";
        const repliedInfo = item.repliedAt
            ? `<div class="reply-meta-info">最終回答：${formatDate(item.repliedAt)}（担当：${escapeHtml(item.repliedBy)}）</div>`
            : "";

        const card = document.createElement("div");
        card.className = `quiz-item${isOpen ? " expanded" : ""}`;
        card.dataset.id = item.id;
        card.innerHTML = `
            <div class="quiz-summary" data-id="${item.id}" role="button" tabindex="0" aria-expanded="${isOpen}">
                <div class="quiz-summary-main">
                    <div class="quiz-header-badges">
                        <span class="${isReplied ? "badge-replied" : "badge-unread"}">
                            ${isReplied ? "✓ 回答済み" : "● 未対応"}
                        </span>
                        <span class="badge-dept">${escapeHtml(item.category)}</span>
                        <span class="badge-order">${escapeHtml(item.userName)} 様（${formatDate(item.createdAt)}）</span>
                    </div>
                    <div class="quiz-question-preview">${escapeHtml(item.subject)}</div>
                </div>
                <span class="accordion-arrow" aria-hidden="true">▼</span>
            </div>
            <div class="quiz-body">
                <div class="inquiry-meta-row">
                    <span><strong>送信者：</strong>${escapeHtml(item.userName)}</span>
                    <span><strong>メール：</strong><a href="mailto:${escapeHtml(item.userEmail)}">${escapeHtml(item.userEmail)}</a></span>
                    ${item.department ? `<span><strong>希望学科：</strong>${escapeHtml(item.department)}</span>` : ""}
                    ${item.grade ? `<span><strong>学年：</strong>${escapeHtml(item.grade)}</span>` : ""}
                </div>
                <div class="inquiry-message-box">${escapeHtml(item.message)}</div>

                <div class="reply-box">
                    <label for="reply-input-${item.id}">🏫 学校からの回答メッセージ（参加者の画面に表示されます）</label>
                    <textarea id="reply-input-${item.id}" class="reply-textarea" rows="3" placeholder="参加者への回答内容を入力してください...">${escapeHtml(item.adminReply)}</textarea>
                    ${repliedInfo}
                </div>

                <div class="quiz-actions-row">
                    <button type="button" class="reply-save-btn" data-id="${item.id}">回答を送信・保存</button>
                    <button type="button" class="delete-btn" data-id="${item.id}">削除</button>
                </div>
            </div>
        `;
        listEl.appendChild(card);
    });

    setupCardEvents();
}

// 4. ツールバーイベント
function setupToolbarEvents() {
    const scrollArea = document.getElementById("inquiry-scroll-area");

    document.querySelectorAll("#status-filter-tabs .filter-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
            document.querySelectorAll("#status-filter-tabs .filter-tab").forEach((t) => t.classList.remove("active"));
            tab.classList.add("active");
            currentStatusFilter = tab.dataset.filter;
            currentPage = 1;
            if (scrollArea) scrollArea.scrollTop = 0;
            renderInquiries();
        });
    });

    document.getElementById("inquiry-search-input")?.addEventListener("input", (e) => {
        currentSearch = e.target.value;
        currentPage = 1;
        if (scrollArea) scrollArea.scrollTop = 0;
        renderInquiries();
    });

    document.getElementById("expand-all-btn")?.addEventListener("click", () => {
        allInquiries.forEach((i) => openInquiryIds.add(i.id));
        renderInquiries();
    });

    document.getElementById("collapse-all-btn")?.addEventListener("click", () => {
        openInquiryIds.clear();
        renderInquiries();
    });

    document.getElementById("prev-page-btn")?.addEventListener("click", () => {
        if (currentPage > 1) {
            currentPage--;
            if (scrollArea) scrollArea.scrollTop = 0;
            renderInquiries();
        }
    });

    document.getElementById("next-page-btn")?.addEventListener("click", () => {
        currentPage++;
        if (scrollArea) scrollArea.scrollTop = 0;
        renderInquiries();
    });
}

// 5. カード内イベント（アコーディオン開閉・回答保存・削除）
function setupCardEvents() {
    document.querySelectorAll(".quiz-summary").forEach((summaryEl) => {
        const toggleAccordion = () => {
            const id = summaryEl.dataset.id;
            const card = summaryEl.closest(".quiz-item");
            if (!id || !card) return;

            if (openInquiryIds.has(id)) {
                openInquiryIds.delete(id);
                card.classList.remove("expanded");
                summaryEl.setAttribute("aria-expanded", "false");
            } else {
                openInquiryIds.add(id);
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

    document.querySelectorAll(".reply-save-btn").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
            e.stopPropagation();
            const id = e.currentTarget.dataset.id;
            const textarea = document.getElementById(`reply-input-${id}`);
            const replyText = textarea ? textarea.value.trim() : "";

            if (!replyText) {
                alert("回答メッセージを入力してください。");
                return;
            }

            const saveBtn = e.currentTarget;
            saveBtn.disabled = true;
            saveBtn.textContent = "保存中...";

            try {
                await updateDoc(doc(db, "inquiries", id), {
                    adminReply: replyText,
                    status: "replied",
                    repliedBy: currentAdminEmail,
                    repliedAt: serverTimestamp()
                });
                showAdminNotice("✅ 回答を保存しました。参加者の画面に反映されます。", "success");
            } catch (error) {
                console.error("回答保存エラー:", error);
                alert("回答の保存に失敗しました。");
            } finally {
                saveBtn.disabled = false;
                saveBtn.textContent = "回答を送信・保存";
            }
        });
    });

    document.querySelectorAll(".delete-btn").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
            e.stopPropagation();
            const id = e.currentTarget.dataset.id;
            const item = inquiriesMap[id];
            if (!confirm(`【確認】\n「${item?.subject || "このお問い合わせ"}」を削除しますか？`)) return;

            try {
                await deleteDoc(doc(db, "inquiries", id));
                openInquiryIds.delete(id);
                showAdminNotice("お問い合わせを削除しました。", "success");
            } catch (error) {
                console.error("削除エラー:", error);
                alert("削除に失敗しました。");
            }
        });
    });
}
