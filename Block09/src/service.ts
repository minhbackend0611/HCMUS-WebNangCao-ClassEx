import express from "express";
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { sender, receiver } from "./db.ts";
const role = process.argv[2],
  secret = process.env.WEBHOOK_SECRET || "local-demo-change-me";
const sp = Number(process.env.SENDER_PORT || 4901),
  rp = Number(process.env.RECEIVER_PORT || 4902);
let marker = process.env.INITIAL_MARKER || "",
  fault = "";
let held: { name: string; resolve: (disconnect: boolean) => void } | null =
  null;
process.on("message", (m: any) => {
  if (m.type === "config") {
    marker = m.marker || "";
    fault = m.fault || "";
    process.send?.({ type: "configured", armedMarker: marker, fault });
  }
  if (m.type === "resume-marker" && held) held.resolve(m.disconnect === true);
});
async function mark(name: string, context: Record<string, unknown> = {}) {
  if (marker === name) {
    marker = "";
    const result = new Promise<boolean>((resolve) => {
      held = { name, resolve };
    });
    process.send?.({ type: "marker", name, context, armedMarker: "" });
    const disconnect = await result;
    held = null;
    process.send?.({ type: "marker-resumed", name, disconnect });
    return disconnect;
  }
  return false;
}
export function sign(body: string | Buffer, t: string, key = secret) {
  return createHmac("sha256", key)
    .update(t + ".")
    .update(body)
    .digest("hex");
}
export function valid(p: any) {
  return (
    p &&
    typeof p.event_id === "string" &&
    p.event_id.length > 0 &&
    p.type === "summary.completed" &&
    p.schema_version === 1 &&
    typeof p.occurred_at === "string" &&
    Number.isFinite(Date.parse(p.occurred_at)) &&
    p.data &&
    typeof p.data.job_id === "string" &&
    typeof p.data.video_id === "string" &&
    typeof p.data.summary === "string" &&
    Number.isSafeInteger(p.data.version) &&
    p.data.version > 0
  );
}
const app = express();
app.get("/health", (_, res) => res.json({ role, pid: process.pid }));
const route = (fn: any) => (req: any, res: any, next: any) =>
  Promise.resolve(fn(req, res)).catch(next);
