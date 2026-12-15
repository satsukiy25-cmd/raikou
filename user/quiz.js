import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  collection,
  getDocs,
  onSnapshot,
  updateDoc,
  arrayUnion
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// 既存のユーザー側共通モジュールから auth, db, ポイント更新関数を読み込み
import { auth, db, updatePointsAndHistory } from "./pointUtil.js";

// ==========================================
// 1. 管理者側DB（op-admin-c583f）の接続設定
// ==========================================
const adminFirebaseConfig = {
  apiKey: "AIzaSyDissDMuJJygcRfrfXCtDrgs91fVnzAdDo",
  authDomain: "op-admin-c583f.firebaseapp.com",
  projectId: "op-admin-c583f",
  storageBucket: "op-admin-c583f.firebasestorage.app",
  messagingSenderId: "149898826862",
  appId: "1:149898826862:web:3627cbae30360e557cc27f",
  measurementId: "G-NN7X59N07Z"
};

const adminApp = initializeApp(adminFirebaseConfig, "adminApp");
const adminDb = getFirestore(adminApp);

// ==========================================
// 2. 定数・状態管理変数
// ==========================================
const QUESTIONS_PER_SESSION = 5; // 1回の出題ボタンで出題する問題数

let currentUserId = null;
let allQuizzes = [];         // 管理者DBから取得した公開中の全問題
let answeredQuizIds = [];    // ユーザーが回答済みの問題ID配列
let selectedDept = "理学療法学科";

let sessionQuizzes = [];     // 今回のセット（最大5問）の出題リスト
let sessionCurrentIndex = 0; // 現在の問題番号（0〜4）
let sessionCorrectCount = 0; // 今回のセットでの正解数

let currentQuiz = null;
let isAnswered = false;
let isSubmitting = false;

// ==========================================
// 3. DOM要素の取得
// ==========================================
const userPointsEl = document.getElementById("user-points");
const deptBtns = document.querySelectorAll(".dept-btn");

const remainingTextEl = document.querySelector(".remaining-text");
const selectedDeptNameEl = document.getElementById("selected-dept-name");
const remainingCountEl = document.getElementById("remaining-count");
const totalCountEl = document.getElementById("total-count");
const completeMessageEl = document.getElementById("complete-message");
const completeDeptNameEl = document.getElementById("complete-dept-name");
const startQuizBtn = document.getElementById("start-quiz-btn");

const quizCardEl = document.getElementById("quiz-card");
const quizDeptLabelEl = document.getElementById("quiz-dept-label");
const questionTextEl = document.getElementById("question-text");
const optionsListEl = document.getElementById("options-list");
const resultBoxEl = document.getElementById("result-box");
const resultTitleEl = document.getElementById("result-title");
const explanationTextEl = document.getElementById("explanation-text");
const nextBtn = document.getElementById("next-btn");

// ==========================================
// 4. 初期化・データ取得
// ==========================================
async function init() {
  setupEventListeners();

  // 管理者側Firestore（op-admin-c583f）から公開中のクイズ問題を取得
  try {
    const snap = await getDocs(collection(adminDb, "quizzes"));
    allQuizzes = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((q) => q.active !== false);
  } catch (error) {
    console.error("クイズデータの取得に失敗しました:", error);
  }

  updateUI();

  // ログイン状態とユーザーデータ（保有ポイント・回答済みID）のリアルタイム監視
  onAuthStateChanged(auth, (user) => {
    if (user) {
      currentUserId = user.uid;
      const userRef = doc(db, "users", currentUserId);

      onSnapshot(userRef, (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          userPointsEl.textContent = data.points ?? 0;
          answeredQuizIds = data.answeredQuizIds || [];
        } else {
          userPointsEl.textContent = "0";
          answeredQuizIds = [];
        }
        updateUI();
      });
    } else {
      currentUserId = null;
      userPointsEl.textContent = "0";
      answeredQuizIds = [];
      updateUI();
    }
  });
}

