import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { SignJWT, importPKCS8 } from 'jose';
import dotenv from 'dotenv';
import { db, resetDatabaseData } from './db.js';
import {
  serverConfig,
  hashString,
  validateAuthorizeRequest,
  authenticateClient,
  verifyCodeChallenge,
} from './validators.js';
import { telemetry } from '../shared/telemetry.js';

dotenv.config();

const app = express();
const PORT = process.env.AS_PORT || 4000;
const ISSUER = process.env.AS_ISSUER || 'http://localhost:4000';
const AUDIENCE = process.env.API_AUDIENCE || 'wallet-api';
const KEY_ID = process.env.KEY_ID || 'wallet-as-key';

// Load private key for ES256 signing
const privateKeyPem = fs.readFileSync(path.resolve(process.cwd(), 'keys/private.pem'), 'utf-8');
let privateKey;
async function loadKey() {
  privateKey = await importPKCS8(privateKeyPem, 'ES256');
}
loadKey();

// Load JWKS
const jwksJson = fs.readFileSync(path.resolve(process.cwd(), 'keys/jwks.json'), 'utf-8');
const jwks = JSON.parse(jwksJson);

app.use(cors());
app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// 1. JWKS Endpoint (RFC 7517)
app.get('/.well-known/jwks.json', (req, res) => {
  telemetry.record({
    sender: 'Client / Wallet API',
    receiver: 'Wallet AS',
    method: 'GET',
    path: '/.well-known/jwks.json',
    status: 200,
    note: 'Công bố JWKS công khai để Wallet API thẩm định JWT ES256 offline',
    resBody: jwks,
  });
  res.json(jwks);
});

// 2. Authorize Endpoint (RFC 6749 section 4.1 + RFC 7636 PKCE)
app.get('/authorize', (req, res) => {
  const query = req.query;
  const validation = validateAuthorizeRequest(query);

  if (!validation.ok) {
    if (validation.errorType === 'DIRECT_ERROR') {
      // Hiện lỗi trực tiếp tại AS, KHÔNG redirect (Tránh gửi code/thông tin sang URI lạ)
      telemetry.record({
        sender: 'Trình duyệt',
        receiver: 'Wallet AS',
        method: 'GET',
        path: req.originalUrl,
        status: validation.status || 400,
        note: `Chặn lỗi trực tiếp tại AS: ${validation.error} - ${validation.errorDescription}`,
        resBody: { error: validation.error, description: validation.errorDescription },
      });

      return res.status(validation.status || 400).send(`
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <title>Lỗi Ủy Quyền - Wallet AS</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
            .card { background: #1e293b; border: 1px solid #ef4444; border-radius: 12px; padding: 32px; max-width: 500px; width: 90%; box-shadow: 0 10px 25px rgba(0,0,0,0.5); }
            h1 { color: #ef4444; font-size: 20px; margin-top: 0; }
            .badge { display: inline-block; background: rgba(239,68,68,0.2); color: #f87171; padding: 4px 8px; border-radius: 6px; font-family: monospace; font-size: 13px; margin-bottom: 12px; }
            p { color: #94a3b8; font-size: 14px; line-height: 1.6; }
            .note { background: #0f172a; padding: 12px; border-radius: 8px; font-size: 13px; color: #cbd5e1; border-left: 3px solid #ef4444; }
          </style>
        </head>
        <body>
          <div class="card">
            <span class="badge">HTTP 400 Bad Request</span>
            <h1>Yêu cầu ủy quyền không hợp lệ</h1>
            <p><strong>Mã lỗi:</strong> <code>${validation.error}</code></p>
            <p>${validation.errorDescription}</p>
            <div class="note">
              <strong>Nguyên tắc an toàn (RFC 6749):</strong> Khi <code>client_id</code> hoặc <code>redirect_uri</code> không hợp lệ, Authorization Server phải báo lỗi tại chỗ và tuyệt đối không redirect để tránh rò rỉ mã ủy quyền cho kẻ tấn công.
            </div>
          </div>
        </body>
        </html>
      `);
    } else {
      // Redirect về redirect_uri với mã lỗi OAuth và giữ nguyên state
      const redirectUrl = new URL(validation.redirect_uri);
      redirectUrl.searchParams.set('error', validation.error);
      redirectUrl.searchParams.set('error_description', validation.errorDescription);
      if (validation.state) redirectUrl.searchParams.set('state', validation.state);

      telemetry.record({
        sender: 'Wallet AS',
        receiver: 'Trình duyệt',
        method: '302 Redirect',
        path: redirectUrl.toString(),
        status: 302,
        note: `Chuyển hướng báo lỗi: ${validation.error} (${validation.errorDescription})`,
      });

      return res.redirect(redirectUrl.toString());
    }
  }

  telemetry.record({
    sender: 'Trình duyệt',
    receiver: 'Wallet AS',
    method: 'GET',
    path: '/authorize',
    status: 200,
    note: 'Wallet AS đã kiểm tra client_id, redirect_uri, response_type, PKCE S256 và scope; tiếp tục tới đăng nhập/consent',
  });

  // Kiểm tra phiên đăng nhập của Alice tại AS qua cookie as_user
  const currentUserId = req.cookies.as_user;
  if (!currentUserId) {
    // Chưa đăng nhập -> Hiển thị form Login tại AS
    return res.send(renderLoginPage(query));
  }

  // Đã đăng nhập -> Hiển thị form Consent nếu chưa cấp
  return res.send(renderConsentPage(currentUserId, query));
});

