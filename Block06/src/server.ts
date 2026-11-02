import express from "express";
import crypto from "node:crypto";
import {
  lab,
  init,
  reset,
  sql,
  rpc,
  resource,
  requirePermission,
  check,
  allowed,
  mutate,
  list,
  state,
  context,
  consistency,
} from "./engine.js";
import { users, groups, scenarios, titles, tuple } from "./model.js";
import { scope, emit, clear, traces, events } from "./trace.js";
const app = express();
app.use(express.json({ limit: "64kb" }));
const sessions = new Map<string, string>();
let tail = Promise.resolve();
app.use((req, res, next) => {
  if (req.path.startsWith("/api") || req.path.startsWith("/lab")) {
    const origin = req.get("origin");
    if (origin && origin !== `http://${req.get("host")}`)
      return res.status(403).json({ error: "Local same-origin requests only" });
    if (req.method !== "GET" && !req.is("application/json"))
      return res.status(400).json({ error: "JSON required" });
  }
  next();
});
app.get("/lab/traces", (_req, res) => res.json(traces));
app.get("/lab/events", (req, res) => {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  res.flushHeaders();
  const send = (s: any) =>
    res.write(`id: ${s.id}\ndata: ${JSON.stringify(s)}\n\n`);
  const last = Number(req.get("last-event-id") || 0);
  for (const s of traces) if (s.id > last) send(s);
  events.on("step", send);
  const timer = setInterval(() => res.write(": heartbeat\n\n"), 15000);
  req.on("close", () => {
    clearInterval(timer);
    events.off("step", send);
  });
});
app.use((req, res, next) => {
  if (!req.path.startsWith("/api") && !req.path.startsWith("/lab"))
    return next();
  if (
    !lab.ready &&
    req.path.startsWith("/api") &&
    req.path !== "/api/session"
  ) {
    return res.status(503).json({ error: "Lab is resetting or setup failed" });
  }
  const previous = tail;
  let release!: () => void;
  tail = new Promise<void>((r) => (release = r));
  previous
    .then(() => {
      res.once("finish", release);
      res.once("close", release);
      const id = crypto.randomUUID();
      scope.run(
        {
          id,
          generation: lab.generation,
          phase: req.path.startsWith("/lab") ? "setup" : "target",
        },
        () => {
          res.setHeader("X-Request-ID", id);
          const headers = { ...req.headers };
          if (headers.cookie) headers.cookie = "[masked]";
          if (headers.authorization) headers.authorization = "[masked]";
          emit({
            from: "Browser",
            to: "API",
            protocol: "HTTP",
            label: `${req.method} ${req.path}`,
            request: {
              method: req.method,
              url: `http://${req.get("host")}${req.originalUrl}`,
              headers,
              query: req.query,
              payload: req.body,
            },
          });
          const began = performance.now();
          const json = res.json.bind(res);
          res.json = (body: any) => {
            emit({
              from: "API",
              to: "Browser",
              protocol: "HTTP",
              label: `${res.statusCode} response`,
              response: {
                status: res.statusCode,
                headers: {
                  ...res.getHeaders(),
                  "set-cookie": res.hasHeader("set-cookie")
                    ? "[masked]"
                    : undefined,
                },
                body,
              },
              final: true,
              duration: performance.now() - began,
              result:
                res.statusCode >= 500
                  ? "ERROR"
                  : res.statusCode >= 400
                    ? "DENIED"
                    : body?.result === "CONDITIONAL"
                      ? "CONDITIONAL"
                      : body?.allowed === false
                        ? "DENIED"
                        : "ALLOWED",
            });
            return json(body);
          };
          next();
        },
      );
    })
    .catch(next);
});
function sid(req: any) {
  return /(?:^|; )lab_session=([^;]+)/.exec(req.headers.cookie || "")?.[1];
}
function user(req: any) {
  const u = sessions.get(sid(req) || "");
  if (!u) throw Object.assign(new Error("Select a demo user"), { status: 401 });
  return u;
}
function bad(message: string): never {
  throw Object.assign(new Error(message), { status: 400 });
}
function validateUser(u: string) {
  if (!users.includes(u)) bad("Unknown user");
}
app.get("/lab/status", (_req, res) =>
  res.json({ ...lab, titles, scenarios, users }),
);
app.post("/api/session", (req, res) => {
  validateUser(req.body.user);
  const id = sid(req) || crypto.randomUUID();
  sessions.set(id, req.body.user);
  res
    .cookie("lab_session", id, { httpOnly: true, sameSite: "strict" })
    .json({ user: req.body.user });
});
app.post("/lab/version", async (req, res) => {
  const v = req.body.version;
  if (!Number.isInteger(v) || v < 1 || v > 5) bad("Version must be 1–5");
  clear();
  await reset(v);
  res.json({ version: lab.version, generation: lab.generation });
});
app.post("/lab/reset", async (_req, res) => {
  clear();
  await reset(lab.version);
  res.json({ version: lab.version, generation: lab.generation });
});
app.use("/api", (req, _res, next) => {
  if (!lab.ready)
    return next(
      Object.assign(new Error("Lab is resetting or setup failed"), {
        status: 503,
      }),
    );
  next();
});
app.get("/api/files", async (req, res) =>
  res.json({ files: await list(user(req)) }),
);
app.get("/api/files/:id", async (req, res) => {
  await requirePermission(user(req), "file", req.params.id, "view");
  res.json(
    (
      await sql("SELECT id,name,content FROM resources WHERE id=$1", [
        req.params.id,
      ])
    ).rows[0],
  );
});
app.patch("/api/files/:id", async (req, res) => {
  if (typeof req.body.content !== "string") bad("content must be text");
  await requirePermission(user(req), "file", req.params.id, "edit");
  await sql("UPDATE resources SET content=$1 WHERE id=$2", [
    req.body.content,
    req.params.id,
  ]);
  res.json({ saved: true });
});
app.post("/api/check", async (req, res) => {
  const { type = "file", id, permission = "view" } = req.body;
  if (
    !["file", "folder", "organization"].includes(type) ||
    !["view", "edit", "manage"].includes(permission)
  )
    bad("Invalid check");
  const d: any = await check(user(req), type, id, permission);
  res.json({
    allowed: allowed(d),
    result:
      d.permissionship === 3
        ? "CONDITIONAL"
        : allowed(d)
          ? "ALLOWED"
          : "DENIED",
    decision: d,
  });
});
app.get("/lab/access/:userId", async (req, res) => {
  validateUser(req.params.userId);
  const resources = (
    await sql("SELECT id FROM resources WHERE type='file' ORDER BY id")
  ).rows;
  const access: Record<string, Record<string, string>> = {};
  for (const r of resources) {
    access[r.id] = {};
    for (const permission of ["view", "edit", "manage"]) {
      const d: any = await check(req.params.userId, "file", r.id, permission);
      access[r.id][permission] = allowed(d)
        ? "ALLOWED"
        : d.permissionship === 3
          ? "CONDITIONAL"
          : "DENIED";
    }
  }
  res.json(access);
});
app.get("/lab/state", async (_req, res) => res.json(await state()));
app.get("/lab/subjects/:id", async (req, res) => {
  await resource("file", req.params.id);
  res.json(
    await rpc("lookupSubjects", {
      resource: { objectType: "file", objectId: req.params.id },
      permission: "view",
      subjectObjectType: "user",
      context: context(),
      consistency: { fullyConsistent: true },
    }),
  );
});
app.post("/lab/context", (req, res) => {
  if (req.body.now !== undefined) {
    if (
      typeof req.body.now !== "string" ||
      !Number.isFinite(Date.parse(req.body.now))
    )
      bad("Invalid timestamp");
    lab.now = new Date(req.body.now).toISOString();
  }
  if ("trusted" in req.body) {
    if (![true, false, null].includes(req.body.trusted))
      bad("Invalid device state");
    lab.trusted = req.body.trusted === null ? undefined : req.body.trusted;
  }
  res.json({ now: lab.now, trusted: lab.trusted ?? null });
});
app.all("/api/grants", async (req, res) => {
  if (!["POST", "DELETE"].includes(req.method)) return res.sendStatus(405);
  const {
    type,
    id,
    relation,
    subjectType = "user",
    subjectId,
    expiresAt,
  } = req.body;
  if (
    !["file", "folder"].includes(type) ||
    !["viewer", "editor", "guest_viewer"].includes(relation)
  )
    bad("Invalid grant");
  const target = await resource(type, id);
  if (subjectType === "user") validateUser(subjectId);
  else if (subjectType === "group") {
    const g = await resource("group", subjectId);
    if (g.org !== target.org) bad("Group belongs to another organization");
  } else bad("Invalid subject type");
  if (
    relation === "guest_viewer" &&
    (type !== "file" || subjectType !== "user" || lab.version < 3)
  )
    bad("Guest grants require V3+ file/user");
  const t = tuple(
    type,
    id,
    relation,
    subjectType,
    subjectId,
    subjectType === "group" ? "member" : "",
  );
  if (relation === "guest_viewer" && lab.version >= 4) {
    if (!expiresAt || !Number.isFinite(Date.parse(expiresAt)))
      bad("Guest expiry required");
    t.optionalCaveat = {
      caveatName: "guest_access",
      context: { expires_at: new Date(expiresAt).toISOString() },
    };
  }
  res.json(await mutate(user(req), t, req.method === "DELETE"));
});
app.post("/api/groups/:id/members", async (req, res) => {
  validateUser(req.body.user);
  res.json(
    await mutate(
      user(req),
      tuple("group", req.params.id, "member", "user", req.body.user),
    ),
  );
});
app.delete("/api/groups/:id/members/:userId", async (req, res) => {
  validateUser(req.params.userId);
  res.json(
    await mutate(
      user(req),
      tuple("group", req.params.id, "member", "user", req.params.userId),
      true,
    ),
  );
});
app.all("/api/organizations/:id/suspensions/:userId", async (req, res) => {
  if (!["POST", "DELETE"].includes(req.method)) return res.sendStatus(405);
  if (lab.version < 4) bad("Suspension is introduced in V4");
  validateUser(req.params.userId);
  res.json(
    await mutate(
      user(req),
      tuple(
        "organization",
        req.params.id,
        "suspended",
        "user",
        req.params.userId,
      ),
      req.method === "DELETE",
    ),
  );
});
app.post("/lab/scenarios/:index", async (req, res) => {
  const index = Number(req.params.index),
    s = scenarios[lab.version]?.[index];
  if (!s) bad("Unknown scenario");
  clear();
  await reset(lab.version);
  if (s.setup === "revoke" || s.setup === "regrant" || s.setup === "stale") {
    if (s.setup === "stale") {
      const d: any = await check("carol", "file", "roadmap");
      lab.forcedSnapshot = d.checkedAt;
    }
    const snapshot = lab.forcedSnapshot;
    lab.forcedSnapshot = undefined;
    await mutate(
      "alice",
      tuple("group", "acme-engineering", "member", "user", "carol"),
      true,
    );
    if (s.setup === "regrant")
      await mutate(
        "alice",
        tuple("group", "acme-engineering", "member", "user", "carol"),
      );
    lab.forcedSnapshot = snapshot;
  }
  if (s.setup === "expired") lab.now = "2026-11-01T10:00:01Z";
  if (s.setup === "missing") lab.trusted = undefined;
  if (s.setup === "suspend" || s.setup === "unsuspend") {
    await mutate(
      "alice",
      tuple("organization", "acme", "suspended", "user", "bob"),
    );
    if (s.setup === "unsuspend")
      await mutate(
        "alice",
        tuple("organization", "acme", "suspended", "user", "bob"),
        true,
      );
  }
  const session = sid(req) || crypto.randomUUID();
  sessions.set(session, s.user);
  res.cookie("lab_session", session, { httpOnly: true, sameSite: "strict" });
  const target = s.admin
    ? {
        url: "/api/organizations/acme/suspensions/bob",
        method: "POST",
        body: {},
      }
    : s.list
      ? { url: "/api/files", method: "GET" }
      : {
          url: `/api/files/${s.file}`,
          method: s.permission === "edit" ? "PATCH" : "GET",
          ...(s.permission === "edit"
            ? { body: { content: `Edited in V${lab.version} by ${s.user}` } }
            : {}),
        };
  res.json({
    scenario: s,
    target,
    version: lab.version,
    generation: lab.generation,
    user: s.user,
  });
});
app.use(express.static("dist"));
app.use((err: any, _req: any, res: any, _next: any) => {
  console.error(err.message);
  res.status(err.status || (err instanceof SyntaxError ? 400 : 503)).json({
    error: err.message,
    result: err.result || "ERROR",
    decision: err.decision,
  });
});
await init();
app.listen(Number(process.env.PORT || 3100), "127.0.0.1", () =>
  console.log(
    `MiniDrive http://localhost:${process.env.PORT || 3100} · V${lab.version}`,
  ),
);
