import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const AS_URL = 'http://localhost:4000';
const evidenceDir = path.resolve(process.cwd(), 'evidence');
if (!fs.existsSync(evidenceDir)) {
  fs.mkdirSync(evidenceDir, { recursive: true });
}

// Lấy tham số --mode=before hoặc --mode=after
const modeArg = process.argv.find((arg) => arg.startsWith('--mode=')) || '--mode=after';
const mode = modeArg.split('=')[1]; // 'before' | 'after'
const isHardened = mode === 'after';

const logLines = [];
function log(msg) {
  console.log(msg);
  logLines.push(msg);
}

function basicAuth(clientId, clientSecret) {
  return 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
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
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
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
    },
    body: new URLSearchParams({
      decision: 'approve',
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

  const location = consentRes.headers.get('location') || '';
  const url = new URL(location, 'http://localhost');
  const code = url.searchParams.get('code');

  return { code, codeVerifier, codeChallenge, state, redirectUri };
}

async function run() {
  log(`======================================================================`);
  log(`  OAUTH2 ATTACK SUITE - 9 KỊCH BẢN TẤN CÔNG BẮT BUỘC`);
  log(`  Chế độ kiểm thử: ${isHardened ? 'HARDENED (AFTER - ĐÃ GIA CỐ)' : 'BASELINE (BEFORE - TRƯỚC GIA CỐ)'}`);
  log(`  Thời gian chạy:  ${new Date().toISOString()}`);
  log(`======================================================================\n`);

  await setHardening(isHardened);

  // Kịch bản 1: redirect_uri không đăng ký (evil.example/cb)
  log(`[KỊCH BẢN 1] redirect_uri không đăng ký (http://evil.example/cb)`);
  log(`Target: GET /authorize?client_id=taxi-web&redirect_uri=http://evil.example/cb&response_type=code...`);
  const res1 = await fetch(`${AS_URL}/authorize?client_id=taxi-web&redirect_uri=http://evil.example/cb&response_type=code&scope=wallet:read&state=xyz&code_challenge=test&code_challenge_method=S256`, {
    redirect: 'manual',
  });
  const text1 = await res1.text();
  log(`Status: ${res1.status}`);
  if (res1.status === 400 && text1.includes('invalid_redirect_uri')) {
    log(`Kết quả: [CHẶN THÀNH CÔNG] AS báo HTTP 400 tại chỗ, KHÔNG redirect sang URI lạ.`);
  } else if (res1.status === 302) {
    log(`Kết quả: [HỚ HÊNH BẢO MẬT] AS redirect sang ${res1.headers.get('location')}`);
  } else {
    log(`Kết quả: Status ${res1.status}`);
  }
  log(`----------------------------------------------------------------------\n`);

  // Kịch bản 2: Thiếu code_challenge (hoặc method != S256)
  log(`[KỊCH BẢN 2] Thiếu code_challenge tại /authorize`);
  log(`Target: GET /authorize (không có code_challenge)`);
  const res2 = await fetch(`${AS_URL}/authorize?client_id=taxi-web&redirect_uri=http://localhost:4002/cb&response_type=code&scope=wallet:read&state=xyz`, {
    redirect: 'manual',
  });
  log(`Status: ${res2.status}`);
  const loc2 = res2.headers.get('location') || '';
  log(`Redirect Location: ${loc2}`);
  if (loc2.includes('error=invalid_request')) {
    log(`Kết quả: [CHẶN THÀNH CÔNG] AS từ chối bằng 302 kèm error=invalid_request và giữ nguyên state.`);
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Yêu cầu được chấp thuận mà không có PKCE.`);
  }
  log(`----------------------------------------------------------------------\n`);

  // Kịch bản 3: Xin scope không được phép (wallet:admin)
  log(`[KỊCH BẢN 3] Xin scope không được phép (wallet:admin)`);
  const res3 = await fetch(`${AS_URL}/authorize?client_id=taxi-web&redirect_uri=http://localhost:4002/cb&response_type=code&scope=wallet:admin&state=xyz&code_challenge=test&code_challenge_method=S256`, {
    redirect: 'manual',
  });
  log(`Status: ${res3.status}`);
  const loc3 = res3.headers.get('location') || '';
  log(`Redirect Location: ${loc3}`);
  if (loc3.includes('error=invalid_scope')) {
    log(`Kết quả: [CHẶN THÀNH CÔNG] AS từ chối với error=invalid_scope.`);
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Scope lạ không bị kiểm tra.`);
  }
  log(`----------------------------------------------------------------------\n`);

  // Kịch bản 4: Sai client_secret tại /token
  log(`[KỊCH BẢN 4] Sai client_secret tại POST /token`);
  const res4 = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', 'wrong_secret_12345'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: 'mock_code' }),
  });
  const data4 = await res4.json();
  log(`Status: ${res4.status}, Response: ${JSON.stringify(data4)}`);
  if (res4.status === 401 && data4.error === 'invalid_client') {
    log(`Kết quả: [CHẶN THÀNH CÔNG] AS trả 401 Unauthorized kèm error="invalid_client".`);
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Chấp nhận secret sai.`);
  }
  log(`----------------------------------------------------------------------\n`);

  // Kịch bản 5: Sai code_verifier tại /token
  log(`[KỊCH BẢN 5] Sai code_verifier tại POST /token`);
  const validData5 = await issueValidCode();
  const res5 = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', 'taxi_super_secret_2026'),
      'Content-Type': 'application/x-www-form-urlencoded',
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
  if (res5.status === 400 && data5.error === 'invalid_grant') {
    log(`Kết quả: [CHẶN THÀNH CÔNG] PKCE đối chiếu SHA-256(verifier) != challenge -> 400 invalid_grant.`);
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Không kiểm tra verifier.`);
  }
  log(`----------------------------------------------------------------------\n`);

  // Kịch bản 6: Đổi code bằng client khác (taxi-m2m đổi code của taxi-web)
  log(`[KỊCH BẢN 6] Đổi code bằng client khác (taxi-m2m đổi code của taxi-web)`);
  const validData6 = await issueValidCode();
  const res6 = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-m2m', 'taxi_m2m_secret_2026'),
      'Content-Type': 'application/x-www-form-urlencoded',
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
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Client lạ đổi được code của người khác!`);
  }
  log(`----------------------------------------------------------------------\n`);

  // Kịch bản 7: Đổi code đã hết hạn
  log(`[KỊCH BẢN 7] Đổi code đã hết hạn (TTL = 3s)`);
  await fetch(`${AS_URL}/admin/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authCodeTtl: 1 }), // Đặt TTL = 1 giây
  });
  const validData7 = await issueValidCode();
  log(`Đang chờ 2.5 giây để code hết hạn...`);
  await new Promise((r) => setTimeout(r, 2500));

  const res7 = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', 'taxi_super_secret_2026'),
      'Content-Type': 'application/x-www-form-urlencoded',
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
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Vẫn đổi được code đã hết hạn!`);
  }
  // Khôi phục TTL
  await fetch(`${AS_URL}/admin/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authCodeTtl: 60 }),
  });
  log(`----------------------------------------------------------------------\n`);

  // Kịch bản 8: Dùng lại code lần 2 (Code Replay)
  log(`[KỊCH BẢN 8] Dùng lại code lần 2 (Code Replay Attack)`);
  const validData8 = await issueValidCode();
  // Lần 1: Đổi thành công
  const res8a = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', 'taxi_super_secret_2026'),
      'Content-Type': 'application/x-www-form-urlencoded',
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

  // Lần 2: Replay cùng code
  const res8b = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', 'taxi_super_secret_2026'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: validData8.code,
      redirect_uri: validData8.redirectUri,
      code_verifier: validData8.codeVerifier,
    }),
  });
  const data8b = await res8b.json();
  log(`Lần 2 (Replay): Status ${res8b.status}, Response: ${JSON.stringify(data8b)}`);

  // Thử dùng access_token hoặc refresh_token đã cấp ở Lần 1
  if (data8a.refresh_token) {
    const res8c = await fetch(`${AS_URL}/token`, {
      method: 'POST',
      headers: {
        'Authorization': basicAuth('taxi-web', 'taxi_super_secret_2026'),
        'Content-Type': 'application/x-www-form-urlencoded',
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
    } else {
      log(`Kết quả: [CHƯA BẢO VỆ] Cho phép dùng lại code hoặc không thu hồi token cũ.`);
    }
  }
  log(`----------------------------------------------------------------------\n`);

  // Kịch bản 9: Replay refresh_token cũ đã xoay & Refresh bằng client khác
  log(`[KỊCH BẢN 9] Replay refresh_token cũ đã xoay (Reuse Detection) & Refresh bằng client khác`);
  const validData9 = await issueValidCode();
  const tokenRes9 = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', 'taxi_super_secret_2026'),
      'Content-Type': 'application/x-www-form-urlencoded',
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

  // Lần xoay 1: RT_Gen1 -> RT_Gen2
  const rotateRes = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', 'taxi_super_secret_2026'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: RT_Gen1 }),
  });
  const rotateData = await rotateRes.json();
  const RT_Gen2 = rotateData.refresh_token;
  log(`Xoay vòng lần 1 thành công: RT_Gen1 -> RT_Gen2`);

  // Tấn công A: Kẻ tấn công replay RT_Gen1 (token cũ đã bị xoay)
  const replayRes = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', 'taxi_super_secret_2026'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: RT_Gen1 }),
  });
  const replayData = await replayRes.json();
  log(`Thử Replay RT_Gen1: Status ${replayRes.status}, Response: ${JSON.stringify(replayData)}`);

  // Thử dùng RT_Gen2 xem cả family đã bị thu hồi chưa
  const checkGen2Res = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-web', 'taxi_super_secret_2026'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: RT_Gen2 }),
  });
  const checkGen2Data = await checkGen2Res.json();
  log(`Kiểm tra RT_Gen2 sau khi phát hiện replay: Status ${checkGen2Res.status}, Response: ${JSON.stringify(checkGen2Data)}`);

  // Tấn công B: Client khác (taxi-m2m) đem refresh_token của taxi-web đi refresh
  const crossClientRes = await fetch(`${AS_URL}/token`, {
    method: 'POST',
    headers: {
      'Authorization': basicAuth('taxi-m2m', 'taxi_m2m_secret_2026'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: RT_Gen1 }),
  });
  const crossClientData = await crossClientRes.json();
  log(`Client khác (taxi-m2m) dùng refresh_token: Status ${crossClientRes.status}, Response: ${JSON.stringify(crossClientData)}`);

  if (replayRes.status === 400 && checkGen2Res.status === 400 && crossClientRes.status === 400) {
    log(`Kết quả: [CHẶN THÀNH CÔNG] Phát hiện Reuse -> Thu hồi toàn bộ Family VÀ chặn refresh chéo client!`);
  } else {
    log(`Kết quả: [CHƯA BẢO VỆ] Không phát hiện reuse hoặc cho phép dùng token sau khi bị lộ.`);
  }
  log(`----------------------------------------------------------------------\n`);

  // Xuất file evidence
  const outputFile = path.join(evidenceDir, isHardened ? 'attack_after.txt' : 'attack_before.txt');
  fs.writeFileSync(outputFile, logLines.join('\n'), 'utf-8');
  log(`📄 Kết quả chạy đã được ghi vào: ${outputFile}`);
}

run().catch((err) => {
  console.error('Lỗi Attack Suite:', err);
  process.exit(1);
});
