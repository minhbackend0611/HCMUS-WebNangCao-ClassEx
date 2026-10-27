import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { tokenStore } from './token-store.js';
import { telemetry } from '../shared/telemetry.js';

dotenv.config();

const app = express();
const PORT = process.env.TAXI_SERVER_PORT || 4002;
const AS_ISSUER = process.env.AS_ISSUER || 'http://localhost:4000';
const WALLET_API = `http://localhost:${process.env.API_PORT || 4001}`;
const TAXI_APP_URL = `http://localhost:${process.env.TAXI_APP_PORT || 4003}`;

const CLIENT_ID = process.env.TAXI_CLIENT_ID || 'taxi-web';
const CLIENT_SECRET = process.env.TAXI_CLIENT_SECRET || 'taxi_super_secret_2026';
const REDIRECT_URI = process.env.TAXI_REDIRECT_URI || 'http://localhost:4002/cb';

// Server-side session store for in-flight OAuth2 handshakes (keyed by sessionId)
const sessions = new Map();

app.use(cors({
  origin: true,
  credentials: true,
}));
app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Helper middleware: Lấy hoặc tạo sessionId cho trình duyệt của Alice
app.use((req, res, next) => {
  let sessionId = req.cookies.taxi_session_id;
  if (!sessionId) {
    sessionId = 'sess_' + crypto.randomBytes(16).toString('hex');
    res.cookie('taxi_session_id', sessionId, { httpOnly: true, sameSite: 'lax' });
  }
  req.sessionId = sessionId;
  if (!sessions.has(sessionId)) {
    sessions.set(sessionId, {
      userId: 'u_alice',
      userName: 'Alice Nguyen',
      hasSession: true, // Alice đang mở app
    });
  }
  next();
});

// 1. Khởi tạo liên kết ví & PKCE (Front-channel + Back-channel)
app.get('/auth/start', (req, res) => {
  const session = sessions.get(req.sessionId) || {};

  // Sinh state ngẫu nhiên chống CSRF
  const state = crypto.randomBytes(16).toString('base64url');

  // Sinh code_verifier (32 bytes ngẫu nhiên URL-safe)
  const codeVerifier = crypto.randomBytes(32).toString('base64url');

  // Tính code_challenge = BASE64URL(SHA-256(code_verifier))
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

  // Lưu state và verifier vào session phía server (Trình duyệt KHÔNG thấy code_verifier)
  session.oauthState = state;
  session.codeVerifier = codeVerifier;
  sessions.set(req.sessionId, session);

  const scope = 'wallet:read wallet:charge offline_access';

  const authUrl = new URL(`${AS_ISSUER}/authorize`);
  authUrl.searchParams.set('client_id', CLIENT_ID);
  authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', scope);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  // 1. REQUEST: Trình duyệt -> Taxi Server
  telemetry.record({
    sender: 'Trình duyệt',
    receiver: 'Taxi Server',
    method: 'GET',
    path: '/auth/start',
    stepType: 'request',
    note: 'Alice bấm "Liên kết ví": Trình duyệt gửi yêu cầu khởi tạo liên kết OAuth2 tới Taxi Server',
  });

  // 2. RESPONSE: Taxi Server -> Trình duyệt (Chuyển hướng sang AS)
  telemetry.record({
    sender: 'Taxi Server',
    receiver: 'Trình duyệt',
    method: 'HTTP 302',
    path: '/auth/start',
    status: 302,
    stepType: 'response',
    resHeaders: { Location: authUrl.toString() },
    note: 'Taxi Server sinh state & PKCE S256, chuyển hướng (302 Redirect) trình duyệt sang Wallet AS',
  });

  if (req.headers.accept?.includes('application/json') || req.query.format === 'json') {
    return res.json({
      ok: true,
      authUrl: authUrl.toString(),
      params: {
        client_id: CLIENT_ID,
        redirect_uri: REDIRECT_URI,
        response_type: 'code',
        scope,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      }
    });
  }

  return res.redirect(authUrl.toString());
});

