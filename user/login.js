// Firebase SDK の読み込み
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

// Firebase 設定情報
const firebaseConfig = {
  apiKey: "AIzaSyDfv_LL7WFRaAEfr8Y16kSngnTZqjIXZnI",
  authDomain: "openschool-aabd6.firebaseapp.com",
  projectId: "openschool-aabd6",
  storageBucket: "openschool-aabd6.firebasestorage.app",
  messagingSenderId: "556217312192",
  appId: "1:556217312192:web:4c6f8d454faa72ed1cde25",
  measurementId: "G-M3WP59K8H9"
};

// Firebase の初期化
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// パスワード表示/非表示の切り替え関数
window.togglePassword = function() {
    const passwordInput = document.getElementById('password');
    if (!passwordInput) return;

    passwordInput.type = passwordInput.type === 'password' ? 'text' : 'password';
};

// ページの読み込み完了後にイベントを設定
document.addEventListener('DOMContentLoaded', () => {
    const loginForm = document.getElementById('login-form');
    const loginBtn = document.getElementById('login-btn');
    const userIdInput = document.getElementById('user_id');
    const passwordInput = document.getElementById('password');

    // 入力し直したらエラー表示をクリア
    [userIdInput, passwordInput].forEach((input) => {
        input?.addEventListener('input', () => {
            const errorMsgEl = document.getElementById('error-msg');
            if (errorMsgEl) errorMsgEl.textContent = '';
        });
    });

    if (loginForm) {
        loginForm.addEventListener('submit', async (event) => {
            event.preventDefault();

            const email = userIdInput ? userIdInput.value.trim() : '';
            const password = passwordInput ? passwordInput.value : '';

            if (!email || !password) {
                showLoginError('メールアドレスとパスワードを入力してください。');
                return;
            }

            if (loginBtn) {
                loginBtn.disabled = true;
                loginBtn.textContent = 'ログイン中...';
            }

            try {
                await signInWithEmailAndPassword(auth, email, password);
                window.location.href = 'home.html';
            } catch (error) {
                console.error("ログインエラー:", error);

                if (
                    error.code === 'auth/invalid-credential' ||
                    error.code === 'auth/user-not-found' ||
                    error.code === 'auth/wrong-password'
                ) {
                    showLoginError('メールアドレスまたはパスワードが間違っています。');
                } else if (error.code === 'auth/invalid-email') {
                    showLoginError('有効なメールアドレス形式で入力してください。');
                } else if (error.code === 'auth/too-many-requests') {
                    showLoginError('ログイン試行回数が上限を超えました。しばらくしてから再度お試しください。');
                } else {
                    showLoginError('ログインに失敗しました。入力内容をご確認ください。');
                }

                if (loginBtn) {
                    loginBtn.disabled = false;
                    loginBtn.textContent = 'ログイン';
                }
            }
        });
    }
});

// カード内の #error-msg と画面上部の通知の両方にエラーを表示
function showLoginError(message) {
    const errorMsgEl = document.getElementById('error-msg');
    if (errorMsgEl) {
        errorMsgEl.textContent = message;
    }

    let msgBox = document.getElementById('custom-alert-box');
    if (!msgBox) {
        msgBox = document.createElement('div');
        msgBox.id = 'custom-alert-box';
        msgBox.style.cssText = `
            position: fixed;
            top: 20px;
            left: 50%;
            transform: translateX(-50%);
            background-color: #ef4444;
            color: white;
            padding: 12px 24px;
            border-radius: 10px;
            font-size: 14px;
            font-weight: bold;
            box-shadow: 0 4px 12px rgba(0,0,0,0.15);
            z-index: 9999;
            transition: opacity 0.3s ease;
            max-width: 90%;
            text-align: center;
        `;
        document.body.appendChild(msgBox);
    }
    msgBox.textContent = message;
    msgBox.style.opacity = '1';

    setTimeout(() => {
        msgBox.style.opacity = '0';
    }, 3000);
}