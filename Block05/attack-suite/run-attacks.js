import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { telemetry } from '../shared/telemetry.js';
import 'dotenv/config';

const AS_URL = 'http://localhost:4000';
const evidenceDir = path.resolve(process.cwd(), 'evidence');
if (!fs.existsSync(evidenceDir)) {
  fs.mkdirSync(evidenceDir, { recursive: true });
}

// Lấy tham số --mode=before hoặc --mode=after
const modeArg = process.argv.find((arg) => arg.startsWith('--mode=')) || '--mode=after';
const mode = modeArg.split('=')[1]; // 'before' | 'after'
const isHardened = mode === 'after';

// Lấy tham số --scenario=N (nếu muốn chạy riêng lẻ 1 kịch bản)
const scenarioArg = process.argv.find((arg) => arg.startsWith('--scenario='));
const targetScenario = scenarioArg ? Number(scenarioArg.split('=')[1]) : null;

const logLines = [];
function log(msg) {
  msg = String(msg)
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[ACCESS_TOKEN_REDACTED]')
    .replace(/\brt_[A-Za-z0-9_-]{20,}/g, '[REFRESH_TOKEN_REDACTED]')
    .replace(/Basic\s+[A-Za-z0-9+/=]+/gi, 'Basic [REDACTED]');
  console.log(msg);
  logLines.push(msg);
}

function basicAuth(clientId, clientSecret) {
  return 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function recordStep(step) {
  try {
    await fetch('http://localhost:4003/api/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(step),
    });
  } catch (e) {
    telemetry.record(step);
  }
  await sleep(100);
}

async function setHardening(hardened) {
  try {
    await fetch(`${AS_URL}/admin/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isHardened: hardened, authCodeTtl: 60, accessTokenTtl: 120 }),
    });
    await fetch(`${AS_URL}/admin/reset`, { method: 'POST' });
  } catch (e) {
    console.error('Cannot connect to Wallet AS at http://localhost:4000. Is it running?');
    process.exit(1);
  }
}

// Helper: Tự động lấy một Authorization Code hợp lệ qua API nội bộ của AS
async function issueValidCode(clientId = 'taxi-web', redirectUri = 'http://localhost:4002/cb', scope = 'wallet:read wallet:charge offline_access', verifier = null) {
  const codeVerifier = verifier || crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const state = 'state_' + crypto.randomBytes(8).toString('hex');

  // Đăng nhập Alice và lấy consent
  const loginRes = await fetch(`${AS_URL}/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-telemetry-skip': 'true',
    },
    body: new URLSearchParams({
      username: 'alice@wallet.example',
      password: 'alice123',
      return_query: JSON.stringify({
        client_id: clientId,
        redirect_uri: redirectUri,
        scope,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      }),
    }),
    redirect: 'manual',
  });

  const cookie = loginRes.headers.get('set-cookie');

  // Cấp consent
  const consentRes = await fetch(`${AS_URL}/consent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Cookie': cookie || '',
      'x-telemetry-skip': 'true',
    },
    body: new URLSearchParams({
      decision: 'approve',
      user_id: 'u_alice',
      client_id: clientId,
      scope,
      redirect_uri: redirectUri,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    }),
    redirect: 'manual',
  });

  const location = consentRes.headers.get('location') || '';
  const url = new URL(location, 'http://localhost');
  const code = url.searchParams.get('code');

  return { code, codeVerifier, codeChallenge, state, redirectUri };
}

// ==========================================
// ĐỊNH NGHĨA 9 KỊCH BẢN TẤN CÔNG ĐỘC LẬP
// MÔ PHỎNG ĐẦY ĐỦ LUỒNG USER - HỆ THỐNG - HACKER KHAI THÁC KẼ HỞ (SLIDE C4)
// ==========================================

async function scenario1() {
  log(`[KỊCH BẢN 1] redirect_uri không đăng ký (http://evil.example/cb)`);
  log(`Bối cảnh an ninh: Hacker tạo liên kết ủy quyền độc hại gài redirect_uri sang máy chủ của mình và lừa Alice click...`);

  // Bước 1: Phishing
  await recordStep({
    sender: 'Hacker (Kẻ tấn công)',
    receiver: 'Trình duyệt',
    method: 'Phishing Link',
    path: '/authorize?client_id=taxi-web&redirect_uri=http://evil.example/cb...',
    channel: 'Front-channel',
    isAttack: true,
    attackScenario: 'Kịch bản 1: redirect_uri lạ (evil.example)',
    note: '🥷 Hacker gửi link liên kết ví độc hại (gài redirect_uri=http://evil.example/cb) dụ dỗ Alice click để chiếm đoạt Code',
  });

  // Bước 2: Trình duyệt mở link gửi GET /authorize
  await recordStep({
    sender: 'Trình duyệt',
    receiver: 'Wallet AS',
    method: 'GET',
    path: '/authorize?client_id=taxi-web&redirect_uri=http://evil.example/cb&response_type=code&scope=wallet:read&state=xyz&code_challenge=test&code_challenge_method=S256',
    channel: 'Front-channel',
    isAttack: true,
    attackScenario: 'Kịch bản 1: redirect_uri lạ (evil.example)',
    reqQuery: { client_id: 'taxi-web', redirect_uri: 'http://evil.example/cb', response_type: 'code', scope: 'wallet:read', state: 'xyz', code_challenge: 'test', code_challenge_method: 'S256' },
    note: '💻 Trình duyệt gửi yêu cầu GET /authorize với redirect_uri lạ http://evil.example/cb',
  });

  const res1 = await fetch(`${AS_URL}/authorize?client_id=taxi-web&redirect_uri=http://evil.example/cb&response_type=code&scope=wallet:read&state=xyz&code_challenge=test&code_challenge_method=S256`, {
    headers: {
      'x-telemetry-skip': 'true',
    },
    redirect: 'manual',
  });
  const text1 = await res1.text();
  log(`Status: ${res1.status}`);

  if (res1.status === 400 && text1.includes('invalid_redirect_uri')) {
    log(`Kết quả: [CHẶN THÀNH CÔNG] AS báo HTTP 400 tại chỗ, KHÔNG redirect sang URI lạ.`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Trình duyệt',
      method: 'HTTP 400',
      path: '/authorize',
      status: 400,
      stepType: 'response',
      channel: 'Front-channel',
      isAttack: true,
      attackScenario: 'Kịch bản 1: redirect_uri lạ (evil.example)',
      resBody: { error: 'invalid_redirect_uri', error_description: 'redirect_uri không nằm trong danh sách đăng ký của client' },
      note: '🛡️ [CHẶN THÀNH CÔNG - RFC 6749 10.6] AS kiểm tra whitelist thất bại, báo HTTP 400 tại chỗ, tuyệt đối KHÔNG redirect để tránh lộ code!',
    });
  } else if (res1.status === 302) {
    const loc = res1.headers.get('location') || '';
    log(`Kết quả: [HỚ HÊNH BẢO MẬT] AS redirect sang ${loc}`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Trình duyệt',
      method: 'HTTP 302',
      path: '/authorize',
      status: 302,
      stepType: 'response',
      channel: 'Front-channel',
      resHeaders: { Location: loc },
      isAttack: true,
      attackScenario: 'Kịch bản 1: redirect_uri lạ (evil.example)',
      note: '⚠️ [LỖ HỔNG BASELINE] AS bỏ qua kiểm tra whitelist, chuyển hướng (302) sang máy chủ của Hacker!',
    });
    await recordStep({
      sender: 'Trình duyệt',
      receiver: 'Hacker (Kẻ tấn công)',
      method: 'HTTP 302',
      path: loc,
      channel: 'Front-channel',
      isAttack: true,
      attackScenario: 'Kịch bản 1: redirect_uri lạ (evil.example)',
      note: '🥷 [HACKER CƯỚP CODE] Trình duyệt theo lệnh chuyển hướng mang theo Authorization Code về máy chủ Hacker!',
    });
  } else {
    log(`Kết quả: Status ${res1.status}`);
  }
  log(`----------------------------------------------------------------------\n`);
}

