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
const privateKeyPem = fs.readFileSync(path.resolve(process.cwd(), process.env.AS_PRIVATE_KEY_PATH || 'keys/private.pem'), 'utf-8');
let privateKey;
async function loadKey() {
  privateKey = await importPKCS8(privateKeyPem, 'ES256');
}
loadKey();

// Load JWKS
const jwksJson = fs.readFileSync(path.resolve(process.cwd(), 'keys/jwks.json'), 'utf-8');
const jwks = JSON.parse(jwksJson);

app.use(cors({ origin: true, credentials: true }));
app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

const labOrigins = new Set(['http://localhost:4000', 'http://localhost:4003', 'http://127.0.0.1:4000', 'http://127.0.0.1:4003']);
app.use((req, res, next) => {
  const origin = req.get('Origin');
  if (origin && !labOrigins.has(origin)) return res.status(403).json({ error: 'origin_not_allowed' });
  next();
});
app.use('/admin', (req, res, next) => {
  const address = req.socket.remoteAddress || '';
  if (address !== '127.0.0.1' && address !== '::1' && !address.startsWith('::ffff:127.')) {
    return res.status(403).json({ error: 'local_only' });
  }
  next();
});

// Opaque, server-side lab sessions. Authorization parameters are retained on
// the server after validation, so a consent form cannot replace them.
const walletSessions = new Map();
function getWalletSession(req) {
  const session = walletSessions.get(req.cookies.as_session);
  if (!session || session.expiresAt <= Date.now()) return null;
  return session;
}
function createWalletSession(res, userId, pending = null) {
  const id = crypto.randomBytes(32).toString('base64url');
  walletSessions.set(id, { userId, pending, expiresAt: Date.now() + 3600000 });
  res.cookie('as_session', id, { httpOnly: true, sameSite: 'lax', maxAge: 3600000 });
}
function validatedLoginQuery(raw) {
  try {
    const query = typeof raw === 'object' && raw ? raw : JSON.parse(raw || '{}');
    const normalized = { ...query, response_type: query.response_type || 'code' };
    return validateAuthorizeRequest(normalized).ok ? normalized : null;
  } catch { return null; }
}

// 1. JWKS Endpoint (RFC 7517)
app.get('/.well-known/jwks.json', (req, res) => {
  telemetry.record({
    sender: 'Taxi Server / API',
    receiver: 'Wallet AS',
    method: 'GET',
    path: '/.well-known/jwks.json',
    stepType: 'request',
    note: 'Taxi Server / Wallet API gửi yêu cầu lấy tập khóa công khai JWKS',
  });
  telemetry.record({
    sender: 'Wallet AS',
    receiver: 'Taxi Server / API',
    method: 'HTTP 200',
    path: '/.well-known/jwks.json',
    status: 200,
    stepType: 'response',
    note: 'Wallet AS công bố tập khóa công khai JWKS để thẩm định JWT ES256 offline',
    resBody: jwks,
  });
  res.json(jwks);
});

const ATTACK_SCENARIOS = {
  '1': 'Kịch bản 1: redirect_uri lạ (evil.example)',
  '2': 'Kịch bản 2: Thiếu code_challenge PKCE',
  '3': 'Kịch bản 3: Xin scope ngoài quyền (wallet:admin)',
  '4': 'Kịch bản 4: Client secret sai tại POST /token',
  '5': 'Kịch bản 5: PKCE verifier sai tại POST /token',
  '6': 'Kịch bản 6: Client lạ đổi code của client khác',
  '7': 'Kịch bản 7: Đổi code đã hết hạn TTL',
  '8': 'Kịch bản 8: Dùng lại Authorization Code (Replay Attack)',
  '9': 'Kịch bản 9: Replay Refresh Token cũ (Reuse Detection)',
};

