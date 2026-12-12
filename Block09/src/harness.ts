import { fork } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID, createHmac } from "node:crypto";
import assert from "node:assert/strict";
import { migrate, seed, snapshot, sender, receiver } from "./db.ts";
import { evidence } from "./evidence.ts";
import { markers, validMarker } from "./markers.ts";
export const roles = ["sender", "relay", "receiver", "worker"];
export const processes: Record<string, any> = {};
export const logs: any[] = [];
export let active: any = null;
export let busy = false;
export function manualMode() {
  if (busy) throw Error("Scenario active");
  active = null;
}
let cancelling = false;
export async function cancelScenario() {
  if (!busy) return;
  cancelling = true;
  continueRun();
  await until(async () => !busy, "cancel complete", 45000);
  cancelling = false;
}
function log(x: any) {
  const entry = { at: new Date().toISOString(), ...x };
  logs.push(entry);
  if (busy && active?.process_log) active.process_log.push(entry);
  if (logs.length > 500) logs.shift();
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until(fn: () => Promise<any>, label: string, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (
      cancelling &&
      !["cancel complete"].includes(label) &&
      !label.endsWith(" exit")
    )
      throw Error("Scenario cancelled by reset");
    if (await fn()) return;
    await sleep(100);
  }
  throw Error("Timeout: " + label);
}
export async function start(role: string, initialMarker = "") {
  if (!roles.includes(role)) throw Error("Unknown role");
  if (!validMarker(role, initialMarker)) throw Error("Invalid marker");
  if (processes[role]?.child) return;
  const state: any = {
    status: "STARTING",
    pid: null,
    marker: null,
    armedMarker: initialMarker,
    fault: "",
    context: null,
  };
  processes[role] = state;
  const child = fork(new URL("./service.ts", import.meta.url), [role], {
    env: { ...process.env, INITIAL_MARKER: initialMarker },
    execArgv: process.execArgv,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  } as any);
  log({
    role,
    pid: child.pid,
    type: "start",
    command: "node service.ts " + role,
  });
  state.child = child;
  state.pid = child.pid;
  child.stdout?.on("data", (d) => log({ role, text: d.toString() }));
  child.stderr?.on("data", (d) => log({ role, text: d.toString() }));
  child.on("message", (m: any) => {
    log({ role, pid: child.pid, ...m });
    if (m.type === "ready") {
      state.ready = true;
      state.status = "RUNNING";
    }
    if (m.type === "marker") {
      state.marker = m.name;
      state.status = "AT_MARKER";
      state.armedMarker = "";
      state.context = m.context;
      state.hitAt = new Date().toISOString();
    }
    if (m.type === "marker-resumed") {
      state.marker = null;
      state.context = null;
      state.status = "RUNNING";
    }
    if (m.type === "fault-changed") state.fault = m.fault;
    if (m.type === "configured") {
      state.configured = true;
      state.armedMarker = m.armedMarker;
      state.fault = m.fault;
    }
  });
  child.on("exit", (code, signal) => {
    state.status = "STOPPED";
    state.child = null;
    log({ role, pid: child.pid, type: "exit", code, signal });
  });
  await until(async () => state.ready, role + " ready", 120000);
}
export async function stop(role: string, kill = false) {
  const p = processes[role];
  if (!p?.child) return;
  log({
    role,
    pid: p.pid,
    type: kill ? "kill" : "stop",
    command: kill ? "SIGKILL" : "SIGTERM",
  });
  p.child.kill(kill ? "SIGKILL" : "SIGTERM");
  await until(async () => !p.child, role + " exit");
}
export async function config(role: string, marker = "", fault = "") {
  if (!validMarker(role, marker)) throw Error("Invalid marker");
  const p = processes[role];
  if (!p?.child) throw Error("Process stopped");
  p.configured = false;
  p.child.send({ type: "config", marker, fault });
  await until(async () => p.configured, "config");
}
export async function releaseMarker(role: string, disconnect = false) {
  const p = processes[role];
  if (!p?.child || p.status !== "AT_MARKER")
    throw Error("Process is not at marker");
  if (
    disconnect &&
    (role !== "receiver" || p.marker !== "after_inbox_commit_before_response")
  )
    throw Error("Disconnect requires receiver response marker");
  p.child.send({ type: "resume-marker", disconnect });
  await until(async () => p.status !== "AT_MARKER", "resume " + role);
}
export async function reset() {
  if (!busy) active = null;
  for (const r of roles) await stop(r);
  await migrate();
  await seed();
  for (const r of roles) await start(r);
}
export async function state() {
  const data = await snapshot();
  return {
    ...data,
    evidence: evidence(
      active?.id,
      "live",
      data,
      active?.requests || [],
      active?.process_log || [],
    ),
    processes: Object.fromEntries(
      roles.map((r) => [
        r,
        {
          status: processes[r]?.status || "STOPPED",
          pid: processes[r]?.pid,
          marker: processes[r]?.marker,
          armedMarker: processes[r]?.armedMarker || "",
          fault: processes[r]?.fault || "",
          context: processes[r]?.context,
          hitAt: processes[r]?.hitAt,
        },
      ]),
    ),
    active,
    logs: logs.slice(-80),
    markerOptions: markers,
  };
}
const sp = Number(process.env.SENDER_PORT || 4901),
  rp = Number(process.env.RECEIVER_PORT || 4902);
