import pg from "pg";
import { readFileSync } from "node:fs";
export const prefix = process.env.DB_PREFIX || "block09";
if (!/^[a-z0-9_]+$/.test(prefix)) throw Error("Invalid DB_PREFIX");
export const base =
  process.env.PG_URL ||
  "postgres://block09:block09_local@127.0.0.1:5499/postgres";
function url(name: string) {
  const u = new URL(base);
  u.pathname = "/" + name;
  return u.toString();
}
export const sender = new pg.Pool({
  connectionString: url(prefix + "_sender"),
});
export const receiver = new pg.Pool({
  connectionString: url(prefix + "_receiver"),
});
export async function migrate() {
  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  for (const side of ["sender", "receiver"]) {
    const name = prefix + "_" + side;
    if (
      !(await admin.query("SELECT 1 FROM pg_database WHERE datname=$1", [name]))
        .rowCount
    )
      await admin.query(`CREATE DATABASE "${name}"`);
    const pool = side === "sender" ? sender : receiver;
    await pool.query(
      "CREATE TABLE IF NOT EXISTS migrations(version text PRIMARY KEY)",
    );
    if (
      !(await pool.query("SELECT 1 FROM migrations WHERE version=$1", ["001"]))
        .rowCount
    ) {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        await c.query(
          readFileSync(
            new URL("../migrations/001-" + side + ".sql", import.meta.url),
            "utf8",
          ),
        );
        await c.query("INSERT INTO migrations VALUES ('001')");
        await c.query("COMMIT");
      } finally {
        c.release();
      }
    }
  }
  await admin.end();
}
export async function seed() {
  await sender.query(
    "TRUNCATE replays,delivery_attempts,outbox,jobs RESTART IDENTITY CASCADE",
  );
  await receiver.query("TRUNCATE inbox,video_summaries");
  for (const [id, v] of [
    ["J42", 1],
    ["J43", 2],
  ] as const)
    await sender.query("INSERT INTO jobs VALUES ($1,'V7',$2,$3,'READY')", [
      id,
      v,
      `Bản tóm tắt video V7, phiên bản ${v}.`,
    ]);
}
export async function snapshot() {
  const data: any = { at: new Date().toISOString(), sender: {}, receiver: {} };
  for (const [side, pool, tables] of [
    ["sender", sender, ["jobs", "outbox", "delivery_attempts", "replays"]],
    ["receiver", receiver, ["inbox", "video_summaries"]],
  ] as const)
    for (const t of tables)
      data[side][t] = (
        await pool.query("SELECT * FROM " + t + " ORDER BY 1")
      ).rows;
  return data;
}
export async function close() {
  await Promise.all([sender.end(), receiver.end()]);
}
if (["migrate", "seed"].includes(process.argv[2])) {
  await migrate();
  if (process.argv[2] === "seed") await seed();
  await close();
}
