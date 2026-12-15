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

// 編集モーダル用にデータを保持するマップ
let rewardsMap = {};

// 新規追加・編集それぞれの現在の画像DataURLを保持
let currentAddImageUrl = "";
let currentEditImageUrl = "";

// 1. ログインチェック & 初期読み込み
onAuthStateChanged(auth, (user) => {
    setupImageInputs();
    setupModalEvents();
    loadRewards();
});

// 画像を自動リサイズ＆軽量JPEG（DataURL）に変換する関数
function compressImageToDataURL(file, maxWidth = 500, quality = 0.75) {
    return new Promise((resolve, reject) => {
        if (!file || !file.type.startsWith("image/")) {
            reject(new Error("画像ファイルを選択してください。"));
            return;
        }

        const reader = new FileReader();
        reader.onload = (event) => {
            const img = new Image();
            img.onload = () => {
                let width = img.width;
                let height = img.height;

                // 最大幅を超える場合は縦横比を維持して縮小
                if (width > maxWidth) {
                    height = Math.round((height * maxWidth) / width);
                    width = maxWidth;
                }

                const canvas = document.createElement("canvas");
                canvas.width = width;
                canvas.height = height;

                const ctx = canvas.getContext("2d");
                ctx.drawImage(img, 0, 0, width, height);

                // JPEG形式で圧縮（容量が極端に大きい場合は品質を下げて再圧縮）
                let dataUrl = canvas.toDataURL("image/jpeg", quality);
                if (dataUrl.length > 400000) {
                    dataUrl = canvas.toDataURL("image/jpeg", 0.5);
                }

                resolve(dataUrl);
            };
            img.onerror = () => reject(new Error("画像の読み込みに失敗しました。"));
            img.src = event.target.result;
        };
        reader.onerror = () => reject(new Error("ファイルの読み込みに失敗しました。"));
        reader.readAsDataURL(file);
    });
}

// 2. 画像選択・プレビュー・クリアのイベント設定
function setupImageInputs() {
    // --- 新規追加フォーム側 ---
    const addInput = document.getElementById("reward-image");
    const addPreviewWrapper = document.getElementById("add-preview-wrapper");
    const addPreviewImg = document.getElementById("add-image-preview");
    const addClearBtn = document.getElementById("add-clear-img-btn");

    addInput?.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
            currentAddImageUrl = await compressImageToDataURL(file);
            addPreviewImg.src = currentAddImageUrl;
            addPreviewWrapper.style.display = "flex";
        } catch (error) {
            alert(error.message);
            addInput.value = "";
        }
    });

    addClearBtn?.addEventListener("click", () => {
        currentAddImageUrl = "";
        addInput.value = "";
        addPreviewImg.src = "";
        addPreviewWrapper.style.display = "none";
    });

    // --- 編集モーダル側 ---
    const editInput = document.getElementById("edit-reward-image");
    const editPreviewWrapper = document.getElementById("edit-preview-wrapper");
    const editPreviewImg = document.getElementById("edit-image-preview");
    const editClearBtn = document.getElementById("edit-clear-img-btn");

    editInput?.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
            currentEditImageUrl = await compressImageToDataURL(file);
            editPreviewImg.src = currentEditImageUrl;
            editPreviewWrapper.style.display = "flex";
        } catch (error) {
            alert(error.message);
            editInput.value = "";
        }
    });

    editClearBtn?.addEventListener("click", () => {
        currentEditImageUrl = "";
        editInput.value = "";
        editPreviewImg.src = "";
        editPreviewWrapper.style.display = "none";
    });
}

// 3. 景品一覧取得（新しい順）
async function loadRewards() {
    const listEl = document.getElementById("reward-list");
    if (!listEl) return;

    try {
        const q = query(collection(db, "exchanges"), orderBy("createdAt", "desc"));
        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) {
            listEl.innerHTML = '<p style="text-align: center; color: #94A3B8;">登録されている景品はありません。</p>';
            return;
        }

        listEl.innerHTML = "";
        rewardsMap = {};

        querySnapshot.forEach((docSnap) => {
            const data = docSnap.data();
            const id = docSnap.id;
            const isActive = data.active !== false;

            rewardsMap[id] = { id, ...data };

            // 画像があればサムネイル表示、なければ🎁アイコン表示
            const mediaHtml = data.imageUrl
                ? `<img src="${data.imageUrl}" alt="${data.title}" class="reward-thumb">`
                : `<div class="reward-icon-fallback">🎁</div>`;

            const card = document.createElement("div");
            card.className = "reward-item";
            card.innerHTML = `
                <div class="reward-main">
                    ${mediaHtml}
                    <div class="reward-info">
                        <h3>${data.title}</h3>
                        <span class="reward-points">必要ポイント: ${data.points} pt</span>
                        <p style="white-space: pre-wrap;">${data.description || ""}</p>
                        <span class="${isActive ? "badge-active" : "badge-disabled"}">
                            ${isActive ? "● 交換受付中" : "○ 在庫切れ / 終了"}
                        </span>
                    </div>
                </div>
                <div class="reward-actions">
                    <button type="button" class="edit-btn" data-id="${id}">編集</button>
                    <button type="button" class="toggle-btn" data-id="${id}" data-active="${isActive}">
                        ${isActive ? "終了にする" : "受付中にする"}
                    </button>
                    <button type="button" class="delete-btn" data-id="${id}" data-title="${data.title}">削除</button>
                </div>
            `;
            listEl.appendChild(card);
        });

        setupListButtonEvents();

    } catch (error) {
        console.error("景品読み込みエラー:", error);
        listEl.innerHTML = '<p style="text-align: center; color: #EF4444;">データの読み込みに失敗しました。</p>';
    }
}

