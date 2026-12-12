import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";
import { markers } from "./markers.ts";
// Client interaction regression, separate from the real PostgreSQL/process audit.
const source = readFileSync("public/app.js", "utf8"),
  html = readFileSync("public/dashboard.html", "utf8");
const el = () => ({
  innerHTML: "",
  textContent: "",
  value: "live",
  style: {},
  dataset: {},
  classList: { add() {}, remove() {} },
  addEventListener() {},
});
const elements = new Map(
  [...html.matchAll(/id="([^"]+)"/g)].map((m) => [m[1], el()]),
);
for (const id of ["scenario-desc", "run-scenario"]) elements.set(id, el());
const events = {},
  calls = [];
let live = {
  at: new Date().toISOString(),
  sender: {
    jobs: [
      {
        job_id: "J42",
        video_id: "V7",
        version: 1,
        status: "READY",
        summary: "Demo",
      },
    ],
    outbox: [],
    delivery_attempts: [],
    replays: [],
  },
  receiver: { inbox: [], video_summaries: [] },
  processes: Object.fromEntries(
    ["sender", "relay", "receiver", "worker"].map((r, i) => [
      r,
      { status: "RUNNING", pid: 100 + i, armedMarker: "", fault: "" },
    ]),
  ),
  manual: { history: [], snapshots: [] },
  markerOptions: markers,
  active: null,
};
let rejectComplete = false;
const context = vm.createContext({
  Date,
  JSON,
  Set,
  console,
  setTimeout() {},
  document: {
    body: { dataset: { page: "dashboard" } },
    getElementById: (id) => elements.get(id) || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      events[type] = fn;
    },
  },
  EventSource: class {},
  fetch: async (url, options) => {
    calls.push({ url, body: options?.body && JSON.parse(options.body) });
    if (url === "/api/state") return { ok: true, json: async () => live };
    if (url === "/api/process/sender/config") {
      live = structuredClone(live);
      live.processes.sender.armedMarker = "after_sender_commit_before_response";
      live.processes.relay.status = "STOPPED";
      return { ok: true, status: 200, json: async () => ({ status: "DONE" }) };
    }
    return {
      ok: !rejectComplete,
      status: rejectComplete ? 409 : 202,
      json: async () =>
        rejectComplete
          ? { error: "Job đã DONE; hãy Đặt lại dữ liệu" }
          : { id: "request", status: "PENDING" },
    };
  },
});
vm.runInContext(
  source + "\nglobalThis.renderTest=render;globalThis.postTest=post",
  context,
);
context.renderTest(live);
events.change({
  target: {
    dataset: { markerChoice: "sender" },
    value: "after_sender_commit_before_response",
  },
});
const clickComplete = () =>
  events.click({
    target: {
      closest: () => ({ dataset: { manualJob: "J42" }, disabled: false }),
    },
  });
clickComplete();
assert.equal(calls.length, 0, "Unapplied marker must not send complete");
assert.ok(elements.get("manual-warning").innerHTML.includes("Chuẩn bị"));
await context.postTest("process/sender/config", {
  marker: "after_sender_commit_before_response",
});
assert.ok(elements.get("manual-processes").innerHTML.includes("STOPPED"));
assert.equal(elements.get("manual-warning").innerHTML, "");
clickComplete();
for (let i = 0; i < 4; i++) await new Promise(setImmediate);
assert.equal(
  calls.filter((c) => c.url === "/api/manual/complete").length,
  1,
  "Applied marker should allow complete",
);
rejectComplete = true;
await context.postTest("manual/complete", { job_id: "J42" });
assert.ok(elements.get("manual-warning").innerHTML.includes("Đặt lại dữ liệu"));
console.log(
  "Marker client regression PASS: unapplied selection blocked; confirmed configuration refreshed; stale-data error visible.",
);
writeFileSync(
  "evidence/marker-ui-results.json",
  JSON.stringify(
    {
      status: "PASSED",
      checks: [
        "selection is not mistaken for armed marker",
        "refresh actual service state after prepare",
        "persistent stale-fixture warning",
      ],
      browser_layout_verified: false,
    },
    null,
    2,
  ),
);