// 3. Login tại AS
app.post('/login', (req, res) => {
  const { username, password, return_query } = req.body;
  const query = JSON.parse(return_query || '{}');

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.send(renderLoginPage(query, 'Tên đăng nhập hoặc mật khẩu ví không đúng.'));
  }

  // Lưu session cookie tại AS (HttpOnly)
  res.cookie('as_user', user.id, { httpOnly: true, maxAge: 3600000 });

  telemetry.record({
    sender: 'Trình duyệt',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/login',
    status: 200,
    note: `Người dùng ${user.name} (${user.id}) đăng nhập thành công vào Wallet AS`,
  });

  return res.send(renderConsentPage(user.id, query));
});

// 4. Quyết định Consent (Đồng ý hoặc Từ chối)
app.post('/consent', (req, res) => {
  const { decision, return_query } = req.body;
  const query = JSON.parse(return_query || '{}');
  const userId = req.cookies.as_user;

  if (!userId) {
    return res.redirect('/authorize?' + new URLSearchParams(query).toString());
  }

  const { client_id, redirect_uri, scope, state, code_challenge, code_challenge_method } = query;

  if (decision !== 'approve') {
    // Alice bấm Từ chối -> Redirect 302 access_denied
    const redirectUrl = new URL(redirect_uri);
    redirectUrl.searchParams.set('error', 'access_denied');
    redirectUrl.searchParams.set('error_description', 'Người dùng đã từ chối ủy quyền');
    if (state) redirectUrl.searchParams.set('state', state);

    telemetry.record({
      sender: 'Wallet AS',
      receiver: 'Trình duyệt',
      method: '302 Redirect',
      path: redirectUrl.toString(),
      status: 302,
      note: 'Alice từ chối cấp quyền ví cho Taxi (access_denied)',
    });

    return res.redirect(redirectUrl.toString());
  }

  // Alice bấm Đồng ý -> Lưu consent vào DB & sinh code
  const nowIso = new Date().toISOString();
  db.prepare(`
    INSERT INTO consents (user_id, client_id, scope, granted_at)
    VALUES (?, ?, ?, ?)
  `).run(userId, client_id, scope, nowIso);

  // Sinh Authorization Code 32 bytes ngẫu nhiên URL-safe
  const code = crypto.randomBytes(32).toString('base64url');
  const codeHash = hashString(code);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + serverConfig.authCodeTtl;

  db.prepare(`
    INSERT INTO auth_codes (code_hash, client_id, user_id, redirect_uri, scope, code_challenge, code_challenge_method, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(codeHash, client_id, userId, redirect_uri, scope, code_challenge || '', code_challenge_method || 'S256', expiresAt);

  const redirectUrl = new URL(redirect_uri);
  redirectUrl.searchParams.set('code', code);
  if (state) redirectUrl.searchParams.set('state', state);

  telemetry.record({
    sender: 'Wallet AS',
    receiver: 'Trình duyệt',
    method: '302 Redirect',
    path: `/cb?code=${code.substring(0, 8)}...&state=${state}`,
    status: 302,
    note: `AS cấp Authorization Code sống ${serverConfig.authCodeTtl}s cho ${client_id}, redirect về client`,
  });

  return res.redirect(redirectUrl.toString());
});

// 5. Token Endpoint (RFC 6749 section 4.1.3, 4.4, 6)
app.post('/token', async (req, res) => {
  const clientAuth = authenticateClient(req);
  if (!clientAuth.ok) {
    telemetry.record({
      sender: 'Taxi Server / Client',
      receiver: 'Wallet AS',
      method: 'POST',
      path: '/token',
      status: clientAuth.status,
      note: `Xác thực client thất bại: ${clientAuth.error} (${clientAuth.errorDescription})`,
      resBody: { error: clientAuth.error, error_description: clientAuth.errorDescription },
    });
    return res.status(clientAuth.status).json({
      error: clientAuth.error,
      error_description: clientAuth.errorDescription,
    });
  }

  const client = clientAuth.client;
  const { grant_type, code, redirect_uri, code_verifier, refresh_token, scope } = req.body;

  // A. GRANT TYPE: AUTHORIZATION CODE
  if (grant_type === 'authorization_code') {
    if (!code || !redirect_uri || (serverConfig.isHardened && !code_verifier)) {
      return res.status(400).json({ error: 'invalid_request', error_description: 'Missing code, redirect_uri, or code_verifier' });
    }

    const codeHash = hashString(code);
    const authCode = db.prepare('SELECT * FROM auth_codes WHERE code_hash = ?').get(codeHash);

    if (!authCode) {
      telemetry.record({
        sender: 'Taxi Server',
        receiver: 'Wallet AS',
        method: 'POST',
        path: '/token',
        status: 400,
        note: 'Đổi code thất bại: Authorization code không tồn tại',
        resBody: { error: 'invalid_grant' },
      });
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Authorization code not found' });
    }

    // Kiểm tra Code Replay (RFC 6749 mục 4.1.2)
    if (serverConfig.isHardened && authCode.used_at) {
      // Code đã dùng xuất hiện lại -> Thu hồi khẩn cấp token family đã cấp từ code đó
      if (authCode.issued_family_id) {
        db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE family_id = ?').run(
          Math.floor(Date.now() / 1000),
          authCode.issued_family_id
        );
      }
      telemetry.record({
        sender: 'Taxi Server',
        receiver: 'Wallet AS',
        method: 'POST',
        path: '/token',
        status: 400,
        note: 'PHÁT HIỆN TẤN CÔNG CODE REPLAY: Code đã dùng được đem đổi lần 2. Đã thu hồi toàn bộ token liên quan!',
        resBody: { error: 'invalid_grant' },
      });
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Authorization code already used. Revoking issued tokens.' });
    }

    const now = Math.floor(Date.now() / 1000);
    if (serverConfig.isHardened && now > authCode.expires_at) {
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Authorization code expired' });
    }

    if (serverConfig.isHardened && authCode.client_id !== client.client_id) {
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Client ID mismatch for this authorization code' });
    }

    if (serverConfig.isHardened && authCode.redirect_uri !== redirect_uri) {
      return res.status(400).json({ error: 'invalid_grant', error_description: 'redirect_uri mismatch' });
    }

    // Kiểm tra PKCE
    if (serverConfig.isHardened && authCode.code_challenge) {
      const isPkceValid = verifyCodeChallenge(code_verifier, authCode.code_challenge);
      if (!isPkceValid) {
        return res.status(400).json({ error: 'invalid_grant', error_description: 'PKCE code_verifier verification failed' });
      }
    }

    // Atomic Transaction: Đánh dấu code đã dùng và phát hành tokens
    const familyId = 'fam_' + crypto.randomBytes(8).toString('hex');
    let refreshToken = null;

    const exchangeTx = db.transaction(() => {
      const updateResult = db.prepare(`
        UPDATE auth_codes
        SET used_at = ?, issued_family_id = ?
        WHERE code_hash = ? AND used_at IS NULL
      `).run(now, familyId, codeHash);

      if (serverConfig.isHardened && updateResult.changes === 0) {
        throw new Error('CONCURRENCY_ERROR');
      }

      // Phát refresh token nếu scope có offline_access
      if (authCode.scope.includes('offline_access')) {
        refreshToken = 'rt_' + crypto.randomBytes(32).toString('base64url');
        const rtHash = hashString(refreshToken);
        const rtExpiresAt = now + serverConfig.refreshTokenTtl;

        db.prepare(`
          INSERT INTO refresh_tokens (token_hash, family_id, client_id, user_id, scope, expires_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(rtHash, familyId, client.client_id, authCode.user_id, authCode.scope, rtExpiresAt);
      }
    });

    try {
      exchangeTx();
    } catch (e) {
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Code exchange race condition or replay detected' });
    }

    // Ký JWT Access Token ES256
    const accessToken = await new SignJWT({
      iss: ISSUER,
      aud: AUDIENCE,
      sub: authCode.user_id,
      client_id: client.client_id,
      scope: authCode.scope,
      principal_type: 'user',
    })
      .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: KEY_ID })
      .setIssuedAt(now)
      .setExpirationTime(now + serverConfig.accessTokenTtl)
      .sign(privateKey);

    const tokenResponse = {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: serverConfig.accessTokenTtl,
      scope: authCode.scope,
    };
    if (refreshToken) tokenResponse.refresh_token = refreshToken;

    telemetry.record({
      sender: 'Wallet AS',
      receiver: 'Taxi Server',
      method: 'POST /token response',
      path: '/token',
      status: 200,
      note: `AS phát hành JWT ES256 (sống ${serverConfig.accessTokenTtl}s) và Refresh Token cho ${client.client_id}`,
      resBody: tokenResponse,
    });

    return res.json(tokenResponse);
  }

  // B. GRANT TYPE: REFRESH TOKEN (Rotation & Reuse Detection)
  if (grant_type === 'refresh_token') {
    if (!refresh_token) {
      return res.status(400).json({ error: 'invalid_request', error_description: 'Missing refresh_token' });
    }

    const rtHash = hashString(refresh_token);
    const existingToken = db.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?').get(rtHash);

    if (!existingToken) {
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Refresh token not found' });
    }

    if (serverConfig.isHardened && existingToken.client_id !== client.client_id) {
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Refresh token was issued to a different client' });
    }

    const now = Math.floor(Date.now() / 1000);

    // Reuse Detection: Token đã từng được xoay (replaced_by IS NOT NULL)
    if (serverConfig.isHardened && existingToken.replaced_by) {
      db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE family_id = ?').run(now, existingToken.family_id);

      telemetry.record({
        sender: 'Taxi Server',
        receiver: 'Wallet AS',
        method: 'POST',
        path: '/token',
        status: 400,
        note: 'CẢNH BÁO REUSE DETECTION: Refresh Token cũ đã bị xoay xuất hiện lại. Đã thu hồi toàn bộ token family!',
        resBody: { error: 'invalid_grant' },
      });

      return res.status(400).json({ error: 'invalid_grant', error_description: 'Refresh token reuse detected. Revoking entire token family.' });
    }

    if (serverConfig.isHardened && (existingToken.revoked_at || now > existingToken.expires_at)) {
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Refresh token expired or revoked' });
    }

    // Kiểm tra user consent còn hiệu lực
    const consent = db.prepare(`
      SELECT * FROM consents
      WHERE user_id = ? AND client_id = ? AND revoked_at IS NULL
    `).get(existingToken.user_id, client.client_id);

    if (serverConfig.isHardened && !consent) {
      return res.status(400).json({ error: 'invalid_grant', error_description: 'User consent was revoked' });
    }

    // Refresh Token Rotation: Cấp RT mới và đánh dấu RT cũ replaced_by
    const newRefreshToken = 'rt_' + crypto.randomBytes(32).toString('base64url');
    const newRtHash = hashString(newRefreshToken);
    const newExpiresAt = now + serverConfig.refreshTokenTtl;

    const rotationTx = db.transaction(() => {
      // Thêm token mới cùng family_id
      db.prepare(`
        INSERT INTO refresh_tokens (token_hash, family_id, client_id, user_id, scope, expires_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(newRtHash, existingToken.family_id, client.client_id, existingToken.user_id, existingToken.scope, newExpiresAt);

      // Đánh dấu token cũ đã bị thay thế
      db.prepare(`
        UPDATE refresh_tokens
        SET replaced_by = ?, revoked_at = ?
        WHERE token_hash = ?
      `).run(newRtHash, now, rtHash);
    });

    rotationTx();

    // Sinh JWT Access Token mới
    const newAccessToken = await new SignJWT({
      iss: ISSUER,
      aud: AUDIENCE,
      sub: existingToken.user_id,
      client_id: client.client_id,
      scope: existingToken.scope,
      principal_type: 'user',
    })
      .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: KEY_ID })
      .setIssuedAt(now)
      .setExpirationTime(now + serverConfig.accessTokenTtl)
      .sign(privateKey);

    const tokenResponse = {
      access_token: newAccessToken,
      token_type: 'Bearer',
      expires_in: serverConfig.accessTokenTtl,
      refresh_token: newRefreshToken,
      scope: existingToken.scope,
    };

    telemetry.record({
      sender: 'Wallet AS',
      receiver: 'Taxi Server',
      method: 'POST /token response (Refresh)',
      path: '/token',
      status: 200,
      note: `Xoay vòng token thành công: Phát JWT mới + Refresh Token thế hệ mới`,
      resBody: tokenResponse,
    });

    return res.json(tokenResponse);
  }

  // C. GRANT TYPE: CLIENT CREDENTIALS (taxi-m2m)
  if (grant_type === 'client_credentials') {
    const allowedGrants = JSON.parse(client.allowed_grants || '[]');
    if (!allowedGrants.includes('client_credentials')) {
      return res.status(400).json({ error: 'unauthorized_client', error_description: 'Client not allowed client_credentials grant' });
    }

    const allowedScopes = JSON.parse(client.allowed_scopes || '[]');
    const reqScope = scope || allowedScopes[0] || '';
    if (scope && !allowedScopes.includes(scope)) {
      return res.status(400).json({ error: 'invalid_scope', error_description: 'Requested scope not permitted for client_credentials' });
    }

    const now = Math.floor(Date.now() / 1000);
    const m2mToken = await new SignJWT({
      iss: ISSUER,
      aud: AUDIENCE,
      sub: client.client_id,
      client_id: client.client_id,
      scope: reqScope,
      principal_type: 'client',
    })
      .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: KEY_ID })
      .setIssuedAt(now)
      .setExpirationTime(now + serverConfig.accessTokenTtl)
      .sign(privateKey);

    const response = {
      access_token: m2mToken,
      token_type: 'Bearer',
      expires_in: serverConfig.accessTokenTtl,
      scope: reqScope,
    };

    return res.json(response);
  }

  return res.status(400).json({ error: 'unsupported_grant_type', error_description: `Grant type ${grant_type} is not supported` });
});

// 6. Admin API: Thay đổi nhanh TTL & Hardening mode & Reset
app.post('/admin/config', (req, res) => {
  if (req.body.authCodeTtl !== undefined) serverConfig.authCodeTtl = Number(req.body.authCodeTtl);
  if (req.body.accessTokenTtl !== undefined) serverConfig.accessTokenTtl = Number(req.body.accessTokenTtl);
  if (req.body.refreshTokenTtl !== undefined) serverConfig.refreshTokenTtl = Number(req.body.refreshTokenTtl);
  if (req.body.isHardened !== undefined) serverConfig.isHardened = Boolean(req.body.isHardened);

  res.json({ success: true, config: serverConfig });
});

app.post('/admin/reset', (req, res) => {
  resetDatabaseData();
  res.clearCookie('as_user');
  res.json({ success: true, message: 'Wallet AS runtime data reset successfully' });
});

app.get('/admin/state', (req, res) => {
  const codes = db.prepare('SELECT COUNT(*) as count FROM auth_codes').get().count;
  const tokens = db.prepare('SELECT COUNT(*) as count FROM refresh_tokens').get().count;
  const consents = db.prepare('SELECT COUNT(*) as count FROM consents').get().count;
  res.json({ config: serverConfig, stats: { codes, tokens, consents } });
});

// Helper HTML View Renders
function renderLoginPage(query, errorMsg = '') {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>Đăng nhập Ví Wallet</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
        .box { background: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 36px; width: 380px; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.5); }
        .logo { font-size: 28px; font-weight: 700; color: #38bdf8; margin-bottom: 8px; display: flex; align-items: center; gap: 8px; }
        p { color: #94a3b8; font-size: 14px; margin-bottom: 24px; }
        label { display: block; font-size: 13px; font-weight: 500; color: #cbd5e1; margin-bottom: 6px; }
        input[type="text"], input[type="password"] { width: 100%; box-sizing: border-box; background: #0f172a; border: 1px solid #475569; border-radius: 8px; padding: 10px 14px; color: #fff; font-size: 14px; margin-bottom: 16px; }
        input:focus { outline: none; border-color: #38bdf8; ring: 2px solid #0284c7; }
        button { width: 100%; background: #0284c7; hover: #0369a1; color: white; border: none; padding: 12px; border-radius: 8px; font-weight: 600; font-size: 15px; cursor: pointer; transition: background 0.2s; }
        button:hover { background: #0369a1; }
        .error { background: rgba(239,68,68,0.15); border: 1px solid #ef4444; color: #fca5a5; padding: 10px; border-radius: 8px; font-size: 13px; margin-bottom: 16px; }
        .quick-hint { margin-top: 20px; padding: 10px; background: rgba(56,189,248,0.1); border-radius: 8px; font-size: 12px; color: #7dd3fc; }
      </style>
    </head>
    <body>
      <div class="box">
        <div class="logo">🛡️ Wallet AS</div>
        <p>Đăng nhập tài khoản ví để tiếp tục ủy quyền dịch vụ Taxi</p>
        ${errorMsg ? `<div class="error">${errorMsg}</div>` : ''}
        <form method="POST" action="/login">
          <input type="hidden" name="return_query" value="${escapeHtml(JSON.stringify(query))}">
          <label>Tài khoản ví:</label>
          <input type="text" name="username" value="alice@wallet.example" required>
          <label>Mật khẩu ví:</label>
          <input type="password" name="password" value="alice123" required>
          <button type="submit">Đăng nhập</button>
        </form>
        <div class="quick-hint">
          💡 <strong>Tài khoản mẫu:</strong><br>
          Alice: <code>alice@wallet.example</code> / <code>alice123</code><br>
          Bob: <code>bob@wallet.example</code> / <code>bob123</code>
        </div>
      </div>
    </body>
    </html>
  `;
}

function renderConsentPage(userId, query) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  const requestedScopes = (query.scope || '').split(' ');

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>Cấp Quyền Cho Ứng Dụng - Wallet AS</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
        .box { background: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 36px; width: 440px; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.5); }
        .logo { font-size: 26px; font-weight: 700; color: #38bdf8; margin-bottom: 8px; }
        .user-tag { background: #334155; padding: 4px 10px; border-radius: 12px; font-size: 13px; color: #cbd5e1; display: inline-block; margin-bottom: 16px; }
        h2 { font-size: 18px; margin: 12px 0; color: #f1f5f9; }
        .scope-list { background: #0f172a; border-radius: 8px; padding: 12px 16px; margin-bottom: 24px; border: 1px solid #1e293b; }
        .scope-item { display: flex; align-items: flex-start; gap: 10px; padding: 8px 0; border-bottom: 1px solid #1e293b; font-size: 13px; }
        .scope-item:last-child { border-bottom: none; }
        .actions { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        button { border: none; padding: 12px; border-radius: 8px; font-weight: 600; font-size: 14px; cursor: pointer; transition: all 0.2s; }
        .btn-approve { background: #10b981; color: white; }
        .btn-approve:hover { background: #059669; }
        .btn-deny { background: #334155; color: #cbd5e1; }
        .btn-deny:hover { background: #ef4444; color: white; }
        .note { font-size: 12px; color: #64748b; margin-top: 16px; text-align: center; }
      </style>
    </head>
    <body>
      <div class="box">
        <div class="logo">🛡️ Ủy Quyền Wallet</div>
        <div class="user-tag">👤 Đang đăng nhập: <strong>${user ? user.name : userId}</strong></div>
        <h2>Ứng dụng <strong>Taxi Web</strong> đang xin quyền truy cập ví của bạn:</h2>
        
        <div class="scope-list">
          ${requestedScopes.map((s) => `
            <div class="scope-item">
              <span style="color: #38bdf8;">✓</span>
              <div>
                <strong>${s}</strong>: 
                <span style="color: #94a3b8;">${
                  s === 'wallet:read' ? 'Xem số dư ví điện tử của bạn' :
                  s === 'wallet:charge' ? 'Tự động trừ tiền chuyến đi' :
                  s === 'offline_access' ? 'Duy trì kết nối khi bạn không mở app (Refresh token)' : s
                }</span>
              </div>
            </div>
          `).join('')}
        </div>

        <form method="POST" action="/consent">
          <input type="hidden" name="return_query" value="${escapeHtml(JSON.stringify(query))}">
          <div class="actions">
            <button type="submit" name="decision" value="deny" class="btn-deny">Từ chối</button>
            <button type="submit" name="decision" value="approve" class="btn-approve">Đồng ý cấp quyền</button>
          </div>
        </form>

        <div class="note">
          🔒 Taxi sẽ không bao giờ nhìn thấy mật khẩu ví của bạn. Bạn có thể gỡ quyền bất kỳ lúc nào.
        </div>
      </div>
    </body>
    </html>
  `;
}

function escapeHtml(str) {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

app.listen(PORT, () => {
  console.log(`🛡️ Wallet Authorization Server running at http://localhost:${PORT}`);
  console.log(`   - JWKS endpoint: http://localhost:${PORT}/.well-known/jwks.json`);
});
