// F2 グループ作成 / F3 グループ参加・退出 (担当: 小野山)
// groups.html / group_new.html / group_join.html / home.html(退出・再発行)で使う。
(function () {
  const sb = window.supabase;
  const ui = window.ui;

  // ---------- グループ一覧 ----------
  async function initList() {
    const user = await window.guard.requireLogin();
    window.layout.renderHeader('', 'groups');

    const flash = sessionStorage.getItem('flash_error');
    if (flash) { sessionStorage.removeItem('flash_error'); ui.showError(flash); }

    const listEl = document.getElementById('group-list');
    try {
      const { data, error } = await sb
        .from('members')
        .select('group_id, position, groups ( id, name )')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .order('joined_at', { ascending: false });
      if (error) throw error;
      if (!data.length) {
        listEl.innerHTML = '<li class="muted">参加中のグループはありません。「グループを作成」か「グループに参加」を選んでください。</li>';
      } else {
        listEl.innerHTML = data.map((m) => {
          const g = m.groups;
          if (!g) return '';
          return '<li class="row between"><a href="home.html?group=' + encodeURIComponent(g.id) + '">' +
            ui.escapeHtml(g.name) + '</a><span class="badge' + (m.position === 'leader' ? ' leader' : '') + '">' +
            ui.LABELS.position[m.position] + '</span></li>';
        }).join('');
      }
    } catch (err) {
      listEl.innerHTML = '';
      ui.showError(err);
    }

    // 表示名の変更 (優先度 C)
    const input = document.getElementById('display-name');
    try {
      const { data: p } = await sb.from('profiles').select('display_name').eq('id', user.id).maybeSingle();
      if (p) input.value = p.display_name;
    } catch (err) { /* 表示名が取れなくても一覧は使える */ }
    document.getElementById('name-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      ui.clearError();
      if (await window.authApi.updateDisplayName(user.id, input.value)) ui.showInfo('表示名を変更しました。');
    });
  }

  // ---------- グループ作成 ----------
  async function initNew() {
    await window.guard.requireLogin();
    window.layout.renderHeader('', 'groups');
    const form = document.getElementById('new-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      ui.clearError();
      const name = document.getElementById('group-name').value.trim();
      if (!ui.validate(name, 'グループ名', 30, true)) return;
      const btn = document.getElementById('submit-btn');
      btn.disabled = true;
      try {
        const { data, error } = await sb.rpc('create_group', { p_name: name });
        if (error) throw error;
        location.href = 'home.html?group=' + encodeURIComponent(data.group_id);
      } catch (err) {
        ui.showError(err);
        btn.disabled = false;
      }
    });
  }

  // ---------- グループ参加 ----------
  async function initJoin() {
    await window.guard.requireLogin();
    window.layout.renderHeader('', 'groups');
    const input = document.getElementById('invite-code');
    input.addEventListener('input', () => { input.value = input.value.toUpperCase(); });
    document.getElementById('join-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      ui.clearError();
      const code = input.value.trim().toUpperCase();
      if (!code) return ui.showError('required', { label: '招待コード' });
      const btn = document.getElementById('submit-btn');
      btn.disabled = true;
      try {
        const { data, error } = await sb.rpc('join_group', { p_code: code });
        if (error) throw error;
        location.href = 'home.html?group=' + encodeURIComponent(data);
      } catch (err) {
        const c = ui.codeOf(err);
        if (c === 'already_member') {
          // 参加済みなら、そのグループのホームへ移動する
          const { data: g } = await sb.from('groups').select('id').eq('invite_code', code).maybeSingle();
          if (g) { location.href = 'home.html?group=' + encodeURIComponent(g.id); return; }
        }
        ui.showError(err);
        btn.disabled = false;
      }
    });
  }

  // ---------- 退出・再発行 (home.js から呼ぶ) ----------
  async function leave(groupId) {
    if (!window.confirm('このグループを退出します。\n本当に退出しますか?')) return false;
    const { error } = await sb.rpc('leave_group', { p_group: groupId });
    if (error) { ui.showError(error); return false; }
    location.href = 'groups.html';
    return true;
  }

  async function regenerate(groupId) {
    if (!window.confirm('招待コードを再発行します。古いコードは使えなくなります。\n本当に再発行しますか?')) return null;
    const { data, error } = await sb.rpc('regenerate_invite_code', { p_group: groupId });
    if (error) { ui.showError(error); return null; }
    return data;
  }

  window.groupsApi = { leave, regenerate };

  const page = document.body.dataset.page;
  if (page === 'groups') initList();
  if (page === 'group_new') initNew();
  if (page === 'group_join') initJoin();
})();