export async function call(
  side: string,
  path: string,
  method = "GET",
  body?: string,
  headers: any = {},
  label = `${method} ${path}`,
) {
  const started_at = new Date().toISOString();
  try {
    const r = await fetch(
      `http://127.0.0.1:${side === "sender" ? sp : rp}${path}`,
      { method, body, headers, signal: AbortSignal.timeout(5000) },
    );
    const response = { status: r.status, body: await r.text() };
    let result: any = {};
    try {
      const parsed = JSON.parse(response.body);
      result = { event_id: parsed.event_id, job_id: parsed.job_id };
    } catch {}
    if (busy)
      active.requests.push({
        label,
        side,
        path,
        method,
        started_at,
        ended_at: new Date().toISOString(),
        status: r.status,
        ...result,
      });
    return response;
  } catch (e: any) {
    if (busy)
      active.requests.push({
        label,
        side,
        path,
        method,
        started_at,
        ended_at: new Date().toISOString(),
        status: null,
        error: e.message,
      });
    throw e;
  }
}
async function complete(job = "J42") {
  const r = await call("sender", `/jobs/${job}/complete`, "POST");
  assert.equal(r.status, 200);
  return r;
}
async function delivered(id = "E42") {
  await until(
    async () =>
      (
        await sender.query(
          "SELECT 1 FROM outbox WHERE event_id=$1 AND status='DELIVERED'",
          [id],
        )
      ).rowCount,
    "delivered " + id,
  );
}
async function processed(id = "E42") {
  await until(
    async () =>
      (
        await receiver.query(
          "SELECT 1 FROM inbox WHERE event_id=$1 AND status='PROCESSED'",
          [id],
        )
      ).rowCount,
    "processed " + id,
  );
}
async function signed(
  raw: string,
  delta = 0,
  bad = false,
  label = "Webhook đã ký",
) {
  const t = String(Math.floor(Date.now() / 1000) + delta);
  const sig = createHmac(
    "sha256",
    process.env.WEBHOOK_SECRET || "local-demo-change-me",
  )
    .update(t + "." + raw)
    .digest("hex");
  return call(
    "receiver",
    "/webhooks/summaries",
    "POST",
    raw,
    {
      "Content-Type": "application/json",
      "X-Webhook-Timestamp": t,
      "X-Webhook-Signature": bad ? "0".repeat(64) : sig,
    },
    label,
  );
}
function payload(version = 1) {
  return JSON.stringify({
    event_id: "E42",
    type: "summary.completed",
    schema_version: 1,
    occurred_at: new Date().toISOString(),
    data: {
      job_id: "J42",
      video_id: "V7",
      version,
      summary: "Bản tóm tắt mẫu để kiểm tra inbox.",
    },
  });
}
let resume: (() => void) | null = null;
export function continueRun() {
  resume?.();
  resume = null;
}
async function checkpoint(label: string, guided: boolean) {
  active.checkpoint = label;
  const data = await snapshot();
  active.snapshots.push({
    label,
    ...data,
    requests: [...active.requests],
    evidence: evidence(
      active.id,
      "checkpoint",
      data,
      active.requests,
      active.process_log,
    ),
  });
  if (guided) {
    active.status = "PAUSED";
    await new Promise<void>((r) => (resume = r));
    active.status = "RUNNING";
  }
  if (cancelling) throw Error("Scenario cancelled by reset");
}
async function crash(
  role: string,
  marker: string,
  trigger: () => Promise<any>,
) {
  await config(role, marker);
  const request = trigger().catch((e) => ({ error: e.message }));
  await until(async () => processes[role].marker === marker, marker);
  await stop(role, true);
  active.client = await request;
}
export const expectations: Record<string, string> = {
  H0: "DONE / DELIVERED / PROCESSED; phiên bản 1, applied_count = 1.",
  F1: "Dừng đột ngột sender trước khi ghi outbox: job vẫn READY, chưa có sự kiện; phục hồi đạt H0.",
  F2: "Dừng sender sau commit: DONE/PENDING, client chưa nhận phản hồi; gọi lại trả cùng sự kiện.",
  F3: "Dừng relay sau 2xx: STARTED chuyển thành UNKNOWN; 2 lần gửi, 1 inbox, applied_count = 1.",
  F4: "Ngắt kết nối sau commit inbox; gửi lại vẫn chỉ có 1 inbox, applied_count = 1.",
  F5: "Payload bị sửa, chữ ký sai hoặc timestamp lệch quá giới hạn: trả 401, không ghi inbox.",
  F6: "5 bản sao đồng thời đều trả 202, chỉ có 1 inbox; cùng ID khác nội dung trả 409.",
  F7: "Dừng worker trước commit: inbox RECEIVED, chưa cập nhật nghiệp vụ; khởi động lại chỉ áp dụng một lần.",
  F8: "4 lần gửi lỗi: DEAD, chưa có inbox; replay giữ ID và nội dung, vòng mới thành công.",
  F9: "Cả hai inbox PROCESSED; bản hiện tại vẫn là phiên bản 2, applied_count = 1.",
  F10: "Worker tắt: DELIVERED/RECEIVED, API tóm tắt trả 404; bật worker mới xử lý.",
};
export async function scenario(id: string, guided = false) {
  if (busy) throw Error("Another operation is active");
  busy = true;
  active = {
    id,
    expected: expectations[id],
    run_id: randomUUID(),
    status: "RUNNING",
    snapshots: [],
    requests: [],
    process_log: [],
    started_at: new Date().toISOString(),
  };
  try {
    await reset();
    if (id === "H0") {
      active.client = await complete();
    } else if (id === "F1") {
      await stop("relay");
      await crash("sender", "after_job_update_before_outbox", () => complete());
      const s = await snapshot();
      assert.equal(s.sender.jobs[0].status, "READY");
      assert.equal(s.sender.outbox.length, 0);
      await checkpoint("Đã rollback sau khi dừng đột ngột sender", guided);
      await start("sender");
      await complete();
      await start("relay");
    } else if (id === "F2") {
      await stop("relay");
      await crash("sender", "after_sender_commit_before_response", () =>
        complete(),
      );
      const s = await snapshot();
      assert.equal(s.sender.jobs[0].status, "DONE");
      assert.equal(s.sender.outbox[0].status, "PENDING");
      await checkpoint("Commit thành công, client chưa nhận phản hồi", guided);
      await start("sender");
      await complete();
      await start("relay");
    } else if (id === "F3") {
      await config("relay", "after_http_2xx_before_delivery_commit");
      await complete();
      await until(
        async () =>
          processes.relay.marker === "after_http_2xx_before_delivery_commit",
        "relay marker",
      );
      await stop("relay", true);
      await processed();
      const s = await snapshot();
      assert.equal(s.sender.outbox[0].status, "PENDING");
      assert.equal(s.sender.delivery_attempts[0].outcome, "STARTED");
      await checkpoint("Receiver đã nhận, relay chưa commit", guided);
      await start("relay");
    } else if (id === "F4") {
      await stop("worker");
      await config("relay", "after_retryable_attempt_commit");
      await config("receiver", "", "disconnect");
      await complete();
      await until(
        async () => processes.relay.status === "AT_MARKER",
        "first failed delivery committed",
      );
      await checkpoint(
        "Lần gửi đầu RETRYABLE, inbox RECEIVED, worker đang dừng",
        guided,
      );
      await releaseMarker("relay");
      await delivered();
      await start("worker");
    } else if (id === "F5") {
      const raw = payload();
      const t = String(Math.floor(Date.now() / 1000));
      const signature = createHmac(
        "sha256",
        process.env.WEBHOOK_SECRET || "local-demo-change-me",
      )
        .update(t + "." + raw)
        .digest("hex");
      const tampered = await call(
        "receiver",
        "/webhooks/summaries",
        "POST",
        raw + " ",
        { "X-Webhook-Timestamp": t, "X-Webhook-Signature": signature },
        "Nội dung bị sửa sau khi ký",
      );
      active.responses = [
        tampered,
        await signed(raw, 0, true, "Chữ ký không hợp lệ"),
        await signed(raw, -301, false, "Timestamp quá cũ (−301 giây)"),
        await signed(raw, 301, false, "Timestamp tương lai (+301 giây)"),
      ];
      for (const r of active.responses) assert.equal(r.status, 401);
      assert.equal((await snapshot()).receiver.inbox.length, 0);
    } else if (id === "F6") {
      const raw = payload();
      active.responses = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          signed(raw, 0, false, `Bản sao đồng thời ${i + 1}`),
        ),
      );
      for (const r of active.responses) assert.equal(r.status, 202);
      await processed();
      assert.equal(
        (await signed(payload(2), 0, false, "Cùng ID, nội dung khác")).status,
        409,
      );
    } else if (id === "F7") {
      await stop("worker");
      await complete();
      await delivered();
      await start("worker", "after_projection_write_before_commit");
      await until(
        async () =>
          processes.worker.marker === "after_projection_write_before_commit",
        "worker marker",
      );
      await stop("worker", true);
      const s = await snapshot();
      assert.equal(s.receiver.inbox[0].status, "RECEIVED");
      assert.equal(s.receiver.video_summaries.length, 0);
      await checkpoint("Worker đã rollback vì bị dừng trước commit", guided);
      await start("worker");
    } else if (id === "F8") {
      await config("receiver", "", "503");
      await complete();
      await until(
        async () =>
          (await sender.query("SELECT 1 FROM outbox WHERE status='DEAD'"))
            .rowCount,
        "four failures",
      );
      const s = await snapshot();
      assert.equal(s.sender.delivery_attempts.length, 4);
      assert.equal(s.receiver.inbox.length, 0);
      const a = s.sender.delivery_attempts.sort(
        (a: any, b: any) => a.ordinal - b.ordinal,
      );
      for (let i = 1; i < 4; i++) {
        const gap = Date.parse(a[i].started_at) - Date.parse(a[i - 1].ended_at);
        assert.ok(gap >= [1000, 3000, 9000][i - 1] - 50);
      }
      await checkpoint("DEAD sau 4 lần gửi; chờ replay", guided);
      await config("receiver");
      assert.equal(
        (await call("sender", "/events/E42/replay", "POST")).status,
        200,
      );
    } else if (id === "F9") {
      await complete("J43");
      await delivered("E43");
      await processed("E43");
      await checkpoint("Phiên bản 2 đã được áp dụng", guided);
      await complete();
    } else if (id === "F10") {
      await stop("worker");
      await complete();
      await delivered();
      assert.equal(
        (
          await call(
            "receiver",
            "/videos/V7/summary",
            "GET",
            undefined,
            {},
            "Đọc kết quả khi worker đang tắt",
          )
        ).status,
        404,
      );
      assert.equal((await snapshot()).receiver.inbox[0].status, "RECEIVED");
      await checkpoint("DELIVERED nhưng worker đang tắt", guided);
      await start("worker");
    } else throw Error("Unknown scenario");
    if (!["F5", "F6"].includes(id)) {
      await delivered();
      await processed();
    }
    const s = await snapshot();
    if (id !== "F5") {
      assert.equal(s.receiver.video_summaries[0].applied_count, 1);
      assert.equal(s.receiver.video_summaries[0].version, id === "F9" ? 2 : 1);
      assert.equal(s.receiver.inbox.length, id === "F9" ? 2 : 1);
    }
    if (id === "F3") {
      assert.equal(
        s.sender.delivery_attempts.filter((a: any) => a.outcome === "UNKNOWN")
          .length,
        1,
      );
      assert.equal(s.sender.delivery_attempts.length, 2);
    }
    const report = evidence(
      id,
      "final",
      s,
      active.requests,
      active.process_log,
    );
    if (id === "F8")
      assert.equal(
        s.sender.outbox[0].raw_body,
        active.snapshots[0].sender.outbox[0].raw_body,
        "Replay must preserve raw body",
      );
    for (const check of report.checks)
      assert.ok(check.pass, check.title + ": " + check.observed);
    active.snapshots.push({
      label: "Kết quả cuối cùng",
      ...s,
      requests: [...active.requests],
      evidence: report,
    });
    active.observed = { assertions: "passed", final: s };
    active.status = "PASSED";
  } catch (e: any) {
    active.status = "FAILED";
    active.error = e.message;
    active.snapshots.push({
      label: "Trạng thái khi xảy ra lỗi",
      ...(await snapshot()),
    });
  } finally {
    active.finished_at = new Date().toISOString();
    mkdirSync("evidence", { recursive: true });
    writeFileSync(
      `evidence/${active.id}-${active.run_id}.json`,
      JSON.stringify(active, null, 2),
    );
    busy = false;
  }
  return active;
}
