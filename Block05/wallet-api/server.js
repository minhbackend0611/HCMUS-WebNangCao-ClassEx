import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { verifyAccessToken } from './jwt-verifier.js';
import { telemetry } from '../shared/telemetry.js';

dotenv.config();

const app = express();
const PORT = process.env.API_PORT || 4001;

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

// In-memory data store for Wallet Resource Server
const DEFAULT_BALANCES = {
  u_alice: 500000, // 500.000 VNĐ
  u_bob: 200000,   // 200.000 VNĐ
};

let balances = { ...DEFAULT_BALANCES };
let chargeCount = 0;
const processedCharges = new Map(); // idempotencyKey -> cached response

// 1. GET /wallet/balance (Cần scope wallet:read)
app.get('/wallet/balance', async (req, res) => {
  const authHeader = req.headers.authorization;
  const verification = await verifyAccessToken(authHeader);

  if (!verification.ok) {
    telemetry.record({
      sender: 'Taxi Server / Client',
      receiver: 'Wallet API',
      method: 'GET',
      path: '/wallet/balance',
      status: verification.status,
      note: `Thẩm định JWT thất bại: ${verification.errorDescription}`,
      resBody: { error: verification.error, description: verification.errorDescription },
    });

    res.setHeader('WWW-Authenticate', `Bearer error="${verification.error}", error_description="${verification.errorDescription}"`);
    return res.status(verification.status).json({
      error: verification.error,
      error_description: verification.errorDescription,
    });
  }

  const payload = verification.payload;
  const scopes = (payload.scope || '').split(' ');

  if (!scopes.includes('wallet:read')) {
    telemetry.record({
      sender: 'Taxi Server',
      receiver: 'Wallet API',
      method: 'GET',
      path: '/wallet/balance',
      status: 403,
      note: 'Truy cập bị từ chối: Token thiếu scope wallet:read',
    });

    res.setHeader('WWW-Authenticate', 'Bearer error="insufficient_scope", scope="wallet:read"');
    return res.status(403).json({
      error: 'insufficient_scope',
      error_description: 'The access token does not contain wallet:read scope',
    });
  }

  const userId = payload.sub;
  const userBalance = balances[userId] !== undefined ? balances[userId] : 0;

  const responseData = {
    user_id: userId,
    balance: userBalance,
    currency: 'VND',
    principal_type: payload.principal_type,
    client_id: payload.client_id,
  };

  if (!req.headers['x-internal-poll']) {
    telemetry.record({
      sender: 'Wallet API',
      receiver: 'Taxi Server',
      method: 'HTTP 200',
      path: '/wallet/balance',
      status: 200,
      stepType: 'response',
      note: `Thẩm định JWT ES256 offline thành công. Trả số dư ví: ${userBalance.toLocaleString('vi-VN')} đ`,
      resBody: responseData,
    });
  }

  return res.json(responseData);
});

// 2. POST /wallet/charges (Cần scope wallet:charge + principal_type=user + Idempotency-Key)
app.post('/wallet/charges', async (req, res) => {
  const authHeader = req.headers.authorization;
  const verification = await verifyAccessToken(authHeader);

  if (!verification.ok) {
    telemetry.record({
      sender: 'Wallet API',
      receiver: 'Taxi Server / Client',
      method: `HTTP ${verification.status}`,
      path: '/wallet/charges',
      status: verification.status,
      stepType: 'response',
      note: `Trừ tiền thất bại do token không hợp lệ: ${verification.errorDescription}`,
      resBody: { error: verification.error },
    });
    return res.status(verification.status).json({ error: verification.error, error_description: verification.errorDescription });
  }

  const payload = verification.payload;
  const scopes = (payload.scope || '').split(' ');

  // Kiểm tra scope wallet:charge
  if (!scopes.includes('wallet:charge')) {
    telemetry.record({
      sender: 'Wallet API',
      receiver: payload.client_id || payload.sub || 'Client',
      method: 'HTTP 403',
      path: '/wallet/charges',
      status: 403,
      stepType: 'response',
      note: 'Từ chối trừ tiền: access token không có scope wallet:charge',
      resBody: { error: 'insufficient_scope' },
    });
    return res.status(403).json({
      error: 'insufficient_scope',
      error_description: 'The access token does not contain wallet:charge scope',
    });
  }

  // Đề bài yêu cầu: principal_type phải là 'user' (client token như taxi-m2m bị 403 Forbidden)
  if (payload.principal_type !== 'user') {
    telemetry.record({
      sender: 'Wallet API',
      receiver: 'Client (taxi-m2m)',
      method: 'HTTP 403',
      path: '/wallet/charges',
      status: 403,
      stepType: 'response',
      note: 'Từ chối trừ tiền: Client token (principal_type=client) không thể ủy quyền trừ tiền ví người dùng',
      resBody: { error: 'forbidden' },
    });
    return res.status(403).json({
      error: 'forbidden',
      error_description: 'Only user principals can authorize wallet charges. Client credentials tokens are prohibited.',
    });
  }

  const idempotencyKey = req.headers['idempotency-key'];
  if (!idempotencyKey) {
    return res.status(400).json({
      error: 'invalid_request',
      error_description: 'Missing required Idempotency-Key header for billing transaction',
    });
  }

  // Kiểm tra Idempotency (Bảo vệ trừ trùng tiền)
  if (processedCharges.has(idempotencyKey)) {
    const cachedResponse = processedCharges.get(idempotencyKey);
    telemetry.record({
      sender: 'Wallet API',
      receiver: 'Taxi Server',
      method: 'HTTP 200',
      path: '/wallet/charges',
      status: 200,
      stepType: 'response',
      note: `BẢO VỆ IDEMPOTENCY: Idempotency-Key "${idempotencyKey}" đã từng xử lý. Trả lại kết quả cũ, KHÔNG tăng charge_count!`,
      resBody: cachedResponse,
    });
    return res.json({ ...cachedResponse, idempotency_replayed: true });
  }

  // Thực hiện trừ tiền
  const userId = payload.sub;
  const amount = Number(req.body.amount || 85000);
  const tripId = req.body.trip_id || 'trip_' + crypto.randomBytes(4).toString('hex');

  const currentBalance = balances[userId] !== undefined ? balances[userId] : 0;
  if (currentBalance < amount) {
    return res.status(400).json({
      error: 'insufficient_funds',
      error_description: `Số dư ví không đủ. Hiện có: ${currentBalance} đ, Cần thanh toán: ${amount} đ`,
    });
  }

  // Trừ tiền và tăng bộ đếm
  balances[userId] = currentBalance - amount;
  chargeCount += 1;

  const chargeId = 'ch_' + crypto.randomBytes(6).toString('hex');
  const result = {
    status: 'success',
    charge_id: chargeId,
    trip_id: tripId,
    user_id: userId,
    amount_charged: amount,
    new_balance: balances[userId],
    currency: 'VND',
    charge_count: chargeCount,
    timestamp: new Date().toISOString(),
  };

  processedCharges.set(idempotencyKey, result);

  telemetry.record({
    sender: 'Wallet API',
    receiver: 'Taxi Server',
    method: 'HTTP 200',
    path: '/wallet/charges',
    status: 200,
    stepType: 'response',
    note: `Trừ tiền thành công: ${amount.toLocaleString('vi-VN')} đ (Số dư còn: ${balances[userId].toLocaleString('vi-VN')} đ, Bộ đếm trừ tiền: ${chargeCount})`,
    resBody: result,
  });

  return res.json(result);
});

