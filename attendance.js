// F9 出欠連絡 (担当: 山口)  event_detail.html で使う。
(async function () {
  const sb = window.supabase;
  const ui = window.ui;

  const ctx = await window.guard.requireMember();
  const groupId = ctx.group.id;
  const gq = '?group=' + encodeURIComponent(groupId);
  const eventId = ui.getParam('event');
  window.layout.renderHeader(ctx.group.name, 'events');
  document.getElementById('back-link').href = 'events.html' + gq;

  if (!eventId) { location.href = 'events.html' + gq; return; }

  const seg = document.getElementById('answer-seg');
  let ev = null;
  let memberMap = {};
  let answers = {};   // user_id -> answer

  function goBackSoon() {
    ui.showError('not_found');
    setTimeout(() => { location.href = 'events.html' + gq; }, 1500);
  }

  function render() {
    // 参加中のメンバーだけを対象にする(データがない人は未回答)
    const ids = Object.keys(memberMap).filter((u) => memberMap[u].status === 'active');
    const count = { present: 0, absent: 0, late: 0, none: 0 };
    ids.forEach((u) => { count[answers[u] || 'none']++; });

    document.getElementById('stats').innerHTML =
      '<div class="stat present"><b>' + count.present + '人</b>出席</div>' +
      '<div class="stat absent"><b>' + count.absent + '人</b>欠席</div>' +
      '<div class="stat late"><b>' + count.late + '人</b>遅刻</div>' +
      '<div class="stat"><b>' + count.none + '人</b>未回答</div>';

    document.getElementById('att-list').innerHTML = ids.map((u) => {
      const a = answers[u];
      return '<li class="row between"><span>' + ui.escapeHtml(memberMap[u].display_name) + '</span>' +
        (a ? '<span class="ans-' + a + '">' + ui.LABELS.answer[a] + '</span>'
           : '<span class="ans-none">未回答</span>') + '</li>';
    }).join('');

    // 自分の選択を強調する
    seg.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('selected', answers[ctx.user.id] === b.dataset.answer);
    });
  }

  async function load() {
    try {
      const { data: e, error } = await sb.from('events').select('*')
        .eq('id', eventId).eq('group_id', groupId).maybeSingle();
      if (error) throw error;
      if (!e) return goBackSoon();
      ev = e;

      memberMap = await window.guard.loadMemberMap(groupId);

      const { data: atts, error: aerr } = await sb.from('attendances')
        .select('user_id, answer').eq('event_id', eventId);
      if (aerr) throw aerr;
      answers = {};
      atts.forEach((a) => { answers[a.user_id] = a.answer; });

      document.getElementById('ev-title').textContent = ev.title;
      document.getElementById('ev-when').textContent = ui.fmtDateTime(ev.start_at);
      document.getElementById('ev-place').textContent = ev.place ? '場所:' + ev.place : '';
      const who = memberMap[ev.updated_by];
      document.getElementById('ev-updated').textContent =
        '最終更新:' + (who ? who.display_name : '(不明)') + ' ' + ui.fmtDateTime(ev.updated_at);

      // 作成者とリーダーには「編集」ボタンを表示する
      const edit = document.getElementById('edit-link');
      if (ctx.isLeader || ev.created_by === ctx.user.id) {
        edit.hidden = false;
        edit.href = 'event_form.html' + gq + '&event=' + encodeURIComponent(eventId);
      }
      render();
    } catch (err) {
      ui.showError(err);
    }
  }

  seg.addEventListener('click', async (e) => {
    const answer = e.target && e.target.dataset && e.target.dataset.answer;
    if (!answer) return;
    ui.clearError();
    const before = answers[ctx.user.id];
    answers[ctx.user.id] = answer;      // 先に表示を更新する
    render();
    try {
      const { error } = await sb.from('attendances').upsert(
        { event_id: eventId, group_id: groupId, user_id: ctx.user.id, answer: answer },
        { onConflict: 'event_id,user_id' }
      );
      if (error) throw error;
    } catch (err) {
      // 失敗したら、ボタンの選択を元に戻す
      if (before) answers[ctx.user.id] = before; else delete answers[ctx.user.id];
      render();
      const c = ui.codeOf(err);
      if (c === 'not_found') goBackSoon(); else ui.showError(err);
    }
  });

  load();
})();
