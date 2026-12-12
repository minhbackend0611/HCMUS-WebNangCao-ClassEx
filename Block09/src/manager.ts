import express from "express";
import {
  cancelScenario,
  active,
  busy,
  start,
  stop,
  roles,
  state,
  reset,
  scenario,
  continueRun,
  config,
  call,
  manualMode,
} from "./harness.ts";
import { migrate } from "./db.ts";
import {
  manual,
  resetManual,
  control,
  capture,
  completeJob,
  replayEvent,
  probe,
} from "./manual.ts";
async function readState() {
  return { ...(await state()), manual };
}
const app = express();
app.use(express.json());
app.use(express.static("public"));
app.get("/dashboard", (_, res) =>
  res.sendFile("dashboard.html", { root: "public" }),
);
const route = (fn: any) => (req: any, res: any, next: any) =>
  Promise.resolve(fn(req, res)).catch(next);
app.get(
  "/api/state",
  route(async (_: any, res: any) => res.json(await readState())),
);
app.get("/api/events", (_: any, res) => {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  let sending = false;
  const tick = async () => {
    if (sending) return;
    sending = true;
    try {
      res.write("data: " + JSON.stringify(await readState()) + "\n\n");
    } catch {
    } finally {
      sending = false;
    }
  };
  const timer = setInterval(tick, 750);
  void tick();
  res.on("close", () => clearInterval(timer));
});
app.post(
  "/api/scenarios/:id",
  route(async (req: any, res: any) => {
    if (busy || resetting || operating)
      return res.status(409).json({ error: "Operation active" });
    if (
      !["H0", ...Array.from({ length: 10 }, (_, i) => "F" + (i + 1))].includes(
        req.params.id,
      )
    )
      return res.sendStatus(400);
    resetManual();
    void scenario(req.params.id, req.body.guided !== false);
    res.status(202).json({ accepted: true });
  }),
);
app.post("/api/continue", (_, res) => {
  continueRun();
  res.json({ ok: true });
});
let resetting = false;
let operating = false;
app.post(
  "/api/reset",
  route(async (_: any, res: any) => {
    if (resetting || operating)
      return res.status(409).json({ error: "Reset active" });
    resetting = true;
    try {
      await cancelScenario();
      resetManual();
      await reset();
      res.json({ ok: true });
    } finally {
      resetting = false;
    }
  }),
);
app.use("/api", (req: any, res: any, next: any) => {
  if (busy || resetting || operating)
    return res.status(409).json({ error: "Scenario/reset active" });
  // Keep control commands available while a proxied request is held at a marker.
  if (req.path.startsWith("/jobs/") || req.path.startsWith("/events/"))
    return next();
  operating = true;
  res.once("finish", () => {
    operating = false;
  });
  next();
});
app.post(
  "/api/process/:role/:action",
  route(async (req: any, res: any) => {
    if (!roles.includes(req.params.role)) return res.sendStatus(400);
    if (
      !["start", "stop", "kill", "config", "resume", "disconnect"].includes(
        req.params.action,
      )
    )
      return res.sendStatus(400);
    manualMode();
    res.json(await control(req.params.role, req.params.action, req.body || {}));
  }),
);
app.post(
  "/api/fault",
  route(async (req: any, res: any) => {
    if (
      !["", "503", "429", "301", "400", "timeout", "disconnect"].includes(
        req.body.fault,
      )
    )
      return res.sendStatus(400);
    manualMode();
    await control("receiver", "config", { fault: req.body.fault });
    res.json({ ok: true });
  }),
);
app.post(
  "/api/manual/capture",
  route(async (req: any, res: any) => {
    manualMode();
    res.json(
      await capture(
        typeof req.body.label === "string"
          ? req.body.label.slice(0, 120)
          : "Mốc DB tự chụp",
      ),
    );
  }),
);
app.post(
  "/api/manual/complete",
  route(async (req: any, res: any) => {
    manualMode();
    res.status(202).json(await completeJob(req.body.job_id));
  }),
);
app.post(
  "/api/manual/replay",
  route(async (req: any, res: any) => {
    manualMode();
    res.status(202).json(replayEvent(req.body.event_id));
  }),
);
app.post(
  "/api/manual/probe",
  route(async (req: any, res: any) => {
    manualMode();
    res.status(202).json(probe(req.body.type, req.body.job_id || "J42"));
  }),
);
app.post(
  "/api/jobs/:id/complete",
  route(async (req: any, res: any) => {
    const r = await call("sender", `/jobs/${req.params.id}/complete`, "POST");
    res.status(r.status).type("json").send(r.body);
  }),
);
app.post(
  "/api/events/:id/replay",
  route(async (req: any, res: any) => {
    const r = await call("sender", `/events/${req.params.id}/replay`, "POST");
    res.status(r.status).type("json").send(r.body);
  }),
);
app.use((e: any, _: any, res: any, __: any) =>
  res
    .status(e.status >= 400 && e.status < 600 ? e.status : 500)
    .json({ error: e.message }),
);
await migrate();
for (const r of roles) await start(r);
app.listen(Number(process.env.PORT || 4900), "127.0.0.1", () =>
  console.log("Block09: http://localhost:" + (process.env.PORT || 4900)),
);
for (const sig of ["SIGTERM", "SIGINT"] as const)
  process.on(sig, async () => {
    for (const r of roles) await stop(r);
    process.exit();
  });
