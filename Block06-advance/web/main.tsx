import StateOverview from "./StateOverview";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
const names = [
  "Basic & inheritance",
  "Groups & queries",
  "Consistency & tokens",
  "Conditional access",
  "Suspension",
];
async function call(url: string, method = "GET", body?: any) {
  const r = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await r.json();
  return { status: r.status, data, id: r.headers.get("x-request-id") };
}
function App() {
  const [status, setStatus] = useState<any>();
  const [state, setState] = useState<any>();
  const [before, setBefore] = useState<any>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [user, setUser] = useState("alice");
  const [visible, setVisible] = useState<any[]>([]);
  const [file, setFile] = useState("roadmap");
  const [content, setContent] = useState("");
  const [steps, setSteps] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>();
  const [requestId, setRequestId] = useState<string | null>(null);
  const [setup, setSetup] = useState(false);
  const [limit, setLimit] = useState(10000);
  const [playing, setPlaying] = useState(false);
  const [outcome, setOutcome] = useState<any>();
  const [tab, setTab] = useState("overview");
  const [filter, setFilter] = useState("");
  const [raw, setRaw] = useState(false);
  const [grant, setGrant] = useState({
    type: "folder",
    id: "engineering",
    relation: "viewer",
    subjectType: "user",
    subjectId: "carol",
    expiresAt: "2026-11-01T10:00:00Z",
  });
  const [group, setGroup] = useState("acme-engineering");
  const [member, setMember] = useState("carol");
  const [permission, setPermission] = useState("view");
  useEffect(() => {
    const es = new EventSource("/lab/events");
    es.onmessage = (e) => {
      const s = JSON.parse(e.data);
      setSteps((old) => {
        if (old.some((x) => x.id === s.id)) return old;
        const all = [...old, s];
        const ids = [...new Set(all.map((x) => x.requestId))].slice(-100);
        return all.filter((x) => ids.includes(x.requestId));
      });
    };
    return () => es.close();
  }, []);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setLimit((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [playing]);
  async function refresh() {
    const a = await call("/lab/status");
    setStatus(a.data);
    const b = await call("/lab/state");
    if (b.status === 200) setState(b.data);
    else throw Error(b.data.error);
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    run(async () => {
      await call("/api/session", "POST", { user: "alice" });
      await refresh();
      const r = await call("/api/files");
      setVisible(r.data.files || []);
    });
  }, []);
  async function act(url: string, method = "GET", body?: any) {
    const r = await call(url, method, body);
    setRequestId(r.id);
    setSelected(undefined);
    setLimit(10000);
    setSetup(false);
    setOutcome({
      actual: r.status < 400 && r.data.allowed !== false,
      pass: undefined,
      status: r.status,
      data: r.data,
    });
    if (r.status >= 500) throw Error(r.data.error);
    return r;
  }
  async function reloadFiles() {
    const r = await call("/api/files");
    setVisible(r.data.files || []);
  }
  async function version(v?: number) {
    setSteps([]);
    setSelected(undefined);
    setOutcome(undefined);
    setContent("");
    setBefore(undefined);
    const r = await call(
      v ? "/lab/version" : "/lab/reset",
      "POST",
      v ? { version: v } : {},
    );
    if (r.status !== 200) throw Error(r.data.error);
    await refresh();
    await reloadFiles();
  }
  async function scenario(i: number) {
    setSteps([]);
    setBefore(state);
    const r = await call(`/lab/scenarios/${i}`, "POST", {});
    if (r.status !== 200) throw Error(r.data.error);
    setUser(r.data.user);
    const t = r.data.target;
    const actual = await act(t.url, t.method, t.body);
    const s = r.data.scenario;
    const listOk =
      !s.list ||
      JSON.stringify((actual.data.files || []).map((f: any) => f.id).sort()) ===
        JSON.stringify(["architecture", "roadmap"]);
    setOutcome({
      actual: actual.status < 400,
      expected: s.expected,
      pass: actual.status < 400 === s.expected && listOk,
      status: actual.status,
      data: actual.data,
      name: s.name,
    });
    if (actual.data.content) setContent(actual.data.content);
    if (s.file) setFile(s.file);
    await refresh();
    await reloadFiles();
  }
  const filtered = steps.filter((s) =>
    setup ? s.phase === "setup" : s.requestId === requestId,
  );
  const shown = filtered.slice(0, limit);
  const participants = ["Browser", "API", "SpiceDB", "PostgreSQL"];
  const x = (name: string) => 65 + participants.indexOf(name) * 180;
  const data =
    state?.relationships?.filter((r: any) =>
      JSON.stringify(r).toLowerCase().includes(filter.toLowerCase()),
    ) || [];
  const nodeIds = [
    ...new Set(
      data.flatMap((r: any) => [
        `${r.resource.objectType}:${r.resource.objectId}`,
        `${r.subject.object.objectType}:${r.subject.object.objectId}`,
      ]),
    ),
  ] as string[];
  const lanes = ["organization", "folder", "file", "group", "user"];
  const nodePos = (id: string) => {
    const type = id.split(":")[0];
    const peers = nodeIds.filter((n) => n.startsWith(type + ":"));
    return {
      x: 100 + lanes.indexOf(type) * 240,
      y: 55 + peers.indexOf(id) * 105,
    };
  };
  const changes =
    before && state
      ? {
          relationships: {
            removed: before.relationships.filter(
              (r: any) =>
                !state.relationships.some(
                  (n: any) => JSON.stringify(n) === JSON.stringify(r),
                ),
            ),
            added: state.relationships.filter(
              (r: any) =>
                !before.relationships.some(
                  (n: any) => JSON.stringify(n) === JSON.stringify(r),
                ),
            ),
          },
          resources: state.resources
            .filter(
              (r: any) =>
                JSON.stringify(r) !==
                JSON.stringify(
                  before.resources.find((n: any) => n.id === r.id),
                ),
            )
            .map((r: any) => ({
              before: before.resources.find((n: any) => n.id === r.id),
              after: r,
            })),
        }
      : null;
  return (
    <>
      <header>
        <div className="brand">
          <span className="logo">M</span>
          <div>
            MiniDrive <small>AUTHORIZATION LAB</small>
          </div>
        </div>
        <span className="local">● LOCALHOST / REAL SPICEDB</span>
        <a href="http://localhost:3101" target="_blank" rel="noreferrer">
          Open Playground ↗
        </a>
        <button disabled={busy} onClick={() => run(() => version())}>
          ↻ Reset demo data
        </button>
      </header>
      <main>
        <div className="intro">
          <div>
            <p className="eyebrow">LEARN BY FOLLOWING THE REQUEST</p>
            <h1>Who gets access. And why.</h1>
            <p>
              Five versions. Real decisions. Follow every request from the
              application to its authorization result.
            </p>
          </div>
          <div className="counts">
            6 users <span>/</span> 2 organizations <span>/</span> 6 files
          </div>
        </div>
        <nav>
          {names.map((n, i) => (
            <button
              key={n}
              aria-pressed={status?.version === i + 1}
              disabled={busy}
              className={status?.version === i + 1 ? "active" : ""}
              onClick={() => run(() => version(i + 1))}
            >
              <b>0{i + 1}</b>
              {n}
            </button>
          ))}
        </nav>
        <div className="subline">
          <span>
            V{status?.version || 1} ·{" "}
            {status?.titles?.[(status?.version || 1) - 1]}
          </span>
          <span>Switching or resetting discards unsaved edits.</span>
        </div>
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
        <section className="scenarios">
          {status?.scenarios?.[status.version]?.map((s: any, i: number) => (
            <button
              disabled={busy}
              key={s.name}
              onClick={() => run(() => scenario(i))}
            >
              <small>
                CASE {status.version}.{i + 1}{" "}
                <span>{s.expected ? "EXPECT TRUE" : "EXPECT FALSE"}</span>
              </small>
              <strong>{s.name}</strong>
              <em>Run scenario →</em>
            </button>
          ))}
        </section>
        <div className="workspace">
          <section className="panel app">
            <div className="panelhead">
              <h2>01 / Application</h2>
              <span className="tag">SIMULATION</span>
            </div>
            <div className="identity">
              <label>
                Act as
                <select
                  aria-label="Act as user"
                  value={user}
                  disabled={busy}
                  onChange={(e) =>
                    run(async () => {
                      setUser(e.target.value);
                      setContent("");
                      await call("/api/session", "POST", {
                        user: e.target.value,
                      });
                      await reloadFiles();
                    })
                  }
                >
                  {(status?.users || []).map((u: string) => (
                    <option key={u}>{u}</option>
                  ))}
                </select>
              </label>
              <div className="avatar">{user[0].toUpperCase()}</div>
            </div>
            <div className="filebrowser">
              <div>
                <p className="eyebrow">ACCESSIBLE FILES</p>
                {visible.length === 0 && <p>No accessible files.</p>}
                {visible.map((f: any, i: number) => (
                  <React.Fragment key={f.id}>
                    {(i === 0 || visible[i - 1].parent !== f.parent) && (
                      <p className="folder-label">
                        ▾ {f.org} / {f.parent}
                      </p>
                    )}
                    <button
                      className={file === f.id ? "chosen" : ""}
                      key={f.id}
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          setFile(f.id);
                          const r = await act("/api/files/" + f.id);
                          setContent(r.data.content || "");
                        })
                      }
                    >
                      ▤ {f.name}
                    </button>
                  </React.Fragment>
                ))}
              </div>
              <div className="editor">
                <label>
                  Resource ID
                  <input
                    aria-label="Resource ID"
                    value={file}
                    onChange={(e) => setFile(e.target.value)}
                  />
                </label>
                <textarea
                  aria-label="File content"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Open a file to see its protected content."
                />
                <div className="actions">
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const r = await act("/api/files/" + file);
                        setContent(r.data.content || "");
                      })
                    }
                  >
                    Read
                  </button>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        setBefore(state);
                        await act("/api/files/" + file, "PATCH", { content });
                        await refresh();
                      })
                    }
                  >
                    Save edit
                  </button>
                </div>
              </div>
            </div>
            <div className="controls">
              <label>
                Inspect permission
                <select
                  value={permission}
                  onChange={(e) => setPermission(e.target.value)}
                >
                  {["view", "edit", "manage"].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await act("/api/check", "POST", { id: file, permission });
                  })
                }
              >
                Check
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await act("/lab/subjects/" + file);
                  })
                }
              >
                Who has access?
              </button>
            </div>
            {status?.version >= 3 && (
              <details>
                <summary>Guest context · backend-owned lab controls</summary>
                <label>
                  Simulated UTC time
                  <input
                    value={status.now || ""}
                    onChange={(e) =>
                      setStatus({ ...status, now: e.target.value })
                    }
                  />
                </label>
                <div className="actions">
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await call("/lab/context", "POST", { now: status.now });
                        await refresh();
                      })
                    }
                  >
                    Apply time
                  </button>
                  {[
                    ["Trusted", true],
                    ["Untrusted", false],
                    ["Missing", null],
                  ].map(([label, value]) => (
                    <button
                      key={String(label)}
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await call("/lab/context", "POST", {
                            trusted: value,
                          });
                          await refresh();
                        })
                      }
                    >
                      {String(label)}
                    </button>
                  ))}
                </div>
                <small>
                  Current device:{" "}
                  {state?.trusted === undefined
                    ? "missing"
                    : String(state?.trusted)}
                </small>
              </details>
            )}
            <details>
              <summary>Owner administration</summary>
              <div className="fields">
                {Object.keys(grant).map((k) => (
                  <label key={k}>
                    {k}
                    <input
                      value={(grant as any)[k]}
                      onChange={(e) =>
                        setGrant({ ...grant, [k]: e.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
              <div className="actions">
                {["POST", "DELETE"].map((m) => (
                  <button
                    disabled={busy}
                    key={m}
                    onClick={() =>
                      run(async () => {
                        setBefore(state);
                        await act("/api/grants", m, grant);
                        await refresh();
                        await reloadFiles();
                      })
                    }
                  >
                    {m === "POST" ? "Grant" : "Revoke"}
                  </button>
                ))}
              </div>
              <label>
                Group
                <input
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                />
              </label>
              <label>
                User
                <input
                  value={member}
                  onChange={(e) => setMember(e.target.value)}
                />
              </label>
              <div className="actions">
                {["POST", "DELETE"].map((m) => (
                  <button
                    disabled={busy}
                    key={m}
                    onClick={() =>
                      run(async () => {
                        setBefore(state);
                        await act(
                          `/api/groups/${group}/members${m === "DELETE" ? "/" + member : ""}`,
                          m,
                          { user: member },
                        );
                        await refresh();
                      })
                    }
                  >
                    {m === "POST" ? "Add member" : "Remove member"}
                  </button>
                ))}
              </div>
              {status?.version >= 4 && (
                <div className="actions">
                  {["POST", "DELETE"].map((m) => (
                    <button
                      disabled={busy}
                      key={m}
                      onClick={() =>
                        run(async () => {
                          setBefore(state);
                          await act(
                            `/api/organizations/acme/suspensions/${member}`,
                            m,
                            {},
                          );
                          await refresh();
                        })
                      }
                    >
                      {m === "POST" ? "Suspend in Acme" : "Unsuspend"}
                    </button>
                  ))}
                </div>
              )}
            </details>
          </section>
          <section className="panel sequence">
            <div className="panelhead">
              <h2>02 / Request journey</h2>
              <span className="tag">LIVE TRACE</span>
            </div>
            <div className="tracebar">
              <button
                onClick={() => {
                  setLimit(0);
                  setPlaying(true);
                }}
              >
                Replay
              </button>
              <button onClick={() => setPlaying(!playing)}>
                {playing ? "Pause" : "Play"}
              </button>
              <button
                onClick={() => {
                  setPlaying(false);
                  setLimit((n) => (n >= filtered.length ? 1 : n + 1));
                }}
              >
                Next step
              </button>
              <label>
                <input
                  type="checkbox"
                  checked={setup}
                  onChange={(e) => setSetup(e.target.checked)}
                />{" "}
                Setup traces
              </label>
            </div>
            <div className="diagram">
              <svg
                role="img"
                aria-label="Request sequence diagram"
                viewBox={`0 0 680 ${Math.max(280, shown.length * 61 + 85)}`}
              >
                <defs>
                  <marker
                    id="arrow"
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
                  </marker>
                </defs>
                {participants.map((p) => (
                  <g key={p}>
                    <rect
                      x={x(p) - 55}
                      y="8"
                      width="110"
                      height="32"
                      rx="7"
                      fill="#edf2f4"
                    />
                    <text x={x(p)} y="29" textAnchor="middle">
                      {p}
                    </text>
                    <line
                      x1={x(p)}
                      x2={x(p)}
                      y1="46"
                      y2={shown.length * 61 + 70}
                      stroke="#dce4e7"
                      strokeDasharray="4 5"
                    />
                  </g>
                ))}
                {shown.map((s, i) => {
                  const y = 80 + i * 61;
                  const color = s.final
                    ? s.result === "ALLOWED"
                      ? "#138568"
                      : s.result === "CONDITIONAL"
                        ? "#b77b10"
                        : "#d13d48"
                    : s.response?.permissionship === 3
                      ? "#b77b10"
                      : "#466b86";
                  return (
                    <g
                      key={s.id}
                      tabIndex={0}
                      role="button"
                      aria-label={`Step ${i + 1}: ${s.label}`}
                      onClick={() => setSelected(s)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") setSelected(s);
                      }}
                      className="step"
                    >
                      <rect
                        x="5"
                        y={y - 25}
                        width="670"
                        height="57"
                        rx="7"
                        fill={selected?.id === s.id ? "#e6f4f1" : "transparent"}
                      />
                      <text
                        x={(x(s.from) + x(s.to)) / 2}
                        y={y - 8}
                        textAnchor="middle"
                        fill={color}
                      >
                        {i + 1}.{" "}
                        {s.final
                          ? s.result === "ALLOWED"
                            ? "True / ALLOWED"
                            : s.result === "ERROR"
                              ? "ERROR"
                              : s.result === "CONDITIONAL"
                                ? "CONDITIONAL"
                                : "False / DENIED"
                          : s.label}
                      </text>
                      <line
                        x1={x(s.from)}
                        x2={x(s.to)}
                        y1={y}
                        y2={y}
                        stroke={color}
                        strokeWidth={s.final ? 3 : 1.5}
                        markerEnd="url(#arrow)"
                      />
                      <text
                        x={(x(s.from) + x(s.to)) / 2}
                        y={y + 17}
                        textAnchor="middle"
                        className="micro"
                      >
                        {s.protocol}
                        {s.duration !== undefined
                          ? ` · ${s.duration.toFixed(1)} ms`
                          : ""}
                      </text>
                    </g>
                  );
                })}
                {shown.length === 0 && (
                  <text x="340" y="150" textAnchor="middle" fill="#87959b">
                    Run a scenario or read a file to follow its request.
                  </text>
                )}
              </svg>
            </div>
            <p className="note">
              SpiceDB persists in its own PostgreSQL database. Internal SpiceDB
              SQL is not captured.
            </p>
            {outcome && (
              <div
                data-testid="outcome"
                className={
                  "outcome " +
                  (outcome.pass === false
                    ? "fail"
                    : outcome.actual
                      ? "allow"
                      : "deny")
                }
              >
                <b>{outcome.actual ? "True / ALLOWED" : "False / DENIED"}</b>
                <span>HTTP {outcome.status}</span>
                {outcome.pass !== undefined && (
                  <strong>
                    {outcome.pass ? "PASS" : "FAIL · Authorization leak"}
                  </strong>
                )}
              </div>
            )}
            <div className="stepdetails">
              <div className="panelhead">
                <h2>03 / Step inspector</h2>
                <button onClick={() => setRaw(!raw)}>
                  {raw ? "Structured" : "Raw JSON"}
                </button>
              </div>
              {selected ? (
                <>
                  <p>
                    {selected.protocol} · {selected.from} → {selected.to} ·{" "}
                    {selected.at}
                  </p>
                  {!raw && (
                    <p>
                      Request {selected.requestId} ·{" "}
                      {selected.status || "Captured"} · generation{" "}
                      {selected.generation}
                    </p>
                  )}
                  <pre>
                    {JSON.stringify(
                      raw
                        ? selected
                        : {
                            request: selected.request,
                            response: selected.response,
                          },
                      null,
                      2,
                    )}
                  </pre>
                </>
              ) : (
                <p className="empty">
                  Select an arrow to inspect headers, payloads, protobuf
                  messages, or SQL.
                </p>
              )}
            </div>
          </section>
        </div>
        <section className="panel state">
          <div className="panelhead">
            <div>
              <h2>04 / Current state</h2>
              <small>
                Ai đang có quyền gì? Khám phá theo người, tổ chức và tài liệu.
              </small>
            </div>
            <button disabled={busy} onClick={() => run(refresh)}>
              Refresh state
            </button>
          </div>
          <div className="tabs">
            {[
              "overview",
              "relationships",
              "graph",
              "application",
              "schema",
              "changes",
            ].map((t) => (
              <button
                key={t}
                className={tab === t ? "active" : ""}
                onClick={() => setTab(t)}
              >
                {t === "overview" ? "Tổng quan dễ hiểu" : t}
              </button>
            ))}
            <input
              aria-label="Filter relationships"
              placeholder="Filter relationships…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          {tab === "overview" && <StateOverview state={state} user={user} />}
          {tab === "relationships" && (
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>Resource</th>
                    <th>Relation</th>
                    <th>Subject</th>
                    <th>Caveat</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((r: any, i: number) => (
                    <tr key={i}>
                      <td>
                        {r.resource.objectType}:{r.resource.objectId}
                      </td>
                      <td>
                        <code>{r.relation}</code>
                      </td>
                      <td>
                        {r.subject.object.objectType}:
                        {r.subject.object.objectId}
                        {r.subject.optionalRelation
                          ? "#" + r.subject.optionalRelation
                          : ""}
                      </td>
                      <td>
                        {r.optionalCaveat
                          ? JSON.stringify(r.optionalCaveat)
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {tab === "graph" && (
            <div className="graph">
              <svg
                aria-label="Live relationship graph"
                viewBox={`0 0 1200 ${Math.max(400, ...nodeIds.map((n) => nodePos(n).y + 65))}`}
              >
                <defs>
                  <marker
                    id="gArrow"
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="5"
                    markerHeight="5"
                    orient="auto"
                  >
                    <path d="M0 0 L10 5 L0 10" fill="#91a6ae" />
                  </marker>
                </defs>
                {data.map((r: any, i: number) => {
                  const a = nodePos(
                      `${r.resource.objectType}:${r.resource.objectId}`,
                    ),
                    b = nodePos(
                      `${r.subject.object.objectType}:${r.subject.object.objectId}`,
                    );
                  return (
                    <g key={i}>
                      <path
                        d={`M${a.x} ${a.y} Q${(a.x + b.x) / 2 + 35} ${(a.y + b.y) / 2 - 20} ${b.x} ${b.y}`}
                        fill="none"
                        stroke="#b3c4ca"
                        markerEnd="url(#gArrow)"
                      />
                      <text
                        x={(a.x + b.x) / 2}
                        y={(a.y + b.y) / 2 - 12}
                        className="micro"
                      >
                        {r.relation}
                      </text>
                    </g>
                  );
                })}
                {nodeIds.map((id) => {
                  const p = nodePos(id);
                  return (
                    <g key={id}>
                      <rect
                        x={p.x - 90}
                        y={p.y - 14}
                        width="180"
                        height="29"
                        rx="8"
                        fill={
                          id === "user:" + user
                            ? "#bde9dc"
                            : id === "file:" + file
                              ? "#f4dbab"
                              : "#e7eef1"
                        }
                        stroke="#a7bec8"
                      />
                      <text
                        x={p.x}
                        y={p.y + 4}
                        textAnchor="middle"
                        fontSize="11"
                      >
                        {id}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
          {tab === "application" && (
            <pre>
              {JSON.stringify(
                {
                  users: state?.users,
                  organizations: state?.organizations,
                  groups: state?.groups,
                  resources: state?.resources,
                  now: state?.now,
                  trusted: state?.trusted,
                },
                null,
                2,
              )}
            </pre>
          )}
          {tab === "schema" && <pre>{state?.schema}</pre>}
          {tab === "changes" && (
            <pre>
              {before
                ? JSON.stringify(changes, null, 2)
                : "Run a mutation to compare before and after snapshots."}
            </pre>
          )}
          <footer>
            Captured {state?.capturedAt || "…"} · Generation {state?.generation}{" "}
            · Playground is an independent sandbox; import fixtures/v
            {status?.version || 1}.yaml.
          </footer>
        </section>
        <p className="bottom">
          MiniDrive / Authorization fundamentals · V1–V4 contain deliberate
          teaching gaps. V5 closes them.
        </p>
      </main>
      {busy && (
        <div className="working" role="status">
          Working with SpiceDB…
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
