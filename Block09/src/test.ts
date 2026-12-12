process.env.DB_PREFIX = "block09_test";
process.env.SENDER_PORT = "4911";
process.env.RECEIVER_PORT = "4912";
const { scenario, roles, stop } = await import("./harness.ts");
const { close } = await import("./db.ts");
const results = [];
try {
  for (const id of [
    "H0",
    ...Array.from({ length: 10 }, (_, i) => "F" + (i + 1)),
  ]) {
    const r = await scenario(id);
    results.push({ id, status: r.status, error: r.error });
    console.log(id, r.status, r.error || "");
    if (r.status !== "PASSED") process.exitCode = 1;
  }
} finally {
  for (const role of roles) await stop(role);
  await close();
  const { writeFileSync } = await import("node:fs");
  writeFileSync("evidence/test-results.json", JSON.stringify(results, null, 2));
}
