import assert from "node:assert/strict";
const base = process.env.LAB_URL || "http://localhost:3100";
let cookie = "";
let count = 0;
async function req(url: string, method = "GET", body?: any) {
  const r = await fetch(base + url, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (r.headers.get("set-cookie"))
    cookie = r.headers.get("set-cookie")!.split(";")[0];
  const data = await r.json();
  return { status: r.status, data, id: r.headers.get("x-request-id") };
}
async function session(user: string) {
  assert.equal((await req("/api/session", "POST", { user })).status, 200);
}
async function reset(v: number) {
  assert.equal((await req("/lab/version", "POST", { version: v })).status, 200);
}
const leaks = new Set(["1.3", "2.3", "3.3", "4.3"]);
for (let v = 1; v <= 5; v++) {
  await reset(v);
  for (let i = 0; i < 4; i++) {
    const setup = await req(`/lab/scenarios/${i}`, "POST", {});
    assert.equal(setup.status, 200, JSON.stringify(setup.data));
    const { target, scenario } = setup.data;
    const r = await req(target.url, target.method, target.body);
    assert.ok(r.status < 500, JSON.stringify(r.data));
    const expected = leaks.has(`${v}.${i}`) ? true : scenario.expected;
    assert.equal(r.status < 400, expected, `V${v} case ${i + 1}`);
    if (scenario.list)
      assert.deepEqual(r.data.files.map((f: any) => f.id).sort(), [
        "architecture",
        "roadmap",
      ]);
    count++;
    console.log(
      `V${v}.${i + 1} ${leaks.has(`${v}.${i}`) ? "EXPECTED POLICY LEAK" : "PASS"}`,
    );
  }
}
await reset(5);
const files = [
  "handbook",
  "roadmap",
  "architecture",
  "budget",
  "vendor-brief",
  "strategy",
];
const matrix: Record<string, string[]> = {
  alice: ["M", "M", "M", "M", "M", "-"],
  bob: ["-", "E", "E", "-", "-", "-"],
  carol: ["-", "V", "V", "-", "-", "-"],
  dave: ["-", "-", "-", "E", "E", "-"],
  eve: ["-", "-", "-", "-", "-", "M"],
  frank: ["-", "-", "-", "-", "V", "-"],
};
for (const [user, rights] of Object.entries(matrix)) {
  await session(user);
  for (let i = 0; i < files.length; i++)
    for (const p of ["view", "edit", "manage"]) {
      const r = await req("/api/check", "POST", {
        id: files[i],
        permission: p,
      });
      assert.equal(r.status, 200);
      const expected =
        p === "view"
          ? rights[i] !== "-"
          : p === "edit"
            ? ["E", "M"].includes(rights[i])
            : rights[i] === "M";
      assert.equal(r.data.allowed, expected, `${user} ${p} ${files[i]}`);
      count++;
    }
}
for (const time of [
  "2026-11-01T09:59:59Z",
  "2026-11-01T10:00:00Z",
  "2026-11-01T10:00:01Z",
]) {
  await req("/lab/context", "POST", { now: time, trusted: true });
  await session("frank");
  const r = await req("/api/files/vendor-brief");
  assert.equal(r.status, time.includes("09:59:59") ? 200 : 403);
  count++;
}
await req("/lab/context", "POST", {
  now: "2026-11-01T09:59:59Z",
  trusted: false,
});
assert.equal((await req("/api/files/vendor-brief")).status, 403);
await req("/lab/context", "POST", { trusted: null });
assert.equal((await req("/api/files/vendor-brief")).data.result, "CONDITIONAL");
count += 2;
await req("/lab/context", "POST", {
  now: "2026-11-01T10:00:01Z",
  trusted: true,
});
assert.equal(
  (
    await req("/api/check", "POST", {
      id: "vendor-brief",
      now: "2026-11-01T09:00:00Z",
      trusted_device: true,
    })
  ).data.allowed,
  false,
);
count++;
for (const subject of ["bob", "alice", "frank"]) {
  await reset(5);
  await session("alice");
  assert.equal(
    (await req(`/api/organizations/acme/suspensions/${subject}`, "POST", {}))
      .status,
    200,
  );
  await session(subject);
  for (const p of ["view", "edit", "manage"]) {
    assert.equal(
      (
        await req("/api/check", "POST", {
          id: subject === "frank" ? "vendor-brief" : "roadmap",
          permission: p,
        })
      ).data.allowed,
      false,
    );
    count++;
  }
}
await reset(5);
await session("eve");
assert.equal(
  (await req("/api/groups/acme-engineering/members", "POST", { user: "frank" }))
    .status,
  403,
);
await session("carol");
const old = (await req("/api/files/roadmap")).data.content;
assert.equal(
  (await req("/api/files/roadmap", "PATCH", { content: "unauthorized" }))
    .status,
  403,
);
assert.equal((await req("/api/files/roadmap")).data.content, old);
count += 3;
await session("alice");
await req("/api/groups/acme-engineering/members/bob", "DELETE", {});
await session("bob");
assert.equal(
  (await req("/api/check", "POST", { id: "roadmap", permission: "edit" })).data
    .allowed,
  true,
);
count++;
await session("alice");
await req("/api/groups/acme-engineering/members/carol", "DELETE", {});
await session("carol");
assert.equal((await req("/api/files/roadmap")).status, 403);
assert.deepEqual((await req("/api/files")).data.files, []);
count += 2;
cookie = "";
assert.equal((await req("/api/files/roadmap")).status, 401);
count++;
await reset(1);
console.log(
  `PASS: ${count} scenario, matrix, boundary, and mutation checks. Restored V1.`,
);
// Additional structural, list-query, token-fallback, and transport assertions.
await reset(5);
const snapshot = (await req("/lab/state")).data;
assert.equal(
  snapshot.resources.filter((r: any) => r.type === "folder").length,
  5,
);
assert.equal(
  snapshot.resources.filter((r: any) => r.type === "file").length,
  6,
);
assert.equal(snapshot.users.length, 6);
assert.equal(snapshot.organizations.length, 2);
assert.equal(snapshot.groups.length, 3);
count += 5;
for (const [u, expected] of Object.entries(matrix)) {
  await session(u);
  assert.deepEqual(
    (await req("/api/files")).data.files.map((f: any) => f.id).sort(),
    files.filter((_, i) => expected[i] !== "-").sort(),
  );
  count++;
}
await session("bob");
assert.equal(
  (await req("/api/check", "POST", { type: "folder", id: "acme-root" })).data
    .allowed,
  false,
);
assert.equal(
  (await req("/api/check", "POST", { type: "folder", id: "finance" })).data
    .allowed,
  false,
);
count += 2;
const subjects = (await req("/lab/subjects/budget")).data
  .map((x: any) => x.subject.subjectObjectId)
  .sort();
assert.deepEqual(subjects, ["alice", "dave"]);
count++;
await session("alice");
assert.equal(
  (
    await req("/api/grants", "POST", {
      type: "folder",
      id: "engineering",
      relation: "viewer",
      subjectType: "group",
      subjectId: "beta-reviewers",
    })
  ).status,
  400,
);
assert.equal((await req("/api/check", "POST", { id: "unknown" })).status, 404);
assert.equal(
  (await req("/api/check", "POST", { id: "budget", permission: "invalid" }))
    .status,
  400,
);
count += 3;
for (const u of ["carol", "dave"]) {
  await reset(5);
  await session("alice");
  await req(`/api/organizations/acme/suspensions/${u}`, "POST", {});
  await session(u);
  for (const p of ["view", "edit", "manage"]) {
    assert.equal(
      (
        await req("/api/check", "POST", {
          id: u === "dave" ? "budget" : "roadmap",
          permission: p,
        })
      ).data.allowed,
      false,
    );
    count++;
  }
}
await reset(5);
await session("alice");
await req("/api/grants", "DELETE", {
  type: "file",
  id: "vendor-brief",
  relation: "guest_viewer",
  subjectId: "frank",
  expiresAt: "2026-11-01T10:00:00Z",
});
await session("frank");
assert.equal((await req("/api/files/vendor-brief")).status, 403);
count++;
const { default: fs } = await import("node:fs");
fs.writeFileSync(
  ".runtime/unsafe-token",
  "simulated incomplete token persistence",
);
await session("carol");
await req("/api/files/roadmap");
let history = (await req("/lab/traces")).data;
assert.ok(
  history.some(
    (t: any) =>
      t.label === "checkPermission request" &&
      t.request.payload.consistency.requirement.oneofKind === "fullyConsistent",
  ),
);
fs.rmSync(".runtime/unsafe-token");
count++;
await req("/api/files/roadmap", "PATCH", { content: "blocked" });
history = (await req("/lab/traces")).data;
const deniedId = history
  .filter((t: any) => t.final && t.response.status === 403)
  .at(-1).requestId;
assert.ok(
  !history.some(
    (t: any) =>
      t.requestId === deniedId &&
      t.protocol === "SQL" &&
      t.request.sql.includes("content"),
  ),
);
assert.equal(
  history.find(
    (t: any) => t.requestId === deniedId && t.protocol === "HTTP" && !t.final,
  ).request.headers.cookie,
  "[masked]",
);
count += 2;
await reset(1);
console.log(`Extended regression PASS: ${count} checks. Restored V1.`);
