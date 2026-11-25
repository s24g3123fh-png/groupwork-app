// F4 グループチャット (担当: 福元)
(async function () {
  const sb = window.supabase;
  const ui = window.ui;
  const PAGE = 50;

  const ctx = await window.guard.requireMember();
  const groupId = ctx.group.id;
  window.layout.renderHeader(ctx.group.name, 'chat');

  const listEl = document.getElementById('msg-list');
  const moreBtn = document.getElementById('more-btn');
  const bodyEl = document.getElementById('body');

  let messages = [];   // 新しい順
  let memberMap = {};
  let hasMore = false;

  async function fetchPage(offset) {
    const { data, error } = await sb.from('messages')
      .select('id, user_id, body, created_at')
      .eq('group_id', groupId)
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE - 1);
    if (error) throw error;
    return data;
  }

  function render() {
    if (!messages.length) {
      listEl.innerHTML = '<p class="muted">まだ投稿がありません。</p>';
    } else {
      // 古い順に並べて表示する
      const asc = messages.slice().reverse();
      listEl.innerHTML = asc.map((m) => {
        const u = memberMap[m.user_id];
        let name = u ? u.display_name : '(不明)';
        if (u && u.status === 'left') name += '(退出済み)';
        const mine = m.user_id === ctx.user.id;
        return '<div class="chat-msg" data-id="' + m.id + '">' +
          '<div class="meta">' + ui.escapeHtml(name) + ' ・ ' + ui.fmtDateTime(m.created_at) +
          (mine ? ' <button type="button" class="btn danger small" data-del="' + m.id + '">削除</button>' : '') +
          '</div><div class="body">' + ui.escapeHtml(m.body) + '</div></div>';
      }).join('');
    }
    moreBtn.hidden = !hasMore;
  }

  async function reload() {
    try {
      memberMap = await window.guard.loadMemberMap(groupId);
      const rows = await fetchPage(0);
      messages = rows;
      hasMore = rows.length === PAGE;
      render();
    } catch (err) {
      ui.showError(err);
    }
  }

  moreBtn.addEventListener('click', async () => {
    ui.clearError();
    try {
      const rows = await fetchPage(messages.length);
      messages = messages.concat(rows);
      hasMore = rows.length === PAGE;
      render();
    } catch (err) {
      ui.showError(err);
    }
  });

  document.getElementById('refresh-btn').addEventListener('click', () => { ui.clearError(); reload(); });

  document.getElementById('post-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    ui.clearError();
    const text = bodyEl.value;
    if (!ui.validate(text, 'メッセージ', 1000, true)) return;
    const btn = document.getElementById('post-btn');
    btn.disabled = true;
    try {
      const { error } = await sb.from('messages').insert({
        group_id: groupId, user_id: ctx.user.id, body: text.trim(),
      });
      if (error) throw error;
      bodyEl.value = '';          // 成功したときだけ入力を消す(失敗時は残す)
      await reload();
    } catch (err) {
      ui.showError(err);
    } finally {
      btn.disabled = false;
    }
  });

  listEl.addEventListener('click', async (e) => {
    const id = e.target && e.target.dataset && e.target.dataset.del;
    if (!id) return;
    ui.clearError();
    if (!ui.confirmDelete('このメッセージ')) return;
    try {
      const { error } = await sb.from('messages').delete().eq('id', id);
      if (error) throw error;
      await reload();
    } catch (err) {
      ui.showError(err);
    }
  });

  reload();
})();
