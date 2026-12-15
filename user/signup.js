import { createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { auth, db, createReadableDocId } from "./pointUtil.js";

document.addEventListener('DOMContentLoaded', () => {
    // DOM要素の取得
    const step1 = document.getElementById('step-1');
    const step2 = document.getElementById('step-2');
    const dot1 = document.getElementById('dot-1');
    const dot2 = document.getElementById('dot-2');
    const subTitle = document.getElementById('sub-title');

    const btnToStep2 = document.getElementById('btn-to-step2');
    const btnToStep1 = document.getElementById('btn-to-step1');
    const togglePw = document.getElementById('toggle-pw');
    const passwordInput = document.getElementById('password');
    const signupForm = document.getElementById('signup-form');

    // 1. パスワードの表示/非表示切り替え
    if (togglePw && passwordInput) {
        togglePw.addEventListener('change', () => {
            passwordInput.type = togglePw.checked ? 'text' : 'password';
        });
    }

    // 2. ステップ1 ➔ ステップ2 への切り替え
    if (btnToStep2) {
        btnToStep2.addEventListener('click', () => {
            const email = document.getElementById('email').value.trim();
            const password = passwordInput.value;

            if (!email) {
                alert('メールアドレスを入力してください。');
                return;
            }
            if (password.length < 8) {
                alert('パスワードは8文字以上で入力してください。');
                return;
            }

            step1.classList.remove('active');
            step2.classList.add('active');
            dot1.classList.remove('active');
            dot2.classList.add('active');
            subTitle.textContent = 'ステップ 2/2: プロフィール情報を入力してください。';
        });
    }

    // 3. ステップ2 ➔ ステップ1 へ戻る
    if (btnToStep1) {
        btnToStep1.addEventListener('click', () => {
            step2.classList.remove('active');
            step1.classList.add('active');
            dot2.classList.remove('active');
            dot1.classList.add('active');
            subTitle.textContent = 'ステップ 1/2: メールアドレスとパスワードを入力してください。';
        });
    }

    // 4. 登録フォーム送信処理
    if (signupForm) {
        signupForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const email = document.getElementById('email').value.trim();
            const password = passwordInput.value;
            const userName = document.getElementById('user_name').value.trim();
            const schoolName = document.getElementById('school_name').value.trim();
            const grade = document.getElementById('grade').value;

            if (!userName || !schoolName) {
                alert('お名前と学校名を入力してください。');
                return;
            }

            const submitBtn = signupForm.querySelector('.btn-complete');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.textContent = '登録中...';
            }

            try {
                // ① Firebase Authentication にアカウントを作成
                const userCredential = await createUserWithEmailAndPassword(auth, email, password);
                const user = userCredential.user;

                // 本日の日付
                const today = new Date();
                const dateStr = `${today.getFullYear()}年${today.getMonth() + 1}月${today.getDate()}日`;

                // ② Firestore の `users` コレクションにデータを保存
                await setDoc(doc(db, "users", user.uid), {
                    name: userName,
                    email: email,
                    schoolName: schoolName,
                    grade: grade,
                    visitDate: dateStr,
                    points: 100
                });

                // ③ 新規登録特典のポイント履歴を追加保存（日時＋タイトルをドキュメント名にする）
                const historyId = createReadableDocId("新規登録特典");
                await setDoc(doc(db, "users", user.uid, "point_history", historyId), {
                    title: "新規登録特典",
                    amount: 100,
                    createdAt: serverTimestamp()
                });

                alert('アカウント登録が完了しました！');
                window.location.href = 'home.html';

            } catch (error) {
                console.error("登録エラー:", error);
                if (error.code === 'auth/email-already-in-use') {
                    alert('このメールアドレスは既に登録されています。');
                } else if (error.code === 'auth/invalid-email') {
                    alert('メールアドレスの形式が正しくありません。');
                } else if (error.code === 'auth/weak-password') {
                    alert('パスワードが規定文字数に達していません。');
                } else {
                    alert('登録処理に失敗しました。入力内容をご確認ください。');
                }

                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = '登録を完了する';
                }
            }
        });
    }
});