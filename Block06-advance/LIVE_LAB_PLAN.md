# MiniDrive authorization lab — plan revision 2

## 1. Purpose and runtime

Build a localhost learning application with five selectable versions. Each version teaches a distinct authorization concept through at most four visible demo scenarios. Larger coverage belongs in automated scripts. V1–V4 deliberately leave one authorization gap that the next version fixes. V5 closes the final gap. V6 and approval workflows are outside this plan.

Use TypeScript, Node.js, Express, React/Vite, the official Authzed Node client over gRPC, and Docker Compose. Use PostgreSQL for both application data and SpiceDB, with separate databases and database users. Pin compatible dependency and container versions during implementation.

| Component | Address | Responsibility |
|---|---|---|
| MiniDrive UI and backend | `http://localhost:3100` | Serve UI, application endpoints, trace stream, and lab controls |
| SpiceDB | `localhost:50051` | gRPC authorization checks, schema, and relationship operations |
| PostgreSQL | `localhost:5432` | Separate `minidrive` and `spicedb` databases |
| SpiceDB Playground | `http://localhost:3101` | Independent visual schema/relationship sandbox |

Publish ports only on `127.0.0.1`. SpiceDB connects to `postgres:5432` inside Docker. Database tools connect to `localhost:5432`. Local database credentials: `minidrive/minidrive-dev` and `spicedb/spicedb-dev`, for their corresponding databases. Keep the SpiceDB service credential on the backend.

Provide `npm run lab`, `npm run test:regression`, and `npm run test:ui`. Use a local user-selector session instead of adding an authentication project. Authorization decisions remain real SpiceDB calls. No cloud services, production deployment, OAuth, approval workflow, nested groups, deletion, or folder moves.

## 2. Fixed entities and permission model

### Six users and two organizations

| ID | Name | Organization | Role |
|---|---|---|---|
| `alice` | Alice | Acme (`acme`) | Organization owner |
| `bob` | Bob | Acme | Engineering editor |
| `carol` | Carol | Acme | Engineering viewer |
| `dave` | Dave | Acme | Finance editor |
| `eve` | Eve | Beta (`beta`) | Organization owner |
| `frank` | Frank | None | External guest; receives a grant from V3 |

Acme ordinary members are Bob, Carol, and Dave. Owners receive authority through ownership. Frank is not made an organization member when shared a file.

### Five folders and six files

Names in parentheses are stable IDs. Files contain short seeded text.

```text
Acme
└── Acme Root (acme-root)
    ├── handbook.txt (handbook)
    ├── Engineering (engineering)
    │   ├── roadmap.txt (roadmap)
    │   └── Design (design)
    │       └── architecture.txt (architecture)
    └── Finance (finance)
        ├── budget.txt (budget)
        └── vendor-brief.txt (vendor-brief)

Beta
└── Beta Root (beta-root)
    └── strategy.txt (strategy)
```

Each root has its organization as parent. Other folders have one parent folder; files have one parent folder. Every folder/file also has an explicit organization relation, used for suspension enforcement in V5. Seed and grant APIs validate that resources, parents, and organization-scoped groups belong to the same organization.

### Three groups, active from V2

| Group | Members | Grant |
|---|---|---|
| `acme-engineering` | Bob, Carol | Viewer on Engineering |
| `acme-finance` | Dave | Editor on Finance |
| `beta-reviewers` | Eve | Viewer on Beta Root |

Bob also has a direct editor grant on Engineering, deliberately providing an independent access path.

V1 seeds direct Engineering viewer for Carol and Finance editor for Dave. V2 replaces those two direct grants with the corresponding group grants; Bob's direct editor grant remains. Alice and Eve retain their organization ownership in every version.

All versions contain six users, two organizations, five folders, and six files. V1 has zero groups; V2–V5 have three groups. Suspension adds a relation, not another role, group, or user.

### Roles and rules

| Role | View | Edit | Manage grants/groups |
|---|---|---|---|
| Organization owner | All own-organization resources | All own-organization resources | Own organization |
| Editor | Granted resource and descendants | Granted resource and descendants | No |
| Viewer | Granted resource and descendants | No | No |
| Guest viewer | Explicitly shared file | No | No |

Permissions inherit downward, never upward or sideways. Editing implies viewing. From V2, ordinary organization membership alone grants no file access. Owners have no authority over another organization. Explicit guest sharing is allowed. Only owners can mutate grants, group membership, or suspension state. From V5, suspension overrides all grants inside the suspending organization, including ownership and guest grants.

