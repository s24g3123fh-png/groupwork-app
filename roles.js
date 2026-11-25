// F6 役割設定 (担当: 山口)
(async function () {
  const sb = window.supabase;
  const ui = window.ui;

  const ctx = await window.guard.requireMember();
  const groupId = ctx.group.id;
  window.layout.renderHeader(ctx.group.name, 'roles');

  const listEl = document.getElementById('role-list');
  const targetEl = document.getElementById('target');
  const presetEl = document.getElementById('preset');
  const freeWrap = document.getElementById('free-wrap');
  const freeEl = document.getElementById('free');

  let memberMap = {};
  let roles = [];

  function activeIds() {
    return Object.keys(memberMap).filter((uid) => memberMap[uid].status === 'active');
  }

  function render() {
    // 参加中のメンバーごとに役割をまとめて表示する
    listEl.innerHTML = activeIds().map((uid) => {
      const m = memberMap[uid];
      const mine = roles.filter((r) => r.target_user_id === uid);
      const items = mine.length
        ? mine.map((r) =>
          '<li><div class="row between"><span>' + ui.escapeHtml(r.role_name) + '</span>' +
          '<span class="row">' +
          '<button type="button" class="btn secondary small" data-edit="' + r.id + '">変更</button>' +
          '<button type="button" class="btn danger small" data-del="' + r.id + '">削除</button></span></div>' +
          '<div class="muted">最終変更:' + ui.escapeHtml(nameOf(r.updated_by)) + ' ' + ui.fmtDateTime(r.updated_at) + '</div></li>'
        ).join('')
        : '<li class="muted">役割なし</li>';
      return '<div class="card"><strong>' + ui.escapeHtml(m.display_name) + '</strong>' +
        (m.position === 'leader' ? ' <span class="badge leader">リーダー</span>' : '') +
        '<ul class="list">' + items + '</ul></div>';
    }).join('');
  }

  function nameOf(uid) {
    const m = memberMap[uid];
    return m ? m.display_name : '(不明)';
  }

  async function load() {
    try {
      memberMap = await window.guard.loadMemberMap(groupId);
      const { data, error } = await sb.from('roles')
        .select('id, target_user_id, role_name, updated_by, updated_at')
        .eq('group_id', groupId)
        .order('updated_at', { ascending: true });
      if (error) throw error;
      roles = data;

      const prev = targetEl.value;
      targetEl.innerHTML = activeIds().map((uid) =>
        '<option value="' + uid + '">' + ui.escapeHtml(memberMap[uid].display_name) + '</option>').join('');
      if (prev) targetEl.value = prev;
      render();
    } catch (err) {
      ui.showError(err);
    }
  }

  function currentRoleName() {
    return presetEl.value === '__free__' ? freeEl.value.trim() : presetEl.value;
  }

  presetEl.addEventListener('change', () => { freeWrap.hidden = presetEl.value !== '__free__'; });

  document.getElementById('role-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    ui.clearError();
    const name = currentRoleName();
    if (!ui.validate(name, '役割名', 20, true)) return;
    const target = targetEl.value;
    if (!target) return ui.showError('required', { label: 'メンバー' });
    // 同じ人に同じ役割名がすでにある場合は登録しない
    if (roles.some((r) => r.target_user_id === target && r.role_name === name)) {
      return ui.showInfo('この役割はすでに設定されています。');
    }
    try {
      const { error } = await sb.from('roles').insert({
        group_id: groupId, target_user_id: target, role_name: name, updated_by: ctx.user.id,
      });
      if (error) {
        if (error.code === '23505') return ui.showInfo('この役割はすでに設定されています。');
        throw error;
      }
      freeEl.value = '';
      await load();
    } catch (err) {
      ui.showError(err);
    }
  });

  listEl.addEventListener('click', async (e) => {
    const t = e.target;
    if (!t || !t.dataset) return;
    ui.clearError();

    if (t.dataset.del) {
      const r = roles.find((x) => x.id === t.dataset.del);
      if (!r) return ui.showError('not_found');
      if (!ui.confirmDelete('役割『' + r.role_name + '』(' + nameOf(r.target_user_id) + ')')) return;
      const { error } = await sb.from('roles').delete().eq('id', r.id);
      if (error) ui.showError(error);
      await load();
    }

    if (t.dataset.edit) {
      const r = roles.find((x) => x.id === t.dataset.edit);
      if (!r) return ui.showError('not_found');
      const input = window.prompt('新しい役割名(20文字以内)', r.role_name);
      if (input === null) return;
      const name = input.trim();
      if (!ui.validate(name, '役割名', 20, true)) return;
      if (name === r.role_name) return;
      if (roles.some((x) => x.target_user_id === r.target_user_id && x.role_name === name)) {
        return ui.showInfo('この役割はすでに設定されています。');
      }
      const { error } = await sb.from('roles').update({ role_name: name }).eq('id', r.id);
      if (error) ui.showError(error);
      await load();
    }
  });

  load();
})();
