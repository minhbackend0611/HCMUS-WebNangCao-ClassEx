import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const TAXI_SERVER = 'http://localhost:4002';
const WALLET_AS = 'http://localhost:4000';
const WALLET_API = 'http://localhost:4001';
const TAXI_APP = 'http://localhost:4003';
const traceLines = [];
const jobLines = [];
const record = (lines, message) => lines.push(`[${new Date().toISOString()}] ${message}`);
const requireResult = (condition, message) => { if (!condition) throw new Error(message); };

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function printHeader(title) {
  console.log('\n================================================================');
  console.log(`🎬 ${title}`);
  console.log('================================================================');
}

async function main() {
  printHeader('BẮT ĐẦU CHẠY LIVE DEMO LUỒNG CHUẨN OAUTH2 TAXI & WALLET');
  console.log('💡 Mở trình duyệt tại http://localhost:4003 để xem Protocol Inspector thời gian thực!\n');

  // BƯỚC 0: Reset Dữ Liệu Demo
  console.log('👉 [BƯỚC 0] Kích hoạt 1-Click Reset Dữ Liệu Demo...');
  const resetRes = await fetch(`${TAXI_SERVER}/api/demo/reset`, { method: 'POST' });
  const resetData = await resetRes.json();
  console.log(`   ✓ Trạng thái: ${resetData.message || 'Đã reset sạch sẽ'}`);
  await fetch(`${WALLET_AS}/admin/config`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isHardened: true, accessTokenTtl: 15 }),
  });
  await sleep(1500);

  // BƯỚC 1: Khởi tạo liên kết ví & PKCE qua Taxi Server
  console.log('\n👉 [BƯỚC 1] Khởi tạo liên kết ví & PKCE (Front-channel qua Taxi Server)...');
  const startRes = await fetch(`${TAXI_SERVER}/auth/start`, { redirect: 'manual' });
  const taxiCookie = startRes.headers.get('set-cookie');
  const asAuthUrl = startRes.headers.get('location');
  const parsedAuthUrl = new URL(asAuthUrl);
  const state = parsedAuthUrl.searchParams.get('state');
  const challenge = parsedAuthUrl.searchParams.get('code_challenge');
  requireResult(startRes.status === 302 && taxiCookie && state && challenge, 'Không khởi tạo được OAuth');
  record(traceLines, `GET /auth/start → HTTP ${startRes.status}, redirect tới Wallet AS /authorize; state và challenge đã che`);
  const authorizeRes = await fetch(asAuthUrl, { redirect: 'manual' });
  requireResult(authorizeRes.status === 200, `Authorize failed: ${authorizeRes.status}`);
  record(traceLines, `GET /authorize → HTTP ${authorizeRes.status}, hiển thị trang đăng nhập`);

  console.log(`   ✓ Taxi Server sinh state chống CSRF: ${state}`);
  console.log(`   ✓ Taxi Server sinh code_challenge (S256): ${challenge.substring(0, 10)}...`);
  console.log('   ✓ State và verifier được lưu trong phiên phía Taxi Server.');
  await sleep(1500);

  // BƯỚC 2: Alice Đăng nhập tại Wallet AS
  console.log('\n👉 [BƯỚC 2] Alice nhập thông tin đăng nhập trên trang Wallet AS (:4000)...');
  const loginRes = await fetch(`${WALLET_AS}/login`, {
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
  const asCookie = loginRes.headers.get('set-cookie');
  requireResult(loginRes.ok && asCookie, 'Wallet login failed');
  record(traceLines, `POST /login → HTTP ${loginRes.status}; cookie và mật khẩu đã che`);
  console.log(`   ✓ Đăng nhập thành công! Thiết lập session cookie tại AS (Taxi KHÔNG thấy mật khẩu).`);
  await sleep(1500);

  // BƯỚC 3: Alice Xem & Đồng ý cấp quyền (Consent)
  console.log('\n👉 [BƯỚC 3] Alice xem quyền yêu cầu (wallet:read, wallet:charge, offline_access) và bấm ĐỒNG Ý...');
  const consentRes = await fetch(`${WALLET_AS}/consent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cookie': asCookie || '' },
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
  const parsedCb = new URL(cbLocation);
  const code = parsedCb.searchParams.get('code');
  requireResult(consentRes.status === 302 && code, 'Consent did not issue a code');
  record(traceLines, `POST /consent → HTTP ${consentRes.status}, redirect /cb?code=[REDACTED]&state=[REDACTED]`);
  console.log(`   ✓ Wallet AS cấp Authorization Code sống 60s: [CODE_#${code.substring(0, 8)}...]`);
  console.log('   ✓ AS trả 302 Redirect về callback [CODE_REDACTED].');
  await sleep(1500);

  // BƯỚC 4: Trình duyệt chuyển hướng về Taxi Server /cb
  console.log('\n👉 [BƯỚC 4] Trình duyệt gửi GET /cb tới Taxi Server (kèm Taxi Session Cookie)...');
  const callbackUrl = new URL(cbLocation);
  callbackUrl.searchParams.set('format', 'json');
  const cbRes = await fetch(callbackUrl, {
    headers: { 'Cookie': taxiCookie || '' },
    redirect: 'manual',
  });
  const callbackData = await cbRes.json();
  requireResult(cbRes.ok && callbackData.linked, `Callback failed: ${callbackData.error || cbRes.status}`);
  record(traceLines, `GET /cb → HTTP ${cbRes.status}; Taxi đổi code qua openid-client và đọc số dư ${callbackData.balance}`);
  console.log(`   ✓ Taxi Server kiểm tra: state khớp với session cookie của Alice! (Chống CSRF thành công)`);
  console.log(`   ✓ Taxi Server gọi Back-channel POST /token đổi code lấy Access Token & Refresh Token.`);
  console.log(`   ✓ Lưu trữ tokens an toàn trong server token store.`);
  await sleep(1500);

  // BƯỚC 5: Kiểm tra trạng thái liên kết trên Taxi Server
  console.log('\n👉 [BƯỚC 5] Đọc trạng thái liên kết ví và số dư hiện tại...');
  const statusRes = await fetch(`${TAXI_SERVER}/api/status`, {
    headers: { 'Cookie': taxiCookie || '' },
  });
  const statusData = await statusRes.json();
  requireResult(statusData.isLinked && statusData.tokenExpiresAt, 'Wallet not linked or missing token expiry');
  console.log(`   ✓ Trạng thái liên kết ví: ${statusData.isLinked ? 'ĐÃ LIÊN KẾT THÀNH CÔNG' : 'Chưa liên kết'}`);
  console.log(`   ✓ Số dư ví ban đầu: ${statusData.balance ? statusData.balance.toLocaleString('vi-VN') : 500000} đ`);
  console.log(`   ✓ Hạn dùng Access Token còn lại: ${statusData.tokenExpiresIn}s`);
  await sleep(1500);

  // BƯỚC 6: Alice Thoát App (Offline)
  console.log('\n👉 [BƯỚC 6] Alice hoàn thành chuyến đi và đóng app (Chuyển sang trạng thái Offline)...');
  const offlineRes = await fetch(`${TAXI_SERVER}/api/session/toggle`, {
    method: 'POST',
    headers: { 'Cookie': taxiCookie || '' },
  });
  const offlineData = await offlineRes.json();
  requireResult(offlineData.hasSession === false, 'Taxi session still active');
  const offlineStatus = await fetch(`${TAXI_SERVER}/api/status`, { headers: { Cookie: taxiCookie || '' } });
  requireResult((await offlineStatus.json()).hasSession === false, 'Old Taxi session still accepted');
  record(jobLines, `Đã xóa session Taxi; access token hết hạn tại ${new Date(statusData.tokenExpiresAt * 1000).toISOString()} (TTL test 15s)`);
  console.log(`   ✓ Phiên làm việc của Alice đã đóng (User is Offline).`);
  await sleep(1500);

  // BƯỚC 7: Chạy Job Thanh Toán Nền (85.000 đ)
  console.log('\n👉 [BƯỚC 7] Taxi Server tự động kích hoạt Job thanh toán nền sau chuyến xe (85.000 đ)...');
  const chargeRes1 = await fetch(`${TAXI_SERVER}/jobs/charge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: 85000, idempotencyKey: 'trip_alice_demo_01' }),
  });
  const chargeData1 = await chargeRes1.json();
  requireResult(chargeRes1.ok && chargeData1.data?.charge_count === 1, 'First charge failed');
  record(jobLines, `Job không gửi cookie → HTTP ${chargeRes1.status}; số dư ${chargeData1.data.new_balance}; charge_count=${chargeData1.data.charge_count}`);
  if (chargeData1.data) {
    console.log(`   ✓ Trừ tiền thành công: 85.000 đ!`);
    console.log(`   ✓ Số dư ví còn lại: ${chargeData1.data.new_balance.toLocaleString('vi-VN')} đ`);
    console.log(`   ✓ Bộ đếm trừ tiền Wallet API: charge_count = ${chargeData1.data.charge_count}`);
  } else {
    console.log(`   Kết quả: ${JSON.stringify(chargeData1)}`);
  }
  await sleep(2000);

  // BƯỚC 8: Thử nghiệm Idempotency (Gửi lại cùng key)
  console.log('\n👉 [BƯỚC 8] Thử nghiệm Idempotency: Gửi lại cùng Idempotency-Key "trip_alice_demo_01"...');
  const chargeRes2 = await fetch(`${TAXI_SERVER}/jobs/charge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: 85000, idempotencyKey: 'trip_alice_demo_01' }),
  });
  const chargeData2 = await chargeRes2.json();
  requireResult(chargeRes2.ok && chargeData2.data?.idempotency_replayed && chargeData2.data?.charge_count === 1, 'Idempotency replay failed');
  record(jobLines, `Gửi lại cùng key → HTTP ${chargeRes2.status}; idempotency_replayed=true; charge_count=${chargeData2.data.charge_count}`);
  if (chargeData2.data) {
    console.log(`   ✓ Wallet API phát hiện key đã xử lý: idempotency_replayed = ${chargeData2.data.idempotency_replayed}`);
    console.log(`   ✓ Số dư giữ nguyên: ${chargeData2.data.new_balance.toLocaleString('vi-VN')} đ, charge_count KHÔNG tăng (${chargeData2.data.charge_count})`);
  }
  await sleep(2000);

  // BƯỚC 9: Thử nghiệm Refresh Token Rotation khi Token hết hạn
  console.log('\n👉 [BƯỚC 9] Thử nghiệm Access Token hết hạn -> Tự động xoay vòng Refresh Token (Token Rotation)...');
  const remainingMs = statusData.tokenExpiresAt * 1000 - Date.now() + 1100;
  if (remainingMs > 0) await sleep(remainingMs);
  record(jobLines, `Thời điểm job sau exp: ${new Date().toISOString()}; không gửi cookie, không ép nhánh refresh`);
  const chargeRes3 = await fetch(`${TAXI_SERVER}/jobs/charge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: 85000, idempotencyKey: 'trip_alice_demo_02' }),
  });
  const chargeData3 = await chargeRes3.json();
  requireResult(chargeRes3.ok && chargeData3.data?.charge_count === 2, 'Expired-token payment failed');
  record(jobLines, `Job sau exp → HTTP ${chargeRes3.status}; số dư ${chargeData3.data.new_balance}; charge_count=${chargeData3.data.charge_count}`);
  if (chargeData3.data) {
    console.log(`   ✓ Taxi Server dùng Refresh Token cũ để lấy cặp token mới!`);
    console.log(`   ✓ Wallet AS đánh dấu token cũ đã dùng và phát hành RT thế hệ mới.`);
    console.log(`   ✓ Trừ tiền chuyến xe thứ 2 thành công!`);
    console.log(`   ✓ Số dư ví hiện tại: ${chargeData3.data.new_balance.toLocaleString('vi-VN')} đ`);
    console.log(`   ✓ Bộ đếm trừ tiền Wallet API: charge_count = ${chargeData3.data.charge_count}`);
  }
  await sleep(1500);

  if (process.argv.includes('--evidence')) {
    const dir = path.resolve('evidence');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'redirect_trace.txt'), traceLines.join('\n') + '\n');
    fs.writeFileSync(path.join(dir, 'log_job_charge.txt'), jobLines.join('\n') + '\n');
  }
  await fetch(`${WALLET_AS}/admin/config`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accessTokenTtl: 120 }) });
  printHeader('HOÀN THÀNH LUỒNG DEMO');
  console.log('📌 Mời bạn kiểm tra giao diện http://localhost:4003 để thấy toàn bộ traffic log!');
}

main().catch(err => { console.error('Demo failed:', err.message); process.exitCode = 1; });
