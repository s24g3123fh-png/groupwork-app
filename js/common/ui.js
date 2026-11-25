// エラー表示・削除前の確認・入力チェック(11.4 / 11.6)
(function () {
  const MESSAGES = {
    login_failed: 'メールアドレスかパスワードが正しくありません。',
    email_mismatch: '確認用のメールアドレスが一致しません。',
    email_taken: 'このメールアドレスはすでに登録されています。',
    not_member: 'このグループには参加していません。グループ一覧に戻ります。',
    invalid_code: '招待コードが正しくありません。リーダーから受け取った8文字の英数字を確認してください。',
    group_full: 'このグループはすでに6人参加しているため、参加できません。',
    already_member: 'すでにこのグループに参加しています。',
    leader_cannot_leave: 'リーダーはグループを退出できません。',
    forbidden: 'この操作を行う権限がありません。',
    required: '{label}を入力してください。',
    too_long: '{label}は{max}文字以内で入力してください。',
    file_too_large: '10MBを超えるファイルはアップロードできません。',
    invalid_type: 'アップロードできるのは、PDF・Word・Excel・PNG・JPEGのファイルだけです。',
    over_limit: 'グループの保存容量の上限に達しているため、アップロードできません。不要なファイルを削除してください。',
    not_found: '対象のデータが見つかりません。削除された可能性があります。',
    network: '通信に失敗しました。接続を確認して、もう一度お試しください。',
  };

  const KNOWN = Object.keys(MESSAGES);

  // DB関数の例外メッセージ等から、エラーコードを取り出す
  function codeOf(err) {
    if (!err) return null;
    if (typeof err === 'string') return KNOWN.includes(err) ? err : null;
    const text = [err.message, err.details, err.hint].filter(Boolean).join(' ');
    for (const c of KNOWN) {
      if (text.includes(c)) return c;
    }
    if (err.code === '42501') return 'forbidden';
    if (err.code === 'PGRST116') return 'not_found';
    if (err.name === 'TypeError' || /fetch|network/i.test(text)) return 'network';
    return null;
  }

  function ensureBox() {
    let box = document.getElementById('error-box');
    if (!box) {
      box = document.createElement('div');
      box.id = 'error-box';
      box.className = 'error-box';
      box.setAttribute('role', 'alert');
      const main = document.querySelector('main') || document.body;
      main.insertBefore(box, main.firstChild);
    }
    return box;
  }

  // showError(エラーコード, {label, max}) 画面上部にメッセージを出す
  function showError(code, params) {
    const c = typeof code === 'string' && MESSAGES[code] ? code : codeOf(code) || 'network';
    let msg = MESSAGES[c];
    const p = params || {};
    msg = msg.replace('{label}', p.label || '').replace('{max}', p.max != null ? p.max : '');
    const box = ensureBox();
    box.textContent = msg;
    box.hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return c;
  }

  function clearError() {
    const box = document.getElementById('error-box');
    if (box) box.hidden = true;
  }

  function showInfo(text) {
    const box = ensureBox();
    box.textContent = text;
    box.hidden = false;
    box.classList.add('info');
    setTimeout(() => {
      box.classList.remove('info');
      box.hidden = true;
    }, 3000);
  }

  // confirmDelete('タスク『発表原稿』') -> true / false
  function confirmDelete(name) {
    return window.confirm(name + '\n本当に削除しますか?');
  }

  // checkInput(値, 項目名, 上限, 必須か) -> '' | 'too_long' | 'required'
  function checkInput(value, label, max, required) {
    const v = (value == null ? '' : String(value)).trim();
    if (required && v.length === 0) return 'required';
    if (v.length > max) return 'too_long';
    return '';
  }

  // 入力チェックしてエラーなら表示。OKなら true
  function validate(value, label, max, required) {
    const r = checkInput(value, label, max, required);
    if (r) {
      showError(r, { label: label, max: max });
      return false;
    }
    return true;
  }

  // 表示用ユーティリティ
  const LABELS = {
    position: { leader: 'リーダー', member: 'メンバー' },
    status: { active: '参加中', left: '退出済み' },
    taskStatus: { todo: '未着手', doing: '作業中', done: '完了' },
    answer: { present: '出席', absent: '欠席', late: '遅刻' },
  };

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  const tz = 'Asia/Tokyo';
  function fmtDateTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleString('ja-JP', {
      timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  }
  function fmtShort(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleString('ja-JP', { timeZone: tz, month: 'numeric', day: 'numeric' });
  }
  // 日本時間の「今日」を YYYY-MM-DD で返す
  function todayJst() {
    return new Date().toLocaleDateString('sv-SE', { timeZone: tz });
  }
  // timestamptz -> 日本時間の YYYY-MM-DD
  function dateOfJst(iso) {
    return new Date(iso).toLocaleDateString('sv-SE', { timeZone: tz });
  }
  // datetime-local 入力(日本時間) -> ISO
  function localInputToIso(v) {
    return new Date(v + ':00+09:00').toISOString();
  }
  // ISO -> datetime-local 入力値(日本時間)
  function isoToLocalInput(iso) {
    const d = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
    return d.toISOString().slice(0, 16);
  }
  function fmtBytes(n) {
    const mb = n / 1024 / 1024;
    if (mb >= 1) return Math.round(mb) + 'MB';
    return Math.max(0, Math.round(n / 1024)) + 'KB';
  }

  function getParam(name) {
    return new URLSearchParams(location.search).get(name);
  }

  window.ui = {
    MESSAGES, showError, clearError, showInfo, confirmDelete, checkInput, validate, codeOf,
    LABELS, escapeHtml, fmtDateTime, fmtShort, todayJst, dateOfJst,
    localInputToIso, isoToLocalInput, fmtBytes, getParam,
  };
  window.showError = showError;
  window.confirmDelete = confirmDelete;
  window.checkInput = checkInput;
})();