// ==========================================
// 5. イベントリスナー設定
// ==========================================
function setupEventListeners() {
  // 学科選択ボタン
  deptBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedDept = btn.dataset.dept;

      deptBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");

      // セッションをリセットしてクイズカードを閉じる
      sessionQuizzes = [];
      sessionCurrentIndex = 0;
      sessionCorrectCount = 0;
      currentQuiz = null;
      isAnswered = false;
      quizCardEl.classList.remove("visible");

      updateUI();
    });
  });

  // 「クイズ出題」ボタン（最大5問のセットを開始）
  startQuizBtn.addEventListener("click", startQuizSession);

  // 「次の問題へ / 終了する」ボタン
  nextBtn.addEventListener("click", () => {
    sessionCurrentIndex++;

    if (sessionCurrentIndex < sessionQuizzes.length) {
      // セット内の次の問題へ
      renderSessionQuestion();
    } else {
      // 5問（セット）終了 → クイズカードを閉じてステータス表示を更新
      sessionQuizzes = [];
      sessionCurrentIndex = 0;
      sessionCorrectCount = 0;
      currentQuiz = null;
      quizCardEl.classList.remove("visible");
      updateUI();
      startQuizBtn.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });
}

// 指定した学科の全問題数・未回答リスト・未回答数を取得（「全学科」にも対応）
function getDeptStats(dept) {
  const deptQuizzes =
    dept === "全学科" || dept === "ALL"
      ? allQuizzes
      : allQuizzes.filter((q) => q.department === dept);

  const unansweredQuizzes = deptQuizzes.filter(
    (q) => !answeredQuizIds.includes(q.id)
  );
  return {
    total: deptQuizzes.length,
    unanswered: unansweredQuizzes,
    remainingCount: unansweredQuizzes.length
  };
}

// 配列をランダムにシャッフルする関数（Fisher-Yates）
function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ==========================================
// 6. 画面表示の更新（各ボタンの未回答数・ステータスカード）
// ==========================================
function updateUI() {
  // 1) 各学科ボタン内の未回答バッジを更新
  deptBtns.forEach((btn) => {
    const dept = btn.dataset.dept;
    const statusBadge = btn.querySelector(`[data-status="${dept}"]`);
    if (!statusBadge) return;

    const { total, remainingCount } = getDeptStats(dept);
    statusBadge.classList.remove("completed");

    if (total === 0) {
      statusBadge.textContent = "問題準備中";
    } else if (remainingCount === 0) {
      statusBadge.textContent = "全問完了！";
      statusBadge.classList.add("completed");
    } else {
      statusBadge.textContent = `未回答: ${remainingCount}問`;
    }
  });

  // 2) 選択中学科のステータスカードを更新
  const { total, remainingCount } = getDeptStats(selectedDept);
  const isSessionActive = sessionQuizzes.length > 0 && currentQuiz !== null;

  selectedDeptNameEl.textContent = selectedDept;
  completeDeptNameEl.textContent = selectedDept;

  if (total === 0) {
    remainingTextEl.style.display = "block";
    remainingCountEl.textContent = "0";
    totalCountEl.textContent = "0";
    completeMessageEl.style.display = "none";
    startQuizBtn.style.display = "block";
    startQuizBtn.disabled = true;
    startQuizBtn.textContent = "問題準備中";
  } else if (remainingCount === 0 && !isSessionActive) {
    remainingTextEl.style.display = "none";
    startQuizBtn.style.display = "none";
    completeMessageEl.style.display = "block";
  } else {
    remainingTextEl.style.display = "block";
    remainingCountEl.textContent = remainingCount;
    totalCountEl.textContent = total;
    completeMessageEl.style.display = "none";
    startQuizBtn.style.display = "block";

    if (isSessionActive) {
      startQuizBtn.disabled = true;
      startQuizBtn.textContent = `出題中（全${sessionQuizzes.length}問）`;
    } else {
      const nextBatchCount = Math.min(QUESTIONS_PER_SESSION, remainingCount);
      startQuizBtn.disabled = false;
      startQuizBtn.textContent = `クイズ出題（${nextBatchCount}問）`;
    }
  }
}

// ==========================================
// 7. クイズ出題（最大5問セット）・4択回答・記録処理
// ==========================================
function startQuizSession() {
  const { unanswered } = getDeptStats(selectedDept);
  if (unanswered.length === 0) return;

  // 未回答問題をランダムにシャッフルし、最大5問を取り出す
  sessionQuizzes = shuffleArray(unanswered).slice(0, QUESTIONS_PER_SESSION);
  sessionCurrentIndex = 0;
  sessionCorrectCount = 0;

  renderSessionQuestion();
  updateUI();
}

