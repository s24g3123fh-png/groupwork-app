// グループホーム画面の表示 (担当: 福元)
// 招待コード・メンバー一覧・容量の使用量・削除予定日。退出と再発行は groups.js(F3)を使う。
(async function () {
  const sb = window.supabase;
  const ui = window.ui;

  const ctx = await window.guard.requireMember();
  const groupId = ctx.group.id;
  window.layout.renderHeader(ctx.group.name, 'home');

  document.getElementById('invite-code').textContent = ctx.group.invite_code;

  // リーダーには「再発行」、リーダー以外には「グループを退出」を表示する
  const regenBtn = document.getElementById('regen-btn');
  const leaveBtn = document.getElementById('leave-btn');
  if (ctx.isLeader) {
    regenBtn.hidden = false;
    regenBtn.addEventListener('click', async () => {
      ui.clearError();
      const code = await window.groupsApi.regenerate(groupId);
      if (code) {
        document.getElementById('invite-code').textContent = code;
        ui.showInfo('招待コードを再発行しました。');
      }
    });
  } else {
    leaveBtn.hidden = false;
    leaveBtn.addEventListener('click', () => {
      ui.clearError();
      window.groupsApi.leave(groupId);
    });
  }

  // メンバー一覧(参加中のみ)
  try {
    const map = await window.guard.loadMemberMap(groupId);
    const active = Object.values(map).filter((m) => m.status === 'active');
    active.sort((a, b) => (a.position === 'leader' ? -1 : 0) - (b.position === 'leader' ? -1 : 0));
    document.getElementById('member-count').textContent = active.length;
    document.getElementById('member-list').innerHTML = active.map((m) =>
      '<li>' + ui.escapeHtml(m.display_name) +
      (m.position === 'leader' ? ' <span class="badge leader">リーダー</span>' : '') + '</li>'
    ).join('');
  } catch (err) {
    ui.showError(err);
  }

  // 設定値(使用量の上限・保存期間)
  let limit = 524288000;
  let months = 6;
  try {
    const { data } = await sb.from('app_settings').select('key, value')
      .in('key', ['usage_limit_bytes', 'retention_months']);
    (data || []).forEach((r) => {
      if (r.key === 'usage_limit_bytes') limit = Number(r.value);
      if (r.key === 'retention_months') months = Number(r.value);
    });
  } catch (err) { /* 既定値のまま表示する */ }

  // 容量の使用量(F11 の get_group_usage)
  try {
    const { data, error } = await sb.rpc('get_group_usage', { p_group: groupId });
    if (error) throw error;
    const used = Number(data) || 0;
    const pct = Math.min(100, (used / limit) * 100);
    document.getElementById('usage-bar').style.width = pct.toFixed(1) + '%';
    document.getElementById('usage-text').textContent = ui.fmtBytes(used) + ' / ' + ui.fmtBytes(limit);
  } catch (err) {
    document.getElementById('usage-text').textContent = '取得できませんでした';
    ui.showError(err);
  }

  // 削除予定日 = 作成日 + 保存期間。30日前から注意を表示する
  const del = new Date(ctx.group.created_at);
  del.setMonth(del.getMonth() + months);
  document.getElementById('delete-date').textContent = del.toLocaleDateString('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric',
  });
  const daysLeft = Math.ceil((del.getTime() - Date.now()) / 86400000);
  if (daysLeft <= 30) {
    const w = document.getElementById('retention-warn');
    w.hidden = false;
    w.textContent = daysLeft > 0
      ? 'このグループのデータは、あと' + daysLeft + '日で削除されます。必要な資料は保存してください。'
      : 'このグループのデータは、保存期間を過ぎたため、まもなく削除されます。';
  }
})();
