export const users = ["alice", "bob", "carol", "dave", "eve", "frank"];
export const folders = [
  ["acme-root", "Acme Root", "acme", "organization", "acme"],
  ["engineering", "Engineering", "acme", "folder", "acme-root"],
  ["design", "Design", "acme", "folder", "engineering"],
  ["finance", "Finance", "acme", "folder", "acme-root"],
  ["beta-root", "Beta Root", "beta", "organization", "beta"],
];
export const files = [
  ["handbook", "handbook.txt", "acme", "acme-root"],
  ["roadmap", "roadmap.txt", "acme", "engineering"],
  ["architecture", "architecture.txt", "acme", "design"],
  ["budget", "budget.txt", "acme", "finance"],
  ["vendor-brief", "vendor-brief.txt", "acme", "finance"],
  ["strategy", "strategy.txt", "beta", "beta-root"],
];
export const groups = [
  ["acme-engineering", "acme", ["bob", "carol"]],
  ["acme-finance", "acme", ["dave"]],
  ["beta-reviewers", "beta", ["eve"]],
] as const;
export const titles = [
  "Basic authorization & inheritance",
  "Groups & permission queries",
  "Consistency & ZedTokens",
  "Caveats & conditional access",
  "Suspension & multiple paths",
];
export type Tuple = {
  resource: { objectType: string; objectId: string };
  relation: string;
  subject: {
    object: { objectType: string; objectId: string };
    optionalRelation?: string;
  };
  optionalCaveat?: { caveatName: string; context: any };
};
export function tuple(
  type: string,
  id: string,
  relation: string,
  subjectType: string,
  subjectId: string,
  optionalRelation = "",
): Tuple {
  return {
    resource: { objectType: type, objectId: id },
    relation,
    subject: {
      object: { objectType: subjectType, objectId: subjectId },
      optionalRelation,
    },
  };
}
export function schema(v: number) {
  const eligible = v === 5 ? " & organization->eligible" : "";
  const grant = v >= 2 ? "user | group#member" : "user";
  return `${v >= 4 ? "caveat guest_access(now timestamp, expires_at timestamp, trusted_device bool) {\n now < expires_at && trusted_device\n }" : ""}
 definition user {}
 ${v >= 2 ? "definition group {\n relation member: user\n }" : ""}
 definition organization {
 relation owner: user
 relation member: user
 ${v >= 4 ? "relation suspended: user" : ""}
 ${v === 5 ? "relation everyone: user:*\n permission eligible = everyone - suspended" : ""}
 permission view = (${v === 1 ? "owner + member" : "owner"})${v === 5 ? " & eligible" : ""}
 permission edit = owner${v === 5 ? " & eligible" : ""}
 permission manage = owner${v === 5 ? " & eligible" : ""}
 }
 definition folder {
 relation parent: folder | organization
 relation organization: organization
 relation viewer: ${grant}
 relation editor: ${grant}
 permission view = (viewer + editor + parent->view)${eligible}
 permission edit = (editor + parent->edit)${eligible}
 permission manage = (parent->manage)${eligible}
 }
 definition file {
 relation parent: folder
 relation organization: organization
 relation viewer: ${grant}
 relation editor: ${grant}
 ${v >= 3 ? `relation guest_viewer: user${v >= 4 ? " with guest_access" : ""}` : ""}
 permission view = (viewer + editor + parent->view${v >= 3 ? " + guest_viewer" : ""})${eligible}
 permission edit = (editor + parent->edit)${eligible}
 permission manage = (parent->manage)${eligible}
 }`;
}
export function seed(v: number) {
  const r: Tuple[] = [];
  const add = (...args: Parameters<typeof tuple>) => r.push(tuple(...args));
  add("organization", "acme", "owner", "user", "alice");
  add("organization", "beta", "owner", "user", "eve");
  for (const u of ["bob", "carol", "dave"])
    add("organization", "acme", "member", "user", u);
  if (v === 5)
    for (const o of ["acme", "beta"])
      add("organization", o, "everyone", "user", "*");
  for (const [id, , org, pt, pid] of folders) {
    add("folder", id, "parent", pt, pid);
    add("folder", id, "organization", "organization", org);
  }
  for (const [id, , org, parent] of files) {
    add("file", id, "parent", "folder", parent);
    add("file", id, "organization", "organization", org);
  }
  add("folder", "engineering", "editor", "user", "bob");
  if (v === 1) {
    add("folder", "engineering", "viewer", "user", "carol");
    add("folder", "finance", "editor", "user", "dave");
  } else {
    for (const [g, , members] of groups)
      for (const u of members) add("group", g, "member", "user", u);
    add(
      "folder",
      "engineering",
      "viewer",
      "group",
      "acme-engineering",
      "member",
    );
    add("folder", "finance", "editor", "group", "acme-finance", "member");
    add("folder", "beta-root", "viewer", "group", "beta-reviewers", "member");
  }
  if (v >= 3) {
    const t = tuple("file", "vendor-brief", "guest_viewer", "user", "frank");
    if (v >= 4)
      t.optionalCaveat = {
        caveatName: "guest_access",
        context: { expires_at: "2026-11-01T10:00:00Z" },
      };
    r.push(t);
  }
  return r;
}
export type Scenario = {
  name: string;
  user: string;
  file?: string;
  permission?: string;
  expected: boolean;
  setup?: string;
  list?: boolean;
  admin?: boolean;
};
export const scenarios: Record<number, Scenario[]> = {
  1: [
    {
      name: "Inherited edit across two folders",
      user: "bob",
      file: "architecture",
      permission: "edit",
      expected: true,
    },
    {
      name: "Viewer cannot edit",
      user: "carol",
      file: "roadmap",
      permission: "edit",
      expected: false,
    },
    {
      name: "Other organization is isolated",
      user: "eve",
      file: "budget",
      expected: false,
    },
    {
      name: "Leak: membership opens Finance",
      user: "carol",
      file: "budget",
      expected: false,
    },
  ],
  2: [
    {
      name: "Fixed: Finance is private",
      user: "carol",
      file: "budget",
      expected: false,
    },
    {
      name: "Group grants inherited access",
      user: "carol",
      file: "architecture",
      expected: true,
    },
    {
      name: "Query accessible files",
      user: "carol",
      list: true,
      expected: true,
    },
    {
      name: "Leak: forced stale snapshot",
      user: "carol",
      file: "roadmap",
      setup: "stale",
      expected: false,
    },
  ],
  3: [
    {
      name: "Fixed: revoke then read",
      user: "carol",
      file: "roadmap",
      setup: "revoke",
      expected: false,
    },
    {
      name: "Regrant then immediately read",
      user: "carol",
      file: "architecture",
      setup: "regrant",
      expected: true,
    },
    {
      name: "Guest cannot edit",
      user: "frank",
      file: "vendor-brief",
      permission: "edit",
      expected: false,
    },
    {
      name: "Leak: expired guest still allowed",
      user: "frank",
      file: "vendor-brief",
      setup: "expired",
      expected: false,
    },
  ],
  4: [
    {
      name: "Trusted guest before expiry",
      user: "frank",
      file: "vendor-brief",
      expected: true,
    },
    {
      name: "Fixed: expired guest denied",
      user: "frank",
      file: "vendor-brief",
      setup: "expired",
      expected: false,
    },
    {
      name: "Missing device context fails closed",
      user: "frank",
      file: "vendor-brief",
      setup: "missing",
      expected: false,
    },
    {
      name: "Leak: suspended editor still allowed",
      user: "bob",
      file: "roadmap",
      permission: "edit",
      setup: "suspend",
      expected: false,
    },
  ],
  5: [
    {
      name: "Fixed: suspension defeats both paths",
      user: "bob",
      file: "roadmap",
      permission: "edit",
      setup: "suspend",
      expected: false,
    },
    {
      name: "Other users remain unaffected",
      user: "carol",
      file: "architecture",
      setup: "suspend",
      expected: true,
    },
    {
      name: "Unsuspend restores original grants",
      user: "bob",
      file: "roadmap",
      permission: "edit",
      setup: "unsuspend",
      expected: true,
    },
    {
      name: "Cross-organization suspension denied",
      user: "eve",
      admin: true,
      expected: false,
    },
  ],
};