function renderSessionQuestion() {
  currentQuiz = sessionQuizzes[sessionCurrentIndex];
  isAnswered = false;

  const currentNum = sessionCurrentIndex + 1;
  const totalInSession = sessionQuizzes.length;

  quizDeptLabelEl.textContent = `${currentQuiz.department}（${currentNum} / ${totalInSession}問目）`;
  questionTextEl.textContent = `Q${currentNum}. ${currentQuiz.question}`;
  resultBoxEl.className = "result-box";
  explanationTextEl.innerHTML = "";
  optionsListEl.innerHTML = "";

  const labels = ["A", "B", "C", "D"];
  (currentQuiz.options || []).forEach((optionText, index) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "option-btn";
    btn.innerHTML = `
      <span class="option-label">${labels[index]}.</span>
      <span>${optionText}</span>
    `;
    btn.addEventListener("click", () => handleAnswer(index, btn));
    optionsListEl.appendChild(btn);
  });

  quizCardEl.classList.add("visible");
  quizCardEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function handleAnswer(selectedIndex, clickedBtn) {
  if (isAnswered || isSubmitting || !currentQuiz) return;
  isAnswered = true;

  const optionBtns = optionsListEl.querySelectorAll(".option-btn");
  optionBtns.forEach((btn) => (btn.disabled = true));

  const isCorrect = selectedIndex === Number(currentQuiz.answerIndex);

  // 正解・不正解の見た目をボタンに反映
  if (isCorrect) {
    clickedBtn.classList.add("correct");
    sessionCorrectCount++;
  } else {
    clickedBtn.classList.add("wrong");
    if (optionBtns[Number(currentQuiz.answerIndex)]) {
      optionBtns[Number(currentQuiz.answerIndex)].classList.add("correct");
    }
  }

  if (!currentUserId) {
    alert("ログイン情報が確認できないため、回答結果を保存できませんでした。");
    return;
  }

  // 二重処理防止
  if (answeredQuizIds.includes(currentQuiz.id)) return;

  isSubmitting = true;
  try {
    const userRef = doc(db, "users", currentUserId);

    // 1) 正解・不正解を問わず「回答済みID」をユーザーDBに保存（再出題防止）
    await updateDoc(userRef, {
      answeredQuizIds: arrayUnion(currentQuiz.id)
    });

    // 2) 正解時のみ、既存の共通関数で +10pt 加算＆ point_history に履歴追加
    if (isCorrect) {
      await updatePointsAndHistory(
        currentUserId,
        `学科クイズ正解（${currentQuiz.department}）`,
        10
      );
      resultBoxEl.className = "result-box correct visible";
      resultTitleEl.textContent = "⭕ 正解！ 10pt 獲得しました！";
    } else {
      resultBoxEl.className = "result-box wrong visible";
      resultTitleEl.textContent = "❌ 残念！不正解です…（ポイント獲得なし）";
    }

    // 解説文とセッション進捗の表示
    const isLastInSession = sessionCurrentIndex >= sessionQuizzes.length - 1;
    explanationTextEl.textContent = currentQuiz.explanation || "";

    if (isLastInSession) {
      // 5問終了時のまとめを解説の下に追加表示
      const summaryDiv = document.createElement("div");
      summaryDiv.style.marginTop = "12px";
      summaryDiv.style.padding = "10px 12px";
      summaryDiv.style.borderRadius = "8px";
      summaryDiv.style.backgroundColor = "#EFF6FF";
      summaryDiv.style.color = "#1E3A8A";
      summaryDiv.style.fontWeight = "700";
      summaryDiv.style.fontSize = "0.9rem";
      summaryDiv.textContent = `🎉 今回の結果：${sessionQuizzes.length}問中 ${sessionCorrectCount}問正解！（＋${sessionCorrectCount * 10}pt獲得）`;
      explanationTextEl.appendChild(summaryDiv);

      nextBtn.textContent = "終了して戻る";
    } else {
      const nextNum = sessionCurrentIndex + 2;
      nextBtn.textContent = `次の問題へ（${nextNum} / ${sessionQuizzes.length}問目）`;
    }
  } catch (error) {
    console.error("回答保存エラー:", error);
    alert("回答の保存中にエラーが発生しました。通信環境をご確認ください。");
  } finally {
    isSubmitting = false;
  }
}

// 実行開始
init();