// 2. Callback nhận Authorization Code từ Wallet AS (Front-channel)
app.get('/cb', async (req, res) => {
  const { code, state, error, error_description } = req.query;
  const session = sessions.get(req.sessionId) || {};

  // 1. REQUEST: Trình duyệt -> Taxi Server (chuyển Authorization Code và state về redirect_uri)
  telemetry.record({
    sender: 'Trình duyệt',
    receiver: 'Taxi Server',
    method: 'GET',
    path: req.originalUrl,
    stepType: 'request',
    reqQuery: { code, state, error, error_description },
    note: 'Trình duyệt chuyển tiếp Authorization Code và state về redirect_uri (/cb) của Taxi Server',
  });

  if (error) {
    telemetry.record({
      sender: 'Taxi Server',
      receiver: 'Trình duyệt',
      method: 'HTTP 400',
      path: req.originalUrl,
      status: 400,
      stepType: 'response',
      resBody: { error, error_description },
      note: `Nhận lỗi từ AS: ${error} (${error_description})`,
    });
    if (req.headers.accept?.includes('application/json') || req.query.format === 'json') {
      return res.status(400).json({ ok: false, error, description: error_description });
    }
    return res.redirect(`${TAXI_APP_URL}/?error=${encodeURIComponent(error)}&desc=${encodeURIComponent(error_description || '')}`);
  }

  // Chống Callback CSRF: So sánh state từ query với state đã lưu trong session
  if (!state || state !== session.oauthState) {
    telemetry.record({
      sender: 'Taxi Server',
      receiver: 'Trình duyệt',
      method: 'HTTP 400',
      path: req.originalUrl,
      status: 400,
      stepType: 'response',
      resBody: { error: 'csrf_detected' },
      note: 'PHÁT HIỆN TẤN CÔNG CSRF Ở CALLBACK: state không khớp với session của Alice!',
    });
    return res.status(400).send(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Lỗi Bảo Mật CSRF - Taxi Server</title>
        <style>
          body { font-family: -apple-system, system-ui, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
          .card { background: #ffffff; border: 1px solid #fecaca; border-radius: 12px; padding: 32px; max-width: 480px; box-shadow: 0 10px 25px -5px rgba(220,38,38,0.1); }
          h2 { color: #dc2626; margin-top: 0; font-size: 18px; }
          p { color: #475569; font-size: 14px; line-height: 1.5; }
          a { display: inline-block; margin-top: 16px; background: #0284c7; color: white; padding: 10px 16px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 13px; }
        </style>
      </head>
      <body>
        <div class="card">
          <h2>🛡️ Lỗi bảo mật (CSRF Protection)</h2>
          <p>Giá trị <code>state</code> nhận được ở callback không khớp với phiên làm việc đã tạo của bạn. Yêu cầu liên kết bị từ chối để bảo vệ tài khoản.</p>
          <a href="${TAXI_APP_URL}">Quay lại Taxi App</a>
        </div>
      </body>
      </html>
    `);
  }

  const codeVerifier = session.codeVerifier;
  delete session.oauthState;
  delete session.codeVerifier;

  // Gọi trực tiếp server-to-server tới Wallet AS POST /token
  const basicAuthHeader = 'Basic ' + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
  const tokenRequestBody = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: codeVerifier,
  });

  // REQUEST: Taxi Server -> Wallet AS (Đổi token)
  telemetry.record({
    sender: 'Taxi Server',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/token',
    stepType: 'request',
    note: 'Taxi Server gọi /token bằng HTTP Basic Auth, đưa code + code_verifier qua Back-channel an toàn',
    reqHeaders: { Authorization: 'Basic [TAXI_SECRET_BASIC_AUTH]' },
    reqBody: {
      grant_type: 'authorization_code',
      code: code,
      redirect_uri: REDIRECT_URI,
      code_verifier: codeVerifier,
    },
  });

  try {
    const tokenRes = await fetch(`${AS_ISSUER}/token`, {
      method: 'POST',
      headers: {
        'Authorization': basicAuthHeader,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: tokenRequestBody.toString(),
    });

    const tokenData = await tokenRes.json();

    if (!tokenRes.ok) {
      if (req.headers.accept?.includes('application/json') || req.query.format === 'json') {
        return res.status(tokenRes.status || 400).json({
          ok: false,
          error: tokenData.error || 'token_error',
          description: tokenData.error_description,
        });
      }
      return res.redirect(`${TAXI_APP_URL}/?error=${encodeURIComponent(tokenData.error || 'token_error')}`);
    }

    // Lưu trữ an toàn tokens ở Server Token Store (Tách khỏi cookie & log)
    tokenStore.saveTokens('u_alice', {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      expiresIn: tokenData.expires_in,
      scope: tokenData.scope,
    });

    // Gọi Wallet API đọc số dư ban đầu
    let initialBalance = null;
    try {
      // REQUEST: Taxi Server -> Wallet API (Đọc số dư)
      telemetry.record({
        sender: 'Taxi Server',
        receiver: 'Wallet API',
        method: 'GET',
        path: '/wallet/balance',
        stepType: 'request',
        reqHeaders: { Authorization: 'Bearer [JWT_ACCESS_TOKEN]' },
        note: 'Taxi Server gọi Wallet API đọc số dư ban đầu bằng Bearer Token',
      });

      const balanceRes = await fetch(`${WALLET_API}/wallet/balance`, {
        headers: {
          'Authorization': `Bearer ${tokenData.access_token}`,
        },
      });
      if (balanceRes.ok) {
        const balanceData = await balanceRes.json();
        initialBalance = balanceData.balance;
      }
    } catch (e) {
      console.error('Failed to fetch initial balance:', e);
    }

    // RESPONSE: Taxi Server -> Trình duyệt (Hoàn tất liên kết ví)
    telemetry.record({
      sender: 'Taxi Server',
      receiver: 'Trình duyệt',
      method: 'HTTP 200',
      path: '/cb',
      status: 200,
      stepType: 'response',
      resBody: { ok: true, linked: true, balance: initialBalance, scope: tokenData.scope },
      note: 'Taxi Server hoàn tất đổi token và đọc số dư ban đầu, xác nhận liên kết ví thành công',
    });

    if (req.headers.accept?.includes('application/json') || req.query.format === 'json') {
      return res.json({
        ok: true,
        linked: true,
        balance: initialBalance,
        scope: tokenData.scope,
      });
    }

    return res.redirect(`${TAXI_APP_URL}/?linked=true&balance=${initialBalance || ''}`);
  } catch (err) {
    console.error('Error in /cb token exchange:', err);
    if (req.headers.accept?.includes('application/json') || req.query.format === 'json') {
      return res.status(500).json({ ok: false, error: 'server_error', message: err.message });
    }
    return res.redirect(`${TAXI_APP_URL}/?error=server_error`);
  }
});

// 3. API lấy trạng thái cho Taxi App UI
app.get('/api/status', async (req, res) => {
  const session = sessions.get(req.sessionId) || {};
  let tokens = tokenStore.getTokens('u_alice');

  // Kiểm tra tính hợp lệ của consent tại Wallet AS nếu đang có token
  if (tokens) {
    try {
      const consentRes = await fetch(`${AS_ISSUER}/api/wallet/consents?user_id=${session.userId || 'u_alice'}`);
      if (consentRes.ok) {
        const consentData = await consentRes.json();
        const activeConsent = consentData.consents?.find(c => c.client_id === 'taxi-web' && !c.revoked_at);
        if (!activeConsent) {
          // Consent đã bị gỡ tại Wallet AS! Xóa tokens khỏi kho Taxi Server
          tokenStore.clearUser(session.userId || 'u_alice');
          tokens = null;
        }
      }
    } catch (e) {}
  }

  let balance = null;
  let tokenRemainingSeconds = 0;

  if (tokens && tokens.accessToken) {
    const now = Math.floor(Date.now() / 1000);
    tokenRemainingSeconds = Math.max(0, tokens.expiresAt - now);

    // Nếu token còn hạn, thử đọc số dư ví
    if (tokenRemainingSeconds > 0) {
      try {
        const balanceRes = await fetch(`${WALLET_API}/wallet/balance`, {
          headers: {
            'Authorization': `Bearer ${tokens.accessToken}`,
            'x-internal-poll': 'true',
          },
        });
        if (balanceRes.ok) {
          const balanceData = await balanceRes.json();
          balance = balanceData.balance;
        }
      } catch (e) {
        // ignore
      }
    }
  }

  // Lấy thêm số liệu thống kê từ Wallet API
  let apiState = null;
  try {
    const apiRes = await fetch(`${WALLET_API}/admin/state`);
    if (apiRes.ok) apiState = await apiRes.json();
  } catch (e) {}

  res.json({
    userId: session.userId || 'u_alice',
    userName: session.userName || 'Alice Nguyen',
    isLoggedIn: session.isLoggedIn !== false,
    hasSession: Boolean(session.hasSession),
    isLinked: Boolean(tokens && tokens.refreshToken),
    balance,
    chargeCount: apiState ? apiState.chargeCount : 0,
    walletApiBalance: apiState && apiState.balances ? (apiState.balances[session.userId || 'u_alice'] ?? 500000) : 500000,
    tokenExpiresIn: tokenRemainingSeconds,
    scope: tokens ? tokens.scope : null,
  });
});

// Login / Logout Taxi App
app.post('/api/taxi/login', (req, res) => {
  const { username } = req.body;
  const session = sessions.get(req.sessionId) || {};
  let userId = 'u_alice';
  let userName = 'Alice Nguyen';
  if (username && (username.includes('bob') || username === 'bob')) {
    userId = 'u_bob';
    userName = 'Bob Tran';
  }
  session.userId = userId;
  session.userName = userName;
  session.isLoggedIn = true;
  session.hasSession = true;
  sessions.set(req.sessionId, session);

  telemetry.record({
    sender: 'App Taxi (Hành khách)',
    receiver: 'Taxi Server',
    method: 'POST',
    path: '/api/taxi/login',
    status: 200,
    note: `Hành khách ${userName} (${userId}) đăng nhập thành công vào App Taxi`,
  });

  res.json({ ok: true, user: { userId, userName } });
});

app.post('/api/taxi/logout', (req, res) => {
  const session = sessions.get(req.sessionId) || {};
  session.isLoggedIn = false;
  sessions.set(req.sessionId, session);

  telemetry.record({
    sender: 'App Taxi (Hành khách)',
    receiver: 'Taxi Server',
    method: 'POST',
    path: '/api/taxi/logout',
    status: 200,
    note: `Hành khách ${session.userName || 'Alice'} đã đăng xuất khỏi App Taxi`,
  });

  res.json({ ok: true });
});

app.post('/api/taxi/unlink', (req, res) => {
  const session = sessions.get(req.sessionId) || {};
  const userId = session.userId || 'u_alice';
  tokenStore.deleteTokens(userId);

  telemetry.record({
    sender: 'App Taxi (Hành khách)',
    receiver: 'Taxi Server',
    method: 'POST',
    path: '/api/taxi/unlink',
    status: 200,
    note: `Đã hủy liên kết ví cục bộ cho người dùng ${userId}`,
  });

  res.json({ ok: true });
});

// 4. Thoát phiên Taxi App (Giả lập Alice Offline)
app.post('/api/session/toggle', (req, res) => {
  const session = sessions.get(req.sessionId) || {};
  session.hasSession = !session.hasSession;
  sessions.set(req.sessionId, session);

  telemetry.record({
    sender: 'Taxi App UI',
    receiver: 'Taxi Server',
    method: 'POST',
    path: '/api/session/toggle',
    status: 200,
    note: `Alice chuyển trạng thái phiên: ${session.hasSession ? 'Đang mở app (Online)' : 'Đã thoát app (Offline)'}`,
  });

  res.json({ hasSession: session.hasSession });
});

// 5. Job Thanh Toán Nền sau chuyến đi (Chạy khi Alice offline & token có thể đã hết hạn)
app.post('/jobs/charge', async (req, res) => {
  const userId = 'u_alice';
  const amount = Number(req.body.amount || 85000);
  const idempotencyKey = req.body.idempotencyKey || `trip_${userId}_${Date.now()}`;
  const forceExpire = Boolean(req.body.forceExpire);

  telemetry.record({
    sender: 'Taxi Server (Background Job)',
    receiver: 'Taxi Server',
    method: 'JOB',
    path: '/jobs/charge',
    status: 200,
    note: `Kích hoạt Job thanh toán cước ${amount.toLocaleString('vi-VN')} đ cho ${userId} (Idempotency: ${idempotencyKey})`,
  });

  // Sử dụng Per-user Lock để đảm bảo refresh và thanh toán tuần tự
  const result = await tokenStore.withUserLock(userId, async () => {
    let tokens = tokenStore.getTokens(userId);
    if (!tokens || !tokens.refreshToken) {
      return { ok: false, error: 'no_wallet_linked', message: 'Người dùng chưa liên kết ví Wallet' };
    }

    const isExpired = forceExpire || tokenStore.isAccessTokenExpired(userId);

    // Nếu Access Token hết hạn -> Kích hoạt Refresh Token Rotation
    if (isExpired) {
      telemetry.record({
        sender: 'Taxi Server',
        receiver: 'Wallet AS',
        method: 'POST',
        path: '/token',
        stepType: 'request',
        note: 'Access Token đã hết hạn! Taxi Server dùng Refresh Token để xoay vòng token mới',
        reqHeaders: { Authorization: 'Basic [TAXI_SECRET_BASIC_AUTH]' },
        reqBody: {
          grant_type: 'refresh_token',
          refresh_token: tokens.refreshToken,
        },
      });

      const basicAuthHeader = 'Basic ' + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
      const refreshParams = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: tokens.refreshToken,
      });

      const refreshRes = await fetch(`${AS_ISSUER}/token`, {
        method: 'POST',
        headers: {
          'Authorization': basicAuthHeader,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: refreshParams.toString(),
      });

      const refreshData = await refreshRes.json();
      if (!refreshRes.ok) {
        return {
          ok: false,
          error: refreshData.error || 'refresh_failed',
          message: refreshData.error_description || 'Không thể làm mới token',
        };
      }

      // Cập nhật token mới vào kho
      tokenStore.saveTokens(userId, {
        accessToken: refreshData.access_token,
        refreshToken: refreshData.refresh_token,
        expiresIn: refreshData.expires_in,
        scope: refreshData.scope,
      });

      tokens = tokenStore.getTokens(userId);
    }

    // Gọi Wallet API trừ tiền với Bearer access_token và Idempotency-Key
    telemetry.record({
      sender: 'Taxi Server',
      receiver: 'Wallet API',
      method: 'POST',
      path: '/wallet/charges',
      stepType: 'request',
      note: `Gửi lệnh trừ tiền cước ${amount.toLocaleString('vi-VN')} đ kèm Idempotency-Key`,
      reqHeaders: {
        'Authorization': `Bearer ${tokens.accessToken}`,
        'Idempotency-Key': idempotencyKey,
      },
      reqBody: { amount, trip_id: idempotencyKey },
    });

    const chargeRes = await fetch(`${WALLET_API}/wallet/charges`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${tokens.accessToken}`,
        'Idempotency-Key': idempotencyKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount,
        trip_id: idempotencyKey,
      }),
    });

    const chargeData = await chargeRes.json();
    return { ok: chargeRes.ok, status: chargeRes.status, data: chargeData };
  });

  if (!result.ok) {
    return res.status(result.status || 400).json(result);
  }

  return res.json(result);
});

// 6. Reset toàn diện hệ thống phục vụ demo lặp lại (1-Click Reset)
app.post('/api/demo/reset', async (req, res) => {
  tokenStore.clearAll();

  // Reset Wallet AS
  try {
    await fetch(`${AS_ISSUER}/admin/reset`, { method: 'POST' });
  } catch (e) {
    console.error('Failed to reset Wallet AS:', e);
  }

  // Reset Wallet API
  try {
    await fetch(`${WALLET_API}/admin/reset`, { method: 'POST' });
  } catch (e) {
    console.error('Failed to reset Wallet API:', e);
  }

  // Xóa log trên telemetry
  telemetry.clear();
  telemetry.record({
    sender: 'Taxi App Controller',
    receiver: 'Hệ thống',
    method: 'RESET',
    path: '/api/demo/reset',
    status: 200,
    note: 'ĐÃ RESET TOÀN BỘ DỮ LIỆU DEMO: Xóa tokens, đưa số dư về 500.000đ, charge_count = 0',
  });

  return res.json({ success: true, message: 'Reset completed' });
});

app.listen(PORT, () => {
  console.log(`🚖 Taxi Server (Confidential Client) running at http://localhost:${PORT}`);
  console.log(`   - Start OAuth2: http://localhost:${PORT}/auth/start`);
  console.log(`   - Callback:     http://localhost:${PORT}/cb`);
});
