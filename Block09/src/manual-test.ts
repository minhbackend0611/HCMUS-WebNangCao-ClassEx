import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { writeFileSync } from "node:fs";
const child = fork(new URL("./manager.ts", import.meta.url), [], {
  env: {
    ...process.env,
    DB_PREFIX: "block09_manualtest",
    PORT: "4930",
    SENDER_PORT: "4931",
    RECEIVER_PORT: "4932",
  },
  execArgv: process.execArgv,
  stdio: ["ignore", "pipe", "pipe", "ipc"],
  windowsHide: true,
} as any);
let output = "";
child.stderr?.on("data", (d) => (output += d.toString()));
const base = "http://127.0.0.1:4930",
  results: any[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function state() {
  return (await fetch(base + "/api/state")).json() as Promise<any>;
}
async function wait(test: (s: any) => boolean, label: string, ms = 45000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const s = await state();
      if (test(s)) return s;
    } catch {}
    await sleep(100);
  }
  throw Error(label + " timeout; " + output);
}
async function post(path: string, body: any = {}) {
  const r = await fetch(base + "/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await r.json();
  assert.ok(r.ok, path + " " + JSON.stringify(json));
  return json as any;
}
const control = (role: string, action: string, body: any = {}) =>
  post("process/" + role + "/" + action, body);
const complete = (job_id = "J42") => post("manual/complete", { job_id });
async function done(id: string) {
  const s = await wait(
    (s) =>
      s.manual.history.some((h: any) => h.id === id && h.status !== "PENDING"),
    "request",
  );
  return s.manual.history.find((h: any) => h.id === id);
}
async function final() {
  return wait(
    (s) =>
      s.sender.outbox.some(
        (o: any) => o.event_id === "E42" && o.status === "DELIVERED",
      ) &&
      s.receiver.inbox.some(
        (i: any) => i.event_id === "E42" && i.status === "PROCESSED",
      ),
    "delivery",
  );
}
function pass(name: string) {
  results.push({ name, status: "PASSED" });
  console.log(name, "PASS");
}
const audit: any[] = [];
const clean: any = {
  jobs: [
    ["J42", "READY"],
    ["J43", "READY"],
  ],
  outbox: [],
  attempts: [],
  inbox: [],
  video: [],
  replays: [],
};
const h0: any = {
  jobs: [
    ["J42", "DONE"],
    ["J43", "READY"],
  ],
  outbox: [["E42", "J42", "DELIVERED", 1, 1]],
  attempts: [["E42", 1, 1, "ACKNOWLEDGED", 202]],
  inbox: [["sender", "E42", 1, "PROCESSED"]],
  video: [["V7", 1, 1]],
  replays: [],
};
function sorted(rows: any[]) {
  return rows.sort((a, b) =>
    JSON.stringify(a).localeCompare(JSON.stringify(b)),
  );
}
function shape(s: any) {
  return {
    jobs: sorted(s.sender.jobs.map((j: any) => [j.job_id, j.status])),
    outbox: sorted(
      s.sender.outbox.map((o: any) => [
        o.event_id,
        o.job_id,
        o.status,
        o.round,
        JSON.parse(o.raw_body).data.version,
      ]),
    ),
    attempts: sorted(
      s.sender.delivery_attempts.map((a: any) => [
        a.event_id,
        a.round,
        a.ordinal,
        a.outcome,
        a.http_status,
      ]),
    ),
    inbox: sorted(
      s.receiver.inbox.map((i: any) => [
        i.source,
        i.event_id,
        i.payload.data.version,
        i.status,
      ]),
    ),
    video: sorted(
      s.receiver.video_summaries.map((p: any) => [
        p.video_id,
        p.version,
        p.applied_count,
      ]),
    ),
    replays: sorted(s.sender.replays.map((r: any) => [r.event_id, r.round])),
  };
}
function observe(name: string, s: any, expected: any) {
  const actual = shape(s),
    matched = JSON.stringify(actual) === JSON.stringify(expected);
  audit.push({
    name,
    matched,
    expected,
    observed: actual,
    at: s.at,
    sender: s.sender,
    receiver: s.receiver,
    processes: s.processes,
  });
  writeFileSync(
    "evidence/slide26-audit.json",
    JSON.stringify(
      { status: matched ? "RUNNING" : "FAILED", checkpoints: audit },
      null,
      2,
    ),
  );
  assert.deepEqual(actual, expected, name);
  for (const o of s.sender.outbox) {
    const p = JSON.parse(o.raw_body),
      j = s.sender.jobs.find((j: any) => j.job_id === o.job_id);
    assert.equal(p.event_id, o.event_id);
    assert.equal(p.data.summary, j.summary);
    const i = s.receiver.inbox.find((i: any) => i.event_id === o.event_id);
    if (i) assert.equal(i.raw_body, o.raw_body);
  }
  for (const p of s.receiver.video_summaries)
    assert.ok(
      s.receiver.inbox.some(
        (i: any) =>
          i.payload.data.video_id === p.video_id &&
          i.payload.data.version === p.version &&
          i.payload.data.summary === p.summary,
      ),
    );
  for (const a of s.sender.delivery_attempts) {
    assert.ok(a.attempt_id && a.started_at);
    if (a.outcome === "STARTED") assert.equal(a.ended_at, null);
    else assert.ok(a.ended_at);
  }
  assert.equal(
    new Set(s.sender.delivery_attempts.map((a: any) => a.attempt_id)).size,
    s.sender.delivery_attempts.length,
  );
  console.log(name, "ALL TABLES MATCH");
}
try {
  writeFileSync(
    "evidence/manual-test-results.json",
    JSON.stringify({ status: "RUNNING", results: [] }, null, 2),
  );
  await wait(
    (s) => s.processes.worker.status === "RUNNING",
    "manager startup",
    120000,
  );
  // Reproduce the reported symptom without the slide's relay-stop precondition.
  await post("reset");
  await control("sender", "config", {
    marker: "after_sender_commit_before_response",
    prepare: false,
  });
  await complete();
  await wait(
    (s) => s.processes.sender.status === "AT_MARKER",
    "F2 negative control",
  );
  let reproduction = await final();
  observe(
    "F2 reproduction: relay left running (not the slide setup)",
    reproduction,
    h0,
  );
  assert.equal(reproduction.processes.sender.status, "AT_MARKER");
  await control("sender", "resume");
  pass("Reproduced reported F2 symptom with relay running");
  await post("reset");
  observe("H0 initial", await state(), clean);
  await complete();
  observe("H0 final", await final(), h0);
  pass("H0 full table comparison");
  const beforeStale = shape(await state());
  const rejected = await fetch(base + "/api/process/sender/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ marker: "after_sender_commit_before_response" }),
  });
  assert.equal(rejected.status, 409);
  assert.deepEqual(shape(await state()), beforeStale);
  pass("Stale fixture rejected without editing committed data");
  for (const marker of [
    "after_job_update_before_outbox",
    "after_sender_commit_before_response",
  ]) {
    await post("reset");
    if (marker === "after_job_update_before_outbox")
      await control("relay", "stop");
    await control("sender", "config", { marker });
    if (marker === "after_sender_commit_before_response")
      assert.equal(
        (await state()).processes.relay.status,
        "STOPPED",
        "Preparing F2 must stop relay",
      );
    const request = await complete();
    assert.equal(request.status, "PENDING");
    let s = await wait(
      (s) => s.processes.sender.status === "AT_MARKER",
      "sender marker",
    );
    const pid = s.processes.sender.pid;
    const before =
      marker === "after_job_update_before_outbox"
        ? clean
        : {
            ...h0,
            outbox: [["E42", "J42", "PENDING", 1, 1]],
            attempts: [],
            inbox: [],
            video: [],
          };
    observe(marker + " at marker", s, before);
    await sleep(1400);
    observe(marker + " stays at checkpoint", await state(), before);
    assert.equal(
      s.processes.sender.context.transaction,
      marker === "after_job_update_before_outbox" ? "OPEN" : "COMMITTED",
    );
    assert.equal(
      s.sender.jobs[0].status,
      marker === "after_job_update_before_outbox" ? "READY" : "DONE",
    );
    assert.equal(
      s.sender.outbox.length,
      marker === "after_job_update_before_outbox" ? 0 : 1,
    );
    const killed = await control("sender", "kill");
    assert.equal(killed.exit.pid, pid);
    assert.equal(killed.exit.signal, "SIGKILL");
    s = await state();
    assert.equal(s.processes.sender.status, "STOPPED");
    assert.equal(s.processes.sender.pid, pid);
    assert.ok(s.logs.some((l: any) => l.type === "exit" && l.pid === pid));
    assert.ok(s.manual.snapshots.length >= 3);
    observe(marker + " after kill", s, before);
    assert.equal(
      (await done(request.id)).status,
      "ERROR",
      "Client must lose response after kill",
    );
    await control("sender", "start", { marker: "" });
    assert.equal((await done((await complete()).id)).results[0].status, 200);
    await control("relay", "start");
    s = await final();
    assert.equal(s.receiver.video_summaries[0].applied_count, 1);
    assert.equal(s.sender.outbox.length, 1);
    observe(marker + " after recovery", s, h0);
    pass(marker);
  }
  await post("reset");
  await control("sender", "config", {
    marker: "after_job_update_before_outbox",
  });
  await complete();
  await wait((s) => s.processes.sender.status === "AT_MARKER", "sender pause");
  await control("sender", "resume");
  await final();
  observe("F1 alternative: resume without kill", await state(), h0);
  assert.equal((await state()).processes.sender.armedMarker, "");
  pass("Resume marker without kill / one-shot");
  await post("reset");
  await control("relay", "config", {
    marker: "after_http_2xx_before_delivery_commit",
  });
  await complete();
  let s = await wait(
    (s) => s.processes.relay.status === "AT_MARKER",
    "relay pause",
  );
  assert.equal(s.sender.delivery_attempts[0].outcome, "STARTED");
  assert.equal(s.sender.outbox[0].status, "PENDING");
  assert.equal(s.receiver.inbox.length, 1);
  s = await wait(
    (s) => s.receiver.inbox[0]?.status === "PROCESSED",
    "F3 receiver processed",
  );
  const f3before = {
    ...h0,
    outbox: [["E42", "J42", "PENDING", 1, 1]],
    attempts: [["E42", 1, 1, "STARTED", null]],
  };
  observe("F3 after 2xx before delivery commit", s, f3before);
  await control("relay", "kill");
  observe("F3 after kill", await state(), f3before);
  await control("relay", "start");
  s = await final();
  assert.equal(
    s.sender.delivery_attempts.filter((a: any) => a.outcome === "UNKNOWN")
      .length,
    1,
  );
  assert.equal(s.sender.delivery_attempts.length, 2);
  assert.equal(s.receiver.inbox.length, 1);
  assert.equal(s.receiver.video_summaries[0].applied_count, 1);
  observe("F3 after restart", s, {
    ...h0,
    attempts: [
      ["E42", 1, 1, "UNKNOWN", null],
      ["E42", 1, 2, "ACKNOWLEDGED", 202],
    ],
  });
  pass("F3 relay marker / kill / restart");
  await post("reset");
  await control("receiver", "config", {
    marker: "after_inbox_commit_before_response",
  });
  await complete();
  s = await wait(
    (s) => s.processes.receiver.status === "AT_MARKER",
    "receiver pause",
  );
  assert.equal(s.receiver.inbox.length, 1);
  await control("receiver", "disconnect");
  s = await wait(
    (s) =>
      s.processes.relay.status === "AT_MARKER" &&
      s.receiver.inbox[0]?.status === "RECEIVED",
    "F4 recorded failure",
  );
  const f4before = {
    ...h0,
    outbox: [["E42", "J42", "PENDING", 1, 1]],
    attempts: [["E42", 1, 1, "RETRYABLE", null]],
    inbox: [["sender", "E42", 1, "RECEIVED"]],
    video: [],
  };
  observe("F4 after first lost response", s, f4before);
  await sleep(1400);
  observe("F4 checkpoint remains visible", await state(), f4before);
  await control("relay", "resume");
  s = await wait(s => s.sender.outbox[0]?.status === "DELIVERED", "F4 relay retried");
  const f4attempts = [["E42", 1, 1, "RETRYABLE", null], ["E42", 1, 2, "ACKNOWLEDGED", 202]];
  observe("F4 retry accepted before worker starts", s, {...h0, attempts: f4attempts, inbox: f4before.inbox, video: []});
  await control("worker", "start");
  s = await final();
  assert.ok(
    s.sender.delivery_attempts.some((a: any) => a.outcome === "RETRYABLE"),
  );
  assert.equal(s.receiver.inbox.length, 1);
  observe("F4 after retry", s, {
    ...h0,
    attempts: [
      ["E42", 1, 1, "RETRYABLE", null],
      ["E42", 1, 2, "ACKNOWLEDGED", 202],
    ],
  });
  pass("F4 receiver commit / disconnect response");
  await post("reset");
  await control("worker", "stop");
  await complete();
  await wait(
    (s) => s.sender.outbox[0]?.status === "DELIVERED",
    "receiver accepted",
  );
  await control("worker", "start", {
    marker: "after_projection_write_before_commit",
  });
  s = await wait(
    (s) => s.processes.worker.status === "AT_MARKER",
    "worker pause",
  );
  assert.equal(s.receiver.inbox[0].status, "RECEIVED");
  assert.equal(s.receiver.video_summaries.length, 0);
  const f7before = {
    ...h0,
    inbox: [["sender", "E42", 1, "RECEIVED"]],
    video: [],
  };
  observe("F7 uncommitted projection", s, f7before);
  await control("worker", "kill");
  observe("F7 after kill rollback", await state(), f7before);
  await control("worker", "start");
  s = await final();
  assert.equal(s.receiver.video_summaries[0].applied_count, 1);
  observe("F7 after worker restart", s, h0);
  pass("F7 startup marker / real rollback");
  await post("reset");
  for (const type of ["tampered", "bad-signature", "old", "future"]) {
    const r = await done((await post("manual/probe", { type })).id);
    assert.equal(r.results[0].status, 401);
  }
  assert.equal((await state()).receiver.inbox.length, 0);
  observe("F5 all rejected requests", await state(), clean);
  pass("F5 signed probes / 401 / no inbox");
  await post("reset");
  let r = await done((await post("manual/probe", { type: "duplicates" })).id);
  assert.equal(r.results.length, 5);
  assert.ok(r.results.every((r: any) => r.status === 202));
  await wait(
    (s) => s.receiver.inbox[0]?.status === "PROCESSED",
    "duplicates processed",
  );
  r = await done((await post("manual/probe", { type: "conflict" })).id);
  assert.equal(r.results[0].status, 409);
  s = await state();
  assert.equal(s.receiver.inbox.length, 1);
  assert.equal(s.receiver.video_summaries[0].applied_count, 1);
  observe("F6 duplicates and conflicting payload", s, {
    ...clean,
    inbox: h0.inbox,
    video: h0.video,
  });
  pass("F6 concurrent real HTTP / conflict");
  await post("reset");
  await post("fault", { fault: "503" });
  await complete();
  s = await wait(
    (s) => s.sender.outbox[0]?.status === "DEAD",
    "retry exhausted",
  );
  const raw = s.sender.outbox[0].raw_body;
  assert.equal(s.sender.delivery_attempts.length, 4);
  assert.equal(s.receiver.inbox.length, 0);
  const errors = Array.from({ length: 4 }, (_, i) => [
    "E42",
    1,
    i + 1,
    "RETRYABLE",
    503,
  ]);
  observe("F8 four failures before replay", s, {
    ...h0,
    outbox: [["E42", "J42", "DEAD", 1, 1]],
    attempts: errors,
    inbox: [],
    video: [],
  });
  const attempts = [...s.sender.delivery_attempts].sort(
    (a: any, b: any) => a.ordinal - b.ordinal,
  );
  for (let i = 1; i < 4; i++)
    assert.ok(
      Date.parse(attempts[i].started_at) -
        Date.parse(attempts[i - 1].ended_at) >=
        [1000, 3000, 9000][i - 1] - 50,
    );
  await post("fault", { fault: "" });
  assert.equal(
    (await done((await post("manual/replay", { event_id: "E42" })).id))
      .results[0].status,
    200,
  );
  s = await final();
  assert.equal(s.sender.outbox[0].raw_body, raw);
  assert.equal(s.sender.outbox[0].round, 2);
  observe("F8 replay round 2", s, {
    ...h0,
    outbox: [["E42", "J42", "DELIVERED", 2, 1]],
    attempts: [...errors, ["E42", 2, 1, "ACKNOWLEDGED", 202]],
    replays: [["E42", 2]],
  });
  pass("F8 manual fault / real retries / replay");
  await post("reset");
  await complete("J43");
  await wait(
    (s) =>
      s.receiver.video_summaries[0]?.version === 2 &&
      s.sender.outbox[0]?.status === "DELIVERED",
    "version 2",
  );
  observe("F9 version 2 applied first", await state(), {
    ...h0,
    jobs: [
      ["J42", "READY"],
      ["J43", "DONE"],
    ],
    outbox: [["E43", "J43", "DELIVERED", 1, 2]],
    attempts: [["E43", 1, 1, "ACKNOWLEDGED", 202]],
    inbox: [["sender", "E43", 2, "PROCESSED"]],
    video: [["V7", 2, 1]],
  });
  await complete("J42");
  s = await final();
  assert.equal(s.receiver.video_summaries[0].version, 2);
  assert.equal(s.receiver.video_summaries[0].applied_count, 1);
  observe("F9 old version processed but skipped", s, {
    ...h0,
    jobs: [
      ["J42", "DONE"],
      ["J43", "DONE"],
    ],
    outbox: [...h0.outbox, ["E43", "J43", "DELIVERED", 1, 2]],
    attempts: [...h0.attempts, ["E43", 1, 1, "ACKNOWLEDGED", 202]],
    inbox: [...h0.inbox, ["sender", "E43", 2, "PROCESSED"]],
    video: [["V7", 2, 1]],
  });
  pass("F9 manual version ordering");
  await post("reset");
  await control("worker", "stop");
  await complete();
  s = await wait(
    (s) => s.sender.outbox[0]?.status === "DELIVERED",
    "delivered before projection",
  );
  assert.equal(s.receiver.inbox[0].status, "RECEIVED");
  assert.equal(s.receiver.video_summaries.length, 0);
  observe("F10 worker stopped", s, {
    ...h0,
    inbox: [["sender", "E42", 1, "RECEIVED"]],
    video: [],
  });
  assert.equal(
    (await fetch("http://127.0.0.1:4932/videos/V7/summary")).status,
    404,
  );
  await post("manual/capture", { label: "F10 worker off" });
  await control("worker", "start");
  await final();
  observe("F10 worker resumed", await state(), h0);
  pass("F10 manual service stop / restart");
  writeFileSync(
    "evidence/manual-test-results.json",
    JSON.stringify(
      {
        status: "PASSED",
        results,
        at: new Date().toISOString(),
        database_prefix: "block09_manualtest",
      },
      null,
      2,
    ),
  );
  writeFileSync(
    "evidence/slide26-audit.json",
    JSON.stringify(
      { status: "PASSED", checkpoints: audit, at: new Date().toISOString() },
      null,
      2,
    ),
  );
  const cell = (rows: any[]) =>
    rows.length ? rows.map((r) => r.join(" / ")).join("; ") : "Rỗng";
  writeFileSync(
    "evidence/slide26-summary.md",
    "# Đối chiếu trang 26\n\nCác mốc lấy từ API quản lý, PostgreSQL và process thật trên DB kiểm thử riêng. Mốc đầu tái hiện F2 khi bỏ điều kiện tắt relay; đây là negative control, không phải trạng thái yêu cầu của ca F2. Các mốc còn lại tuân theo điều kiện trang 26.\n\n| Mốc | jobs | outbox | attempts | inbox | video_summaries | Khớp expected |\n|---|---|---|---|---|---|---|\n" +
      audit
        .map(
          (a) =>
            "| " +
            a.name +
            " | " +
            cell(a.observed.jobs) +
            " | " +
            cell(a.observed.outbox) +
            " | " +
            cell(a.observed.attempts) +
            " | " +
            cell(a.observed.inbox) +
            " | " +
            cell(a.observed.video) +
            " | " +
            (a.matched ? "Có" : "Không") +
            " |",
        )
        .join("\n") +
      "\n",
  );
} catch (error: any) {
  writeFileSync(
    "evidence/manual-test-results.json",
    JSON.stringify(
      { status: "FAILED", results, error: error.message },
      null,
      2,
    ),
  );
  writeFileSync(
    "evidence/slide26-audit.json",
    JSON.stringify(
      { status: "FAILED", checkpoints: audit, error: error.message },
      null,
      2,
    ),
  );
  throw error;
} finally {
  const exited = new Promise<void>((r) => child.once("exit", () => r()));
  child.kill("SIGTERM");
  await Promise.race([exited, sleep(8000)]);
  if (child.exitCode === null && child.signalCode === null)
    child.kill("SIGKILL");
}
