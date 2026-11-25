// F1 アカウント登録・ログイン (担当: 小野山)
// login.html / reset.html で使う。表示名の変更(updateDisplayName)は groups.js から呼ぶ。
(function () {
  const sb = window.supabase;
  const ui = window.ui;

  function authErrorCode(error) {
    const msg = (error && error.message) || '';
    if (/already registered|already been registered|user_already_exists/i.test(msg) ||
        (error && error.code === 'user_already_exists')) return 'email_taken';
    if (/invalid login credentials|invalid_credentials/i.test(msg) ||
        (error && error.code === 'invalid_credentials')) return 'login_failed';
    return 'network';
  }

  function isEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  }

  // ---------- ログイン画面 ----------
  async function initLogin() {
    const { data } = await sb.auth.getSession();
    if (data.session) { location.href = 'groups.html'; return; }

    const loginSec = document.getElementById('login-section');
    const regSec = document.getElementById('register-section');
    document.getElementById('to-register').addEventListener('click', (e) => {
      e.preventDefault(); ui.clearError(); loginSec.hidden = true; regSec.hidden = false;
    });
    document.getElementById('to-login').addEventListener('click', (e) => {
      e.preventDefault(); ui.clearError(); regSec.hidden = true; loginSec.hidden = false;
    });

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      ui.clearError();
      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      if (!email) return ui.showError('required', { label: 'メールアドレス' });
      if (!password) return ui.showError('required', { label: 'パスワード' });
      const btn = document.getElementById('login-submit');
      btn.disabled = true;
      try {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) return ui.showError(authErrorCode(error));
        location.href = 'groups.html';
      } catch (err) {
        ui.showError('network');
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById('register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      ui.clearError();
      const email = document.getElementById('reg-email').value.trim();
      const email2 = document.getElementById('reg-email2').value.trim();
      const password = document.getElementById('reg-password').value;
      const name = document.getElementById('reg-name').value.trim();

      if (!email || !isEmail(email)) return ui.showError('required', { label: 'メールアドレス' });
      if (email !== email2) return ui.showError('email_mismatch');
      if (password.length < 8) return ui.showError('required', { label: 'パスワード(8文字以上)' });
      if (!ui.validate(name, '表示名', 20, true)) return;

      const btn = document.getElementById('reg-submit');
      btn.disabled = true;
      try {
        const { data, error } = await sb.auth.signUp({
          email, password, options: { data: { display_name: name } },
        });
        if (error) return ui.showError(authErrorCode(error));
        // 確認メールが無効なら、そのままログイン状態になる
        if (!data.session) {
          const r = await sb.auth.signInWithPassword({ email, password });
          if (r.error) return ui.showError(authErrorCode(r.error));
        }
        location.href = 'groups.html';
      } catch (err) {
        ui.showError('network');
      } finally {
        btn.disabled = false;
      }
    });
  }

  // ---------- パスワード再設定画面 (優先度 C) ----------
  function initReset() {
    const reqSec = document.getElementById('request-section');
    const newSec = document.getElementById('new-section');

    sb.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        reqSec.hidden = true;
        newSec.hidden = false;
      }
    });

    document.getElementById('request-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      ui.clearError();
      const email = document.getElementById('reset-email').value.trim();
      if (!email || !isEmail(email)) return ui.showError('required', { label: 'メールアドレス' });
      try {
        const redirectTo = location.origin + location.pathname;
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) return ui.showError('network');
        document.getElementById('sent-note').hidden = false;
      } catch (err) {
        ui.showError('network');
      }
    });

    document.getElementById('new-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      ui.clearError();
      const password = document.getElementById('new-password').value;
      if (password.length < 8) return ui.showError('required', { label: 'パスワード(8文字以上)' });
      try {
        const { error } = await sb.auth.updateUser({ password });
        if (error) return ui.showError('network');
        ui.showInfo('パスワードを変更しました。');
        setTimeout(() => { location.href = 'groups.html'; }, 1200);
      } catch (err) {
        ui.showError('network');
      }
    });
  }

  // ---------- 表示名の変更 (groups.js から使う) ----------
  async function updateDisplayName(userId, name) {
    if (!ui.validate(name, '表示名', 20, true)) return false;
    const { error } = await sb.from('profiles').update({ display_name: name.trim() }).eq('id', userId);
    if (error) { ui.showError(error); return false; }
    return true;
  }

  window.authApi = { updateDisplayName };

  const page = document.body.dataset.page;
  if (page === 'login') initLogin();
  if (page === 'reset') initReset();
})();
