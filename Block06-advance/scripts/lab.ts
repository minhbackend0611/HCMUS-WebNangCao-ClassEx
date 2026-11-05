import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
const children: ReturnType<typeof spawn>[] = [];
function run(cmd: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: "inherit" });
    p.once("exit", (c) =>
      c === 0 ? resolve() : reject(Error(`${cmd} exited ${c}`)),
    );
    p.once("error", reject);
  });
}
function start(cmd: string, args: string[]) {
  const p = spawn(cmd, args, { stdio: "inherit", env: process.env });
  children.push(p);
  return p;
}
const open = (port: number) =>
  new Promise<boolean>((resolve) => {
    const s = net.connect(port, "127.0.0.1");
    s.once("connect", () => {
      s.destroy();
      resolve(true);
    });
    s.once("error", () => resolve(false));
  });
fs.mkdirSync(".runtime", { recursive: true });
const npmCli = process.env.npm_execpath;
if (!npmCli) throw Error("Start the lab with npm run lab.");
await run(process.execPath, [npmCli, "run", "build"]);
await run(process.execPath, [npmCli, "run", "fixtures"]);
if (await open(5432)) {
  console.log(
    "Using existing PostgreSQL at localhost:5432 (dedicated minidrive/spicedb databases).",
  );
  const result = spawnSync(
    "psql",
    [
      "postgres",
      "-Atc",
      "SELECT rolname FROM pg_roles WHERE rolname IN ('minidrive','spicedb')",
    ],
    { encoding: "utf8" },
  );
  if (result.status !== 0)
    throw Error(
      "Existing PostgreSQL requires setup: run infra/init.sql with an administrator, or configure DATABASE_URL.",
    );
  if (
    !result.stdout.includes("minidrive") &&
    !result.stdout.includes("spicedb")
  )
    await run("psql", [
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      "infra/init.sql",
    ]);
  if (!(await open(50051))) {
    if (!fs.existsSync(".runtime/spicedb")) {
      const os = process.platform === "darwin" ? "darwin" : "linux";
      const arch = process.arch === "arm64" ? "arm64" : "amd64";
      await run("curl", [
        "--http1.1",
        "-fL",
        "--retry",
        "3",
        `https://github.com/authzed/spicedb/releases/download/v1.57.0/spicedb_1.57.0_${os}_${arch}.tar.gz`,
        "-o",
        ".runtime/spicedb-download.tar.gz",
      ]);
      await run("tar", [
        "-xzf",
        ".runtime/spicedb-download.tar.gz",
        "-C",
        ".runtime",
      ]);
    }
    const db =
      process.env.SPICEDB_DATABASE_URL ||
      "postgres://spicedb:spicedb-dev@localhost:5432/spicedb?sslmode=disable";
    await run(".runtime/spicedb", [
      "migrate",
      "head",
      "--datastore-engine=postgres",
      `--datastore-conn-uri=${db}`,
    ]);
    start(".runtime/spicedb", [
      "serve",
      "--grpc-addr=127.0.0.1:50051",
      "--metrics-addr=127.0.0.1:9090",
      "--telemetry-endpoint=",
      "--grpc-preshared-key=local-lab-secret",
      "--datastore-engine=postgres",
      `--datastore-conn-uri=${db}`,
    ]);
  }
  await run("docker", ["compose", "up", "-d", "playground"]);
} else await run("docker", ["compose", "up", "-d"]);
let ready = false;
for (let i = 0; i < 60; i++) {
  if (await open(50051)) {
    ready = true;
    break;
  }
  await new Promise((r) => setTimeout(r, 1000));
}
if (!ready) throw Error("SpiceDB did not start. Check docker compose logs.");
const app = start("node", ["--import", "tsx", "src/server.ts"]);
app.once("exit", () => {
  for (const p of children) if (p !== app) p.kill("SIGTERM");
});
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    for (const p of children) p.kill("SIGTERM");
    process.exit();
  });
