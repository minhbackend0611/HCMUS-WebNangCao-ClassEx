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

  telemetry.record({
    sender: 'Trình duyệt',
    receiver: 'Taxi Server',
    method: 'GET',
    path: '/auth/start',
    status: 302,
    note: 'Alice bấm "Liên kết ví": Taxi Server sinh state và PKCE, chuyển hướng sang Wallet AS',
  });

  return res.redirect(authUrl.toString());
});

// 2. Callback nhận Authorization Code từ Wallet AS (Front-channel)
app.get('/cb', async (req, res) => {
  const { code, state, error, error_description } = req.query;
  const session = sessions.get(req.sessionId) || {};

  if (error) {
    telemetry.record({
      sender: 'Wallet AS',
      receiver: 'Taxi Server',
      method: 'GET /cb',
      path: req.originalUrl,
      status: 400,
      note: `Nhận lỗi từ AS: ${error} (${error_description})`,
    });
    return res.redirect(`${TAXI_APP_URL}/?error=${encodeURIComponent(error)}&desc=${encodeURIComponent(error_description || '')}`);
  }

  // Chống Callback CSRF: So sánh state từ query với state đã lưu trong session
  if (!state || state !== session.oauthState) {
    telemetry.record({
      sender: 'Trình duyệt / Kẻ tấn công',
      receiver: 'Taxi Server',
      method: 'GET /cb',
      path: req.originalUrl,
      status: 400,
      note: 'PHÁT HIỆN TẤN CÔNG CSRF Ở CALLBACK: state không khớp với session của Alice!',
    });
    return res.status(400).send(`
      <h2>Lỗi bảo mật (CSRF Protection)</h2>
      <p>Giá trị <code>state</code> nhận được không khớp với phiên làm việc của bạn. Yêu cầu liên kết bị từ chối.</p>
      <a href="${TAXI_APP_URL}">Quay lại ứng dụng</a>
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

  telemetry.record({
    sender: 'Taxi Server',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/token',
    status: 200,
    note: 'Taxi Server gọi /token bằng HTTP Basic Auth, đưa code + code_verifier qua Back-channel an toàn',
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

    return res.redirect(`${TAXI_APP_URL}/?linked=true&balance=${initialBalance || ''}`);
  } catch (err) {
    console.error('Error in /cb token exchange:', err);
    return res.redirect(`${TAXI_APP_URL}/?error=server_error`);
  }
});

// 3. API lấy trạng thái cho Taxi App UI
app.get('/api/status', async (req, res) => {
  const session = sessions.get(req.sessionId) || {};
  const tokens = tokenStore.getTokens('u_alice');

  let balance = null;
  let tokenRemainingSeconds = 0;

  if (tokens && tokens.accessToken) {
    const now = Math.floor(Date.now() / 1000);
    tokenRemainingSeconds = Math.max(0, tokens.expiresAt - now);

    // Nếu token còn hạn, thử đọc số dư ví
    if (tokenRemainingSeconds > 0) {
      try {
        const balanceRes = await fetch(`${WALLET_API}/wallet/balance`, {
          headers: { 'Authorization': `Bearer ${tokens.accessToken}` },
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
    userId: 'u_alice',
    userName: 'Alice Nguyen',
    hasSession: Boolean(session.hasSession),
    isLinked: Boolean(tokens && tokens.refreshToken),
    balance,
    chargeCount: apiState ? apiState.chargeCount : 0,
    walletApiBalance: apiState && apiState.balances ? apiState.balances['u_alice'] : 500000,
    tokenExpiresIn: tokenRemainingSeconds,
    scope: tokens ? tokens.scope : null,
  });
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
        method: 'POST /token (Refresh)',
        path: '/token',
        status: 200,
        note: 'Access Token đã hết hạn! Taxi Server dùng Refresh Token để xoay vòng token mới',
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
      status: 200,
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
