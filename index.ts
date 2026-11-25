// F12 保存期間切れデータの削除 (担当: 町田)
// 作成日から保存期間(app_settings.retention_months)を過ぎたグループについて、
// Storage のファイルをすべて削除してから groups の行を削除する。
// 関係する表の行は on delete cascade で一緒に消える。
// ファイルの削除に失敗したグループは行を残し、翌日にもう一度処理する。
//
// 環境変数(Edge Functions の Secrets):
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY ... Supabase が自動で設定する
//   CLEANUP_SECRET ... 呼び出し元(Cron)との合言葉。未設定なら動かない
// 管理者用の鍵はここ(環境変数)だけに置く。画面のコードや GitHub には書かない。

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const BUCKET = "group-files";

async function deleteGroupFiles(
  // deno-lint-ignore no-explicit-any
  admin: any,
  groupId: string,
): Promise<boolean> {
  // 1回に100件ずつ、空になるまで消す
  for (let guard = 0; guard < 1000; guard++) {
    const { data, error } = await admin.storage.from(BUCKET).list(groupId, {
      limit: 100,
      offset: 0,
    });
    if (error) {
      console.error(`list failed: group=${groupId}`, error.message);
      return false;
    }
    if (!data || data.length === 0) return true;
    const paths = data.map((f: { name: string }) => `${groupId}/${f.name}`);
    const { error: rmError } = await admin.storage.from(BUCKET).remove(paths);
    if (rmError) {
      console.error(`remove failed: group=${groupId}`, rmError.message);
      return false;
    }
  }
  return false;
}

Deno.serve(async (req: Request) => {
  const secret = Deno.env.get("CLEANUP_SECRET");
  if (!secret || req.headers.get("x-cleanup-secret") !== secret) {
    return new Response("unauthorized", { status: 401 });
  }

  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false },
  });

  // 保存期間(月)
  let months = 6;
  const { data: setting } = await admin
    .from("app_settings")
    .select("value")
    .eq("key", "retention_months")
    .maybeSingle();
  if (setting && Number(setting.value) > 0) months = Number(setting.value);

  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - months);

  const { data: groups, error } = await admin
    .from("groups")
    .select("id")
    .lt("created_at", cutoff.toISOString());
  if (error) {
    console.error("select groups failed", error.message);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  let deleted = 0;
  let skipped = 0;
  for (const g of groups ?? []) {
    const ok = await deleteGroupFiles(admin, g.id);
    if (!ok) {
      skipped++; // 行は残して翌日もう一度処理する
      continue;
    }
    const { error: delError } = await admin.from("groups").delete().eq(
      "id",
      g.id,
    );
    if (delError) {
      console.error(`delete group failed: ${g.id}`, delError.message);
      skipped++;
    } else {
      deleted++;
    }
  }

  console.log(`cleanup done: deleted=${deleted} skipped=${skipped}`);
  return new Response(JSON.stringify({ deleted, skipped }), {
    headers: { "Content-Type": "application/json" },
  });
});