async function scenario2() {
  log(`[KỊCH BẢN 2] Thiếu code_challenge tại /authorize`);
  log(`Bối cảnh an ninh: Ứng dụng hoặc kẻ tấn công cố tình loại bỏ tham số PKCE code_challenge nhằm hạ cấp bảo mật...`);

  // Bước 1: Alice bấm liên kết ví trên Taxi App
  await recordStep({
    sender: 'Trình duyệt',
    receiver: 'Taxi Server',
    method: 'GET',
    path: '/auth/start',
    channel: 'Front-channel',
    note: 'Alice bấm "Liên kết ví" trên ứng dụng Taxi Go',
  });

  // Bước 2: Chuyển hướng nhưng thiếu code_challenge
  await recordStep({
    sender: 'Taxi Server',
    receiver: 'Trình duyệt',
    method: 'HTTP 302',
    path: '/auth/start',
    status: 302,
    channel: 'Front-channel',
    resHeaders: { Location: '/authorize?client_id=taxi-web (thiếu code_challenge)' },
    note: '⚠️ [KẼ HỞ HỆ THỐNG] Yêu cầu chuyển hướng bị gỡ bỏ tham số code_challenge (hạ cấp bỏ PKCE)',
  });

  // Bước 3: Trình duyệt gửi GET /authorize không có PKCE
  await recordStep({
    sender: 'Trình duyệt',
    receiver: 'Wallet AS',
    method: 'GET',
    path: '/authorize?client_id=taxi-web&redirect_uri=http://localhost:4002/cb&response_type=code&scope=wallet:read&state=xyz',
    channel: 'Front-channel',
    isAttack: true,
    attackScenario: 'Kịch bản 2: Thiếu PKCE code_challenge',
    reqQuery: { client_id: 'taxi-web', redirect_uri: 'http://localhost:4002/cb', response_type: 'code', scope: 'wallet:read', state: 'xyz' },
    note: '💻 Trình duyệt gửi yêu cầu GET /authorize không có code_challenge',
  });

  const res2 = await fetch(`${AS_URL}/authorize?client_id=taxi-web&redirect_uri=http://localhost:4002/cb&response_type=code&scope=wallet:read&state=xyz`, {
    headers: {
      'x-telemetry-skip': 'true',
    },
    redirect: 'manual',
  });
  log(`Status: ${res2.status}`);
  const loc2 = res2.headers.get('location') || '';
  log(`Redirect Location: ${loc2}`);

  if (loc2.includes('error=invalid_request')) {
    log(`Kết quả: [CHẶN THÀNH CÔNG] AS từ chối bằng 302 kèm error=invalid_request và giữ nguyên state.`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Trình duyệt',
      method: 'HTTP 302',
      path: '/authorize',
      status: 302,
      stepType: 'response',
      channel: 'Front-channel',
      resHeaders: { Location: loc2 },
      isAttack: true,
      attackScenario: 'Kịch bản 2: Thiếu PKCE code_challenge',
      note: '🛡️ [CHẶN THÀNH CÔNG - RFC 7636 & BCP] AS bắt buộc PKCE S256, từ chối cấp code bằng 302 error=invalid_request!',
    });
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Yêu cầu được chấp thuận mà không có PKCE.`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Trình duyệt',
      method: 'HTTP 200',
      path: '/authorize',
      status: 200,
      stepType: 'response',
      channel: 'Front-channel',
      isAttack: true,
      attackScenario: 'Kịch bản 2: Thiếu PKCE code_challenge',
      note: '⚠️ [LỖ HỔNG BASELINE] AS chấp thuận yêu cầu không có PKCE, mở đường cho app độc chặn trộm code mà không cần verifier!',
    });
  }
  log(`----------------------------------------------------------------------\n`);
}

async function scenario3() {
  log(`[KỊCH BẢN 3] Xin scope không được phép (wallet:admin)`);
  log(`Bối cảnh an ninh: Kẻ tấn công hoặc client can thiệp URL để tiêm scope vượt quyền quản trị ví...`);

  await recordStep({
    sender: 'Hacker (Kẻ tấn công)',
    receiver: 'Trình duyệt',
    method: 'Tamper Scope',
    path: '/authorize?scope=wallet:admin',
    channel: 'Front-channel',
    isAttack: true,
    attackScenario: 'Kịch bản 3: Xin scope ngoài quyền (wallet:admin)',
    note: '🥷 Hacker can thiệp sửa tham số scope thành wallet:admin để leo thang đặc quyền quản trị ví',
  });

  await recordStep({
    sender: 'Trình duyệt',
    receiver: 'Wallet AS',
    method: 'GET',
    path: '/authorize?client_id=taxi-web&redirect_uri=http://localhost:4002/cb&response_type=code&scope=wallet:admin&state=xyz&code_challenge=test&code_challenge_method=S256',
    channel: 'Front-channel',
    isAttack: true,
    attackScenario: 'Kịch bản 3: Xin scope ngoài quyền (wallet:admin)',
    reqQuery: { client_id: 'taxi-web', scope: 'wallet:admin', redirect_uri: 'http://localhost:4002/cb' },
    note: '💻 Trình duyệt gửi GET /authorize kèm scope tối cao wallet:admin',
  });

  const res3 = await fetch(`${AS_URL}/authorize?client_id=taxi-web&redirect_uri=http://localhost:4002/cb&response_type=code&scope=wallet:admin&state=xyz&code_challenge=test&code_challenge_method=S256`, {
    headers: {
      'x-telemetry-skip': 'true',
    },
    redirect: 'manual',
  });
  log(`Status: ${res3.status}`);
  const loc3 = res3.headers.get('location') || '';
  log(`Redirect Location: ${loc3}`);

  if (loc3.includes('error=invalid_scope')) {
    log(`Kết quả: [CHẶN THÀNH CÔNG] AS từ chối với error=invalid_scope.`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Trình duyệt',
      method: 'HTTP 302',
      path: '/authorize',
      status: 302,
      stepType: 'response',
      channel: 'Front-channel',
      resHeaders: { Location: loc3 },
      isAttack: true,
      attackScenario: 'Kịch bản 3: Xin scope ngoài quyền (wallet:admin)',
      note: '🛡️ [CHẶN THÀNH CÔNG] AS phát hiện scope wallet:admin không nằm trong danh mục của client taxi-web -> 302 invalid_scope!',
    });
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Scope lạ không bị kiểm tra.`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Trình duyệt',
      method: 'HTTP 200',
      path: '/authorize',
      status: 200,
      stepType: 'response',
      channel: 'Front-channel',
      isAttack: true,
      attackScenario: 'Kịch bản 3: Xin scope ngoài quyền (wallet:admin)',
      note: '⚠️ [LỖ HỔNG BASELINE] AS bỏ qua kiểm tra scope, sẵn sàng cấp quyền quản trị trái phép!',
    });
  }
  log(`----------------------------------------------------------------------\n`);
}

async function scenario4() {
  log(`[KỊCH BẢN 4] Sai client_secret tại POST /token`);
  log(`Bối cảnh an ninh: Kẻ tấn công biết client_id (taxi-web) nhưng không có secret, mạo danh Taxi Server gửi request đổi token...`);

  await recordStep({
    sender: 'Hacker (Kẻ tấn công)',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/token',
    stepType: 'request',
    isAttack: true,
    attackScenario: 'Kịch bản 4: Sai client_secret tại POST /token',
    reqHeaders: { Authorization: 'Basic dGF4aS13ZWI6d3Jvbmdfc2VjcmV0...' },
    reqBody: { grant_type: 'authorization_code', code: 'mock_code', client_id: 'taxi-web' },
    note: '🥷 Hacker mạo danh Taxi Server gửi POST /token với client_secret giả mạo (wrong_secret_12345)',
  });

  const res4 = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', 'wrong_secret_12345'),
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-telemetry-skip': 'true',
    },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: 'mock_code' }),
  });
  const data4 = await res4.json();
  log(`Status: ${res4.status}, Response: ${JSON.stringify(data4)}`);

  if (res4.status === 401 && data4.error === 'invalid_client') {
    log(`Kết quả: [CHẶN THÀNH CÔNG] AS trả 401 Unauthorized kèm error="invalid_client".`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Hacker (Kẻ tấn công)',
      method: 'HTTP 401',
      path: '/token',
      status: 401,
      stepType: 'response',
      isAttack: true,
      attackScenario: 'Kịch bản 4: Sai client_secret tại POST /token',
      resBody: data4,
      note: '🛡️ [CHẶN THÀNH CÔNG - RFC 6749 2.3.1] AS xác thực client_secret thất bại -> 401 invalid_client!',
    });
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Chấp nhận secret sai.`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Hacker (Kẻ tấn công)',
      method: `HTTP ${res4.status}`,
      path: '/token',
      status: res4.status,
      stepType: 'response',
      isAttack: true,
      attackScenario: 'Kịch bản 4: Sai client_secret tại POST /token',
      resBody: data4,
      note: '⚠️ [LỖ HỔNG BASELINE] AS không kiểm tra nghiêm ngặt client_secret!',
    });
  }
  log(`----------------------------------------------------------------------\n`);
}

