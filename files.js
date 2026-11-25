// F5 ファイル共有 / F11 容量チェック(画面側) (担当: 町田)
(async function () {
  const sb = window.supabase;
  const ui = window.ui;
  const BUCKET = 'group-files';
  const MAX_BYTES = 10 * 1024 * 1024;
  const EXT_MIME = {
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
  };

  const ctx = await window.guard.requireMember();
  const groupId = ctx.group.id;
  window.layout.renderHeader(ctx.group.name, 'files');

  const listEl = document.getElementById('file-list');
  const searchEl = document.getElementById('search');
  const sortEl = document.getElementById('sort');
  const uploadBtn = document.getElementById('upload-btn');
  const inputEl = document.getElementById('file-input');

  let files = [];
  let memberMap = {};

  function mimeOf(file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    return EXT_MIME[ext] || null;
  }

  function nameOf(uid) {
    const m = memberMap[uid];
    if (!m) return '(不明)';
    return m.display_name + (m.status === 'left' ? '(退出済み)' : '');
  }

  function render() {
    const q = searchEl.value.trim().toLowerCase();
    let rows = files.filter((f) => !q || f.file_name.toLowerCase().includes(q));
    const s = sortEl.value;
    rows.sort((a, b) => {
      if (s === 'user') {
        const c = nameOf(a.user_id).localeCompare(nameOf(b.user_id), 'ja');
        return c !== 0 ? c : new Date(b.created_at) - new Date(a.created_at);
      }
      const d = new Date(a.created_at) - new Date(b.created_at);
      return s === 'date_asc' ? d : -d;
    });
    if (!rows.length) {
      listEl.innerHTML = '<p class="muted card">ファイルはありません。</p>';
      return;
    }
    listEl.innerHTML = rows.map((f) =>
      '<div class="card"><div style="word-break:break-all"><strong>' + ui.escapeHtml(f.file_name) + '</strong></div>' +
      '<div class="muted">' + ui.escapeHtml(nameOf(f.user_id)) + ' ・ ' + ui.fmtDateTime(f.created_at) +
      ' ・ ' + ui.fmtBytes(f.size_bytes) + '</div>' +
      '<div class="row" style="margin-top:8px">' +
      '<button type="button" class="btn secondary small" data-dl="' + f.id + '">ダウンロード</button>' +
      (f.user_id === ctx.user.id
        ? '<button type="button" class="btn danger small" data-del="' + f.id + '">削除</button>' : '') +
      '</div></div>'
    ).join('');
  }

  async function load() {
    try {
      memberMap = await window.guard.loadMemberMap(groupId);
      const { data, error } = await sb.from('files')
        .select('id, user_id, file_name, mime_type, size_bytes, storage_path, created_at')
        .eq('group_id', groupId);
      if (error) throw error;
      files = data;
      render();
    } catch (err) {
      ui.showError(err);
    }
  }

  async function showUsage() {
    const note = document.getElementById('usage-note');
    try {
      const { data, error } = await sb.rpc('get_group_usage', { p_group: groupId });
      if (error) throw error;
      const { data: st } = await sb.from('app_settings').select('value').eq('key', 'usage_limit_bytes').maybeSingle();
      const limit = st ? Number(st.value) : 524288000;
      const used = Number(data) || 0;
      note.textContent = '容量の使用量:' + ui.fmtBytes(used) + ' / ' + ui.fmtBytes(limit) +
        (used >= limit ? '(上限に達しています)' : '');
    } catch (err) {
      note.textContent = '';
    }
  }

  async function upload() {
    ui.clearError();
    const file = inputEl.files && inputEl.files[0];
    if (!file) return ui.showError('required', { label: 'ファイル' });
    // ブラウザ側の確認(サーバ側でも同じ確認をする)
    if (file.size > MAX_BYTES) return ui.showError('file_too_large');
    const mime = mimeOf(file);
    if (!mime) return ui.showError('invalid_type');

    uploadBtn.disabled = true;
    let registered = null;
    try {
      // 1) 形式・サイズ・使用量を確認して、ファイル情報を登録する
      const { data, error } = await sb.rpc('register_file', {
        p_group: groupId, p_name: file.name, p_mime: mime, p_size: file.size,
      });
      if (error) throw error;
      registered = data;

      // 2) Storage にアップロードする
      const up = await sb.storage.from(BUCKET).upload(registered.storage_path, file, {
        contentType: mime, upsert: false,
      });
      if (up.error) {
        // 失敗したら、登録したファイル情報を削除する
        await sb.from('files').delete().eq('id', registered.file_id);
        registered = null;
        throw up.error;
      }
      inputEl.value = '';
      ui.showInfo('アップロードしました。');
      await load();
      await showUsage();
    } catch (err) {
      const c = ui.codeOf(err);
      if (!c && err && /size|payload too large/i.test(String(err.message))) ui.showError('file_too_large');
      else if (!c && err && /mime|type/i.test(String(err.message))) ui.showError('invalid_type');
      else ui.showError(err);
    } finally {
      uploadBtn.disabled = false;
    }
  }

  async function download(id) {
    const f = files.find((x) => x.id === id);
    if (!f) return ui.showError('not_found');
    // メンバーだけが有効期限60秒のURLで取得する
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(f.storage_path, 60, { download: f.file_name });
    if (error || !data) return ui.showError(error && /not found/i.test(error.message) ? 'not_found' : (error || 'network'));
    location.href = data.signedUrl;
  }

  async function remove(id) {
    const f = files.find((x) => x.id === id);
    if (!f) return ui.showError('not_found');
    if (f.user_id !== ctx.user.id) return ui.showError('forbidden');
    if (!ui.confirmDelete('ファイル『' + f.file_name + '』')) return;
    try {
      // Storage のファイルを先に削除し、そのあとファイル情報を削除する
      const { error: serr } = await sb.storage.from(BUCKET).remove([f.storage_path]);
      if (serr) throw serr;
      const { error } = await sb.from('files').delete().eq('id', id);
      if (error) throw error;
      await load();
      await showUsage();
    } catch (err) {
      ui.showError(err);
    }
  }

  uploadBtn.addEventListener('click', upload);
  searchEl.addEventListener('input', render);
  sortEl.addEventListener('change', render);
  listEl.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.dataset) return;
    ui.clearError();
    if (t.dataset.dl) download(t.dataset.dl);
    if (t.dataset.del) remove(t.dataset.del);
  });

  load();
  showUsage();
})();
