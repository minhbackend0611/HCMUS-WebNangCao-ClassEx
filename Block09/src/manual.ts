import { randomUUID, createHmac } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { sender, receiver, snapshot } from "./db.ts";
import {
  state,
  processes,
  start,
  stop,
  config,
  releaseMarker,
  logs,
} from "./harness.ts";
import { faults, validMarker } from "./markers.ts";

function session() {
  return {
    session_id: randomUUID(),
    started_at: new Date().toISOString(),
    history: [] as any[],
    snapshots: [] as any[],
  };
}
export let manual = session();
const pending = new Set<AbortController>();
function save(target = manual) {
  mkdirSync("evidence", { recursive: true });
  writeFileSync(
    "evidence/manual-" + target.session_id + ".json",
    JSON.stringify(target, null, 2),
  );
}
export function resetManual() {
  for (const controller of pending) controller.abort();
  pending.clear();
  save();
  manual = session();
}
export async function capture(label = "Mốc DB tự chụp") {
  const data = await state();
  const snap = {
    id: randomUUID(),
    label,
    at: data.at,
    sender: data.sender,
    receiver: data.receiver,
    processes: data.processes,
  };
  manual.snapshots.push(snap);
  save();
  return snap;
}
function begin(label: string, extra: any = {}) {
  const item = {
    id: randomUUID(),
    label,
    started_at: new Date().toISOString(),
    status: "PENDING",
    ...extra,
  };
  manual.history.push(item);
  return item;
}
function precondition(message: string): never {
  throw Object.assign(new Error(message), { status: 409 });
}
async function prepareMarker(role: string, marker: string) {
  const data = await snapshot();
  if (manual.history.some((h) => h.kind === "http" && h.status === "PENDING"))
    precondition(
      "Đang có request chưa kết thúc. Hãy xử lý marker/request hiện tại rồi Đặt lại dữ liệu trước khi gắn marker cho ca mới.",
    );
  if (role === "sender" && marker) {
    if (
      data.sender.jobs.some((j: any) => j.status !== "READY") ||
      data.sender.outbox.length ||
      data.receiver.inbox.length ||
      data.receiver.video_summaries.length
    )
      precondition(
        "Dữ liệu đã có job/sự kiện được xử lý. Hãy Đặt lại dữ liệu trước khi gắn F1/F2; marker không hoàn tác dữ liệu đã commit.",
      );
  }
  if (
    role === "relay" &&
    marker &&
    (data.sender.outbox.some((o: any) => o.status !== "PENDING") ||
      (processes.relay?.child && data.sender.outbox.length))
  )
    precondition(
      "Relay đã có sự kiện để xử lý. Hãy Đặt lại dữ liệu và gắn F3 trước khi hoàn tất job; nếu event đang PENDING, dừng relay rồi Khởi động với marker.",
    );
  if (
    role === "receiver" &&
    marker &&
    (data.receiver.inbox.length || data.sender.outbox.length)
  )
    precondition(
      "Job/sự kiện đã bắt đầu xử lý. Hãy Đặt lại dữ liệu và gắn marker F4 trước khi hoàn tất job.",
    );
  if (
    role === "worker" &&
    marker &&
    (data.receiver.video_summaries.length ||
      data.receiver.inbox.some((i: any) => i.status === "PROCESSED"))
  )
    precondition(
      "Worker đã xử lý dữ liệu. Hãy Đặt lại dữ liệu, dừng worker rồi chuẩn bị F7 trước khi chạy lại.",
    );
  if (
    role === "sender" &&
    marker === "after_sender_commit_before_response" &&
    processes.relay?.child
  ) {
    const step = await control("relay", "stop", { prepare: false });
    step.label = "Chuẩn bị F2 theo trang 26: dừng relay trước khi gắn marker";
    save();
  }
  if (role === "receiver" && marker === "after_inbox_commit_before_response") {
    if (!processes.relay?.child)
      precondition("Hãy khởi động relay trước khi chuẩn bị F4.");
    if (processes.relay.status === "AT_MARKER")
      precondition(
        "Relay đang dừng ở marker khác. Hãy Đặt lại dữ liệu trước F4.",
      );
    const step = await control("relay", "config", {
      marker: "after_retryable_attempt_commit",
      prepare: false,
    });
    step.label =
      "Chuẩn bị F4: giữ relay sau khi ghi attempt lỗi để quan sát trước retry";
    if (processes.worker?.child) {
      const workerStep = await control("worker", "stop");
      workerStep.label = "Chuẩn bị F4: dừng worker để giữ inbox RECEIVED";
    }
    save();
  }
}
export async function control(role: string, action: string, body: any = {}) {
  const p = processes[role];
  if (action === "start" && p?.child) throw Error("Process already running");
  if (action !== "start" && !p?.child) throw Error("Process stopped");
  const marker = body.marker === undefined ? p?.armedMarker || "" : body.marker;
  if (typeof marker !== "string" || !validMarker(role, marker))
    throw Error("Invalid marker");
  const fault = body.fault === undefined ? p?.fault || "" : body.fault;
  if (!faults.includes(fault)) throw Error("Invalid fault");
  if (role !== "receiver" && fault !== "")
    throw Error("Fault only applies to receiver");
  if (marker && ["config", "start"].includes(action) && body.prepare !== false)
    await prepareMarker(role, marker);
  const item = begin(role + " · " + action, {
    role,
    action,
    pid: p?.pid,
    marker: p?.marker || marker,
    signal:
      action === "kill" ? "SIGKILL" : action === "stop" ? "SIGTERM" : undefined,
  });
  try {
    if (["kill", "stop", "resume", "disconnect"].includes(action))
      await capture("Trước " + action + " " + role + " · PID " + p?.pid);
    if (action === "start") await start(role, marker);
    else if (action === "kill" || action === "stop")
      await stop(role, action === "kill");
    else if (action === "config") await config(role, marker, fault);
    else if (action === "resume" || action === "disconnect")
      await releaseMarker(role, action === "disconnect");
    else throw Error("Invalid process action");
    item.status = "DONE";
    if (action === "kill" || action === "stop")
      item.exit = [...logs]
        .reverse()
        .find((l) => l.type === "exit" && l.pid === item.pid);
    item.pidAfter = processes[role]?.pid;
    item.ended_at = new Date().toISOString();
    if (["kill", "stop", "start", "resume", "disconnect"].includes(action))
      await capture(
        "Sau " + action + " " + role + " · PID " + processes[role]?.pid,
      );
  } catch (e: any) {
    item.status = "ERROR";
    item.error = e.message;
    item.ended_at = new Date().toISOString();
    throw e;
  } finally {
    save();
  }
  return item;
}
async function request(
  side: string,
  path: string,
  controller: AbortController,
  body?: string,
  headers: Record<string, string> = {},
) {
  const port =
    side === "sender"
      ? process.env.SENDER_PORT || 4901
      : process.env.RECEIVER_PORT || 4902;
  const r = await fetch("http://127.0.0.1:" + port + path, {
    method: "POST",
    body,
    headers,
    signal: controller.signal,
  });
  const text = await r.text();
  let ids: any = {};
  try {
    const p = JSON.parse(text);
    ids = { event_id: p.event_id, job_id: p.job_id };
  } catch {}
  return { status: r.status, ...ids };
}
export function enqueue(
  label: string,
  fn: (controller: AbortController) => Promise<any>,
  extra: any = {},
) {
  const target = manual,
    item = begin(label, { kind: "http", ...extra }),
    controller = new AbortController();
  pending.add(controller);
  save();
  // Holding an HTTP request at a marker must not hold the manager's control lock.
  const timeout = setTimeout(() => controller.abort(), 120000);
  void fn(controller)
    .then((results) => {
      item.results = Array.isArray(results) ? results : [results];
      item.status = "DONE";
    })
    .catch((e) => {
      item.status = "ERROR";
      item.error = e.message;
    })
    .finally(() => {
      clearTimeout(timeout);
      pending.delete(controller);
      item.ended_at = new Date().toISOString();
      save(target);
    });
  return item;
}
export async function completeJob(id: string) {
  if (!["J42", "J43"].includes(id)) throw Error("Invalid job");
  if (
    processes.sender?.status === "AT_MARKER" ||
    manual.history.some((h) => h.status === "PENDING" && h.job_id === id)
  )
    precondition(
      "Yêu cầu complete đang chờ marker/response. Hãy Kill hoặc Chạy tiếp trước khi gửi lại.",
    );
  const job = (
    await sender.query("SELECT status FROM jobs WHERE job_id=$1", [id])
  ).rows[0];
  const configured = Object.values(processes).some(
    (p: any) => p.armedMarker || p.fault,
  );
  if (job?.status === "DONE" && configured)
    precondition(
      "Job đã DONE nên complete chỉ trả lại event cũ. Hãy Đặt lại dữ liệu để demo marker/fault, hoặc gỡ fault và Replay nếu event đang DEAD.",
    );
  return enqueue(
    "Hoàn tất " + id,
    (c) => request("sender", "/jobs/" + id + "/complete", c),
    { job_id: id },
  );
}
export function replayEvent(id: string) {
  if (!["E42", "E43"].includes(id)) throw Error("Invalid event");
  return enqueue("Replay " + id, (c) =>
    request("sender", "/events/" + id + "/replay", c),
  );
}
export const probeTypes = [
  "valid",
  "tampered",
  "bad-signature",
  "old",
  "future",
  "duplicates",
  "conflict",
];
export function probe(type: string, jobId = "J42") {
  if (!probeTypes.includes(type) || !["J42", "J43"].includes(jobId))
    throw Error("Invalid probe");
  return enqueue("Webhook " + type + " · " + jobId, async (c) => {
    const eventId = jobId === "J42" ? "E42" : "E43";
    let raw = (
      await sender.query("SELECT raw_body FROM outbox WHERE event_id=$1", [
        eventId,
      ])
    ).rows[0]?.raw_body;
    if (!raw) {
      const j = (
        await sender.query("SELECT * FROM jobs WHERE job_id=$1", [jobId])
      ).rows[0];
      if (!j) throw Error("Seed fixture first");
      raw = JSON.stringify({
        event_id: eventId,
        type: "summary.completed",
        schema_version: 1,
        occurred_at: "2026-11-18T08:00:00Z",
        data: {
          job_id: jobId,
          video_id: j.video_id,
          version: j.version,
          summary: j.summary,
        },
      });
    }
    if (type === "conflict") {
      const p = JSON.parse(raw);
      p.data.summary += " (nội dung khác)";
      raw = JSON.stringify(p);
    }
    const timestamp = String(
      Math.floor(Date.now() / 1000) +
        (type === "old" ? -301 : type === "future" ? 301 : 0),
    );
    let signature = createHmac(
      "sha256",
      process.env.WEBHOOK_SECRET || "local-demo-change-me",
    )
      .update(timestamp + ".")
      .update(raw)
      .digest("hex");
    if (type === "bad-signature") signature = "0".repeat(64);
    const body = type === "tampered" ? raw + " " : raw;
    const send = () =>
      request("receiver", "/webhooks/summaries", c, body, {
        "Content-Type": "application/json",
        "X-Webhook-Timestamp": timestamp,
        "X-Webhook-Signature": signature,
      });
    return type === "duplicates"
      ? Promise.all(Array.from({ length: 5 }, send))
      : send();
  });
}
