const [action, role] = process.argv.slice(2);
const port = process.env.PORT || 4900;
const route =
  action === "reset"
    ? "reset"
    : action === "run"
      ? "scenarios/" + role
      : action === "continue"
        ? "continue"
        : "process/" + role + "/" + action;
const r = await fetch(`http://127.0.0.1:${port}/api/${route}`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ guided: false }),
});
console.log(r.status, await r.text());
if (!r.ok) process.exitCode = 1;
