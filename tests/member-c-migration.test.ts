import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const UP_SQL_PATH = path.resolve(process.cwd(), "db/migrations/20261203_member_c_up.sql");
const DOWN_SQL_PATH = path.resolve(process.cwd(), "db/migrations/20261203_member_c_down.sql");

test("C-T04: SQL migration up & down scripts are idempotent, reuse core tables, and cover RLS", () => {
  const upSql = fs.readFileSync(UP_SQL_PATH, "utf8");
  const downSql = fs.readFileSync(DOWN_SQL_PATH, "utf8");

  // 不得重复创建 cs_users / cs_community_posts / cs_post_likes / cs_post_comments
  assert.equal(/create\s+table\s+if\s+not\s+exists\s+cs_users\b/i.test(upSql), false);
  assert.equal(/create\s+table\s+if\s+not\s+exists\s+cs_community_posts\b/i.test(upSql), false);
  assert.equal(/create\s+table\s+if\s+not\s+exists\s+cs_post_likes\b/i.test(upSql), false);
  assert.equal(/create\s+table\s+if\s+not\s+exists\s+cs_post_comments\b/i.test(upSql), false);

  // 所有新增列、索引、表均需包含幂等关键字
  assert.match(upSql, /add\s+column\s+if\s+not\s+exists/i);
  assert.match(upSql, /create\s+table\s+if\s+not\s+exists\s+cs_post_favorites/i);
  assert.match(upSql, /create\s+table\s+if\s+not\s+exists\s+cs_community_reports/i);
  assert.match(upSql, /create\s+table\s+if\s+not\s+exists\s+cs_moderation_actions/i);
  assert.match(upSql, /create\s+table\s+if\s+not\s+exists\s+cs_moderation_appeals/i);
  assert.match(upSql, /create\s+table\s+if\s+not\s+exists\s+cs_user_blocks/i);
  assert.match(upSql, /create\s+table\s+if\s+not\s+exists\s+cs_user_follows/i);
  assert.match(upSql, /create\s+table\s+if\s+not\s+exists\s+cs_notifications/i);
  assert.match(upSql, /create\s+table\s+if\s+not\s+exists\s+cs_engagement_events/i);

  // 全部新增表开启 RLS 并放行 service_role
  for (const tbl of [
    "cs_post_favorites",
    "cs_community_reports",
    "cs_moderation_actions",
    "cs_moderation_appeals",
    "cs_user_blocks",
    "cs_user_follows",
    "cs_notifications",
    "cs_engagement_events",
  ]) {
    assert.match(upSql, new RegExp(`alter\\s+table\\s+${tbl}\\s+enable\\s+row\\s+level\\s+security`, "i"));
    assert.match(downSql, new RegExp(`drop\\s+table\\s+if\\s+exists\\s+${tbl}`, "i"));
  }

  // 回滚脚本不得删除原有核心表或成员 A/B/D 业务表
  for (const protectedTable of [
    "cs_users",
    "cs_diagnoses",
    "cs_outfit_records",
    "cs_wardrobe_items",
    "cs_community_posts",
    "cs_post_likes",
    "cs_post_comments",
  ]) {
    assert.equal(new RegExp(`drop\\s+table[^;]*\\b${protectedTable}\\b`, "i").test(downSql), false);
  }
});

test("C-T04: legacy record migration reconciliation and idempotent double-run simulation", () => {
  interface LegacyPostRow {
    id: string;
    uid: string;
    content: string;
    season_type: string | null;
    created_at: string;
    published_at: string | null;
    adapted_seasons: string[];
    status: string;
  }

  const legacyUsers = new Set(["u1-legacy-normal", "u2-legacy-blogger"]);
  const rows: LegacyPostRow[] = [
    {
      id: "legacy-1",
      uid: "u1-legacy-normal",
      content: "早期纯文字动态",
      season_type: "spring",
      created_at: "2026-11-20T08:00:00.000Z",
      published_at: null,
      adapted_seasons: [],
      status: "published",
    },
    {
      id: "legacy-2",
      uid: "u2-legacy-blogger",
      content: "无季型历史帖",
      season_type: null,
      created_at: "2026-11-21T08:00:00.000Z",
      published_at: null,
      adapted_seasons: [],
      status: "published",
    },
  ];

  function applyBackfill(list: LegacyPostRow[]) {
    return list.map((row) => ({
      ...row,
      published_at: row.published_at ?? row.created_at,
      adapted_seasons:
        row.adapted_seasons.length === 0 && row.season_type?.trim()
          ? [row.season_type.trim()]
          : row.adapted_seasons,
    }));
  }

  // 第一次执行迁移
  const afterRun1 = applyBackfill(rows);
  // 幂等重复执行第二次
  const afterRun2 = applyBackfill(afterRun1);

  assert.equal(afterRun1.length, rows.length);
  assert.deepEqual(afterRun2, afterRun1);
  assert.equal(afterRun2[0].published_at, "2026-11-20T08:00:00.000Z");
  assert.deepEqual(afterRun2[0].adapted_seasons, ["spring"]);
  assert.deepEqual(afterRun2[1].adapted_seasons, []);

  // 孤儿引用对账：所有帖子 uid 均有对应用户记录
  const orphans = afterRun2.filter((r) => !legacyUsers.has(r.uid));
  assert.equal(orphans.length, 0);
});