Base permission expressions:

```text
Organization:
  view   = owner                   # V1 deliberately uses owner + member
  edit   = owner
  manage = owner

Folder:
  view   = viewer + editor + parent->view
  edit   = editor + parent->edit
  manage = parent->manage

File:
  view   = viewer + editor + parent->view
  edit   = editor + parent->edit
  manage = parent->manage
```

V2 permits `group#member` subjects on viewer/editor relations. V3 adds file `guest_viewer` to `view`. V4 requires a caveat on that guest relation. V5 intersects every public view/edit/manage permission with organization eligibility:

```text
Organization relations:
  everyone: user:*                  # Seed wildcard relationship per organization
  suspended: user

Organization permission:
  eligible = everyone - suspended

Folder/file permissions:
  view   = (viewer + editor + parent->view + applicable_guest_path) & organization->eligible
  edit   = (editor + parent->edit) & organization->eligible
  manage = parent->manage & organization->eligible
```

The guest path exists only on files. Gate organization view/edit/manage with `eligible` too. Gate group administration and suspension mutation through the organization's public `manage` permission. Use explicit parentheses or intermediate permissions. Do not implement suspension only by removing group memberships; that would miss Bob's direct grant.

## 3. Main screen and interaction

### Layout

Use a desktop layout with a persistent top toolbar, two main columns, and a full-width state panel below:

1. **Toolbar:** V1–V5 buttons, active-version description, Reset demo data, and Open Playground.
2. **Application simulation, left:** Act as user, accessible files/folder tree, content viewer/editor, owner grant/group controls, and relevant version controls.
3. **Sequence diagram, right:** actual request/response exchanges for the selected action, including authorization decisions and the final application response.
4. **Step details, beside or below the diagram:** inspect a selected message without navigating away.
5. **Current state, bottom:** read-only application records, authorization relationships, schema, and a relationship graph.

Show exactly four scenario buttons per version. Each button has a short purpose, expected policy result, Run action, and latest outcome. Free exploration is allowed but does not add more predefined demo cases.

Version switching loads that version's clean seed and schema. Reset restores the current version's data, simulated clock/device state, tokens, traces, suspension state, and scenario outcomes. Display progress and disable actions while either operation runs. Use one active version at a time. Discard unsaved editor text on switching/reset, with that behavior stated next to the controls.

### Sequence diagram

Participants: Browser, MiniDrive API, SpiceDB, and Application PostgreSQL. Show the actual application execution order. For example, a file read loads its resource metadata/token, checks permission through gRPC, loads protected content only after authorization succeeds, and sends the HTTP response.

Instrument backend HTTP handlers, the Authzed client wrapper, and the application SQL client. Send timestamped trace events to the UI through SSE, correlated by request ID and ordered by a sequence number. Render the diagram with SVG and selectable messages. Play, pause, next step, and replay control the display of captured events; they do not resend writes. The initiating HTTP request itself returns the real response. Reconnect SSE using event IDs; bound trace retention to the latest 100 requests.

Do not fabricate SpiceDB internal SQL exchanges. Show its PostgreSQL persistence as a labeled architecture note, not a captured query. The diagram's PostgreSQL messages are instrumented application database calls only. On denied reads, show no content query after denial; metadata queries are labeled as metadata.

**Final-step colors and labels:**

- Final authorized response: `True / ALLOWED`, green.
- Final denied response: `False / DENIED`, red.
- Raw caveat result with missing context: `CONDITIONAL`, amber; the protected route still ends `False / DENIED`, red.
- Transport/internal error: `ERROR`, red, without pretending SpiceDB returned a normal permission denial.
- Display a separate policy assertion badge: `PASS` green or `FAIL` red. A correctly denied negative test has a red final authorization step and a green PASS badge. A deliberate unauthorized allow has a green True step and a red FAIL badge with `Authorization leak` text.

This separates the requested True/False colors from whether the test expectation was met. Always include text/icons, not color alone.

### Selected-step details

For each message show direction, protocol, start time, duration, request ID, and structured/raw views:

| Protocol | Details |
|---|---|
| HTTP | Method, URL, request/response headers, query, JSON payload, status, response body |
| gRPC | Target, service/method, metadata, protobuf request/response as JSON, status/trailers, permission enum, caveat context/missing fields, consistency mode and ZedToken |
| Application SQL | Database, parameterized SQL, bound values, row count and safe result preview |