if (role === "sender") {
  app.post(
    "/jobs/:id/complete",
    route(async (req: any, res: any) => {
      const c = await sender.connect();
      let event;
      try {
        await c.query("BEGIN");
        const job = (
          await c.query("SELECT * FROM jobs WHERE job_id=$1 FOR UPDATE", [
            req.params.id,
          ])
        ).rows[0];
        if (!job) {
          await c.query("ROLLBACK");
          return res.status(404).json({ error: "Job not found" });
        }
        if (job.status === "DONE")
          event = (
            await c.query("SELECT event_id FROM outbox WHERE job_id=$1", [
              job.job_id,
            ])
          ).rows[0].event_id;
        else {
          await c.query("UPDATE jobs SET status='DONE' WHERE job_id=$1", [
            job.job_id,
          ]);
          await mark("after_job_update_before_outbox", {
            job_id: job.job_id,
            transaction: "OPEN",
          });
          event = job.job_id === "J42" ? "E42" : "E43";
          const raw = JSON.stringify({
            event_id: event,
            type: "summary.completed",
            schema_version: 1,
            occurred_at: new Date().toISOString(),
            data: {
              job_id: job.job_id,
              video_id: job.video_id,
              version: job.version,
              summary: job.summary,
            },
          });
          await c.query(
            "INSERT INTO outbox(event_id,job_id,raw_body,status) VALUES($1,$2,$3,'PENDING')",
            [event, job.job_id, raw],
          );
        }
        await c.query("COMMIT");
      } catch (e) {
        await c.query("ROLLBACK");
        throw e;
      } finally {
        c.release();
      }
      await mark("after_sender_commit_before_response", {
        job_id: req.params.id,
        event_id: event,
        transaction: "COMMITTED",
      });
      res.json({ job_id: req.params.id, event_id: event });
    }),
  );
  app.get(
    "/events/:id",
    route(async (req: any, res: any) => {
      const event = (
        await sender.query("SELECT * FROM outbox WHERE event_id=$1", [
          req.params.id,
        ])
      ).rows[0];
      if (!event) return res.status(404).json({ error: "Not found" });
      res.json({
        ...event,
        attempts: (
          await sender.query(
            "SELECT * FROM delivery_attempts WHERE event_id=$1 ORDER BY started_at",
            [req.params.id],
          )
        ).rows,
      });
    }),
  );
  app.post(
    "/events/:id/replay",
    route(async (req: any, res: any) => {
      const c = await sender.connect();
      try {
        await c.query("BEGIN");
        const o = (
          await c.query("SELECT * FROM outbox WHERE event_id=$1 FOR UPDATE", [
            req.params.id,
          ])
        ).rows[0];
        if (!o || o.status !== "DEAD") {
          await c.query("ROLLBACK");
          return res.status(409).json({ error: "Only DEAD events can replay" });
        }
        await c.query(
          "UPDATE outbox SET status='PENDING',round=round+1,next_attempt_at=now() WHERE event_id=$1",
          [o.event_id],
        );
        await c.query("INSERT INTO replays(event_id,round) VALUES($1,$2)", [
          o.event_id,
          o.round + 1,
        ]);
        await c.query("COMMIT");
        res.json({ event_id: o.event_id, round: o.round + 1 });
      } catch (e) {
        await c.query("ROLLBACK");
        throw e;
      } finally {
        c.release();
      }
    }),
  );
}
if (role === "receiver") {
  app.post(
    "/webhooks/summaries",
    express.raw({ type: () => true, limit: "128kb" }),
    route(async (req: any, res: any) => {
      if (fault === "503") return res.sendStatus(503);
      if (fault === "429") {
        res.set("Retry-After", "2");
        return res.sendStatus(429);
      }
      if (fault === "301")
        return res.status(301).set("Location", "http://127.0.0.1:1").end();
      if (fault === "400") return res.sendStatus(400);
      if (fault === "timeout") return;
      const body = req.body as Buffer,
        t = req.get("X-Webhook-Timestamp") || "",
        sig = req.get("X-Webhook-Signature") || "";
      if (
        !/^\d+$/.test(t) ||
        Math.abs(Date.now() / 1000 - Number(t)) > 300 ||
        !/^[a-fA-F0-9]{64}$/.test(sig) ||
        !timingSafeEqual(
          Buffer.from(sig, "hex"),
          Buffer.from(sign(body, t), "hex"),
        )
      )
        return res.sendStatus(401);
      let payload;
      try {
        payload = JSON.parse(body.toString());
      } catch {
        return res.sendStatus(400);
      }
      if (!valid(payload)) return res.sendStatus(400);
      const raw = body.toString();
      await receiver.query(
        "INSERT INTO inbox(source,event_id,raw_body,payload,status) VALUES('sender',$1,$2,$3,'RECEIVED') ON CONFLICT DO NOTHING",
        [payload.event_id, raw, payload],
      );
      const saved = (
        await receiver.query(
          "SELECT raw_body FROM inbox WHERE source='sender' AND event_id=$1",
          [payload.event_id],
        )
      ).rows[0];
      if (saved.raw_body !== raw) return res.sendStatus(409);
      const disconnect = await mark("after_inbox_commit_before_response", {
        event_id: payload.event_id,
        transaction: "COMMITTED",
      });
      if (disconnect || fault === "disconnect") {
        fault = "";
        process.send?.({ type: "fault-changed", fault });
        req.socket.destroy();
        return;
      }
      res.sendStatus(202);
    }),
  );
  app.get(
    "/inbox/:id",
    route(async (req: any, res: any) => {
      const row = (
        await receiver.query(
          "SELECT * FROM inbox WHERE source='sender' AND event_id=$1",
          [req.params.id],
        )
      ).rows[0];
      res.status(row ? 200 : 404).json(row || { error: "Not found" });
    }),
  );
  app.get(
    "/videos/:id/summary",
    route(async (req: any, res: any) => {
      const row = (
        await receiver.query(
          "SELECT * FROM video_summaries WHERE video_id=$1",
          [req.params.id],
        )
      ).rows[0];
      res.status(row ? 200 : 404).json(row || { error: "Not found" });
    }),
  );
}
app.use((e: any, _: any, res: any, __: any) =>
  res.status(500).json({ error: e.message }),
);
if (["sender", "receiver"].includes(role))
  app.listen(role === "sender" ? sp : rp, "127.0.0.1", () =>
    process.send?.({ type: "ready" }),
  );
