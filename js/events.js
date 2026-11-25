// F8 予定共有 (担当: 山口)
// events.html(一覧)と event_form.html(登録・編集)で使う。
(async function () {
  const sb = window.supabase;
  const ui = window.ui;

  const ctx = await window.guard.requireMember();
  const groupId = ctx.group.id;
  const gq = '?group=' + encodeURIComponent(groupId);
  window.layout.renderHeader(ctx.group.name, 'events');

  const page = document.body.dataset.page;

  // ============ 一覧 ============
  async function initList() {
    document.getElementById('add-link').href = 'event_form.html' + gq;
    const listEl = document.getElementById('event-list');
    const pastEl = document.getElementById('past-list');
    const pastTitle = document.getElementById('past-title');

    function card(ev, myAnswer, past) {
      const ans = myAnswer
        ? '<span class="ans-' + myAnswer + '">' + ui.LABELS.answer[myAnswer] + '</span>'
        : '<span class="ans-none">未回答</span>';
      return '<a class="card' + (past ? ' past' : '') + '" style="display:block;text-decoration:none;color:inherit" href="event_detail.html' +
        gq + '&event=' + encodeURIComponent(ev.id) + '">' +
        '<div class="row between"><strong>' + ui.escapeHtml(ev.title) + '</strong><span>' + ans + '</span></div>' +
        '<div class="muted">' + ui.fmtDateTime(ev.start_at) +
        (ev.place ? ' ・ ' + ui.escapeHtml(ev.place) : '') + '</div></a>';
    }

    try {
      const { data: evs, error } = await sb.from('events')
        .select('id, title, start_at, place')
        .eq('group_id', groupId)
        .order('start_at', { ascending: true });
      if (error) throw error;

      const { data: mine, error: aerr } = await sb.from('attendances')
        .select('event_id, answer').eq('group_id', groupId).eq('user_id', ctx.user.id);
      if (aerr) throw aerr;
      const myMap = {};
      mine.forEach((a) => { myMap[a.event_id] = a.answer; });

      // 終わった予定 = 予定の日付が今日より前(当日は終わった扱いにしない)
      const today = ui.todayJst();
      const upcoming = evs.filter((e) => ui.dateOfJst(e.start_at) >= today);
      const past = evs.filter((e) => ui.dateOfJst(e.start_at) < today).reverse();

      listEl.innerHTML = upcoming.length
        ? upcoming.map((e) => card(e, myMap[e.id], false)).join('')
        : '<p class="muted card">これからの予定はありません。</p>';
      pastTitle.hidden = past.length === 0;
      pastEl.innerHTML = past.map((e) => card(e, myMap[e.id], true)).join('');
    } catch (err) {
      ui.showError(err);
    }
  }

  // ============ 登録・編集 ============
  async function initForm() {
    const eventId = ui.getParam('event');
    const backLink = document.getElementById('back-link');
    backLink.href = eventId ? 'event_detail.html' + gq + '&event=' + encodeURIComponent(eventId) : 'events.html' + gq;

    const titleEl = document.getElementById('title');
    const startEl = document.getElementById('start');
    const placeEl = document.getElementById('place');
    const submitBtn = document.getElementById('submit-btn');
    const delBtn = document.getElementById('delete-btn');

    if (eventId) {
      document.getElementById('form-title').textContent = '予定を編集';
      submitBtn.textContent = '変更する';
      try {
        const { data: ev, error } = await sb.from('events').select('*')
          .eq('id', eventId).eq('group_id', groupId).maybeSingle();
        if (error) throw error;
        if (!ev) {
          ui.showError('not_found');
          setTimeout(() => { location.href = 'events.html' + gq; }, 1500);
          return;
        }
        if (!(ctx.isLeader || ev.created_by === ctx.user.id)) {
          ui.showError('forbidden');
          submitBtn.disabled = true;
          return;
        }
        titleEl.value = ev.title;
        startEl.value = ui.isoToLocalInput(ev.start_at);
        placeEl.value = ev.place || '';
        delBtn.hidden = false;
        delBtn.addEventListener('click', async () => {
          ui.clearError();
          if (!ui.confirmDelete('予定『' + ev.title + '』(出欠も一緒に削除されます)')) return;
          const { error: derr } = await sb.from('events').delete().eq('id', eventId);
          if (derr) return ui.showError(derr);
          location.href = 'events.html' + gq;
        });
      } catch (err) {
        return ui.showError(err);
      }
    }

    document.getElementById('event-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      ui.clearError();
      if (!ui.validate(titleEl.value, '予定名', 50, true)) return;
      if (!startEl.value) return ui.showError('required', { label: '日時' });
      if (!ui.validate(placeEl.value, '場所', 50, false)) return;

      const payload = {
        title: titleEl.value.trim(),
        start_at: ui.localInputToIso(startEl.value),
        place: placeEl.value.trim() || null,
      };
      submitBtn.disabled = true;
      try {
        if (eventId) {
          const { data, error } = await sb.from('events').update(payload).eq('id', eventId).select('id');
          if (error) throw error;
          if (!data || data.length === 0) {
            ui.showError('not_found');
            setTimeout(() => { location.href = 'events.html' + gq; }, 1500);
            return;
          }
          location.href = 'event_detail.html' + gq + '&event=' + encodeURIComponent(eventId);
        } else {
          const { data, error } = await sb.from('events').insert(Object.assign(
            { group_id: groupId, created_by: ctx.user.id, updated_by: ctx.user.id }, payload)).select('id').single();
          if (error) throw error;
          location.href = 'event_detail.html' + gq + '&event=' + encodeURIComponent(data.id);
        }
      } catch (err) {
        ui.showError(err);
        submitBtn.disabled = false;
      }
    });
  }

  if (page === 'events') initList();
  if (page === 'event_form') initForm();
})();
