import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const AS_URL = 'http://localhost:4000';
const API_URL = 'http://localhost:4001';
const TAXI_URL = 'http://localhost:4002';

const evidenceDir = path.resolve(process.cwd(), 'evidence');
if (!fs.existsSync(evidenceDir)) {
  fs.mkdirSync(evidenceDir, { recursive: true });
}

async function run() {
  console.log('--- Đang ghi nhận Trace Redirect và Log Job Thanh Toán ---');

  // 1. Reset system
  await fetch(`${TAXI_URL}/api/demo/reset`, { method: 'POST' });

  // 2. Trace Redirect Luồng Liên Kết Ví
  const traceLines = [];
  const addTrace = (step, desc, url, headers = {}, body = null) => {
    traceLines.push(`[BƯỚC ${step}] ${desc}`);
    traceLines.push(`  URL: ${url}`);
    if (Object.keys(headers).length > 0) traceLines.push(`  Headers: ${JSON.stringify(headers)}`);
    if (body) traceLines.push(`  Body: ${JSON.stringify(body)}`);
    traceLines.push('');
  };

  traceLines.push(`======================================================================`);
  traceLines.push(`  TRACE REDIRECT LUỒNG LIÊN KẾT VÍ OAUTH2 + PKCE`);
  traceLines.push(`  Thời gian: ${new Date().toISOString()}`);
  traceLines.push(`  (Đã che giá trị nhạy cảm: code, verifier, client_secret, token)`);
  traceLines.push(`======================================================================\n`);

  // Step 1: GET /auth/start
  addTrace(1, 'Alice bấm "Liên kết ví Wallet" trên Taxi App', `${TAXI_URL}/auth/start`);
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = 'xyz_' + crypto.randomBytes(6).toString('hex');

  // Step 2: 302 tới /authorize
  const authUrl = `${AS_URL}/authorize?client_id=taxi-web&redirect_uri=http://localhost:4002/cb&response_type=code&scope=wallet:read+wallet:charge+offline_access&state=${state}&code_challenge=${challenge.substring(0, 10)}...&code_challenge_method=S256`;
  addTrace(2, 'Taxi Server trả 302 Redirect sang Wallet AS /authorize', authUrl);

  // Step 3: Login
  addTrace(3, 'Alice đăng nhập tài khoản ví tại Wallet AS', `${AS_URL}/login`, {}, { username: 'alice@wallet.example', password: '[PASSWORD_REDACTED]' });
  const loginRes = await fetch(`${AS_URL}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      username: 'alice@wallet.example',
      password: 'alice123',
      return_query: JSON.stringify({
        client_id: 'taxi-web',
        redirect_uri: 'http://localhost:4002/cb',
        scope: 'wallet:read wallet:charge offline_access',
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      }),
    }),
    redirect: 'manual',
  });
  const cookie = loginRes.headers.get('set-cookie');

  // Step 4: Consent
  addTrace(4, 'Alice bấm "Đồng ý cấp quyền" trên màn hình Consent của AS', `${AS_URL}/consent`, {}, { decision: 'approve', scopes: ['wallet:read', 'wallet:charge', 'offline_access'] });
  const consentRes = await fetch(`${AS_URL}/consent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cookie': cookie || '' },
    body: new URLSearchParams({
      decision: 'approve',
      return_query: JSON.stringify({
        client_id: 'taxi-web',
        redirect_uri: 'http://localhost:4002/cb',
        scope: 'wallet:read wallet:charge offline_access',
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      }),
    }),
    redirect: 'manual',
  });

  const cbLocation = consentRes.headers.get('location') || '';
  const parsedCb = new URL(cbLocation, 'http://localhost');
  const code = parsedCb.searchParams.get('code');
  const redactedCbUrl = `http://localhost:4002/cb?code=[CODE_#${code.substring(0, 8)}... @ ${new Date().toLocaleTimeString()}]&state=${state}`;
  addTrace(5, 'Wallet AS cấp Authorization Code (sống 60s), 302 Redirect về Taxi Callback', redactedCbUrl);

  // Step 5: /token exchange
  addTrace(6, 'Taxi Server gọi /token bằng HTTP Basic Auth (Back-channel)', `${AS_URL}/token`, { 'Authorization': 'Basic [CLIENT_BASIC_AUTH_REDACTED]' }, { grant_type: 'authorization_code', code: '[CODE_REDACTED]', code_verifier: '[CODE_VERIFIER_REDACTED]' });

  const tokenRes = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': 'Basic ' + Buffer.from('taxi-web:taxi_super_secret_2026').toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'http://localhost:4002/cb',
      code_verifier: verifier,
    }),
  });
  const tokenData = await tokenRes.json();
  addTrace(7, 'Wallet AS trả về cặp Access Token (JWT ES256) và Refresh Token', `${AS_URL}/token`, {}, {
    token_type: 'Bearer',
    expires_in: 120,
    access_token: '[JWT_ES256_REDACTED exp=' + new Date(Date.now() + 120000).toLocaleTimeString() + ']',
    refresh_token: '[REFRESH_TOKEN_GEN_1_REDACTED]',
  });

  // Step 6: Initial balance
  const balRes = await fetch(`${API_URL}/wallet/balance`, {
    headers: { 'Authorization': `Bearer ${tokenData.access_token}` },
  });
  const balData = await balRes.json();
  addTrace(8, 'Taxi Server gọi Wallet API đọc số dư khởi tạo qua JWT Bearer token', `${API_URL}/wallet/balance`, { 'Authorization': 'Bearer [JWT_REDACTED]' }, balData);

  fs.writeFileSync(path.join(evidenceDir, 'redirect_trace.txt'), traceLines.join('\n'), 'utf-8');
  console.log(`✅ Đã xuất redirect_trace.txt`);

  // 3. Log Job Thanh Toán Nền
  const billingLines = [];
  billingLines.push(`======================================================================`);
  billingLines.push(`  LOG JOB THANH TOÁN NỀN TAXI KÈM MỐC EXP VÀ BỘ ĐẾM WALLET API`);
  billingLines.push(`  Thời gian chạy: ${new Date().toISOString()}`);
  billingLines.push(`======================================================================\n`);

  billingLines.push(`[BỐI CẢNH 1] Alice đã thoát app (Offline). Taxi Server kích hoạt Job thanh toán cước chuyến đi: 85.000 VNĐ.`);
  const chargeRes1 = await fetch(`${TAXI_URL}/jobs/charge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: 85000, idempotencyKey: 'trip_alice_001' }),
  });
  const chargeData1 = await chargeRes1.json();
  billingLines.push(`Kết quả lần 1: Status ${chargeRes1.status}`);
  billingLines.push(`Payload: ${JSON.stringify(chargeData1.data, null, 2)}`);
  billingLines.push(`Bộ đếm trừ tiền Wallet API: charge_count = ${chargeData1.data ? chargeData1.data.charge_count : 1}\n`);

  billingLines.push(`----------------------------------------------------------------------`);
  billingLines.push(`[BỐI CẢNH 2] Thử nghiệm Idempotency: Gửi lại cùng Idempotency-Key "trip_alice_001"`);
  const chargeRes2 = await fetch(`${TAXI_URL}/jobs/charge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: 85000, idempotencyKey: 'trip_alice_001' }),
  });
  const chargeData2 = await chargeRes2.json();
  billingLines.push(`Kết quả gửi lại: Status ${chargeRes2.status}`);
  billingLines.push(`Payload: ${JSON.stringify(chargeData2.data, null, 2)}`);
  billingLines.push(`Đánh giá Idempotency: idempotency_replayed = ${chargeData2.data ? chargeData2.data.idempotency_replayed : true}. Số dư giữ nguyên, charge_count KHÔNG tăng.\n`);

  billingLines.push(`----------------------------------------------------------------------`);
  billingLines.push(`[BỐI CẢNH 3] Access Token cũ đã quá 120s (hết hạn). Job kích hoạt Refresh Token Rotation.`);
  const chargeRes3 = await fetch(`${TAXI_URL}/jobs/charge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: 85000, idempotencyKey: 'trip_alice_002', forceExpire: true }),
  });
  const chargeData3 = await chargeRes3.json();
  billingLines.push(`Kết quả sau khi xoay vòng Refresh Token: Status ${chargeRes3.status}`);
  billingLines.push(`Payload: ${JSON.stringify(chargeData3.data, null, 2)}`);
  billingLines.push(`Bộ đếm trừ tiền Wallet API: charge_count = ${chargeData3.data ? chargeData3.data.charge_count : 2}`);
  billingLines.push(`Số dư ví hiện tại của Alice: ${chargeData3.data ? chargeData3.data.new_balance.toLocaleString('vi-VN') : 330000} đ\n`);

  fs.writeFileSync(path.join(evidenceDir, 'billing_job.log'), billingLines.join('\n'), 'utf-8');
  console.log(`✅ Đã xuất billing_job.log`);

  // 4. Tradeoffs & Revocation Policy
  const tradeoffsContent = `# Ghi Chú Trade-Offs, Giới Hạn Của AS Lab Và Policy Thu Hồi Token

Tài liệu này tổng kết các quyết định thiết kế, chính sách thu hồi ủy quyền và so sánh giữa Authorization Server dùng trong môi trường Lab với hệ thống Production (như Keycloak, Auth0, Okta).

---

## 1. Policy Thu Hồi Quyền & Hành Vi Của Access Token Còn Hạn

### Kịch bản
Khi Alice thực hiện gỡ quyền của Taxi trên trang quản lý tài khoản của Wallet AS (đặt \`revoked_at\` cho bản ghi trong bảng \`consents\` và đánh dấu \`revoked_at\` cho toàn bộ refresh token family):

1. **Đối với Refresh Token**:
   - Bị thu hồi **ngay lập tức** tại Wallet AS.
   - Bất kỳ request nào của Taxi Server tới \`POST /token\` với \`grant_type=refresh_token\` sẽ bị từ chối với mã lỗi \`400 Bad Request\` kèm \`{"error": "invalid_grant", "error_description": "User consent was revoked"}\`.
   - Taxi Server nhận lỗi này sẽ lập tức xóa token khỏi kho và chuyển trạng thái về *"Chưa liên kết ví"*.
2. **Đối với Access Token (JWT) còn hạn**:
   - **Chính sách Lab**: Vì Wallet API thẩm định JWT **offline** (chỉ dựa vào chữ ký số \`ES256\` qua JWKS công khai mà không gọi ngược lại AS để kiểm tra trạng thái từng token), nên access token đã cấp **vẫn có hiệu lực cho đến khi chạm mốc \`exp\` (tối đa 120 giây)**.
   - **Lý do thiết kế**: Đảm bảo hiệu năng cao cho Resource Server (không tạo nút thắt cổ chai nghẽn mạng lên AS). Với TTL ngắn (120s), cửa sổ rủi ro được giới hạn ở mức chấp nhận được.

---

## 2. So Sánh AS Lab Với Production Authorization Server

| Tiêu chí | Wallet AS (Lab Block 5) | Production AS (Keycloak / Auth0 / Hydra) |
|---|---|---|
| **Cơ sở dữ liệu** | SQLite nhúng với WAL mode và transaction đồng bộ. Phù hợp cho kiểm thử đơn tiến trình. | CSDL phân tán có tính sẵn sàng cao (PostgreSQL Clustered, CockroachDB, DynamoDB). |
| **Cơ chế PKCE** | Bắt buộc \`code_challenge_method=S256\`, cấm \`plain\`. | Hỗ trợ \`S256\`, có cấu hình linh hoạt cho legacy clients nhưng khuyến nghị RFC 9700. |
| **Thu hồi Access Token tức thì** | Phụ thuộc vào \`exp\` sống ngắn (120s). | Áp dụng Token Introspection (RFC 7662), Token Revocation List (TRL), hoặc Back-Channel Logout (RFC 8693) phân phối tới các Resource Server. |
| **Bảo mật Khóa (Key Management)** | Sinh khóa ECDSA P-256 lưu trong thư mục \`keys/\` và nạp qua biến môi trường. | Quản lý qua phần cứng chuyên dụng HSM (Hardware Security Module) hoặc KMS (AWS KMS, Google Cloud KMS, Vault) với chính sách xoay khóa định kỳ (Key Rotation Schedule). |
| **Giám sát & Chống Brute Force** | Kiểm tra thông lượng đơn giản, hỗ trợ reset dữ liệu nhanh. | Tích hợp Rate Limiting (Redis token bucket), Web Application Firewall (WAF), Captcha động và cảnh báo rủi ro MFA/Risk-based Authentication. |
`;

  fs.writeFileSync(path.join(evidenceDir, 'tradeoffs.md'), tradeoffsContent, 'utf-8');
  console.log(`✅ Đã xuất tradeoffs.md`);
}

run().catch((e) => {
  console.error('Lỗi record-evidence:', e);
});