Mask session cookies, service credentials, and database passwords. ZedTokens can be displayed as opaque learning data. Do not label gRPC metadata as HTTP headers. Failed RPCs still create inspectable steps. Test-clock/device controls update backend-owned lab state; ordinary file requests cannot override those values.

## 4. Database and graph visualization

**Include the state panel.** SpiceDB Playground supports graphs but runs a separate browser-based SpiceDB instance; it does not automatically inspect MiniDrive's live application database or backend SpiceDB.

The live panel has:

- **Application data:** six users, organizations, resource metadata, content, current simulated device/clock state, and the organization's latest stored authorization token.
- **Authorization data:** current schema and relationships obtained using SpiceDB `ReadSchema` and `ReadRelationships`, including group membership, parent links, guest caveat values, and suspension relations.
- **Relationship graph:** an SVG graph built from those live relationships, with organization/resource/user/group filters. Highlight the selected check's relevant subject and resource; only highlight a full decision path if actual tracing data supplies it.
- **Before/after:** diff the logical records changed by the selected grant, membership, suspension, or content action. Refresh after mutations, reset, and version switch; offer manual refresh. Show capture time/revision where available. Application and SpiceDB snapshots are separate reads, not an atomic cross-database snapshot.

Label this area `Lab inspector — shows all seeded data`. Its read-only backend endpoints use the local lab session and are separate from user-facing file authorization. A denied user must not receive protected content from normal file endpoints. The inspector is an intentional teaching surface accessible to the local operator.

Use `ReadRelationships` for inspection only. Use Check/Lookup APIs for authorization, not handwritten interpretation of relationship rows. Do not query or edit SpiceDB's internal PostgreSQL tables from the application.

Also run the official Playground at port 3101. Supply one importable YAML fixture per version containing schema, relationships, assertions, and matching allowed/denied checks. The Playground graph is an independent sandbox; reset/import the corresponding fixture when switching versions. Do not imply automatic synchronization with the live UI. Include a conditional check in V4/V5.

Provide a live CLI explanation for every scenario, for example:

```bash
zed permission check file:architecture view user:carol --explain
```

The main sequence diagram explains service interactions. The relationship graph explains stored relationships. CLI explain traces explain permission evaluation. Keep these views labeled distinctly.

## 5. Five versions, four visible cases each

Scenario setup actions are displayed separately from the evaluated target request. Before each scenario, restore the version seed and then apply its stated setup. Setup uses authorized owner operations, with traces available in a setup group. Compare expected policy with the actual final decision.

### V1 — Basic authorization and inheritance · Essential

Use direct grants and the deliberately broad organization `view = owner + member` rule.

| Case | Target action | Policy expectation | Actual V1 outcome |
|---|---|---|---|
| 1.1 | Bob edits architecture through Engineering → Design | True | True; PASS |
| 1.2 | Carol edits roadmap | False | False; PASS |
| 1.3 | Eve reads Acme budget | False | False; PASS |
| 1.4 | Carol reads Finance budget | False | True; FAIL — organization membership leak |

V2 fixes 1.4. Visual emphasis: direct grants, multi-level inheritance, and the broad organization path.

### V2 — Groups and permission queries · Essential

Activate the three groups, remove broad membership-based viewing, and replace Carol/Dave's direct grants as described above. Use `LookupResources` for accessible file lists and `LookupSubjects` for the inspector's access list.

| Case | Target action | Policy expectation | Actual V2 outcome |
|---|---|---|---|
| 2.1 | Carol reads Finance budget | False | False; PASS — V1 fixed |
| 2.2 | Carol reads architecture through Engineering group | True | True; PASS |
| 2.3 | Carol lists accessible files | Exactly roadmap and architecture | Exact match; PASS; final list is authorized/True |
| 2.4 | Alice removes Carol from Engineering group; Carol reads roadmap using the old snapshot | False | True; FAIL — stale access |

For deterministic 2.4, capture a pre-revocation ZedToken and deliberately use `at_exact_snapshot`. Label it `Forced stale snapshot`, not the default behavior. Ensure the captured snapshot remains within the configured datastore GC window. An expired snapshot is a setup error, not a reproduced leak. An optional manual `minimize_latency` experiment may show staleness, but it is not another predefined case or a required deterministic outcome.

V3 fixes 2.4. Visual emphasis: group membership and the revision used for the check.

### V3 — Consistency and ZedTokens · Very important

Capture tokens from relationship writes. Store the latest authorization-write token per organization in the application database, including changes to group members and guest grants. Serialize writes per organization in this single-process lab so older tokens cannot overwrite newer ones. Queries use `at_least_as_fresh`; if no token is stored, use `fully_consistent`.

