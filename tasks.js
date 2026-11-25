// F7 タスク管理・進捗確認 (担当: 福元)
// tasks.html(一覧)と task_form.html(登録・編集)で使う。
(async function () {
  const sb = window.supabase;
  const ui = window.ui;

  const ctx = await window.guard.requireMember();
  const groupId = ctx.group.id;
  const gq = '?group=' + encodeURIComponent(groupId);
  window.layout.renderHeader(ctx.group.name, 'tasks');

  const page = document.body.dataset.page;
  const memberMap = await window.guard.loadMemberMap(groupId).catch((e) => { ui.showError(e); return {}; });

  // ============ 一覧 ============
  async function initList() {
    document.getElementById('add-link').href = 'task_form.html' + gq;
    const listEl = document.getElementById('task-list');
    const mineOnly = document.getElementById('mine-only');
    let tasks = [];

    function nameOf(uid) {
      const m = memberMap[uid];
      return m ? m.display_name : '(不明)';
    }

    function render() {
      const today = ui.todayJst();
      let rows = tasks.slice();
      if (mineOnly.checked) rows = rows.filter((t) => t.assignee_id === ctx.user.id);
      if (!rows.length) {
        listEl.innerHTML = '<p class="muted card">タスクはありません。</p>';
        return;
      }
      listEl.innerHTML = rows.map((t) => {
        const assignee = memberMap[t.assignee_id];
        const noAssignee = !t.assignee_id || !assignee || assignee.status !== 'active';
        const overdue = t.due_date && t.due_date < today && t.status !== 'done';
        const canEdit = ctx.isLeader || t.created_by === ctx.user.id;
        const isAssignee = t.assignee_id === ctx.user.id;

        let statusHtml;
        if (isAssignee) {
          statusHtml = '<select data-status="' + t.id + '" aria-label="状態">' +
            ['todo', 'doing', 'done'].map((s) =>
              '<option value="' + s + '"' + (t.status === s ? ' selected' : '') + '>' +
              ui.LABELS.taskStatus[s] + '</option>').join('') + '</select>';
        } else {
          statusHtml = '<span class="badge">' + ui.LABELS.taskStatus[t.status] + '</span>';
        }

        return '<div class="card' + (overdue ? ' overdue' : '') + '">' +
          '<div class="row between"><strong>' + ui.escapeHtml(t.title) + '</strong>' + statusHtml + '</div>' +
          (t.detail ? '<div class="muted" style="white-space:pre-wrap">' + ui.escapeHtml(t.detail) + '</div>' : '') +
          '<div class="muted">' + (noAssignee ? '担当者なし' : ui.escapeHtml(assignee.display_name)) +
          ' ・ ' + (t.due_date ? '期限 ' + t.due_date.slice(5).replace('-', '/') : '期限なし') +
          (overdue ? ' <span class="badge red">期限切れ</span>' : '') + '</div>' +
          '<div class="muted">更新:' + ui.escapeHtml(nameOf(t.updated_by)) + ' ' + ui.fmtShort(t.updated_at) + '</div>' +
          (canEdit ? '<div style="margin-top:8px"><a class="btn secondary small" href="task_form.html' + gq +
            '&task=' + encodeURIComponent(t.id) + '">編集</a></div>' : '') +
          '</div>';
      }).join('');
    }

    async function load() {
      try {
        const { data, error } = await sb.from('tasks')
          .select('id, title, detail, assignee_id, due_date, status, created_by, updated_by, updated_at')
          .eq('group_id', groupId)
          .order('due_date', { ascending: true, nullsFirst: false })   // 期限の近い順(期限なしは最後)
          .order('created_at', { ascending: true });
        if (error) throw error;
        tasks = data;
        render();
      } catch (err) {
        ui.showError(err);
      }
    }

    mineOnly.addEventListener('change', render);

    listEl.addEventListener('change', async (e) => {
      const id = e.target && e.target.dataset && e.target.dataset.status;
      if (!id) return;
      ui.clearError();
      const { error } = await sb.rpc('update_task_status', { p_task: id, p_status: e.target.value });
      if (error) ui.showError(error);
      await load();   // 成功・失敗どちらでも最新の状態に戻す
    });

    load();
  }

  // ============ 登録・編集 ============
  async function initForm() {
    const taskId = ui.getParam('task');
    document.getElementById('back-link').href = 'tasks.html' + gq;

    const sel = document.getElementById('assignee');
    Object.keys(memberMap)
      .filter((uid) => memberMap[uid].status === 'active')
      .forEach((uid) => {
        const o = document.createElement('option');
        o.value = uid;
        o.textContent = memberMap[uid].display_name;
        sel.appendChild(o);
      });

    const titleEl = document.getElementById('title');
    const detailEl = document.getElementById('detail');
    const dueEl = document.getElementById('due');
    const submitBtn = document.getElementById('submit-btn');
    const delBtn = document.getElementById('delete-btn');

    if (taskId) {
      document.getElementById('form-title').textContent = 'タスクを編集';
      submitBtn.textContent = '変更する';
      try {
        const { data: t, error } = await sb.from('tasks').select('*').eq('id', taskId).eq('group_id', groupId).maybeSingle();
        if (error) throw error;
        if (!t) {
          sessionStorage.setItem('flash_error', 'not_found');
          ui.showError('not_found');
          setTimeout(() => { location.href = 'tasks.html' + gq; }, 1500);
          return;
        }
        if (!(ctx.isLeader || t.created_by === ctx.user.id)) {
          ui.showError('forbidden');
          submitBtn.disabled = true;
          return;
        }
        titleEl.value = t.title;
        detailEl.value = t.detail || '';
        dueEl.value = t.due_date || '';
        if (t.assignee_id && memberMap[t.assignee_id] && memberMap[t.assignee_id].status === 'active') {
          sel.value = t.assignee_id;
        }
        delBtn.hidden = false;
        delBtn.addEventListener('click', async () => {
          ui.clearError();
          if (!ui.confirmDelete('タスク『' + t.title + '』')) return;
          const { error: derr } = await sb.from('tasks').delete().eq('id', taskId);
          if (derr) return ui.showError(derr);
          location.href = 'tasks.html' + gq;
        });
      } catch (err) {
        return ui.showError(err);
      }
    }

    document.getElementById('task-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      ui.clearError();
      if (!ui.validate(titleEl.value, 'タスク名', 50, true)) return;
      if (!ui.validate(detailEl.value, '内容', 500, false)) return;

      const payload = {
        title: titleEl.value.trim(),
        detail: detailEl.value.trim() || null,
        assignee_id: sel.value || null,
        due_date: dueEl.value || null,
      };
      submitBtn.disabled = true;
      try {
        let res;
        if (taskId) {
          res = await sb.from('tasks').update(payload).eq('id', taskId).select('id');
          // 更新できた行が0件 = 削除済み、または権限なし
          if (!res.error && (!res.data || res.data.length === 0)) {
            ui.showError('not_found');
            setTimeout(() => { location.href = 'tasks.html' + gq; }, 1500);
            return;
          }
        } else {
          res = await sb.from('tasks').insert(Object.assign({ group_id: groupId }, payload,
            { created_by: ctx.user.id, updated_by: ctx.user.id }));
        }
        if (res.error) throw res.error;
        location.href = 'tasks.html' + gq;
      } catch (err) {
        ui.showError(err);
        submitBtn.disabled = false;
      }
    });
  }

  if (page === 'tasks') initList();
  if (page === 'task_form') initForm();
})();
