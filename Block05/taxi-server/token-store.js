import { decodeJwt } from 'jose';

class TokenStore {
  constructor() {
    this.store = new Map(); // userId -> { accessToken, refreshToken, expiresAt, scope, principalType }
    this.userLocks = new Map(); // userId -> Promise chain for mutex
  }

  saveTokens(userId, { accessToken, refreshToken, expiresIn, scope, principalType = 'user' }) {
    const expiresAt = accessToken ? decodeJwt(accessToken).exp : Math.floor(Date.now() / 1000) + (expiresIn || 120);
    const existing = this.store.get(userId) || {};

    this.store.set(userId, {
      userId,
      accessToken: accessToken || existing.accessToken,
      refreshToken: refreshToken || existing.refreshToken,
      expiresAt,
      scope: scope || existing.scope,
      principalType,
      updatedAt: new Date().toISOString(),
    });
  }

  getTokens(userId) {
    return this.store.get(userId) || null;
  }

  isAccessTokenExpired(userId, bufferSeconds = 2) {
    const tokens = this.getTokens(userId);
    if (!tokens || !tokens.accessToken) return true;
    const now = Math.floor(Date.now() / 1000);
    return now >= tokens.expiresAt - bufferSeconds;
  }

  clearUser(userId) {
    this.store.delete(userId);
  }

  deleteTokens(userId) {
    this.store.delete(userId);
  }

  clearAll() {
    this.store.clear();
  }

  /**
   * Per-user Mutex Lock để đảm bảo các background jobs của cùng 1 user chạy tuần tự,
   * tránh race condition khi cùng gọi refresh token.
   */
  async withUserLock(userId, fn) {
    const currentLock = this.userLocks.get(userId) || Promise.resolve();

    let releaseLock;
    const nextLock = new Promise((resolve) => {
      releaseLock = resolve;
    });

    const queuedLock = currentLock.then(() => nextLock);
    this.userLocks.set(userId, queuedLock);

    await currentLock;
    try {
      return await fn();
    } finally {
      releaseLock();
      if (this.userLocks.get(userId) === queuedLock) {
        this.userLocks.delete(userId);
      }
    }
  }
}

export const tokenStore = new TokenStore();
