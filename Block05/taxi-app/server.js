import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decodeJwt } from 'jose';
import { telemetry } from '../shared/telemetry.js';
import 'dotenv/config';

const app = express();
const PORT = process.env.TAXI_APP_PORT || 4003;
const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const BLOCK05_DIR = path.resolve(APP_DIR, '..');
const WALLET_AS_URL = process.env.AS_ISSUER || 'http://localhost:4000';
const WALLET_API_URL = 'http://localhost:' + (process.env.API_PORT || 4001);
let activeSecurityRun = null;
let verificationRunning = false;

function isLocalRequest(req) {
  const address = req.socket.remoteAddress || '';
  const local = address === '127.0.0.1' || address === '::1' || address.startsWith('::ffff:127.');
  const origin = req.get('Origin');
  return local && (!origin || origin === 'http://localhost:4003' || origin === 'http://127.0.0.1:4003');
}

app.use(cors());
app.use(express.json());
app.use(express.static(path.resolve(process.cwd(), 'taxi-app/public')));

app.get('/presentation', (req, res) => {
  res.sendFile(path.resolve(BLOCK05_DIR, 'REPORT.html'));
});

// Webhook nhận log sự kiện từ các tiến trình khác (Wallet AS :4000, Wallet API :4001, Taxi Server :4002)
app.post('/api/telemetry', (req, res) => {
  telemetry.record(req.body, false); // false = không forward ngược lại tránh loop
  res.json({ ok: true });
});

app.post('/api/telemetry/clear', (req, res) => {
  telemetry.clear(false);
  res.json({ ok: true });
});