// 4. 景品新規追加
document.getElementById("add-reward-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();

    const submitBtn = document.getElementById("add-submit-btn");
    const title = document.getElementById("reward-title").value.trim();
    const points = Number(document.getElementById("reward-points").value);
    const description = document.getElementById("reward-desc").value.trim();

    if (!title || isNaN(points) || points <= 0) {
        alert("景品名と正しい必要ポイントを入力してください。");
        return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "登録中...";

    const now = new Date();
    const customDocId = now.getFullYear().toString() +
        String(now.getMonth() + 1).padStart(2, "0") +
        String(now.getDate()).padStart(2, "0") + "_" +
        String(now.getHours()).padStart(2, "0") +
        String(now.getMinutes()).padStart(2, "0") +
        String(now.getSeconds()).padStart(2, "0");

    try {
        await setDoc(doc(db, "exchanges", customDocId), {
            imageUrl: currentAddImageUrl,
            title,
            points,
            description,
            active: true,
            createdAt: serverTimestamp()
        });

        alert(`景品「${title}（${points} pt）」を追加しました！`);
        e.target.reset();

        // 画像プレビューのリセット
        currentAddImageUrl = "";
        document.getElementById("add-image-preview").src = "";
        document.getElementById("add-preview-wrapper").style.display = "none";

        await loadRewards();

    } catch (error) {
        console.error("景品追加エラー:", error);
        alert("景品の登録に失敗しました。");
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "景品を登録";
    }
});

// 5. 一覧内のボタン操作（編集・ステータス変更・削除）
function setupListButtonEvents() {
    // 編集ボタン
    document.querySelectorAll(".edit-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            const id = e.currentTarget.getAttribute("data-id");
            const rewardData = rewardsMap[id];
            if (rewardData) {
                openEditModal(rewardData);
            }
        });
    });

    // 受付中 / 終了 切り替えボタン
    document.querySelectorAll(".toggle-btn").forEach(btn => {
        btn.addEventListener("click", async (e) => {
            const id = e.currentTarget.getAttribute("data-id");
            const currentActive = e.currentTarget.getAttribute("data-active") === "true";

            try {
                await updateDoc(doc(db, "exchanges", id), { active: !currentActive });
                await loadRewards();
            } catch (error) {
                console.error("ステータス更新エラー:", error);
            }
        });
    });

    // 削除ボタン
    document.querySelectorAll(".delete-btn").forEach(btn => {
        btn.addEventListener("click", async (e) => {
            const id = e.currentTarget.getAttribute("data-id");
            const title = e.currentTarget.getAttribute("data-title");

            if (!confirm(`【確認】\n景品「${title}」を削除しますか？`)) return;

            try {
                await deleteDoc(doc(db, "exchanges", id));
                await loadRewards();
            } catch (error) {
                console.error("削除エラー:", error);
            }
        });
    });
}

// 6. 編集モーダルを開く
function openEditModal(rewardData) {
    const modal = document.getElementById("edit-modal");
    if (!modal) return;

    document.getElementById("edit-reward-id").value = rewardData.id;
    document.getElementById("edit-reward-title").value = rewardData.title || "";
    document.getElementById("edit-reward-points").value = rewardData.points || 0;
    document.getElementById("edit-reward-desc").value = rewardData.description || "";
    document.getElementById("edit-reward-image").value = "";

    // 既存画像があればプレビューに表示
    const editPreviewWrapper = document.getElementById("edit-preview-wrapper");
    const editPreviewImg = document.getElementById("edit-image-preview");
    currentEditImageUrl = rewardData.imageUrl || "";

    if (currentEditImageUrl) {
        editPreviewImg.src = currentEditImageUrl;
        editPreviewWrapper.style.display = "flex";
    } else {
        editPreviewImg.src = "";
        editPreviewWrapper.style.display = "none";
    }

    modal.classList.add("open");
}

// 7. 編集モーダルの閉じる処理 & 保存処理
function setupModalEvents() {
    const modal = document.getElementById("edit-modal");
    const closeBtn = document.getElementById("close-modal-btn");
    const editForm = document.getElementById("edit-reward-form");

    const closeModal = () => {
        if (modal) modal.classList.remove("open");
    };

    closeBtn?.addEventListener("click", closeModal);

    modal?.addEventListener("click", (e) => {
        if (e.target === modal) {
            closeModal();
        }
    });

    editForm?.addEventListener("submit", async (e) => {
        e.preventDefault();

        const submitBtn = document.getElementById("edit-submit-btn");
        const id = document.getElementById("edit-reward-id").value;
        const title = document.getElementById("edit-reward-title").value.trim();
        const points = Number(document.getElementById("edit-reward-points").value);
        const description = document.getElementById("edit-reward-desc").value.trim();

        if (!id || !title || isNaN(points) || points <= 0) return;

        submitBtn.disabled = true;
        submitBtn.textContent = "保存中...";

        try {
            await updateDoc(doc(db, "exchanges", id), {
                imageUrl: currentEditImageUrl,
                title,
                points,
                description
            });

            alert(`景品「${title}」を更新しました！`);
            closeModal();
            await loadRewards();

        } catch (error) {
            console.error("景品更新エラー:", error);
            alert("景品の更新に失敗しました。");
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = "更新を保存";
        }
    });
}