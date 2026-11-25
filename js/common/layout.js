// 共通ヘッダーとメニュー(11.4)
(function () {
  const MENU = [
    { key: 'home', label: 'ホーム', file: 'home.html' },
    { key: 'chat', label: 'チャット', file: 'chat.html' },
    { key: 'files', label: 'ファイル', file: 'files.html' },
    { key: 'roles', label: '役割', file: 'roles.html' },
    { key: 'tasks', label: 'タスク', file: 'tasks.html' },
    { key: 'events', label: '予定', file: 'events.html' },
  ];

  function ensureHeader() {
    let h = document.getElementById('app-header');
    if (!h) {
      h = document.createElement('header');
      h.id = 'app-header';
      h.className = 'app-header';
      document.body.insertBefore(h, document.body.firstChild);
    }
    return h;
  }

  // renderHeader(グループ名, 今の画面)
  // グループ名が空なら、グループ選択前の画面(ログアウトのみ)
  function renderHeader(groupName, current) {
    const h = ensureHeader();
    const title = window.ui.escapeHtml(groupName || 'グループワーク支援ツール');
    h.innerHTML =
      '<span class="app-title">' + title + '</span>' +
      '<button type="button" class="link-btn" id="logout-btn">ログアウト</button>';
    document.getElementById('logout-btn').addEventListener('click', window.guard.logout);

    if (groupName) {
      const gid = encodeURIComponent(window.ui.getParam('group') || '');
      let nav = document.getElementById('app-nav');
      if (!nav) {
        nav = document.createElement('nav');
        nav.id = 'app-nav';
        nav.className = 'app-nav';
        document.body.appendChild(nav);
      }
      nav.innerHTML = MENU.map((m) =>
        '<a href="' + m.file + '?group=' + gid + '"' +
        (m.key === current ? ' class="active" aria-current="page"' : '') + '>' +
        m.label + '</a>'
      ).join('');
      document.body.classList.add('has-nav');
    }
  }

  window.layout = { renderHeader: renderHeader };
  window.renderHeader = renderHeader;
})();