Persist the token before acknowledging success. If persistence fails, mark that organization as requiring fully consistent reads; retain that fallback across restarts until repaired. Do not fall back to a known-stale token. This plan does not promise an atomic transaction across SpiceDB and application PostgreSQL.

Add an unconditional `guest_viewer` grant for Frank on vendor brief. Intended guest policy requires a trusted device and access before expiry, but V3 deliberately does not enforce these conditions.

| Case | Target action | Policy expectation | Actual V3 outcome |
|---|---|---|---|
| 3.1 | Remove Carol from Engineering group; immediately read roadmap | False | False; PASS — V2 fixed |
| 3.2 | Remove Carol, add her back, immediately read architecture | True | True; PASS |
| 3.3 | Frank edits vendor brief | False | False; PASS |
| 3.4 | Frank reads vendor brief after guest expiry | False | True; FAIL — unconditional guest access |

Use expiry `2026-11-01T10:00:00Z` (17:00 Vietnam time), before `09:59:59Z`, at `10:00:00Z`, and after `10:00:01Z`. Display the simulated time clearly; this is not the current wall clock.

V4 fixes 3.4. Visual emphasis: write token, stored token, and subsequent consistency request.

### V4 — Caveats and conditional access · Advanced

Require `guest_access` on `guest_viewer`, with typed context equivalent to:

```text
now < expires_at && trusted_device
```

Store expiry on the relationship. Supply time/device state from backend-owned lab controls. Missing context produces a conditional SpiceDB result; protected routes allow only explicit HAS_PERMISSION. Replace the V3 unconditional guest relationship when loading this version.

Introduce the `suspended` organization relation and owner suspension control, but deliberately leave suspension out of permission expressions in V4.

| Case | Target action | Policy expectation | Actual V4 outcome |
|---|---|---|---|
| 4.1 | Frank reads vendor brief before expiry on trusted device | True | True; PASS |
| 4.2 | Frank reads vendor brief after expiry | False | False; PASS — V3 fixed |
| 4.3 | Omit device context in the lab check, then enforce the result | False at protected route | CONDITIONAL in SpiceDB; False/403 from app; PASS |
| 4.4 | Alice suspends Bob in Acme; Bob edits roadmap | False | True; FAIL — suspension ignored |

Case 4.3's missing-context mode is scenario-controlled backend behavior, not a client-supplied identity or device override. V5 fixes 4.4. Visual emphasis: caveat inputs, three-state result handling, and the unused suspension relationship.

### V5 — Suspension and multiple access paths · Advanced

Apply organization eligibility to all public resource and organization permissions. Suspension must defeat direct grants, group grants, inheritance, ownership, and guest access within that organization. Do not delete grants on suspension; unsuspension restores the original access. Keep V4 caveat behavior and V3 consistency.

| Case | Target action | Policy expectation | Actual V5 outcome |
|---|---|---|---|
| 5.1 | Alice suspends Bob; Bob edits roadmap despite direct editor and group viewer grants | False | False; PASS — V4 fixed |
| 5.2 | Suspend Bob; Carol reads architecture | True | True; PASS — unrelated user unaffected |
| 5.3 | Suspend then unsuspend Bob; Bob edits roadmap without recreating grants | True | True; PASS |
| 5.4 | Eve attempts to suspend Bob in Acme | False | False; PASS — cross-organization administration denied |

V5 ends with no deliberate authorization gap. V6, approval permissions, and separation-of-duties workflows are excluded.

## 6. Backend interfaces and version lifecycle

User-facing routes:

| Route | Behavior |
|---|---|
| `POST /api/session` | Select one of six local demo identities |
| `GET /api/files` | Return authorized file metadata only |
| `GET /api/files/:id` | Check view; return content only when allowed |
| `PATCH /api/files/:id` | Check edit; mutate only when allowed |
| `POST /api/check` | Return explicit allowed/denied/conditional check result |
| `POST /api/grants`, `DELETE /api/grants` | Owner-authorized, validated grant mutations |
| `POST /api/groups/:id/members`, `DELETE /api/groups/:id/members/:userId` | Owner-authorized membership changes |
| `POST /api/organizations/:id/suspensions`, `DELETE /api/organizations/:id/suspensions/:userId` | Owner-authorized suspension controls in V4/V5 |

