// ログインと参加中の確認(11.4)
(function () {
  // ログイン中の利用者を返す。未ログインならログイン画面へ移動する。
  async function requireLogin() {
    const { data, error } = await window.supabase.auth.getSession();
    if (error || !data.session) {
      location.href = 'login.html';
      return new Promise(() => {});
    }
    return data.session.user;
  }

  // URL の group を読み取り、グループ情報と自分のメンバー情報を返す。
  // 参加中でなければグループ一覧へ移動する。
  async function requireMember() {
    const user = await requireLogin();
    const groupId = window.ui.getParam('group');
    if (!groupId) {
      location.href = 'groups.html';
      return new Promise(() => {});
    }
    const { data: me, error } = await window.supabase
      .from('members')
      .select('id, group_id, user_id, position, status, joined_at')
      .eq('group_id', groupId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (error || !me || me.status !== 'active') {
      sessionStorage.setItem('flash_error', 'not_member');
      location.href = 'groups.html';
      return new Promise(() => {});
    }
    const { data: group, error: gerr } = await window.supabase
      .from('groups')
      .select('id, name, invite_code, created_at')
      .eq('id', groupId)
      .maybeSingle();
    if (gerr || !group) {
      sessionStorage.setItem('flash_error', 'not_member');
      location.href = 'groups.html';
      return new Promise(() => {});
    }
    return { user: user, group: group, me: me, isLeader: me.position === 'leader' };
  }

  // 参加中メンバーの表示名マップを返す { user_id: {display_name, status, position} }
  async function loadMemberMap(groupId) {
    const { data: ms, error } = await window.supabase
      .from('members')
      .select('user_id, position, status')
      .eq('group_id', groupId);
    if (error) throw error;
    const ids = ms.map((m) => m.user_id);
    const map = {};
    if (ids.length === 0) return map;
    const { data: ps, error: perr } = await window.supabase
      .from('profiles')
      .select('id, display_name')
      .in('id', ids);
    if (perr) throw perr;
    const names = {};
    ps.forEach((p) => { names[p.id] = p.display_name; });
    ms.forEach((m) => {
      map[m.user_id] = {
        display_name: names[m.user_id] || '(不明)',
        status: m.status,
        position: m.position,
      };
    });
    return map;
  }

  async function logout() {
    await window.supabase.auth.signOut();
    location.href = 'login.html';
  }

  window.guard = { requireLogin, requireMember, loadMemberMap, logout };
  window.requireLogin = requireLogin;
  window.requireMember = requireMember;
})();
