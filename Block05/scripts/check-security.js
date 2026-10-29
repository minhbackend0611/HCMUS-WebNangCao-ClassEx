import 'dotenv/config';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { decodeJwt } from 'jose';

const as = process.env.AS_ISSUER || 'http://localhost:4000';
const app = `http://localhost:${process.env.TAXI_APP_PORT || 4003}`;
const secret = process.env.TAXI_CLIENT_SECRET;
if (!secret) throw new Error('Missing TAXI_CLIENT_SECRET; run npm run generate-keys');
const json = { 'Content-Type': 'application/json' };
const post = (url, data, headers = {}) => fetch(url, { method: 'POST', headers: { ...json, ...headers }, body: JSON.stringify(data), redirect: 'manual' });
const token = (data) => fetch(`${as}/token`, {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + Buffer.from(`taxi-web:${secret}`).toString('base64') },
  body: new URLSearchParams(data),
});

async function main() {
  await post(`${as}/admin/config`, { isHardened: true, authCodeTtl: 60, accessTokenTtl: 120 });
  await post(`${as}/admin/reset`, {});
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const query = { client_id: 'taxi-web', response_type: 'code', redirect_uri: 'http://localhost:4002/cb', scope: 'wallet:read wallet:charge offline_access', state: crypto.randomBytes(16).toString('base64url'), code_challenge: challenge, code_challenge_method: 'S256' };

  let res = await post(`${as}/consent`, { decision: 'approve', user_id: 'u_alice', return_query: query });
  assert.equal(res.status, 401, 'Consent không có phiên phải bị từ chối');
  res = await post(`${as}/consent`, { decision: 'approve', user_id: 'u_alice', return_query: query }, { Cookie: 'as_user=u_alice' });
  assert.equal(res.status, 401, 'Cookie giả không được xác thực');
  console.log('PASS: consent không đăng nhập và cookie giả bị từ chối');

  res = await post(`${as}/api/wallet/login`, { username: 'alice@wallet.example', password: 'alice123', return_query: query });
  assert.equal(res.status, 200, 'Đăng nhập ví thất bại');
  const cookie = res.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie, 'AS không đặt cookie phiên');
  res = await post(`${as}/consent`, { decision: 'approve', return_query: { ...query, redirect_uri: 'http://evil.example/cb', scope: 'wallet:admin' } }, { Cookie: cookie });
  assert.equal(res.status, 200, 'Consent hợp lệ thất bại');
  const consent = await res.json();
  const redirected = new URL(consent.redirect_uri);
  assert.equal(redirected.origin + redirected.pathname, query.redirect_uri, 'Redirect URI đã bị thay đổi');

  res = await token({ grant_type: 'authorization_code', code: consent.code, redirect_uri: query.redirect_uri, code_verifier: verifier });
  assert.equal(res.status, 200, 'Đổi code thất bại');
  const grant = await res.json();
  assert.equal(decodeJwt(grant.access_token).scope, query.scope, 'Scope tại consent đã bị thay đổi');
  console.log('PASS: thay redirect URI và scope tại consent không đổi yêu cầu đã lưu');
  res = await token({ grant_type: 'refresh_token', refresh_token: grant.refresh_token, scope: 'wallet:admin' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid_scope');
  res = await token({ grant_type: 'refresh_token', refresh_token: grant.refresh_token, scope: 'wallet:read' });
  assert.equal(res.status, 200, 'Refresh với scope hẹp hơn thất bại');
  const narrowed = await res.json();
  assert.equal(decodeJwt(narrowed.access_token).scope, 'wallet:read');
  console.log('PASS: refresh xin scope vượt quyền nhận invalid_scope');

  res = await post(`${as}/api/wallet/consents/revoke`, { client_id: 'taxi-web', user_id: 'u_alice' });
  assert.equal(res.status, 401, 'Gỡ quyền không đăng nhập phải bị từ chối');
  res = await post(`${as}/api/wallet/consents/revoke`, { client_id: 'taxi-web' }, { Cookie: cookie });
  assert.equal(res.status, 200, 'Gỡ quyền khi đã đăng nhập thất bại');
  res = await token({ grant_type: 'refresh_token', refresh_token: narrowed.refresh_token });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid_grant');
  console.log('PASS: gỡ quyền yêu cầu đăng nhập; refresh sau gỡ bị từ chối');

  res = await post(`${app}/api/security-tests/client-credentials`, {});
  assert.equal(res.status, 200, 'Kiểm tra M2M không chạy được');
  const m2m = await res.json();
  assert.equal(m2m.grant.status, 200);
  assert.equal(m2m.grant.refresh_token_issued, false);
  assert.equal(m2m.rates.status, 200);
  assert.equal(m2m.forbidden_scope.body.error, 'invalid_scope');
  assert.equal(m2m.charge_attempt.status, 403);
  console.log('PASS: M2M đọc rates, không có refresh token và không được trừ tiền');
}

main().catch(error => { console.error('FAIL:', error.message); process.exitCode = 1; });