Lab routes under `/lab` provide version switching, reset, scenario execution, state inspection, clock/device controls, and trace SSE. Keep this namespace distinct from protected application endpoints. They are local operator tools, not permissions granted to the simulated user.

Use `200` for completed allowed operations, `401` for absent identity, `403` for denied/conditional enforcement without content or mutation, `404` for unknown IDs, `400` for malformed requests, and `503` for unavailable authorization dependencies. Use explicit results for permission inspection rather than turning a denied inspection into a failed RPC.

Serve a shared request ID in responses. Capture the version/seed generation on every request. Reject new actions during reset/switch, drain active actions, clear prior relationship data, write the new schema, seed exact data, initialize tokens, and publish the new generation only after success. Fail closed and offer Reset retry if setup fails. Do not apply live schema migrations across versions with incompatible stored relationships.

## 7. Scripted regression and acceptance

Keep the UI to the 20 scenarios above. Put all matrix, boundary, mutation, failure, and UI tests in scripts. Scenario tests verify real authorization results and intended policy separately: known leaks are explicit expected policy failures only in V1–V4. Unexpected behavior fails the script. Remove an expected-failure designation in the version that fixes it.

### Final V5 file matrix

Clean reset, nobody suspended, guest before expiry on a trusted device. M = view/edit/manage, E = view/edit, V = view, dash = denied.

| User | Handbook | Roadmap | Architecture | Budget | Vendor brief | Strategy |
|---|---|---|---|---|---|---|
| Alice | M | M | M | M | M | — |
| Bob | — | E | E | — | — | — |
| Carol | — | V | V | — | — | — |
| Dave | — | — | — | E | E | — |
| Eve | — | — | — | — | — | M |
| Frank | — | — | — | — | V | — |

Run all 108 checks: six users × six files × three permissions. Add folder/organization checks derived from the same rules. After expiry, only Frank's vendor-brief view changes in this file matrix; independently authorized owners and Finance users retain access.

### Script-only coverage

- Replay all 20 visible scenarios and verify each predecessor leak is fixed in the next version.
- Verify no upward/sideways inheritance, viewer edits, cross-tenant administration, or accidental guest access to sibling files.
- Verify exact accessible file IDs, no metadata leakage in normal lists, and LookupSubjects output; test conditional list results with absent, false, and true context.
- Cover expiry immediately before, exactly at, and after boundary; untrusted device; malformed/missing context; forged request time/device data; guest revocation.
- Cover group removal with an independent direct grant, immediate grant/revoke reads, persisted tokens after restart, parent/group changes affecting descendants, and token persistence failure fallback.
- In V5 suspend each role, including an owner and guest; verify all view/edit/manage paths are denied in that organization. Another owner or lab reset can recover a suspended sole owner; there is no hidden application permission bypass.
- Verify unsuspension restores grants, suspension does not affect other users, and unauthorized suspension never mutates data.
- Verify denied edits leave content unchanged, direct URLs enforce authorization, missing sessions return 401, and SpiceDB failures return 503 without protected content.
- Verify all version/reset buttons load exact entity counts, prevent overlapping operations, clear stale traces, and never render events under the wrong version.
- Verify diagram final colors, separate policy badges, selectable HTTP/gRPC/SQL details, SSE replay without repeat mutations, and credential masking.
- Verify current-state refresh/diffs and valid per-version Playground fixture imports. Use `zed validate` for fixture assertions and explain commands for permission paths.

### Completion criteria

All five versions run locally, each has exactly four demo cases and at least one allowed and one denied target request, every deliberate leak is reproducible and fixed by the next version, V5 has no intentional leak, and scripted regression/UI checks pass. The screen contains the working app simulation, actual request/response diagram, selected-step details, and live read-only state inspection. PostgreSQL is accessible on localhost. No V6 features are implemented.

## References

- [Official Playground: local Docker deployment, graphs, YAML import/export, and browser-based execution](https://github.com/authzed/playground)
- [Validation, Check Watches, assertions, and explain traces](https://authzed.com/docs/spicedb/modeling/validation-testing-debugging)
- [Query APIs and ReadRelationships for inspection](https://authzed.com/docs/spicedb/concepts/querying-data)
- [Consistency modes and ZedTokens](https://authzed.com/docs/spicedb/concepts/consistency)
- [Read-after-write patterns](https://authzed.com/docs/spicedb/concepts/read-after-write)
- [Caveats and conditional permission results](https://authzed.com/docs/spicedb/concepts/caveats)
- [Schema operators, intersections, and exclusions](https://authzed.com/docs/spicedb/concepts/schema)
