import { EventEmitter } from 'node:events';

class TelemetryBus extends EventEmitter {
  constructor() {
    super();
    this.history = [];
    this.maxHistory = 200;
  }

  redactString(str) {
    if (!str || typeof str !== 'string') return str;

    // Redact Bearer token
    str = str.replace(/Bearer\s+([A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+)/gi, 'Bearer [ACCESS_TOKEN_JWT_REDACTED]');
    // Redact Basic Auth
    str = str.replace(/Basic\s+([A-Za-z0-9+/=]+)/gi, 'Basic [CLIENT_BASIC_AUTH_REDACTED]');
    // Redact client_secret
    str = str.replace(/client_secret=[^&]+/gi, 'client_secret=[SECRET_REDACTED]');
    // Redact password
    str = str.replace(/password=[^&]+/gi, 'password=[PASSWORD_REDACTED]');
    // Redact code in URL params
    str = str.replace(/code=([a-zA-Z0-9_-]{10,})/gi, 'code=[AUTH_CODE_REDACTED]');
    // Redact refresh_token
    str = str.replace(/refresh_token=([a-zA-Z0-9_-]{10,})/gi, 'refresh_token=[REFRESH_TOKEN_REDACTED]');

    return str;
  }

  redactObject(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    const cloned = Array.isArray(obj) ? [...obj] : { ...obj };

    for (const key of Object.keys(cloned)) {
      const lower = key.toLowerCase();
      if (['client_secret', 'password', 'code_verifier', 'cookie'].includes(lower)) {
        cloned[key] = `[${key.toUpperCase()}_REDACTED]`;
      } else if (lower === 'code' && typeof cloned[key] === 'string') {
        cloned[key] = `[AUTH_CODE_${cloned[key].substring(0, 6)}... @ ${new Date().toLocaleTimeString()}]`;
      } else if (lower === 'access_token' && typeof cloned[key] === 'string') {
        cloned[key] = `[JWT_ES256_${cloned[key].substring(0, 8)}... (redacted)]`;
      } else if (lower === 'refresh_token' && typeof cloned[key] === 'string') {
        cloned[key] = `[REFRESH_TOKEN_${cloned[key].substring(0, 6)}...]`;
      } else if (lower === 'authorization' && typeof cloned[key] === 'string') {
        cloned[key] = this.redactString(cloned[key]);
      } else if (typeof cloned[key] === 'object') {
        cloned[key] = this.redactObject(cloned[key]);
      } else if (typeof cloned[key] === 'string') {
        cloned[key] = this.redactString(cloned[key]);
      }
    }
    return cloned;
  }

  record(event, forward = true) {
    const isExplicitResponse = event.stepType === 'response' || event.isResponse || event.method?.includes('response') || (typeof event.method === 'string' && event.method.startsWith('HTTP '));
    const isExplicitRequest = event.stepType === 'request' || event.isRequest;
    const stepType = event.stepType || (isExplicitResponse ? 'response' : (isExplicitRequest ? 'request' : 'exchange'));

    const defaultStatus = stepType === 'response' ? (event.status || 200) : (event.status || null);
    const defaultMethod = stepType === 'response' ? (event.method || `HTTP ${defaultStatus}`) : (event.method || 'GET');

    const enriched = {
      id: event.id || (Date.now() + '-' + Math.random().toString(36).substring(2, 7)),
      timestamp: event.timestamp || new Date().toISOString(),
      sender: event.sender || 'Unknown',
      receiver: event.receiver || 'Unknown',
      channel: event.channel || (event.receiver === 'Trình duyệt' || event.sender === 'Trình duyệt' ? 'Front-channel' : 'Back-channel'),
      direction: event.direction || `${event.sender} → ${event.receiver}`,
      stepType,
      method: defaultMethod,
      path: this.redactString(event.path || '/'),
      status: defaultStatus,
      note: event.note || '',
      isAttack: Boolean(event.isAttack),
      attackScenario: event.attackScenario || null,
      reqHeaders: this.redactObject(event.reqHeaders || {}),
      reqQuery: this.redactObject(event.reqQuery || null),
      reqBody: this.redactObject(event.reqBody || null),
      resHeaders: this.redactObject(event.resHeaders || {}),
      resBody: this.redactObject(event.resBody || null),
    };

    this.history.push(enriched);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
    this.emit('event', enriched);

    // Nếu chạy ở tiến trình khác (không phải Taxi App :4003), forward sự kiện sang Taxi App qua HTTP
    if (forward && process.env.PORT !== '4003') {
      const appUrl = 'http://localhost:4003/api/telemetry';
      fetch(appUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(enriched),
      }).catch(() => {
        // App might not be up yet or ignoring
      });
    }

    return enriched;
  }

  clear(forward = true) {
    this.history = [];
    this.emit('cleared', { timestamp: new Date().toISOString() });

    if (forward && process.env.PORT !== '4003') {
      const appUrl = 'http://localhost:4003/api/telemetry/clear';
      fetch(appUrl, { method: 'POST' }).catch(() => {});
    }
  }

  getRecent() {
    return this.history;
  }
}

export const telemetry = new TelemetryBus();
