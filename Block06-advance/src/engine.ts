import { v1, protobuf } from "@authzed/authzed-node";
import pg from "pg";
import fs from "node:fs";
import {
  schema,
  seed,
  files,
  folders,
  groups,
  users,
  tuple,
  type Tuple,
} from "./model.js";
import { measured } from "./trace.js";
export const pool = new pg.Pool({
  connectionString:
    process.env.DATABASE_URL ||
    "postgres://minidrive:minidrive-dev@localhost:5432/minidrive",
  connectionTimeoutMillis: 3000,
});
const endpoint = process.env.SPICEDB_ENDPOINT || "localhost:50051";
export const client = v1.NewClient(
  process.env.SPICEDB_KEY || "local-lab-secret",
  endpoint,
  v1.ClientSecurity.INSECURE_LOCALHOST_ALLOWED,
);
const api = client.promises as any;
export const lab = {
  version: 1,
  generation: 0,
  ready: false,
  now: "2026-11-01T09:59:59Z",
  trusted: true as boolean | undefined,
  forcedSnapshot: undefined as any,
};
export async function sql(text: string, values: any[] = []) {
  return measured(
    {
      from: "API",
      to: "PostgreSQL",
      protocol: "SQL",
      label: text.startsWith("SELECT")
        ? "Read application data"
        : "Write application data",
      request: { database: "minidrive", sql: text, parameters: values },
    },
    async () => {
      const r = await pool.query(text, values);
      return { rows: r.rows, rowCount: r.rowCount };
    },
  );
}
function struct(obj: any) {
  return protobuf.Struct.fromJson(obj);
}
const requestType: Record<string, any> = {
  writeSchema: v1.WriteSchemaRequest,
  readSchema: v1.ReadSchemaRequest,
  writeRelationships: v1.WriteRelationshipsRequest,
  deleteRelationships: v1.DeleteRelationshipsRequest,
  readRelationships: v1.ReadRelationshipsRequest,
  checkPermission: v1.CheckPermissionRequest,
  lookupResources: v1.LookupResourcesRequest,
  lookupSubjects: v1.LookupSubjectsRequest,
};
export async function rpc(method: string, body: any): Promise<any> {
  if (body.consistency && !body.consistency.requirement) {
    const key = Object.keys(body.consistency)[0];
    body = {
      ...body,
      consistency: {
        requirement: { oneofKind: key, [key]: body.consistency[key] },
      },
    };
  }
  return measured(
    {
      from: "API",
      to: "SpiceDB",
      protocol: "gRPC",
      label: method,
      request: {
        target: endpoint,
        service: method.toLowerCase().includes("schema")
          ? "authzed.api.v1.SchemaService"
          : "authzed.api.v1.PermissionsService",
        method,
        metadata: { authorization: "[masked]" },
        payload: body,
      },
    },
    () =>
      api[method](requestType[method].create(body), {
        deadline: new Date(Date.now() + 10000),
      }),
  );
}
export async function init() {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS lab_meta(key text PRIMARY KEY,value jsonb NOT NULL);CREATE TABLE IF NOT EXISTS resources(id text PRIMARY KEY,type text NOT NULL,name text NOT NULL,org text NOT NULL,parent text NOT NULL,content text);CREATE TABLE IF NOT EXISTS organizations(id text PRIMARY KEY,token text);`,
  );
  const r = await pool.query("SELECT value FROM lab_meta WHERE key='version'");
  if (r.rows.length) {
    lab.version = r.rows[0].value;
    lab.generation = Date.now();
    lab.ready = true;
  } else await reset(1);
}
export async function reset(version: number) {
  lab.ready = false;
  lab.forcedSnapshot = undefined;
  lab.now = "2026-11-01T09:59:59Z";
  lab.trusted = true;
  const old = await rpc("readSchema", {}).catch((e: any) => {
    if (e.code === 5) return undefined;
    throw e;
  });
  if (old) {
    for (const type of [
      "file",
      "folder",
      ...(/definition\s+group\s*\{/.test(old.schemaText) ? ["group"] : []),
      "organization",
    ])
      await rpc("deleteRelationships", {
        relationshipFilter: { resourceType: type },
      });
  }
  await rpc("writeSchema", { schema: schema(version) });
  const relations = seed(version).map((t) => ({
    ...t,
    optionalCaveat: t.optionalCaveat
      ? { ...t.optionalCaveat, context: struct(t.optionalCaveat.context) }
      : undefined,
  }));
  const written: any = await rpc("writeRelationships", {
    updates: relations.map((relationship) => ({
      operation: v1.RelationshipUpdate_Operation.TOUCH,
      relationship,
    })),
  });
  const connection = await pool.connect();
  await connection.query("BEGIN");
  try {
    await connection.query("DELETE FROM resources;DELETE FROM organizations;");
    for (const [id, name, org, , parent] of folders)
      await connection.query(
        "INSERT INTO resources VALUES($1,$2,$3,$4,$5,NULL)",
        [id, "folder", name, org, parent],
      );
    for (const [id, name, org, parent] of files)
      await connection.query(
        "INSERT INTO resources VALUES($1,$2,$3,$4,$5,$6)",
        [
          id,
          "file",
          name,
          org,
          parent,
          `${name}\n\nMiniDrive learning document for ${org}.\nOnly authorized users may read or edit this content.`,
        ],
      );
    for (const id of ["acme", "beta"])
      await connection.query("INSERT INTO organizations VALUES($1,$2)", [
        id,
        written.writtenAt.token,
      ]);
    await connection.query(
      "INSERT INTO lab_meta VALUES('version',$1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      [JSON.stringify(version)],
    );
    await connection.query("COMMIT");
  } catch (e) {
    await connection.query("ROLLBACK");
    throw e;
  } finally {
    connection.release();
  }
  fs.rmSync(".runtime/unsafe-token", { force: true });
  lab.version = version;
  lab.generation = Date.now();
  lab.ready = true;
}
export async function consistency(org: string) {
  if (lab.forcedSnapshot) return { atExactSnapshot: lab.forcedSnapshot };
  if (lab.version < 3) return { fullyConsistent: true };
  if (fs.existsSync(".runtime/unsafe-token")) return { fullyConsistent: true };
  const r = await sql("SELECT token FROM organizations WHERE id=$1", [org]);
  return r.rows[0]?.token
    ? { atLeastAsFresh: { token: r.rows[0].token } }
    : { fullyConsistent: true };
}
export function context() {
  return struct({
    now: lab.now,
    ...(lab.trusted === undefined ? {} : { trusted_device: lab.trusted }),
  });
}
export async function resource(type: string, id: string) {
  if (type === "organization" && ["acme", "beta"].includes(id))
    return { id, type, org: id };
  if (type === "group") {
    const g = groups.find((g) => g[0] === id);
    if (lab.version >= 2 && g) return { id, type, org: g[1] };
  }
  const r = await sql(
    "SELECT id,type,name,org,parent FROM resources WHERE id=$1 AND type=$2",
    [id, type],
  );
  if (!r.rows[0])
    throw Object.assign(new Error("Unknown resource"), { status: 404 });
  return r.rows[0];
}
export async function check(
  user: string,
  type: string,
  id: string,
  permission = "view",
) {
  const r = await resource(type, id);
  return rpc("checkPermission", {
    resource: { objectType: type, objectId: id },
    permission,
    subject: { object: { objectType: "user", objectId: user } },
    context: context(),
    consistency: await consistency(r.org),
  });
}
export function allowed(r: any) {
  return (
    r.permissionship ===
    v1.CheckPermissionResponse_Permissionship.HAS_PERMISSION
  );
}
export async function requirePermission(
  user: string,
  type: string,
  id: string,
  permission: string,
) {
  const r: any = await check(user, type, id, permission);
  if (!allowed(r))
    throw Object.assign(new Error("Permission denied"), {
      status: 403,
      result: r.permissionship === 3 ? "CONDITIONAL" : "DENIED",
      decision: r,
    });
  return r;
}
export async function write(t: Tuple, remove = false) {
  fs.mkdirSync(".runtime", { recursive: true });
  fs.writeFileSync(
    ".runtime/unsafe-token",
    "full consistency until token persistence succeeds",
  );
  const out: any = await rpc("writeRelationships", {
    updates: [
      {
        operation: remove
          ? v1.RelationshipUpdate_Operation.DELETE
          : v1.RelationshipUpdate_Operation.TOUCH,
        relationship: {
          ...t,
          optionalCaveat: t.optionalCaveat
            ? { ...t.optionalCaveat, context: struct(t.optionalCaveat.context) }
            : undefined,
        },
      },
    ],
  });
  await sql("UPDATE organizations SET token=$1", [out.writtenAt.token]);
  fs.rmSync(".runtime/unsafe-token", { force: true });
  return out;
}
export async function mutate(user: string, t: Tuple, remove = false) {
  const r = await resource(t.resource.objectType, t.resource.objectId);
  await requirePermission(user, "organization", r.org, "manage");
  return write(t, remove);
}
export async function list(user: string) {
  const out: any[] = await rpc("lookupResources", {
    resourceObjectType: "file",
    permission: "view",
    subject: { object: { objectType: "user", objectId: user } },
    context: context(),
    consistency: await consistency("acme"),
  });
  const ids = out
    .filter((x) => x.permissionship === v1.LookupPermissionship.HAS_PERMISSION)
    .map((x) => x.resourceObjectId);
  return (
    await sql(
      "SELECT id,name,org,parent FROM resources WHERE type='file' AND id=ANY($1::text[]) ORDER BY id",
      [ids],
    )
  ).rows;
}
export async function state() {
  const relationships: any[] = [];
  for (const t of [
    "file",
    "folder",
    ...(lab.version >= 2 ? ["group"] : []),
    "organization",
  ]) {
    const rows: any[] = await rpc("readRelationships", {
      relationshipFilter: { resourceType: t },
      consistency: { fullyConsistent: true },
    });
    relationships.push(...rows.map((x) => x.relationship));
  }
  return {
    version: lab.version,
    generation: lab.generation,
    now: lab.now,
    trusted: lab.trusted,
    users,
    groups:
      lab.version >= 2
        ? groups.map(([id, org]) => [
            id,
            org,
            relationships
              .filter(
                (r: any) =>
                  r.resource?.objectType === "group" &&
                  r.resource.objectId === id &&
                  r.relation === "member",
              )
              .map((r: any) => r.subject.object.objectId),
          ])
        : [],
    organizations: (await sql("SELECT * FROM organizations ORDER BY id")).rows,
    resources: (await sql("SELECT * FROM resources ORDER BY type,id")).rows,
    relationships,
    schema: ((await rpc("readSchema", {})) as any).schemaText,
    forcedSnapshot: lab.forcedSnapshot?.token,
    capturedAt: new Date().toISOString(),
  };
}