async function scenario5() {
  log(`[KỊCH BẢN 5] Sai code_verifier tại POST /token (Mô phỏng PKCE chống trộm code - Slide 32)`);
  log(`BƯỚC 1: Alice và Taxi Server thực hiện quy trình ủy quyền hợp lệ...`);

  // Bước 1: Alice bấm liên kết ví
  await recordStep({
    sender: 'Trình duyệt',
    receiver: 'Taxi Server',
    method: 'GET',
    path: '/auth/start',
    channel: 'Front-channel',
    note: 'Alice bấm "Liên kết ví" trên ứng dụng Taxi Go',
  });

  // Bước 2: Taxi Server sinh session, code_verifier & code_challenge
  await recordStep({
    sender: 'Taxi Server',
    receiver: 'Trình duyệt',
    method: 'HTTP 302',
    path: '/auth/start',
    status: 302,
    channel: 'Front-channel',
    resHeaders: { Location: '/authorize?code_challenge=...' },
    note: 'Taxi Server sinh session, code_verifier bí mật & tính code_challenge = S256(verifier), chuyển hướng sang AS',
  });

  // Thực hiện đăng nhập và cấp code hợp lệ cho Alice
  const validData5 = await issueValidCode();

  // Bước 3: Alice đăng nhập và đồng ý cấp quyền
  await recordStep({
    sender: 'Trình duyệt',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/consent',
    channel: 'Front-channel',
    reqBody: { decision: 'approve', user_id: 'alice' },
    note: 'Alice đăng nhập ví thành công và xác nhận đồng ý cấp quyền cho Taxi App',
  });

  // Bước 4: AS cấp Authorization Code qua redirect
  await recordStep({
    sender: 'Wallet AS',
    receiver: 'Trình duyệt',
    method: 'HTTP 302',
    path: '/consent',
    status: 302,
    channel: 'Front-channel',
    resHeaders: { Location: `/cb?code=${validData5.code}&state=${validData5.state}` },
    note: `Wallet AS sinh Authorization Code C1 (${validData5.code.substring(0, 8)}...), chuyển hướng trình duyệt về /cb`,
  });

  // Bước 5: Hacker chặn bắt được code C1
  await recordStep({
    sender: 'Trình duyệt',
    receiver: 'Hacker (Kẻ tấn công)',
    method: 'Sniff Code',
    path: `/cb?code=${validData5.code.substring(0, 8)}...`,
    channel: 'Front-channel',
    isAttack: true,
    attackScenario: 'Kịch bản 5: Sai code_verifier (PKCE mismatch)',
    note: '🥷 [KẼ HỞ HỆ THỐNG] Code C1 di chuyển qua front-channel (URL), Hacker chặn bắt được từ lịch sử duyệt web / proxy mạng!',
  });

  // Bước 6: Hacker đem code C1 đi đổi token với verifier bịa
  await recordStep({
    sender: 'Hacker (Kẻ tấn công)',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/token',
    stepType: 'request',
    isAttack: true,
    attackScenario: 'Kịch bản 5: Sai code_verifier (PKCE mismatch)',
    reqBody: {
      grant_type: 'authorization_code',
      code: validData5.code,
      redirect_uri: validData5.redirectUri,
      code_verifier: 'wrong_verifier_string_attacker_cannot_guess',
    },
    note: '🥷 Hacker đem Code C1 gọi POST /token nhưng không có code_verifier của Taxi Server -> dùng verifier đoán mò!',
  });

  const res5 = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', process.env.TAXI_CLIENT_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-telemetry-skip': 'true',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: validData5.code,
      redirect_uri: validData5.redirectUri,
      code_verifier: 'wrong_verifier_string_attacker_cannot_guess',
    }),
  });
  const data5 = await res5.json();
  log(`Status: ${res5.status}, Response: ${JSON.stringify(data5)}`);

  // Bước 7: Phản hồi của AS
  if (res5.status === 400 && data5.error === 'invalid_grant') {
    log(`Kết quả: [CHẶN THÀNH CÔNG] PKCE đối chiếu SHA-256(verifier) != challenge -> 400 invalid_grant.`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Hacker (Kẻ tấn công)',
      method: 'HTTP 400',
      path: '/token',
      status: 400,
      stepType: 'response',
      isAttack: true,
      attackScenario: 'Kịch bản 5: Sai code_verifier (PKCE mismatch)',
      resBody: data5,
      note: '🛡️ [CHẶN THÀNH CÔNG - RFC 7636] AS đối chiếu SHA-256(verifier) != challenge -> 400 invalid_grant! Hacker không lấy được token!',
    });
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Không kiểm tra verifier.`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Hacker (Kẻ tấn công)',
      method: 'HTTP 200',
      path: '/token',
      status: 200,
      stepType: 'response',
      isAttack: true,
      attackScenario: 'Kịch bản 5: Sai code_verifier (PKCE mismatch)',
      resBody: data5,
      note: '⚠️ [LỖ HỔNG BASELINE] AS bỏ qua kiểm tra PKCE verifier, Hacker cướp thành công access_token của Alice!',
    });
  }
  log(`----------------------------------------------------------------------\n`);
}

async function scenario6() {
  log(`[KỊCH BẢN 6] Đổi code bằng client khác (taxi-m2m đổi code của taxi-web)`);
  log(`BƯỚC 1: Alice cấp Authorization Code cho taxi-web...`);

  await recordStep({
    sender: 'Trình duyệt',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/consent',
    channel: 'Front-channel',
    note: 'Alice hoàn tất ủy quyền cho ứng dụng Taxi Web (taxi-web)',
  });

  const validData6 = await issueValidCode();

  await recordStep({
    sender: 'Wallet AS',
    receiver: 'Trình duyệt',
    method: 'HTTP 302',
    path: '/consent',
    status: 302,
    channel: 'Front-channel',
    resHeaders: { Location: `/cb?code=${validData6.code}` },
    note: 'Wallet AS phát hành Authorization Code (gắn chặt với client_id=taxi-web)',
  });

  await recordStep({
    sender: 'Trình duyệt',
    receiver: 'Hacker (Kẻ tấn công)',
    method: 'Sniff Code',
    path: `/cb?code=${validData6.code.substring(0, 8)}...`,
    channel: 'Front-channel',
    isAttack: true,
    attackScenario: 'Kịch bản 6: Đổi code bằng client khác (taxi-m2m)',
    note: '🥷 [KẼ HỞ HỆ THỐNG] Hacker chặn bắt được Code của taxi-web và dùng Client taxi-m2m để đổi token',
  });

  await recordStep({
    sender: 'Hacker (Kẻ tấn công)',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/token',
    stepType: 'request',
    isAttack: true,
    attackScenario: 'Kịch bản 6: Đổi code bằng client khác (taxi-m2m)',
    reqHeaders: { Authorization: 'Basic dGF4aS1tMm06dGF4aV9tMm1fc2VjcmV0...' },
    reqBody: { grant_type: 'authorization_code', code: validData6.code, client_id: 'taxi-m2m' },
    note: '🥷 Hacker dùng định danh Client taxi-m2m gửi POST /token để đổi mã code của taxi-web',
  });

  const res6 = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-m2m', process.env.TAXI_M2M_CLIENT_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-telemetry-skip': 'true',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: validData6.code,
      redirect_uri: validData6.redirectUri,
      code_verifier: validData6.codeVerifier,
    }),
  });
  const data6 = await res6.json();
  log(`Status: ${res6.status}, Response: ${JSON.stringify(data6)}`);

  if (res6.status === 400 && data6.error === 'invalid_grant') {
    log(`Kết quả: [CHẶN THÀNH CÔNG] AS phát hiện Client ID không khớp bản ghi cấp code -> 400 invalid_grant.`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Hacker (Kẻ tấn công)',
      method: 'HTTP 400',
      path: '/token',
      status: 400,
      stepType: 'response',
      isAttack: true,
      attackScenario: 'Kịch bản 6: Đổi code bằng client khác (taxi-m2m)',
      resBody: data6,
      note: '🛡️ [CHẶN THÀNH CÔNG - RFC 6749 4.1.3] AS phát hiện client_id taxi-m2m không khớp với client taxi-web -> 400 invalid_grant!',
    });
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Client lạ đổi được code của người khác!`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Hacker (Kẻ tấn công)',
      method: 'HTTP 200',
      path: '/token',
      status: 200,
      stepType: 'response',
      isAttack: true,
      attackScenario: 'Kịch bản 6: Đổi code bằng client khác (taxi-m2m)',
      resBody: data6,
      note: '⚠️ [LỖ HỔNG BASELINE] AS không kiểm tra ràng buộc Client ID, cho phép client lạ đổi code của người khác!',
    });
  }
  log(`----------------------------------------------------------------------\n`);
}

