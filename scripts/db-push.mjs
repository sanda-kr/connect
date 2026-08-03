// supabase/schema.sql을 Supabase Postgres에 그대로 적용한다.
// schema.sql은 재실행 가능하게(if not exists / create or replace) 작성돼 있으므로
// 여러 번 실행해도 안전하다. 단, 컬럼·테이블 삭제는 이 스크립트로 처리하지 않는다.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// .env.local에서 SUPABASE_DB_URL만 읽는다 (Next.js 없이 실행되므로 직접 파싱)
async function readDbUrl() {
  if (process.env.SUPABASE_DB_URL) return process.env.SUPABASE_DB_URL.trim();

  try {
    const env = await readFile(join(root, ".env.local"), "utf8");
    const line = env
      .split("\n")
      .find((l) => l.trim().startsWith("SUPABASE_DB_URL="));
    if (line) return line.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
  } catch {
    // .env.local이 없으면 아래에서 안내한다
  }
  return null;
}

const dbUrl = await readDbUrl();
if (!dbUrl) {
  console.error(
    "SUPABASE_DB_URL이 없습니다.\n" +
      "Supabase 대시보드 > Settings > Database > Connection string에서 복사해\n" +
      ".env.local에 SUPABASE_DB_URL=... 로 추가하세요."
  );
  process.exit(1);
}

const sql = await readFile(join(root, "supabase/schema.sql"), "utf8");
const client = new pg.Client({ connectionString: dbUrl });

try {
  await client.connect();
  await client.query(sql);
  console.log("✓ schema.sql 적용 완료");
} catch (err) {
  console.error("✗ 적용 실패:", err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
