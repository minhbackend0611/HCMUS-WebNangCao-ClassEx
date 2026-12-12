import assert from "node:assert/strict";
process.env.DB_PREFIX = "block09_contract";
process.env.SENDER_PORT = "4921";
process.env.RECEIVER_PORT = "4922";
const { reset, roles, stop, call, config, until, start, sleep } =
  await import("./harness.ts");
const { sender, receiver, close, snapshot } = await import("./db.ts");
const { createHmac } = await import("node:crypto");
const { writeFileSync } = await import("node:fs");
const checks: string[] = [];
function raw(id = "X", version = 1) {
  return JSON.stringify({
    event_id: id,
    type: "summary.completed",
    schema_version: 1,
    occurred_at: new Date().toISOString(),
    data: { job_id: "J42", video_id: "V7", version, summary: "fixture" },
  });
}
async function send(body: string, signature?: string) {
  const t = String(Math.floor(Date.now() / 1000));
  return call("receiver", "/webhooks/summaries", "POST", body, {
    "X-Webhook-Timestamp": t,
    "X-Webhook-Signature":
      signature ||
      createHmac("sha256", process.env.WEBHOOK_SECRET || "local-demo-change-me")
        .update(t + "." + body)
        .digest("hex"),
  });
}
try {
  await reset();
  assert.equal((await send("{}")).status, 400);
  assert.equal((await send("{")).status, 400);
  assert.equal((await send(raw(), "bad")).status, 401);
  checks.push("Schema and malformed JSON 400; malformed signature 401");
  await stop("relay");
  const completed = await Promise.all(
    Array.from({ length: 5 }, () =>
      call("sender", "/jobs/J42/complete", "POST"),
    ),
  );
  for (const c of completed) assert.equal(c.status, 200);
  assert.equal((await snapshot()).sender.outbox.length, 1);
  assert.equal(
    (await call("sender", "/events/E42/replay", "POST")).status,
    409,
  );
  checks.push("Concurrent complete creates one event; replay non-DEAD 409");
  await start("relay");
  await until(
    async () =>
      (await sender.query("SELECT 1 FROM outbox WHERE status='DELIVERED'"))
        .rowCount,
    "delivery",
  );
  for (const fault of ["301", "400"]) {
    await reset();
    await config("receiver", "", fault);
    await call("sender", "/jobs/J42/complete", "POST");
    await until(
      async () =>
        (await sender.query("SELECT 1 FROM outbox WHERE status='DEAD'"))
          .rowCount,
      "DEAD",
    );
    const s = await snapshot();
    assert.equal(s.sender.delivery_attempts.length, 1);
    assert.equal(s.sender.delivery_attempts[0].outcome, "REJECTED");
    assert.equal(s.receiver.inbox.length, 0);
    checks.push(fault + " rejected without redirect/retry");
  }
  for (const fault of ["429", "timeout"]) {
    await reset();
    await config("receiver", "", fault);
    await call("sender", "/jobs/J42/complete", "POST");
    await until(
      async () =>
        (
          await sender.query(
            "SELECT 1 FROM delivery_attempts WHERE outcome='RETRYABLE'",
          )
        ).rowCount,
      "retryable",
    );
    await stop("relay");
    const s = await snapshot(),
      a = s.sender.delivery_attempts[0],
      o = s.sender.outbox[0];
    assert.equal(s.receiver.inbox.length, 0);
    if (fault === "429")
      assert.ok(Date.parse(o.next_attempt_at) - Date.parse(a.ended_at) >= 1990);
    await config("receiver");
    await start("relay");
    await until(
      async () =>
        (await sender.query("SELECT 1 FROM outbox WHERE status='DELIVERED'"))
          .rowCount,
      "restart delivery",
    );
    checks.push(fault + " retry schedule survives relay restart");
  }
  console.log(checks);
  writeFileSync(
    "evidence/contract-results.json",
    JSON.stringify(
      { status: "PASSED", checks, at: new Date().toISOString() },
      null,
      2,
    ),
  );
} finally {
  for (const r of roles) await stop(r);
  await close();
}
