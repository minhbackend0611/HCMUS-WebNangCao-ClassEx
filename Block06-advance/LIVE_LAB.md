# MiniDrive — authorization lab

Five localhost versions of a file-sharing app, using real SpiceDB gRPC checks and PostgreSQL. Each version has four demo cases. V1–V4 intentionally demonstrate a policy leak; the next version fixes it. V5 closes the final gap. No V6 approval workflow.

## Start

Requires Node.js 22.18+ (tested with Node 26), Docker with Compose, and an internet connection for the first download.

```sh
cd Block06
npm ci
npm run lab
```

Open **http://localhost:3100**. Open the independent SpiceDB Playground at **http://localhost:3101**.

The launcher builds the UI, generates fixtures, and starts dependencies. On a machine without PostgreSQL on port 5432, it uses the included Compose stack. If PostgreSQL already occupies port 5432, it preserves that server, creates dedicated databases through `psql` when neither role exists, and runs the pinned native SpiceDB binary against them. Docker still runs Playground. An existing PostgreSQL server must permit your administrator to create these roles/databases; otherwise run `infra/init.sql` as an administrator first. Do not run the initializer twice against existing roles. Configure `DATABASE_URL` and `SPICEDB_DATABASE_URL` for alternate credentials.

| Service | Local endpoint | Credentials |
|---|---|---|
| App | localhost:3100 | Select Alice, Bob, Carol, Dave, Eve, or Frank |
| PostgreSQL app data | localhost:5432/minidrive | minidrive / minidrive-dev |
| PostgreSQL SpiceDB data | localhost:5432/spicedb | spicedb / spicedb-dev |
| SpiceDB | localhost:50051 | Backend-only key local-lab-secret |
| Playground | localhost:3101 | Separate browser sandbox |

`PORT`, `DATABASE_URL`, `SPICEDB_ENDPOINT`, and `SPICEDB_KEY` configure the backend. `SPICEDB_DATABASE_URL` configures native SpiceDB in the launcher. All defaults bind locally. Never run two app instances against the same lab databases except the isolated failure test: version switching/reset controls global lab state.

The launcher stops the app/native SpiceDB it started on Ctrl+C. Compose dependencies remain available; use `docker compose down` to stop them. Existing PostgreSQL is left running. `npm start` runs only the backend with an already built UI and running dependencies. On first setup, V1 is seeded automatically; later starts preserve the active version/data. Use Reset for a clean seed.

## Use the demo

1. Select V1–V5. Switching versions loads its clean schema and data.
2. Run one of the four case cards. Each starts from a clean seed, performs owner-authorized setup, selects the target user, and issues a real HTTP request.
3. Follow Browser → API → SpiceDB / Application PostgreSQL → Browser. Select an arrow for HTTP headers/payload, protobuf messages/consistency context, or parameterized SQL.
4. Use Replay, Play/Pause, and Next step to inspect captured events. Replay never repeats writes. Enable Setup traces to see schema/seed/scenario preparation separately.
5. Explore manually with Act as, Resource ID, Read, Save edit, Check, and Who has access. Owner administration supports direct/group/guest grants, group membership, and suspension. Set grant `subjectType` to `group` and `subjectId` to a seeded group ID for group grants.
6. Use the backend-owned simulated clock/device controls for guest caveats. The clock starts at 2026-11-01 16:59:59 Vietnam time (09:59:59Z). The guest expires at 17:00 (10:00Z). Ordinary API payloads cannot override these controls.
7. Inspect live application rows, schema, SpiceDB relationships, and the relationship graph below. This is an intentionally privileged **lab inspector**, separate from the simulated user's file APIs. Normal file endpoints still hide denied content.

True/ALLOWED ends green. False/DENIED ends red. CONDITIONAL is amber in checks; protected file requests fail closed. Policy PASS/FAIL is separate: a correctly denied request is red with a green PASS badge; a deliberate accidental allow is green with a red FAIL badge. That FAIL is the intended teaching result in V1–V4.

## Versions

| Version | Topic | Deliberate gap / next fix |
|---|---|---|
| V1 | Roles and inherited access | Acme membership opens Finance → V2 scopes grants |
| V2 | Groups, LookupResources, LookupSubjects | Explicit pre-revocation snapshot still allows Carol → V3 uses write tokens |
| V3 | Read-after-write consistency | Unconditional external share outlives expiry → V4 adds caveats |
| V4 | Time/device caveats and conditional results | Suspension is stored but ignored → V5 intersects eligibility |
| V5 | Suspension across direct, group, inherited, and owner paths | All deliberate gaps fixed |

V2's stale case deliberately uses `at_exact_snapshot` for reproducibility. It is not evidence that every normal read after revocation will be stale. V3+ stores authorization-write tokens and uses `at_least_as_fresh`; an on-disk dirty marker forces fresh reads if writing a token fails. For this tiny single-process lab, writes are serialized and token updates are conservatively applied to both organization rows. Content and authorization databases are not one atomic transaction.

Database/trace panes show actual operations. SpiceDB's internal SQL is deliberately not represented as captured traffic. The UI only captures application SQL, gRPC messages, and HTTP exchanges. The state inspector reads logical relationships through SpiceDB APIs; it never queries internal SpiceDB tables. Displayed gRPC metadata masks the credential; session cookies and HTTP Authorization headers are masked too.

## Playground and explain

Playground runs its own WASM SpiceDB. Import `fixtures/v1.yaml` through `fixtures/v5.yaml` using its import controls. Each contains the schema, seed relationships, allowed/denied assertions and (V4+) a conditional assertion. These files do not auto-sync with changes in the live app. Use the live graph for current state.

With the `zed` CLI installed:

```sh
zed validate fixtures/*.yaml
zed --endpoint localhost:50051 --token local-lab-secret --insecure permission check file:architecture view user:carol --explain
zed --endpoint localhost:50051 --token local-lab-secret --insecure permission check file:roadmap edit user:bob --explain
```

After running a UI scenario, explain its target resource/action/user against the live SpiceDB. Caveated checks need matching time/device context. The V2 forced historical snapshot also needs its captured revision to reproduce exactly; that revision is visible in its gRPC step details. An explain query without that revision evaluates current state, where Carol has been revoked.

## Verification

Keep a running app and dependencies, then run these **sequentially** (both suites reset global lab data):

```sh
npm run build
npm run fixtures
npm run test:regression
npm run test:ui
```

The regression suite runs 177 checks plus 10 restart/failure assertions. It exercises all 20 cases, the 108-check final matrix, guest boundaries/missing context, suspension of owners/guests/editors, unauthorized mutations, direct grants surviving group removal, denied edits retaining content, and missing sessions. Expected leaks are asserted explicitly, not swallowed as successful policy assertions. The suite restores V1 on completion.

The resilience checks start a temporary backend on port 3102 to verify persisted revocation across restarts, unavailable SpiceDB reads/writes returning 503, and the persisted token-fallback marker. They never stop the main SpiceDB service.

The UI suite uses Playwright Chromium, checks version switching, denied/allowed colors and PASS/FAIL badges, selectable messages, and the graph, and writes `.runtime/ui.png`. It uses the full Chromium channel; install it with `npx playwright install chromium` if needed. The `.runtime` directory and build/dependency outputs are ignored by Git.

Schemas are in `src/model.ts`, backend policy calls and persistence in `src/engine.ts`, routes/lifecycle in `src/server.ts`, and the learning UI in `web/main.tsx`. The original specification is preserved as `LIVE_LAB_PLAN.md`.
