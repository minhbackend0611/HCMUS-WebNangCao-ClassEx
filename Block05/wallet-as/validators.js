import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db } from './db.js';

export const serverConfig = {
  isHardened: true, // Default to true; can be toggled by attack suite or UI
  authCodeTtl: 60,  // seconds
  accessTokenTtl: 120, // seconds
  refreshTokenTtl: 604800, // 7 days (seconds)
};

export function hashString(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

export function base64Url(buffer) {
  return buffer.toString('base64url');
}

export function verifyCodeChallenge(codeVerifier, codeChallenge) {
  const hash = crypto.createHash('sha256').update(codeVerifier).digest();
  const computed = base64Url(hash);
  return computed === codeChallenge;
}

/**
 * Thẩm định endpoint /authorize
 * Trả về { ok: boolean, errorType: 'DIRECT_ERROR' | 'REDIRECT_ERROR', error: string, errorDescription: string, client?: any }
 */
export function validateAuthorizeRequest(query) {
  const { client_id, redirect_uri, response_type, scope, code_challenge, code_challenge_method, state } = query;

  if (serverConfig.isHardened) {
    // 1. client_id phải tồn tại
    if (!client_id) {
      return { ok: false, errorType: 'DIRECT_ERROR', status: 400, error: 'invalid_client', errorDescription: 'Missing client_id' };
    }
    const client = db.prepare('SELECT * FROM clients WHERE client_id = ?').get(client_id);
    if (!client) {
      return { ok: false, errorType: 'DIRECT_ERROR', status: 400, error: 'invalid_client', errorDescription: `Client ${client_id} is not registered` };
    }

    // 2. redirect_uri phải có mặt và khớp CHÍNH XÁC chuỗi đã đăng ký
    if (!redirect_uri) {
      return { ok: false, errorType: 'DIRECT_ERROR', status: 400, error: 'invalid_request', errorDescription: 'Missing redirect_uri' };
    }
    if (client.redirect_uri !== redirect_uri) {
      return { ok: false, errorType: 'DIRECT_ERROR', status: 400, error: 'invalid_redirect_uri', errorDescription: 'redirect_uri does not match registered URI' };
    }

    // TỪ BƯỚC NÀY NẾU SAI SẼ REDIRECT VỀ redirect_uri (kèm giữ nguyên state)
    // 3. response_type === "code"
    if (response_type !== 'code') {
      return { ok: false, errorType: 'REDIRECT_ERROR', redirect_uri, state, error: 'unsupported_response_type', errorDescription: 'Only response_type=code is supported' };
    }

    // 4. PKCE: Bắt buộc code_challenge và code_challenge_method === "S256"
    if (!code_challenge || code_challenge_method !== 'S256') {
      return { ok: false, errorType: 'REDIRECT_ERROR', redirect_uri, state, error: 'invalid_request', errorDescription: 'code_challenge required with S256 method' };
    }

    // 5. scope phải hợp lệ trong allowed_scopes
    const allowedScopes = JSON.parse(client.allowed_scopes || '[]');
    const requestedScopes = (scope || '').split(' ').filter(Boolean);
    if (requestedScopes.length === 0) {
      return { ok: false, errorType: 'REDIRECT_ERROR', redirect_uri, state, error: 'invalid_scope', errorDescription: 'Scope cannot be empty' };
    }
    const invalidScopes = requestedScopes.filter((s) => !allowedScopes.includes(s));
    if (invalidScopes.length > 0) {
      return { ok: false, errorType: 'REDIRECT_ERROR', redirect_uri, state, error: 'invalid_scope', errorDescription: `Unauthorized scopes: ${invalidScopes.join(', ')}` };
    }

    return { ok: true, client };
  } else {
    // BASELINE (Chưa kiểm soát chặt để phục vụ demo so sánh)
    const client = db.prepare('SELECT * FROM clients WHERE client_id = ?').get(client_id || 'taxi-web');
    return { ok: true, client: client || { client_id: client_id || 'taxi-web', redirect_uri: redirect_uri || 'http://localhost:4002/cb' } };
  }
}

/**
 * Thẩm định xác thực Client ở /token (Basic Auth)
 */
export function authenticateClient(req) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Basic ')) {
    return { ok: false, status: 401, error: 'invalid_client', errorDescription: 'Missing HTTP Basic Authentication' };
  }

  const base64Credentials = authHeader.substring(6).trim();
  const credentials = Buffer.from(base64Credentials, 'base64').toString('utf-8');
  const [encodedId, encodedSecret] = credentials.split(':');
  let clientId, clientSecret;
  try {
    const decode = value => decodeURIComponent(value.replace(/\+/g, ' '));
    clientId = decode(encodedId || '');
    clientSecret = encodedSecret === undefined ? undefined : decode(encodedSecret);
  } catch {
    return { ok: false, status: 401, error: 'invalid_client', errorDescription: 'Invalid Basic Auth encoding' };
  }

  if (!clientId || clientSecret === undefined) {
    return { ok: false, status: 401, error: 'invalid_client', errorDescription: 'Invalid Basic Auth format' };
  }

  const client = db.prepare('SELECT * FROM clients WHERE client_id = ?').get(clientId);
  if (!client) {
    return { ok: false, status: 401, error: 'invalid_client', errorDescription: 'Client not found' };
  }

  if (serverConfig.isHardened) {
    const isSecretValid = bcrypt.compareSync(clientSecret, client.client_secret_hash);
    if (!isSecretValid) {
      return { ok: false, status: 401, error: 'invalid_client', errorDescription: 'Invalid client_secret' };
    }
  }

  return { ok: true, client };
}
