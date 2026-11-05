import fs from "node:fs";
import YAML from "yaml";
import { schema, seed } from "../src/model.js";
fs.mkdirSync("fixtures", { recursive: true });
for (let v = 1; v <= 5; v++) {
  const relationships = seed(v)
    .map(
      (t) =>
        `${t.resource.objectType}:${t.resource.objectId}#${t.relation}@${t.subject.object.objectType}:${t.subject.object.objectId}${t.subject.optionalRelation ? "#" + t.subject.optionalRelation : ""}${t.optionalCaveat ? "[" + t.optionalCaveat.caveatName + ":" + JSON.stringify(t.optionalCaveat.context) + "]" : ""}`,
    )
    .join("\n");
  const assertions = {
    assertTrue: ["file:architecture#edit@user:bob"],
    assertFalse: ["file:roadmap#edit@user:carol", "file:budget#view@user:eve"],
    ...(v >= 4
      ? { assertCaveated: ["file:vendor-brief#view@user:frank"] }
      : {}),
  };
  fs.writeFileSync(
    `fixtures/v${v}.yaml`,
    YAML.stringify({ schema: schema(v), relationships, assertions }),
  );
}
console.log("Generated five Playground fixtures.");