async function scenario7() {
  log(`[KỊCH BẢN 7] Đổi code đã hết hạn (TTL = 1s)`);
  await fetch(`${AS_URL}/admin/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authCodeTtl: 1 }),
  });

  await recordStep({
    sender: 'Trình duyệt',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/consent',
    channel: 'Front-channel',
    note: 'Alice cấp quyền, Wallet AS sinh Authorization Code có thời gian sống ngắn (TTL = 1s)',
  });

  const validData7 = await issueValidCode();

  await recordStep({
    sender: 'Wallet AS',
    receiver: 'Trình duyệt',
    method: 'HTTP 302',
    path: '/consent',
    status: 302,
    channel: 'Front-channel',
    resHeaders: { Location: `/cb?code=${validData7.code}` },
    note: 'Wallet AS cấp Authorization Code (Bắt đầu đếm ngược TTL 1 giây...)',
  });

  log(`Đang chờ 2.5 giây để code hết hạn...`);
  await recordStep({
    sender: 'Wallet AS',
    receiver: 'Hacker (Kẻ tấn công)',
    method: 'TTL Expired',
    path: '/token',
    isAttack: true,
    attackScenario: 'Kịch bản 7: Đổi code đã hết hạn TTL',
    note: '⏱️ [KẼ HỞ HỆ THỐNG] Code bị lưu trễ trong log/cache quá 2.5 giây, thời gian sống TTL 1s đã hết!',
  });
  await new Promise((r) => setTimeout(r, 2500));

  await recordStep({
    sender: 'Hacker (Kẻ tấn công)',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/token',
    stepType: 'request',
    isAttack: true,
    attackScenario: 'Kịch bản 7: Đổi code đã hết hạn TTL',
    reqBody: { grant_type: 'authorization_code', code: validData7.code },
    note: '🥷 Hacker gửi POST /token với mã Code đã hết hạn',
  });

  const res7 = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', process.env.TAXI_CLIENT_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-telemetry-skip': 'true',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: validData7.code,
      redirect_uri: validData7.redirectUri,
      code_verifier: validData7.codeVerifier,
    }),
  });
  const data7 = await res7.json();
  log(`Status: ${res7.status}, Response: ${JSON.stringify(data7)}`);

  if (res7.status === 400 && data7.error === 'invalid_grant') {
    log(`Kết quả: [CHẶN THÀNH CÔNG] Code quá hạn bị từ chối với 400 invalid_grant.`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Hacker (Kẻ tấn công)',
      method: 'HTTP 400',
      path: '/token',
      status: 400,
      stepType: 'response',
      isAttack: true,
      attackScenario: 'Kịch bản 7: Đổi code đã hết hạn TTL',
      resBody: data7,
      note: '🛡️ [CHẶN THÀNH CÔNG - RFC 6749 4.1.2] AS kiểm tra expires_at < now -> Từ chối code quá hạn với 400 invalid_grant!',
    });
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Vẫn đổi được code đã hết hạn!`);
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Hacker (Kẻ tấn công)',
      method: 'HTTP 200',
      path: '/token',
      status: 200,
      stepType: 'response',
      isAttack: true,
      attackScenario: 'Kịch bản 7: Đổi code đã hết hạn TTL',
      resBody: data7,
      note: '⚠️ [LỖ HỔNG BASELINE] AS bỏ qua kiểm tra TTL, cho phép dùng mã Authorization Code đã hết hạn!',
    });
  }

  // Khôi phục TTL
  await fetch(`${AS_URL}/admin/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authCodeTtl: 60 }),
  });
  log(`----------------------------------------------------------------------\n`);
}

async function scenario8() {
  log(`[KỊCH BẢN 8] Dùng lại code lần 2 (Code Replay Attack - RFC 6749 mục 4.1.2)`);
  const validData8 = await issueValidCode();

  // Lần 1: Taxi Server đổi code thành công hợp lệ
  await recordStep({
    sender: 'Taxi Server',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/token',
    stepType: 'request',
    reqBody: { grant_type: 'authorization_code', code: validData8.code },
    note: 'Lần 1 (Hợp lệ): Taxi Server gửi mã Code C1 lên đổi lấy Access Token + Refresh Token',
  });

  const res8a = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', process.env.TAXI_CLIENT_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-telemetry-skip': 'true',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: validData8.code,
      redirect_uri: validData8.redirectUri,
      code_verifier: validData8.codeVerifier,
    }),
  });
  const data8a = await res8a.json();
  log(`Lần 1 (Hợp lệ): Status ${res8a.status}, Access Token cấp: [JWT_REDACTED]`);

  await recordStep({
    sender: 'Wallet AS',
    receiver: 'Taxi Server',
    method: 'HTTP 200',
    path: '/token',
    status: 200,
    stepType: 'response',
    resBody: { access_token: '[JWT_ES256_ISSUED]', refresh_token: '[REFRESH_TOKEN_ISSUED]' },
    note: 'Lần 1 thành công: AS cấp token cho Taxi Server và đánh dấu Code C1 đã qua sử dụng (used = 1)',
  });

  // Lỗ hổng: Hacker trộm được mã code cũ từ log
  await recordStep({
    sender: 'Taxi Server',
    receiver: 'Hacker (Kẻ tấn công)',
    method: 'Sniff Used Code',
    path: '/token',
    isAttack: true,
    attackScenario: 'Kịch bản 8: Dùng lại Authorization Code (Replay Attack)',
    note: '🥷 [KẼ HỞ HỆ THỐNG] Mã Code C1 đã dùng còn lưu trong proxy/log, Hacker trích xuất được mã code cũ này!',
  });

  // Lần 2: Hacker cố tình Replay cùng code
  await recordStep({
    sender: 'Hacker (Kẻ tấn công)',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/token',
    stepType: 'request',
    isAttack: true,
    attackScenario: 'Kịch bản 8: Dùng lại Authorization Code (Replay Attack)',
    reqBody: { grant_type: 'authorization_code', code: validData8.code },
    note: '🥷 [LẦN 2 - REPLAY ATTACK] Hacker gửi lại POST /token với mã Code C1 cũ đã qua sử dụng!',
  });

  const res8b = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', process.env.TAXI_CLIENT_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-telemetry-skip': 'true',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: validData8.code,
      redirect_uri: validData8.redirectUri,
      code_verifier: validData8.codeVerifier,
    }),
  });
  const data8b = await res8b.json();
  log(`Lần 2 (Hacker Replay Code): Status ${res8b.status}, Response: ${JSON.stringify(data8b)}`);

  if (res8b.status === 400 && data8b.error === 'invalid_grant') {
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Hacker (Kẻ tấn công)',
      method: 'HTTP 400',
      path: '/token',
      status: 400,
      stepType: 'response',
      isAttack: true,
      attackScenario: 'Kịch bản 8: Dùng lại Authorization Code (Replay Attack)',
      resBody: data8b,
      note: '🛡️ [CHẶN THÀNH CÔNG - RFC 6749 4.1.2] AS phát hiện Code đã used -> 400 invalid_grant VÀ thu hồi khẩn cấp token lần 1!',
    });
  } else {
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Hacker (Kẻ tấn công)',
      method: 'HTTP 200',
      path: '/token',
      status: 200,
      stepType: 'response',
      isAttack: true,
      attackScenario: 'Kịch bản 8: Dùng lại Authorization Code (Replay Attack)',
      resBody: data8b,
      note: '⚠️ [LỖ HỔNG BASELINE] AS cho phép tái sử dụng mã Authorization Code lần thứ 2!',
    });
  }

  // Thử dùng refresh_token đã cấp ở Lần 1 để kiểm tra thu hồi khẩn cấp
  if (data8a.refresh_token) {
    await recordStep({
      sender: 'Hacker (Kẻ tấn công)',
      receiver: 'Wallet AS',
      method: 'POST',
      path: '/token',
      stepType: 'request',
      isAttack: true,
      attackScenario: 'Kịch bản 8: Dùng lại Authorization Code (Replay Attack)',
      reqBody: { grant_type: 'refresh_token', refresh_token: '[TOKEN_LẦN_1]' },
      note: '🥷 Hacker thử dùng token lần 1 xem đã bị AS thu hồi khẩn cấp hay chưa...',
    });

    const res8c = await fetch(`${AS_URL}/token`, {
      method: 'POST',
      headers: {
        'Authorization': basicAuth('taxi-web', process.env.TAXI_CLIENT_SECRET),
        'Content-Type': 'application/x-www-form-urlencoded',
        'x-telemetry-skip': 'true',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: data8a.refresh_token,
      }),
    });
    const data8c = await res8c.json();
    log(`Kiểm tra token lần 1 sau khi replay: Status ${res8c.status}, Response: ${JSON.stringify(data8c)}`);

    if (res8b.status === 400 && res8c.status === 400) {
      log(`Kết quả: [CHẶN THÀNH CÔNG - RFC 6749 mục 4.1.2] Code replay bị từ chối VÀ token đã cấp bị thu hồi khẩn cấp!`);
      await recordStep({
        sender: 'Wallet AS',
        receiver: 'Hacker (Kẻ tấn công)',
        method: 'HTTP 400',
        path: '/token',
        status: 400,
        stepType: 'response',
        isAttack: true,
        attackScenario: 'Kịch bản 8: Dùng lại Authorization Code (Replay Attack)',
        resBody: data8c,
        note: '🛡️ [THU HỒI KHẨN CẤP THÀNH CÔNG] Token lần 1 đã bị vô hiệu hóa hoàn toàn, kẻ tấn công không thể trục lợi!',
      });
    } else {
      log(`Kết quả: [CHƯA BẢO VỆ] Cho phép dùng lại code hoặc không thu hồi token cũ.`);
    }
  }
  log(`----------------------------------------------------------------------\n`);
}

async function scenario9() {
  log(`[KỊCH BẢN 9] Replay refresh_token cũ đã xoay (Reuse Detection - Slide 22 & RFC 6749 mục 6)`);
  const validData9 = await issueValidCode();

  // Đổi code ban đầu để có RT_Gen1
  const tokenRes9 = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', process.env.TAXI_CLIENT_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-telemetry-skip': 'true',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: validData9.code,
      redirect_uri: validData9.redirectUri,
      code_verifier: validData9.codeVerifier,
    }),
  });
  const tokens9 = await tokenRes9.json();
  const RT_Gen1 = tokens9.refresh_token;

  // Lần xoay 1 hợp lệ: RT_Gen1 -> RT_Gen2
  await recordStep({
    sender: 'Taxi Server',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/token',
    stepType: 'request',
    reqBody: { grant_type: 'refresh_token', refresh_token: '[RT_Gen1]' },
    note: 'Lần xoay 1 (Hợp lệ): Taxi Server gửi RT_Gen1 để đổi Access Token mới & RT_Gen2',
  });

  const rotateRes = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', process.env.TAXI_CLIENT_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-telemetry-skip': 'true',
    },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: RT_Gen1 }),
  });
  const rotateData = await rotateRes.json();
  const RT_Gen2 = rotateData.refresh_token;
  log(`Xoay vòng lần 1 thành công: RT_Gen1 -> RT_Gen2`);

  await recordStep({
    sender: 'Wallet AS',
    receiver: 'Taxi Server',
    method: 'HTTP 200',
    path: '/token',
    status: 200,
    stepType: 'response',
    resBody: { access_token: '[JWT_NEW]', refresh_token: '[RT_Gen2_ISSUED]' },
    note: 'Xoay vòng thành công: AS cấp RT_Gen2 mới và đánh dấu RT_Gen1 đã bị thu hồi',
  });

  // Kẽ hở: RT_Gen1 bị lộ từ bản lưu cũ
  await recordStep({
    sender: 'Taxi Server',
    receiver: 'Hacker (Kẻ tấn công)',
    method: 'Leak Old RT',
    path: '/token',
    isAttack: true,
    attackScenario: 'Kịch bản 9: Replay Refresh Token cũ (Reuse Detection)',
    note: '🥷 [KẼ HỞ HỆ THỐNG] Token cũ RT_Gen1 bị lộ từ bộ nhớ cache chưa dọn sạch, Hacker lấy được RT_Gen1!',
  });

  // Tấn công A: Kẻ tấn công replay RT_Gen1 (token cũ đã bị xoay)
  await recordStep({
    sender: 'Hacker (Kẻ tấn công)',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/token',
    stepType: 'request',
    isAttack: true,
    attackScenario: 'Kịch bản 9: Replay Refresh Token cũ (Reuse Detection)',
    reqBody: { grant_type: 'refresh_token', refresh_token: '[RT_Gen1_OLD]' },
    note: '🥷 [REPLAY ATTACK] Hacker dùng lại token cũ RT_Gen1 đã bị xoay vòng để cố đổi token mới!',
  });

  const replayRes = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', process.env.TAXI_CLIENT_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-telemetry-skip': 'true',
    },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: RT_Gen1 }),
  });
  const replayData = await replayRes.json();
  log(`Thử Replay RT_Gen1: Status ${replayRes.status}, Response: ${JSON.stringify(replayData)}`);

  if (replayRes.status === 400) {
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Hacker (Kẻ tấn công)',
      method: 'HTTP 400',
      path: '/token',
      status: 400,
      stepType: 'response',
      isAttack: true,
      attackScenario: 'Kịch bản 9: Replay Refresh Token cũ (Reuse Detection)',
      resBody: replayData,
      note: '🛡️ [PHÁT HIỆN REUSE DETECTION] AS phát hiện RT_Gen1 đã bị xoay vòng -> 400 invalid_grant VÀ lập tức thu hồi toàn bộ Family (kể cả RT_Gen2)!',
    });
  } else {
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Hacker (Kẻ tấn công)',
      method: 'HTTP 200',
      path: '/token',
      status: 200,
      stepType: 'response',
      isAttack: true,
      attackScenario: 'Kịch bản 9: Replay Refresh Token cũ (Reuse Detection)',
      resBody: replayData,
      note: '⚠️ [LỖ HỔNG BASELINE] AS cho phép tái sử dụng token cũ đã xoay vòng!',
    });
  }

  // Thử dùng RT_Gen2 xem cả family đã bị thu hồi chưa
  let familyRevoked = false;
  if (RT_Gen2) {
    await recordStep({
      sender: 'Taxi Server',
      receiver: 'Wallet AS',
      method: 'POST',
      path: '/token',
      stepType: 'request',
      reqBody: { grant_type: 'refresh_token', refresh_token: '[RT_Gen2]' },
      note: 'Kiểm tra Token Family: Thử dùng RT_Gen2 xem đã bị AS hủy theo gia đình hay chưa...',
    });

    const checkGen2Res = await fetch(`${AS_URL}/token`, {
      method: 'POST',
      headers: {
        'Authorization': basicAuth('taxi-web', process.env.TAXI_CLIENT_SECRET),
        'Content-Type': 'application/x-www-form-urlencoded',
        'x-telemetry-skip': 'true',
      },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: RT_Gen2 }),
    });
    const checkGen2Data = await checkGen2Res.json();
    familyRevoked = checkGen2Res.status === 400 && checkGen2Data.error === 'invalid_grant';
    log(`Kiểm tra RT_Gen2 sau khi phát hiện replay: Status ${checkGen2Res.status}, Response: ${JSON.stringify(checkGen2Data)}`);

    if (checkGen2Res.status === 400) {
      await recordStep({
        sender: 'Wallet AS',
        receiver: 'Taxi Server',
        method: 'HTTP 400',
        path: '/token',
        status: 400,
        stepType: 'response',
        resBody: checkGen2Data,
        note: '🛡️ [THU HỒI TOÀN BỘ FAMILY THÀNH CÔNG] RT_Gen2 đã bị vô hiệu hóa vì gia đình token bị rò rỉ, bảo vệ an toàn cho Alice!',
      });
    }
  }

  // Tấn công B: Client khác (taxi-m2m) đem refresh_token của taxi-web đi refresh
  await recordStep({
    sender: 'Hacker (Kẻ tấn công)',
    receiver: 'Wallet AS',
    method: 'POST',
    path: '/token',
    stepType: 'request',
    isAttack: true,
    attackScenario: 'Kịch bản 9: Replay Refresh Token cũ (Reuse Detection)',
    reqHeaders: { Authorization: 'Basic dGF4aS1tMm06dGF4aV9tMm1fc2VjcmV0...' },
    reqBody: { grant_type: 'refresh_token', client_id: 'taxi-m2m' },
    note: '🥷 Hacker dùng Client taxi-m2m cố refresh token của Taxi Web (chống dùng chéo client)',
  });

  const crossClientRes = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-m2m', process.env.TAXI_M2M_CLIENT_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-telemetry-skip': 'true',
    },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: RT_Gen1 }),
  });
  const crossClientData = await crossClientRes.json();
  log(`Client khác (taxi-m2m) dùng refresh_token: Status ${crossClientRes.status}, Response: ${JSON.stringify(crossClientData)}`);

  if (crossClientRes.status === 400) {
    await recordStep({
      sender: 'Wallet AS',
      receiver: 'Hacker (Kẻ tấn công)',
      method: 'HTTP 400',
      path: '/token',
      status: 400,
      stepType: 'response',
      isAttack: true,
      attackScenario: 'Kịch bản 9: Replay Refresh Token cũ (Reuse Detection)',
      resBody: crossClientData,
      note: '🛡️ [CHẶN REFRESH CHÉO CLIENT] AS từ chối client taxi-m2m dùng refresh_token của taxi-web -> 400 invalid_grant!',
    });
  }

  if (replayRes.status === 400 && replayData.error === 'invalid_grant' && familyRevoked && crossClientRes.status === 400 && crossClientData.error === 'invalid_grant') {
    log(`Kết quả: [CHẶN THÀNH CÔNG] Phát hiện Reuse -> Thu hồi toàn bộ Family VÀ chặn refresh chéo client!`);
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Không phát hiện reuse hoặc cho phép dùng token sau khi bị lộ.`);
  }
  log(`----------------------------------------------------------------------\n`);
}

