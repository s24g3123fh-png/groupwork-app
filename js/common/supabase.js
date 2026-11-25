// Supabase に接続済みの部品。全員がこれを使ってデータを読み書きする。
// 読み込み順: supabase-js (CDN) -> config.js -> このファイル
(function () {
  const cfg = window.APP_CONFIG;
  window.supabase = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
})();