// Run the existing CLI attack suite from the web dashboard. The suite itself
// owns the baseline/hardened setup and writes its evidence file as usual.
app.post('/api/security-tests/run', (req, res) => {
  if (!isLocalRequest(req)) {
    return res.status(403).json({ error: 'Security tools are available only from this machine' });
  }
  const mode = req.body?.mode;
  if (!['before', 'after'].includes(mode)) {
    return res.status(400).json({ error: 'mode must be before or after' });
  }
  if (activeSecurityRun || verificationRunning) {
    return res.status(409).json({ error: 'A security suite is already running' });
  }

  const scenario = req.body?.scenario ? String(req.body.scenario) : null;

  const script = path.join(BLOCK05_DIR, 'attack-suite', 'run-attacks.js');
  const args = [script, '--mode=' + mode];
  if (scenario) {
    args.push('--scenario=' + scenario);
  }

  const child = spawn(process.execPath, args, {
    cwd: BLOCK05_DIR,
    env: { ...process.env, PORT: 'test-runner' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  activeSecurityRun = child;

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.flushHeaders();

  const forward = (chunk) => {
    if (!res.destroyed && !res.writableEnded) res.write(chunk);
  };
  child.stdout.on('data', forward);
  child.stderr.on('data', forward);
  child.once('error', (error) => {
    forward('\n[WEB_RUNNER_ERROR] ' + error.message + '\n');
    if (!res.writableEnded) res.end();
    activeSecurityRun = null;
  });
  child.once('close', (code) => {
    forward('\n[WEB_RUNNER_EXIT] ' + code + '\n');
    if (!res.writableEnded) res.end();
    activeSecurityRun = null;
  });
});

// Additional checks run the real services and reset the lab AS state.
app.post('/api/security-tests/verify', (req, res) => {
  if (!isLocalRequest(req)) return res.status(403).json({ error: 'local_only' });
  if (activeSecurityRun || verificationRunning) return res.status(409).json({ error: 'A security run is already active' });
  verificationRunning = true;
  const child = spawn(process.execPath, [path.join(BLOCK05_DIR, 'scripts', 'check-security.js')], {
    cwd: BLOCK05_DIR, env: process.env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const collect = chunk => { output = (output + chunk.toString()).slice(-20000); };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  child.once('error', error => {
    verificationRunning = false;
    if (!res.headersSent) res.status(500).json({ ok: false, output: error.message });
  });
  child.once('close', code => {
    verificationRunning = false;
    if (!res.headersSent) res.status(code === 0 ? 200 : 500).json({ ok: code === 0, output });
  });
});

// Exercise the optional machine-to-machine grant without ever sending its
// client secret or access token to browser JavaScript.
app.post('/api/security-tests/client-credentials', async (req, res) => {
  if (!isLocalRequest(req)) {
    return res.status(403).json({ error: 'Security tools are available only from this machine' });
  }
  if (activeSecurityRun) {
    return res.status(409).json({ error: 'Wait for the attack suite to finish first' });
  }

  try {
  const clientId = 'taxi-m2m';
  const clientSecret = process.env.TAXI_M2M_CLIENT_SECRET;
  if (!clientSecret) throw new Error('Missing TAXI_M2M_CLIENT_SECRET in .env');
  const basic = 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64');
  const tokenResponse = await fetch(WALLET_AS_URL + '/token', {
    method: 'POST',
    headers: {
      Authorization: basic,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      scope: 'rates:read',
    }),
  });
  const token = await tokenResponse.json();
  if (!tokenResponse.ok || !token.access_token) {
    return res.status(502).json({
      error: 'client_credentials_failed',
      token: { status: tokenResponse.status, error: token.error || 'token_error' },
    });
  }

  const claims = decodeJwt(token.access_token);
  const ratesResponse = await fetch(WALLET_API_URL + '/public/rates', {
    headers: { Authorization: 'Bearer ' + token.access_token },
  });
  const rates = await ratesResponse.json();

  const forbiddenScopeResponse = await fetch(WALLET_AS_URL + '/token', {
    method: 'POST',
    headers: {
      Authorization: basic,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      scope: 'wallet:charge',
    }),
  });
  const forbiddenScope = await forbiddenScopeResponse.json();

  const chargeResponse = await fetch(WALLET_API_URL + '/wallet/charges', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token.access_token,
      'Idempotency-Key': 'm2m-denied-' + Date.now(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ amount: 1, trip_id: 'm2m-denied' }),
  });
  const charge = await chargeResponse.json();

  return res.json({
    grant: {
      status: tokenResponse.status,
      scope: token.scope,
      principal_type: claims.principal_type,
      sub: claims.sub,
      expires_in: token.expires_in,
      refresh_token_issued: Boolean(token.refresh_token),
    },
    rates: { status: ratesResponse.status, body: rates },
    forbidden_scope: { status: forbiddenScopeResponse.status, body: forbiddenScope },
    charge_attempt: { status: chargeResponse.status, body: charge },
  });
  } catch (error) {
    console.error('Client Credentials web check failed:', error);
    return res.status(502).json({ error: 'wallet_services_unavailable', message: error.message });
  }
});

// Server-Sent Events (SSE) endpoint để truyền trực tiếp traffic log về Live Protocol Inspector trên Browser
app.get('/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  // Gửi gói keep-alive đầu tiên
  res.write(': connected\n\n');

  // Gửi toàn bộ lịch sử sự kiện đã ghi nhận cho trình duyệt
  const recentEvents = telemetry.getRecent();
  for (const ev of recentEvents) {
    res.write(`data: ${JSON.stringify(ev)}\n\n`);
  }

  const listener = (event) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  const clearListener = () => {
    res.write(`data: ${JSON.stringify({ type: 'CLEAR' })}\n\n`);
  };

  telemetry.on('event', listener);
  telemetry.on('cleared', clearListener);

  req.on('close', () => {
    telemetry.off('event', listener);
    telemetry.off('cleared', clearListener);
  });
});

app.listen(PORT, () => {
  console.log(`🖥️ Taxi App Demo UI & Live Protocol Inspector running at http://localhost:${PORT}`);
});
