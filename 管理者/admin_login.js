import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// ==========================================
// 1. 管理者側Firebase（op-admin-c583f）設定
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

const app = initializeApp(adminFirebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// ★ 管理者新規登録用のパスコード
const ADMIN_INVITE_CODE = "kcr2026admin";

// ログイン・登録完了後の遷移先
const REDIRECT_AFTER_LOGIN = "admin_home.html";

// ==========================================
// 2. DOM要素の取得
// ==========================================
const tabLogin = document.getElementById("tab-login");
const tabRegister = document.getElementById("tab-register");
const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");
const messageBox = document.getElementById("message-box");

const loginSubmitBtn = document.getElementById("login-submit-btn");
const registerSubmitBtn = document.getElementById("register-submit-btn");

// ==========================================
// 3. タブ切り替え処理
// ==========================================
function switchTab(mode) {
  clearMessage();
  if (mode === "login") {
    tabLogin.classList.add("active");
    tabRegister.classList.remove("active");
    loginForm.classList.add("active");
    registerForm.classList.remove("active");
  } else {
    tabRegister.classList.add("active");
    tabLogin.classList.remove("active");
    registerForm.classList.add("active");
    loginForm.classList.remove("active");
  }
}

tabLogin.addEventListener("click", () => switchTab("login"));
tabRegister.addEventListener("click", () => switchTab("register"));

// ==========================================
// 4. メッセージ表示・エラー日本語化
// ==========================================
function showMessage(text, type = "error") {
  messageBox.textContent = text;
  messageBox.className = `message-box ${type}`;
}

function clearMessage() {
  messageBox.textContent = "";
  messageBox.className = "message-box";
}

function getJapaneseErrorMessage(errorCode) {
  switch (errorCode) {
    case "auth/invalid-email":
      return "メールアドレスの形式が正しくありません。";
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "メールアドレスまたはパスワードが間違っています。";
    case "auth/email-already-in-use":
      return "このメールアドレスはすでに管理者として登録されています。";
    case "auth/weak-password":
      return "パスワードは6文字以上で入力してください。";
    case "auth/too-many-requests":
      return "ログイン試行回数が上限に達しました。しばらく待ってから再度お試しください。";
    default:
      return "認証処理中にエラーが発生しました。通信環境をご確認ください。";
  }
}

// ==========================================
// 5. ログイン処理
// ==========================================
loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMessage();

  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-password").value;

  loginSubmitBtn.disabled = true;
  loginSubmitBtn.textContent = "ログイン中...";

  try {
    const userCredential = await signInWithEmailAndPassword(auth, email, password);
    const user = userCredential.user;
    const adminRef = doc(db, "admins", user.uid);
    const adminDoc = await getDoc(adminRef);

    if (adminDoc.exists()) {
      const data = adminDoc.data();
      // 直前のログイン日時を previousLoginAt に移し、新しいログイン日時を保存
      await setDoc(
        adminRef,
        {
          previousLoginAt: data.lastLoginAt || null,
          lastLoginAt: serverTimestamp()
        },
        { merge: true }
      );
    } else {
      await setDoc(adminRef, {
        email,
        name: user.displayName || "管理者",
        department: "未設定",
        role: "admin",
        previousLoginAt: null,
        lastLoginAt: serverTimestamp()
      });
    }

    showMessage("ログインしました。管理画面へ移動します...", "success");
    window.location.href = REDIRECT_AFTER_LOGIN;
  } catch (error) {
    console.error("管理者ログインエラー:", error);
    showMessage(getJapaneseErrorMessage(error.code), "error");
  } finally {
    loginSubmitBtn.disabled = false;
    loginSubmitBtn.textContent = "管理画面にログイン";
  }
});

// ★ 初期の管理者新規登録用パスコード（Firestore未設定時のフォールバック）
const DEFAULT_ADMIN_INVITE_CODE = "kcr2026admin";

// 現在の有効な管理者登録パスコードをFirestoreから取得
async function getCurrentInviteCode() {
  try {
    const settingsSnap = await getDoc(doc(db, "settings", "admin"));
    if (settingsSnap.exists() && settingsSnap.data().inviteCode) {
      return String(settingsSnap.data().inviteCode).trim();
    }
  } catch (err) {
    console.warn("パスコード設定の取得に失敗したため初期値を使用します:", err);
  }
  return DEFAULT_ADMIN_INVITE_CODE;
}

// ==========================================
// 6. 新規登録処理
// ==========================================
registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMessage();

  const name = document.getElementById("reg-name").value.trim();
  const department = document.getElementById("reg-dept").value;
  const email = document.getElementById("reg-email").value.trim();
  const password = document.getElementById("reg-password").value;
  const passcode = document.getElementById("reg-passcode").value.trim();

  registerSubmitBtn.disabled = true;
  registerSubmitBtn.textContent = "確認中...";

  try {
    const validInviteCode = await getCurrentInviteCode();
    if (passcode !== validInviteCode) {
      showMessage("管理者登録パスコードが一致しません。担当者に確認してください。", "error");
      registerSubmitBtn.disabled = false;
      registerSubmitBtn.textContent = "管理者アカウントを登録";
      return;
    }

    registerSubmitBtn.textContent = "登録処理中...";
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    const user = userCredential.user;

    await updateProfile(user, { displayName: name });

    await setDoc(doc(db, "admins", user.uid), {
      name,
      department,
      email,
      role: "admin",
      createdAt: serverTimestamp()
    });

    showMessage("管理者アカウントを登録しました！管理画面へ移動します...", "success");
    window.location.href = REDIRECT_AFTER_LOGIN;
  } catch (error) {
    console.error("管理者新規登録エラー:", error);
    showMessage(getJapaneseErrorMessage(error.code), "error");
  } finally {
    registerSubmitBtn.disabled = false;
    registerSubmitBtn.textContent = "管理者アカウントを登録";
  }
});