// 3. GET /public/rates (Client Credentials endpoint; cần rates:read)
app.get('/public/rates', async (req, res) => {
  const verification = await verifyAccessToken(req.headers.authorization);
  if (!verification.ok) {
    telemetry.record({
      sender: 'Client',
      receiver: 'Wallet API',
      method: 'GET',
      path: '/public/rates',
      status: verification.status,
      note: 'Từ chối bảng giá vì access token không hợp lệ',
      resBody: { error: verification.error },
    });
    return res.status(verification.status).json({
      error: verification.error,
      error_description: verification.errorDescription,
    });
  }

  const claims = verification.payload;
  const scopes = (claims.scope || '').split(' ').filter(Boolean);
  if (!scopes.includes('rates:read')) {
    telemetry.record({
      sender: claims.client_id || claims.sub || 'Client',
      receiver: 'Wallet API',
      method: 'GET',
      path: '/public/rates',
      status: 403,
      note: 'Từ chối bảng giá: token không có scope rates:read',
      resBody: { error: 'insufficient_scope' },
    });
    return res.status(403).json({
      error: 'insufficient_scope',
      error_description: 'The access token does not contain rates:read scope',
    });
  }

  const rates = {
    base_fare: 15000,
    rate_per_km: 12500,
    surge_multiplier: 1.0,
    currency: 'VND',
    updated_at: new Date().toISOString(),
  };

  telemetry.record({
    sender: claims.client_id || claims.sub || 'Client',
    receiver: 'Client',
    method: 'GET',
    path: '/public/rates',
    status: 200,
    note: 'Đã xác minh access token và scope rates:read; trả bảng giá cho client',
    resBody: rates,
  });

  return res.json(rates);
});

// 4. Admin API: Reset trạng thái ví & bộ đếm
app.post('/admin/reset', (req, res) => {
  balances = { ...DEFAULT_BALANCES };
  chargeCount = 0;
  processedCharges.clear();

  telemetry.record({
    sender: 'Admin / Reset Controller',
    receiver: 'Wallet API',
    method: 'POST',
    path: '/admin/reset',
    status: 200,
    note: 'Đã khôi phục số dư ví Alice = 500.000đ, charge_count = 0 và xóa bảng idempotency keys',
  });

  return res.json({
    success: true,
    message: 'Wallet API balances and charge counter reset successfully',
    balances,
    chargeCount,
  });
});

app.get('/admin/state', (req, res) => {
  res.json({
    balances,
    chargeCount,
    idempotencyKeysCount: processedCharges.size,
  });
});

// 5. Wallet App Client Endpoints (Cho màn hình mô phỏng Ví Wallet)
app.get('/wallet/history', (req, res) => {
  const userId = req.query.user_id || 'u_alice';
  const charges = Array.from(processedCharges.values()).filter(c => c.user_id === userId);
  res.json({ ok: true, charges, currentBalance: balances[userId] !== undefined ? balances[userId] : 0 });
});

app.listen(PORT, () => {
  console.log(`💰 Wallet Resource Server (API) running at http://localhost:${PORT}`);
  console.log(`   - GET  /wallet/balance (scope: wallet:read)`);
  console.log(`   - POST /wallet/charges (scope: wallet:charge, Idempotency-Key)`);
});
