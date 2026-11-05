import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
const base = process.env.LAB_URL || "http://localhost:3100";
let cookie = "";
async function request(host: string, path: string, method = "GET", body?: any) {
  const r = await fetch(host + path, {
    method,
    headers: { "Content-Type": "application/json", cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (r.headers.get("set-cookie"))
    cookie = r.headers.get("set-cookie")!.split(";")[0];
  return { status: r.status, body: await r.json() };
}
async function launch(endpoint: string) {
  const child = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
    env: { ...process.env, PORT: "3102", SPICEDB_ENDPOINT: endpoint },
    stdio: "ignore",
  });
  for (let n = 0; n < 60; n++) {
    if (child.exitCode !== null) throw Error("Test backend exited");
    try {
      await fetch("http://localhost:3102/lab/status");
      return child;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  child.kill();
  throw Error("Test backend startup timeout");
}
async function stop(child: ReturnType<typeof spawn>) {
  child.kill("SIGTERM");
  await new Promise<void>((r) => {
    if (child.exitCode !== null) r();
    else child.once("exit", () => r());
  });
}
await request(base, "/lab/version", "POST", { version: 5 });
await request(base, "/api/session", "POST", { user: "alice" });
await request(base, "/api/groups/acme-engineering/members/carol", "DELETE", {});
for (let i = 0; i < 2; i++) {
  const child = await launch(process.env.SPICEDB_ENDPOINT || "localhost:50051");
  try {
    cookie = "";
    await request("http://localhost:3102", "/api/session", "POST", {
      user: "carol",
    });
    const r = await request("http://localhost:3102", "/api/files/roadmap");
    assert.equal(r.status, 403);
    assert.ok(!("content" in r.body));
  } finally {
    await stop(child);
  }
}
const broken = await launch("localhost:59999");
try {
  cookie = "";
  await request("http://localhost:3102", "/api/session", "POST", {
    user: "alice",
  });
  for (const method of ["GET", "PATCH"]) {
    const r = await request(
      "http://localhost:3102",
      "/api/files/roadmap",
      method,
      method === "PATCH" ? { content: "must not persist" } : undefined,
    );
    assert.equal(r.status, 503);
    assert.ok(!("content" in r.body));
  }
} finally {
  await stop(broken);
}
fs.writeFileSync(
  ".runtime/unsafe-token",
  "simulate token persistence interrupted before restart",
);
const fallback = await launch(
  process.env.SPICEDB_ENDPOINT || "localhost:50051",
);
try {
  cookie = "";
  await request("http://localhost:3102", "/api/session", "POST", {
    user: "carol",
  });
  assert.equal(
    (await request("http://localhost:3102", "/api/files/roadmap")).status,
    403,
  );
  const t = (await request("http://localhost:3102", "/lab/traces")).body;
  assert.ok(
    t.some(
      (s: any) =>
        s.label === "checkPermission request" &&
        s.request.payload.consistency.requirement.oneofKind ===
          "fullyConsistent",
    ),
  );
} finally {
  await stop(fallback);
  fs.rmSync(".runtime/unsafe-token", { force: true });
}
await request(base, "/lab/version", "POST", { version: 1 });
console.log(
  "PASS: restart persistence, unavailable SpiceDB reads/writes, and persistent token fallback (10 assertions). Restored V1.",
);