const delays = [1000, 3000, 9000];
async function finish(
  a: any,
  outcome: string,
  http: number | null,
  wait: number,
) {
  const c = await sender.connect();
  try {
    await c.query("BEGIN");
    await c.query(
      "UPDATE delivery_attempts SET outcome=$2,http_status=$3,ended_at=now() WHERE attempt_id=$1",
      [a.attempt_id, outcome, http],
    );
    const status =
      outcome === "ACKNOWLEDGED"
        ? "DELIVERED"
        : outcome === "REJECTED" || a.ordinal >= 4
          ? "DEAD"
          : "PENDING";
    await c.query(
      "UPDATE outbox SET status=$2,next_attempt_at=now()+($3::double precision*interval '1 millisecond') WHERE event_id=$1",
      [a.event_id, status, wait],
    );
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
async function relay() {
  for (const a of (
    await sender.query(
      "SELECT * FROM delivery_attempts WHERE outcome='STARTED'",
    )
  ).rows)
    await finish(a, "UNKNOWN", null, delays[a.ordinal - 1] || 0);
  process.send?.({ type: "ready" });
  while (true) {
    const c = await sender.connect();
    let a: any, o: any;
    try {
      await c.query("BEGIN");
      o = (
        await c.query(
          "SELECT * FROM outbox WHERE status='PENDING' AND next_attempt_at<=now() ORDER BY next_attempt_at LIMIT 1 FOR UPDATE",
        )
      ).rows[0];
      if (o) {
        const n = Number(
          (
            await c.query(
              "SELECT count(*) n FROM delivery_attempts WHERE event_id=$1 AND round=$2",
              [o.event_id, o.round],
            )
          ).rows[0].n,
        );
        a = {
          attempt_id: randomUUID(),
          event_id: o.event_id,
          round: o.round,
          ordinal: n + 1,
        };
        await c.query(
          "INSERT INTO delivery_attempts(attempt_id,event_id,round,ordinal,outcome) VALUES($1,$2,$3,$4,'STARTED')",
          [a.attempt_id, a.event_id, a.round, a.ordinal],
        );
      }
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
    if (a) {
      let status: number | null = null,
        outcome = "RETRYABLE",
        wait = delays[a.ordinal - 1] || 0;
      try {
        const t = String(Math.floor(Date.now() / 1000));
        const r = await fetch(`http://127.0.0.1:${rp}/webhooks/summaries`, {
          method: "POST",
          redirect: "manual",
          signal: AbortSignal.timeout(2000),
          headers: {
            "Content-Type": "application/json",
            "X-Webhook-Timestamp": t,
            "X-Webhook-Signature": sign(o.raw_body, t),
            "X-Delivery-Attempt": a.attempt_id,
          },
          body: o.raw_body,
        });
        status = r.status;
        await r.arrayBuffer();
        if (status >= 200 && status < 300) {
          await mark("after_http_2xx_before_delivery_commit", {
            event_id: o.event_id,
            attempt_id: a.attempt_id,
            http_status: status,
            transaction: "NOT_STARTED",
          });
          outcome = "ACKNOWLEDGED";
        } else if (status !== 429 && status < 500) outcome = "REJECTED";
        if (status === 429) {
          const h = r.headers.get("Retry-After");
          if (h) {
            const seconds = /^\d+$/.test(h)
              ? Number(h)
              : Math.max(0, (Date.parse(h) - Date.now()) / 1000);
            if (Number.isFinite(seconds)) wait = Math.max(wait, seconds * 1000);
          }
        }
      } catch {}
      await finish(a, outcome, status, wait);
      if (outcome === "RETRYABLE")
        await mark("after_retryable_attempt_commit", {
          event_id: a.event_id,
          attempt_id: a.attempt_id,
          http_status: status,
          transaction: "COMMITTED",
        });
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}
async function worker() {
  process.send?.({ type: "ready" });
  while (true) {
    const c = await receiver.connect();
    try {
      await c.query("BEGIN");
      const i = (
        await c.query(
          "SELECT * FROM inbox WHERE status='RECEIVED' ORDER BY received_at LIMIT 1 FOR UPDATE SKIP LOCKED",
        )
      ).rows[0];
      if (i) {
        const d = i.payload.data;
        await c.query(
          "INSERT INTO video_summaries VALUES($1,$2,$3,1) ON CONFLICT(video_id) DO UPDATE SET version=excluded.version,summary=excluded.summary,applied_count=video_summaries.applied_count+1 WHERE excluded.version>video_summaries.version",
          [d.video_id, d.version, d.summary],
        );
        await mark("after_projection_write_before_commit", {
          event_id: i.event_id,
          video_id: d.video_id,
          version: d.version,
          transaction: "OPEN",
        });
        await c.query(
          "UPDATE inbox SET status='PROCESSED',processed_at=now() WHERE source=$1 AND event_id=$2",
          [i.source, i.event_id],
        );
      }
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}
if (role === "relay") await relay();
if (role === "worker") await worker();
