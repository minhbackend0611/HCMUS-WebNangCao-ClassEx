const [action, remote, version] = process.argv.slice(2);
if (!['deploy', 'rollback'].includes(action) || !remote || !version) {
  console.error('Usage: npm run lab:release -- <deploy|rollback> <remote> <version>');
  process.exitCode = 1;
} else {
  const port = Number(process.env.SHOPLITE_PORT ?? 4173);
  const response = await fetch(`http://127.0.0.1:${port}/Block10/lab/__deploy`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, remote, version }),
  });
  console.log(JSON.stringify(await response.json(), null, 2));
  if (!response.ok) process.exitCode = 1;
}