const scenariosMap = {
  1: scenario1,
  2: scenario2,
  3: scenario3,
  4: scenario4,
  5: scenario5,
  6: scenario6,
  7: scenario7,
  8: scenario8,
  9: scenario9,
};

async function run() {
  log(`======================================================================`);
  log(`  OAUTH2 ATTACK SUITE - 9 KỊCH BẢN TẤN CÔNG BẮT BUỘC`);
  log(`  Chế độ kiểm thử: ${isHardened ? 'HARDENED (AFTER - ĐÃ GIA CỐ)' : 'BASELINE (BEFORE - TRƯỚC GIA CỐ)'}`);
  if (targetScenario) {
    log(`  Chạy riêng lẻ:   KỊCH BẢN ${targetScenario}`);
    // Clear old diagram steps when running an individual scenario so the user sees only this full flow cleanly
    await fetch('http://localhost:4003/api/telemetry/clear', { method: 'POST' }).catch(() => {});
    await sleep(80);
  } else {
    // Running all scenarios: clear once at the beginning
    await fetch('http://localhost:4003/api/telemetry/clear', { method: 'POST' }).catch(() => {});
    await sleep(80);
  }
  log(`  Thời gian chạy:  ${new Date().toISOString()}`);
  log(`======================================================================\n`);

  // Luôn đồng bộ cấu hình hardening lên server Wallet AS
  await setHardening(isHardened);

  if (targetScenario && scenariosMap[targetScenario]) {
    await scenariosMap[targetScenario]();
  } else {
    for (let i = 1; i <= 9; i++) {
      await scenariosMap[i]();
    }

    // Xuất file evidence khi chạy toàn bộ
    const outputFile = path.join(evidenceDir, isHardened ? 'attack_after.txt' : 'attack_before.txt');
    fs.writeFileSync(outputFile, logLines.join('\n'), 'utf-8');
    log(`📄 Kết quả chạy đã được ghi vào: ${outputFile}`);
  }
}

run().catch((err) => {
  console.error('Lỗi Attack Suite:', err);
  process.exit(1);
});