function getAttackMeta(req, defaultActor = 'Trình duyệt') {
  const isAttack = req.headers['x-attack'] === 'true' || Boolean(req.headers['x-attack-scenario'] || req.headers['x-scenario']);
  const explicitActor = req.headers['x-actor'];
  let callerActor = defaultActor;
  if (explicitActor) {
    if (explicitActor.toLowerCase().includes('hacker')) callerActor = 'Hacker (Kẻ tấn công)';
    else callerActor = explicitActor;
  } else if (isAttack) {
    callerActor = 'Hacker (Kẻ tấn công)';
  }
  const scenarioKey = req.headers['x-scenario'] || req.headers['x-attack-scenario'];
  const attackScenario = scenarioKey ? (ATTACK_SCENARIOS[String(scenarioKey)] || `Kịch bản ${scenarioKey}`) : null;
  return { isAttack, callerActor, attackScenario };
}

// 2. Authorize Endpoint (RFC 6749 section 4.1 + RFC 7636 PKCE)
app.get('/authorize', (req, res) => {
  const query = req.query;
  const { isAttack, callerActor, attackScenario } = getAttackMeta(req, 'Trình duyệt');

  const validation = validateAuthorizeRequest(query);

  if (!validation.ok) {
    if (validation.errorType === 'DIRECT_ERROR') {
      // 1. REQUEST: Caller -> Wallet AS
      telemetry.record({
        sender: callerActor,
        receiver: 'Wallet AS',
        method: 'GET',
        path: req.originalUrl,
        stepType: 'request',
        isAttack,
        attackScenario,
        reqQuery: query,
        note: isAttack
          ? `🥷 [HACKER TẤN CÔNG] ${attackScenario ? attackScenario + ': ' : ''}Gửi yêu cầu GET /authorize không hợp lệ (${validation.error})`
          : `Trình duyệt gửi yêu cầu GET /authorize không hợp lệ: ${validation.error}`,
      });

      // 2. RESPONSE: Wallet AS -> Caller (Hiện lỗi trực tiếp tại AS, KHÔNG redirect)
      telemetry.record({
        sender: 'Wallet AS',
        receiver: callerActor,
        method: `HTTP ${validation.status || 400}`,
        path: '/authorize',
        status: validation.status || 400,
        stepType: 'response',
        isAttack,
        attackScenario,
        note: isAttack
          ? `🛡️ [CHẶN TẤN CÔNG] Chặn đứng lỗi trực tiếp tại AS: ${validation.error} - ${validation.errorDescription}`
          : `Chặn lỗi trực tiếp tại AS: ${validation.error} - ${validation.errorDescription}`,
        resBody: { error: validation.error, description: validation.errorDescription },
      });

      return res.status(validation.status || 400).send(`
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <title>Lỗi Ủy Quyền - Wallet AS</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
            .card { background: #ffffff; border: 1px solid #fecaca; border-radius: 12px; padding: 32px; max-width: 500px; width: 90%; box-shadow: 0 10px 25px -5px rgba(220,38,38,0.1); }
            h1 { color: #dc2626; font-size: 20px; margin-top: 0; }
            .badge { display: inline-block; background: #fee2e2; color: #b91c1c; padding: 4px 8px; border-radius: 6px; font-family: monospace; font-size: 13px; margin-bottom: 12px; font-weight: 700; }
            p { color: #475569; font-size: 14px; line-height: 1.6; }
            .note { background: #fff1f2; padding: 12px; border-radius: 8px; font-size: 13px; color: #9f1239; border-left: 3px solid #e11d48; }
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
      // 1. REQUEST: Caller -> Wallet AS
      telemetry.record({
        sender: callerActor,
        receiver: 'Wallet AS',
        method: 'GET',
        path: req.originalUrl,
        stepType: 'request',
        isAttack,
        attackScenario,
        reqQuery: query,
        note: isAttack
          ? `🥷 [HACKER TẤN CÔNG] ${attackScenario ? attackScenario + ': ' : ''}Gửi yêu cầu GET /authorize: ${validation.error}`
          : `Trình duyệt gửi yêu cầu GET /authorize: ${validation.error}`,
      });

      // 2. RESPONSE: Redirect về redirect_uri với mã lỗi OAuth và giữ nguyên state
      const redirectUrl = new URL(validation.redirect_uri);
      redirectUrl.searchParams.set('error', validation.error);
      redirectUrl.searchParams.set('error_description', validation.errorDescription);
      if (validation.state) redirectUrl.searchParams.set('state', validation.state);

      telemetry.record({
        sender: 'Wallet AS',
        receiver: callerActor,
        method: 'HTTP 302',
        path: '/authorize',
        status: 302,
        stepType: 'response',
        isAttack,
        attackScenario,
        resHeaders: { Location: redirectUrl.toString() },
        note: isAttack
          ? `🛡️ [CHẶN TẤN CÔNG] Chuyển hướng báo lỗi: ${validation.error} (${validation.errorDescription})`
          : `Chuyển hướng báo lỗi: ${validation.error} (${validation.errorDescription})`,
      });

      return res.redirect(redirectUrl.toString());
    }
  }

  // 1. REQUEST: Caller -> Wallet AS
  telemetry.record({
    sender: callerActor,
    receiver: 'Wallet AS',
    method: 'GET',
    path: req.originalUrl,
    stepType: 'request',
    isAttack,
    attackScenario,
    reqQuery: query,
    note: isAttack
      ? `🥷 [HACKER TẤN CÔNG] ${attackScenario ? attackScenario + ': ' : ''}Gửi yêu cầu GET /authorize`
      : 'Trình duyệt gửi yêu cầu GET /authorize kèm client_id, redirect_uri, scope, state, code_challenge',
  });

  // 2. RESPONSE: Wallet AS -> Caller
  telemetry.record({
    sender: 'Wallet AS',
    receiver: callerActor,
    method: 'HTTP 200',
    path: '/authorize',
    status: 200,
    stepType: 'response',
    isAttack,
    attackScenario,
    note: isAttack
      ? `⚠️ [LỖ HỔNG BASELINE] Wallet AS chấp thuận yêu cầu không an toàn của Hacker (HTTP 200)`
      : 'Wallet AS kiểm tra tham số PKCE S256 & scope hợp lệ, trả về giao diện Đăng nhập / Cấp quyền',
  });

  // Kiểm tra phiên đăng nhập của Alice tại AS qua cookie as_user
  const walletSession = getWalletSession(req);
  if (!walletSession) {
    // Chưa đăng nhập -> Hiển thị form Login tại AS
    return res.send(renderLoginPage(query));
  }

  // Đã đăng nhập -> Hiển thị form Consent nếu chưa cấp
  walletSession.pending = { ...query };
  return res.send(renderConsentPage(walletSession.userId, query));
});

// 3. Login tại AS
app.post('/login', (req, res) => {
  const { username, password, return_query } = req.body;
  const query = validatedLoginQuery(return_query);
  if (!query) return res.status(400).send('Invalid authorization request');

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.send(renderLoginPage(query, 'Tên đăng nhập hoặc mật khẩu ví không đúng.'));
  }

  // Lưu session cookie tại AS (HttpOnly)
  createWalletSession(res, user.id, query);

  if (req.headers['x-telemetry-skip'] !== 'true') {
    telemetry.record({
      sender: 'Trình duyệt',
      receiver: 'Wallet AS',
      method: 'POST',
      path: '/login',
      stepType: 'request',
      reqBody: { username },
      note: 'Người dùng gửi thông tin tài khoản ví để đăng nhập',
    });
    telemetry.record({
      sender: 'Wallet AS',
      receiver: 'Trình duyệt',
      method: 'HTTP 200',
      path: '/login',
      status: 200,
      stepType: 'response',
      resBody: { ok: true, user: user.name },
      note: `Người dùng ${user.name} đăng nhập thành công vào ví, AS chuyển sang màn hình Cấp quyền (Consent)`,
    });
  }

  return res.send(renderConsentPage(user.id, query));
});

// 4. Quyết định Consent (Đồng ý hoặc Từ chối)
app.post('/consent', (req, res) => {
  const { decision } = req.body;
  const walletSession = getWalletSession(req);
  const query = walletSession?.pending;
  const userId = walletSession?.userId;

  if (!userId) return res.status(401).json({ ok: false, error: 'unauthorized' });
  if (!query || !validateAuthorizeRequest(query).ok) return res.status(400).json({ ok: false, error: 'invalid_request' });
  walletSession.pending = null;

  const { client_id, redirect_uri, scope, state, code_challenge, code_challenge_method } = query;

  // 1. REQUEST: Trình duyệt -> Wallet AS
  if (req.headers['x-telemetry-skip'] !== 'true') {
    telemetry.record({
      sender: 'Trình duyệt',
      receiver: 'Wallet AS',
      method: 'POST',
      path: '/consent',
      stepType: 'request',
      reqBody: { decision, client_id, scope },
      note: `Người dùng gửi quyết định ${decision === 'approve' ? 'Đồng ý' : 'Từ chối'} ủy quyền cho Taxi Go`,
    });
  }

  if (decision !== 'approve') {
    // Alice bấm Từ chối -> Redirect 302 access_denied
    const redirectUrl = new URL(redirect_uri);
    redirectUrl.searchParams.set('error', 'access_denied');
    redirectUrl.searchParams.set('error_description', 'Người dùng đã từ chối ủy quyền');
    if (state) redirectUrl.searchParams.set('state', state);

    telemetry.record({
      sender: 'Wallet AS',
      receiver: 'Trình duyệt',
      method: 'HTTP 302',
      path: '/consent',
      status: 302,
      stepType: 'response',
      resHeaders: { Location: redirectUrl.toString() },
      note: 'Người dùng từ chối ủy quyền (access_denied), AS chuyển hướng về Taxi Server',
    });

    if (req.headers.accept?.includes('application/json') || req.is('json') || req.query.format === 'json') {
      return res.status(400).json({
        ok: false,
        error: 'access_denied',
        error_description: 'Người dùng đã từ chối ủy quyền',
        redirect_uri: redirectUrl.toString(),
        state,
      });
    }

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

  // 2. RESPONSE: Wallet AS -> Trình duyệt
  if (req.headers['x-telemetry-skip'] !== 'true') {
    telemetry.record({
      sender: 'Wallet AS',
      receiver: 'Trình duyệt',
      method: 'HTTP 302',
      path: '/consent',
      status: 302,
      stepType: 'response',
      resHeaders: { Location: redirectUrl.toString() },
      note: `AS cấp Authorization Code (TTL ${serverConfig.authCodeTtl}s), chuyển hướng (302 Redirect) trình duyệt quay về Taxi Server /cb`,
    });
  }

  if (req.headers.accept?.includes('application/json') || req.is('json') || req.query.format === 'json') {
    return res.json({
      ok: true,
      code,
      state,
      redirect_uri: redirectUrl.toString(),
    });
  }

  return res.redirect(redirectUrl.toString());
});

// 5. Token Endpoint (RFC 6749 section 4.1.3, 4.4, 6)
app.post('/token', async (req, res) => {
  const { isAttack, callerActor, attackScenario } = getAttackMeta(req, 'Taxi Server');

  if (isAttack) {
    telemetry.record({
      sender: callerActor,
      receiver: 'Wallet AS',
      method: 'POST',
      path: '/token',
      stepType: 'request',
      isAttack: true,
      attackScenario,
      reqBody: req.body,
      note: `🥷 [HACKER TẤN CÔNG] ${attackScenario ? attackScenario + ': ' : ''}Gửi yêu cầu đổi token tại POST /token`,
    });
  }

  const recordTokenRes = (status, resBody, note) => {
    telemetry.record({
      sender: 'Wallet AS',
      receiver: callerActor,
      method: `HTTP ${status}`,
      path: '/token',
      status: status,
      stepType: 'response',
      isAttack: isAttack,
      attackScenario: attackScenario,
      resBody: resBody,
      note: isAttack
        ? (status >= 400 ? `🛡️ [CHẶN TẤN CÔNG] ${note}` : `⚠️ [LỖ HỔNG BASELINE] ${note}`)
        : note,
    });
  };

  const clientAuth = authenticateClient(req);
  if (!clientAuth.ok) {
    recordTokenRes(clientAuth.status, { error: clientAuth.error, error_description: clientAuth.errorDescription }, `Xác thực client thất bại: ${clientAuth.error} (${clientAuth.errorDescription})`);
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
      recordTokenRes(400, { error: 'invalid_request' }, 'Thiếu code, redirect_uri, hoặc code_verifier');
      return res.status(400).json({ error: 'invalid_request', error_description: 'Missing code, redirect_uri, or code_verifier' });
    }

    const codeHash = hashString(code);
    const authCode = db.prepare('SELECT * FROM auth_codes WHERE code_hash = ?').get(codeHash);

    if (!authCode) {
      recordTokenRes(400, { error: 'invalid_grant' }, 'Đổi code thất bại: Authorization code không tồn tại');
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
      recordTokenRes(400, { error: 'invalid_grant' }, 'CODE REPLAY: Đã thu hồi refresh family; JWT đã cấp còn hiệu lực đến exp.');
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Authorization code already used. Revoking issued tokens.' });
    }

    const now = Math.floor(Date.now() / 1000);
    if (serverConfig.isHardened && now > authCode.expires_at) {
      recordTokenRes(400, { error: 'invalid_grant', error_description: 'Authorization code expired' }, 'Code ủy quyền đã hết hạn TTL');
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Authorization code expired' });
    }

    if (serverConfig.isHardened && authCode.client_id !== client.client_id) {
      recordTokenRes(400, { error: 'invalid_grant', error_description: 'Client ID mismatch for this authorization code' }, `Client ID không khớp: ${client.client_id} không sở hữu code này`);
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Client ID mismatch for this authorization code' });
    }

    if (serverConfig.isHardened && authCode.redirect_uri !== redirect_uri) {
      recordTokenRes(400, { error: 'invalid_grant', error_description: 'redirect_uri mismatch' }, 'redirect_uri không khớp với bản ghi cấp code');
      return res.status(400).json({ error: 'invalid_grant', error_description: 'redirect_uri mismatch' });
    }

    // Kiểm tra PKCE
    if (serverConfig.isHardened && authCode.code_challenge) {
      const isPkceValid = verifyCodeChallenge(code_verifier, authCode.code_challenge);
      if (!isPkceValid) {
        recordTokenRes(400, { error: 'invalid_grant', error_description: 'PKCE code_verifier verification failed' }, 'PKCE thất bại: code_verifier băm S256 không khớp code_challenge');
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

    recordTokenRes(200, tokenResponse, `AS phát hành JWT ES256 (sống ${serverConfig.accessTokenTtl}s) và Refresh Token cho ${client.client_id}`);
    return res.json(tokenResponse);
  }

  // B. GRANT TYPE: REFRESH TOKEN (Rotation & Reuse Detection)
  if (grant_type === 'refresh_token') {
    if (!refresh_token) {
      recordTokenRes(400, { error: 'invalid_request' }, 'Thiếu refresh_token');
      return res.status(400).json({ error: 'invalid_request', error_description: 'Missing refresh_token' });
    }

    const rtHash = hashString(refresh_token);
    const existingToken = db.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?').get(rtHash);

    if (!existingToken) {
      recordTokenRes(400, { error: 'invalid_grant' }, 'Refresh token không tồn tại');
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Refresh token not found' });
    }

    if (serverConfig.isHardened && existingToken.client_id !== client.client_id) {
      recordTokenRes(400, { error: 'invalid_grant' }, 'Refresh token thuộc về client khác');
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Refresh token was issued to a different client' });
    }

    const now = Math.floor(Date.now() / 1000);

    // Reuse Detection: Token đã từng được xoay (replaced_by IS NOT NULL)
    if (serverConfig.isHardened && existingToken.replaced_by) {
      db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE family_id = ?').run(now, existingToken.family_id);

      recordTokenRes(400, { error: 'invalid_grant' }, 'CẢNH BÁO REUSE DETECTION: Refresh Token cũ đã bị xoay xuất hiện lại. Đã thu hồi toàn bộ token family!');
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Refresh token reuse detected. Revoking entire token family.' });
    }

    if (serverConfig.isHardened && (existingToken.revoked_at || now > existingToken.expires_at)) {
      recordTokenRes(400, { error: 'invalid_grant' }, 'Refresh token đã hết hạn hoặc bị thu hồi');
      return res.status(400).json({ error: 'invalid_grant', error_description: 'Refresh token expired or revoked' });
    }

    // Kiểm tra user consent còn hiệu lực
    const consent = db.prepare(`
      SELECT * FROM consents
      WHERE user_id = ? AND client_id = ? AND revoked_at IS NULL
    `).get(existingToken.user_id, client.client_id);

    if (serverConfig.isHardened && !consent) {
      recordTokenRes(400, { error: 'invalid_grant' }, 'Consent của người dùng đã bị thu hồi');
      return res.status(400).json({ error: 'invalid_grant', error_description: 'User consent was revoked' });
    }

    if (scope) {
      const granted = new Set(existingToken.scope.split(/\s+/).filter(Boolean));
      if (scope.split(/\s+/).filter(Boolean).some(s => !granted.has(s))) {
        return res.status(400).json({ error: 'invalid_scope' });
      }
    }

    // Refresh Token Rotation: Cấp RT mới và đánh dấu RT cũ replaced_by
    const refreshScope = scope || existingToken.scope;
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
      scope: refreshScope,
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
      scope: refreshScope,
    };

    recordTokenRes(200, tokenResponse, `AS xoay vòng Refresh Token thành công (Rotation) và cấp JWT mới cho ${client.client_id}`);
    return res.json(tokenResponse);
  }

  // C. GRANT TYPE: CLIENT CREDENTIALS (taxi-m2m)
  if (grant_type === 'client_credentials') {
    const allowedGrants = JSON.parse(client.allowed_grants || '[]');
    if (!allowedGrants.includes('client_credentials')) {
      recordTokenRes(400, { error: 'unauthorized_client', error_description: 'Client not allowed client_credentials grant' }, 'Client không được cấp quyền client_credentials');
      return res.status(400).json({ error: 'unauthorized_client', error_description: 'Client not allowed client_credentials grant' });
    }

    const allowedScopes = JSON.parse(client.allowed_scopes || '[]');
    const reqScope = scope || allowedScopes[0] || '';
    if (scope && !allowedScopes.includes(scope)) {
      recordTokenRes(400, { error: 'invalid_scope', error_description: 'Requested scope not permitted for client_credentials' }, 'Scope yêu cầu không thuộc danh mục được phép cho client_credentials');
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

    recordTokenRes(200, response, `AS cấp Access Token M2M (Client Credentials) cho ${client.client_id} (scope: ${reqScope})`);
    return res.json(response);
  }

  recordTokenRes(400, { error: 'unsupported_grant_type' }, `Grant type ${grant_type} không được hỗ trợ`);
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
  walletSessions.clear();
  res.clearCookie('as_session');
  res.json({ success: true, message: 'Wallet AS runtime data reset successfully' });
});

app.get('/admin/state', (req, res) => {
  const codes = db.prepare('SELECT COUNT(*) as count FROM auth_codes').get().count;
  const tokens = db.prepare('SELECT COUNT(*) as count FROM refresh_tokens').get().count;
  const consents = db.prepare('SELECT COUNT(*) as count FROM consents').get().count;
  res.json({ config: serverConfig, stats: { codes, tokens, consents } });
});

// 7. Wallet App Client Endpoints (Cho màn hình mô phỏng Ví Wallet)
app.post('/api/wallet/login', (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE username = ? OR username = ?').get(username, username + '@wallet.example');
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ ok: false, error: 'Tài khoản hoặc mật khẩu ví không chính xác' });
  }

  const pending = req.body.return_query ? validatedLoginQuery(req.body.return_query) : null;
  if (req.body.return_query && !pending) return res.status(400).json({ ok: false, error: 'invalid_request' });
  createWalletSession(res, user.id, pending);
  telemetry.record({
    sender: 'Trình duyệt',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/api/wallet/login',
    stepType: 'request',
    reqBody: { username },
    note: 'Người dùng gửi thông tin xác thực tài khoản ví trong popup App Taxi',
  });
  telemetry.record({
    sender: 'Wallet AS',
    receiver: 'Trình duyệt',
    method: 'HTTP 200',
    path: '/api/wallet/login',
    status: 200,
    stepType: 'response',
    resBody: { ok: true, user: user.name },
    note: `Người dùng ${user.name} xác thực ví thành công, chuyển sang màn hình Cấp quyền (Consent)`,
  });

  res.json({
    ok: true,
    user: { id: user.id, username: user.username, name: user.name },
  });
});

app.get('/api/wallet/consents', (req, res) => {
  const userId = getWalletSession(req)?.userId;
  if (!userId) return res.status(401).json({ ok: false, error: 'unauthorized' });
  const consents = db.prepare(`
    SELECT * FROM consents WHERE user_id = ? ORDER BY id DESC
  `).all(userId);
  res.json({ ok: true, consents });
});

function revokeConsent(userId, clientId) {
  const now = Math.floor(Date.now() / 1000);
  const nowIso = new Date().toISOString();
  db.transaction(() => {
    db.prepare(`UPDATE consents SET revoked_at = ? WHERE user_id = ? AND client_id = ? AND revoked_at IS NULL`).run(nowIso, userId, clientId);
    db.prepare(`UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND client_id = ? AND revoked_at IS NULL`).run(now, userId, clientId);
  })();
}

app.get('/account', (req, res) => {
  const userId = getWalletSession(req)?.userId;
  if (!userId) return res.status(401).send('Hãy đăng nhập Wallet bằng cách liên kết ví trước. <a href="http://localhost:4003">Quay lại Taxi</a>');
  const consents = db.prepare('SELECT client_id, scope FROM consents WHERE user_id = ? AND revoked_at IS NULL').all(userId);
  const rows = consents.map(c => `<li>${escapeHtml(c.client_id)} — ${escapeHtml(c.scope)} <form method="post" action="/account/revoke"><input type="hidden" name="client_id" value="${escapeHtml(c.client_id)}"><button type="submit">Gỡ quyền</button></form></li>`).join('');
  res.send(`<!doctype html><html lang="vi"><meta charset="utf-8"><title>Quyền Wallet</title><body><h1>Quyền ví của ${escapeHtml(userId)}</h1>${req.query.revoked ? '<p>Đã gỡ quyền. Refresh token đã bị thu hồi.</p>' : ''}<ul>${rows || '<li>Không có quyền đang cấp</li>'}</ul><p>Access token còn hạn có thể dùng tới exp.</p><a href="http://localhost:4003">Quay lại Taxi</a></body></html>`);
});

app.post('/account/revoke', (req, res) => {
  const userId = getWalletSession(req)?.userId;
  if (!userId) return res.status(401).send('Cần đăng nhập Wallet');
  revokeConsent(userId, req.body.client_id || 'taxi-web');
  return res.redirect('/account?revoked=1');
});

app.post('/api/wallet/consents/revoke', (req, res) => {
  const userId = getWalletSession(req)?.userId;
  if (!userId) return res.status(401).json({ ok: false, error: 'unauthorized' });
  const clientId = req.body.client_id || 'taxi-web';
  revokeConsent(userId, clientId);

  telemetry.record({
    sender: 'Trình duyệt',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/api/wallet/consents/revoke',
    stepType: 'request',
    reqBody: { user_id: userId, client_id: clientId },
    note: `Người dùng yêu cầu gỡ quyền truy cập của ứng dụng ${clientId} tại Wallet (RFC 7009)`,
  });
  telemetry.record({
    sender: 'Wallet AS',
    receiver: 'Trình duyệt',
    method: 'HTTP 200',
    path: '/api/wallet/consents/revoke',
    status: 200,
    stepType: 'response',
    resBody: { ok: true, message: `Đã thu hồi quyền của ${clientId}` },
    note: 'Wallet AS đã đánh dấu revoked_at cho consent và thu hồi toàn bộ Refresh Token family',
  });

  res.json({ ok: true, message: `Đã thu hồi quyền của ${clientId}` });
});

// Helper HTML View Renders
function renderLoginPage(query, errorMsg = '') {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>Đăng nhập Ví Wallet - Light Mode</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
        .box { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 36px; width: 380px; box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.08); }
        .logo { font-size: 26px; font-weight: 800; color: #0284c7; margin-bottom: 8px; display: flex; align-items: center; gap: 8px; }
        p { color: #64748b; font-size: 14px; margin-bottom: 24px; line-height: 1.45; }
        label { display: block; font-size: 13px; font-weight: 600; color: #334155; margin-bottom: 6px; }
        input[type="text"], input[type="password"] { width: 100%; box-sizing: border-box; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 14px; color: #0f172a; font-size: 14px; margin-bottom: 16px; }
        input:focus { outline: none; border-color: #0284c7; box-shadow: 0 0 0 2px rgba(2, 132, 199, 0.15); }
        button { width: 100%; background: #0284c7; color: white; border: none; padding: 12px; border-radius: 8px; font-weight: 700; font-size: 15px; cursor: pointer; transition: background 0.15s; }
        button:hover { background: #0369a1; }
        .error { background: #fee2e2; border: 1px solid #fca5a5; color: #b91c1c; padding: 10px; border-radius: 8px; font-size: 13px; margin-bottom: 16px; }
        .quick-hint { margin-top: 20px; padding: 12px; background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 8px; font-size: 12px; color: #0369a1; }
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
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
        .box { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 36px; width: 440px; box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.08); }
        .logo { font-size: 26px; font-weight: 800; color: #0284c7; margin-bottom: 8px; }
        .user-tag { background: #f1f5f9; padding: 4px 10px; border-radius: 12px; font-size: 13px; color: #334155; display: inline-block; margin-bottom: 16px; border: 1px solid #e2e8f0; }
        h2 { font-size: 17px; margin: 12px 0; color: #0f172a; font-weight: 700; line-height: 1.4; }
        .scope-list { background: #f8fafc; border-radius: 8px; padding: 12px 16px; margin-bottom: 24px; border: 1px solid #e2e8f0; }
        .scope-item { display: flex; align-items: flex-start; gap: 10px; padding: 8px 0; border-bottom: 1px solid #e2e8f0; font-size: 13px; }
        .scope-item:last-child { border-bottom: none; }
        .actions { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        button { border: none; padding: 12px; border-radius: 8px; font-weight: 700; font-size: 14px; cursor: pointer; transition: all 0.15s; }
        .btn-approve { background: #16a34a; color: white; }
        .btn-approve:hover { background: #15803d; }
        .btn-deny { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }
        .btn-deny:hover { background: #fee2e2; color: #b91c1c; border-color: #fca5a5; }
        .note { font-size: 12px; color: #64748b; margin-top: 16px; text-align: center; line-height: 1.4; }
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
              <span style="color: #0284c7; font-weight: bold;">✓</span>
              <div>
                <strong>${s}</strong>: 
                <span style="color: #475569;">${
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
          🔒 Taxi sẽ không bao giờ nhìn thấy mật khẩu ví của bạn. Bạn có thể gỡ quyền bất kỳ lúc nào tại App Wallet.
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
