import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import express, { type Request, type Response, type NextFunction } from 'express';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { adminInput, availability, customerInput, health, HttpError, initialize, reset, snapshot, updateBooking } from './data.js';

const app = express();
app.disable('x-powered-by');
const port = Number(process.env.PORT ?? 3000);
const publicPort = Number(process.env.PUBLIC_PORT ?? port);
const hosts = new Set(['localhost', '127.0.0.1'].flatMap(host => [`${host}:${port}`, `${host}:${publicPort}`]));
const origins = new Set([...hosts].map(host => `http://${host}`));
const names = { minh: 'Minh', lan: 'Lan', khoa: 'Khoa' };
const demoAccounts = z.enum(['minh', 'lan', 'khoa']);
type Account = keyof typeof names;
type Session = { role: 'customer' | 'admin'; account?: Account; csrf: string; expires: number; mcpKey?: string };
type McpGrant = { account: Account; allowWrite: boolean; expires: number };
const sessions = new Map<string, Session>();
const mcpGrants = new Map<string, McpGrant>();
const currentMcpGrant = new AsyncLocalStorage<McpGrant | undefined>();
const lifetime = 2 * 60 * 60 * 1000;
const secret = (value: string) => createHash('sha256').update(value).digest();
const scryptAsync = promisify(scrypt);
const passwords = new Map(Object.keys(names).map(name => {
  const salt = randomBytes(16);
  const password = process.env[`BOOKING_PASSWORD_${name.toUpperCase()}`] ?? `${name}-san-nha`;
  return [name, { salt, hash: scryptSync(password, salt, 64) }] as const;
}));

function endSession(id: string) {
  const session = sessions.get(id);
  if (session?.mcpKey) mcpGrants.delete(session.mcpKey);
  sessions.delete(id);
}

setInterval(() => {
  for (const [id, session] of sessions) {
    if (session.expires <= Date.now()) endSession(id);
  }
}, 60_000).unref();

function sessionID(req: Request, role: Session['role']) {
  for (const cookie of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = cookie.trim().split('=', 2);
    if (name === `san_${role}`) return value;
  }
  return undefined;
}

function currentSession(req: Request, role: Session['role']) {
  const id = sessionID(req, role);
  const session = id ? sessions.get(id) : undefined;
  return session?.role === role && session.expires > Date.now() ? session : undefined;
}

function requireSession(req: Request, role: Session['role'], write = false) {
  const session = currentSession(req, role);
  const other = role === 'admin' ? 'customer' : 'admin';
  if (!session && currentSession(req, other)) throw new HttpError(403, 'ROLE', 'Phiên này không có quyền thực hiện thao tác.');
  if (!session) throw new HttpError(401, 'SESSION', 'Hãy đăng nhập để tiếp tục.');
  if (write && req.get('X-CSRF-Token') !== session.csrf) throw new HttpError(403, 'CSRF', 'Yêu cầu ghi không hợp lệ.');
  return session;
}

function establishSession(req: Request, res: Response, role: Session['role'], account?: keyof typeof names) {
  const previous = sessionID(req, role);
  if (previous) endSession(previous);
  const id = randomBytes(32).toString('hex');
  const session = { role, account, csrf: randomBytes(32).toString('hex'), expires: Date.now() + lifetime };
  sessions.set(id, session);
  res.cookie(`san_${role}`, id, { httpOnly: true, sameSite: 'strict', maxAge: lifetime, path: '/api' });
  res.json({ account, csrf: session.csrf });
}

app.use((req, res, next) => {
  if (!hosts.has(req.get('Host') ?? '')) return res.status(403).json({ error: 'Host không hợp lệ.' });
  next();
});

const mcp = toNodeHandler(createMcpHandler(() => {
  const server = new McpServer({ name: 'san-nha', version: '1.0.0' });
  server.registerTool('tra_gio_trong', {
    description: 'Tra giờ trống công khai theo ngày trong lịch demo, tùy chọn sân 1–3. Chỉ đọc.',
    inputSchema: z.object({ day: z.iso.date(), court: z.number().int().min(1).max(3).optional() }).strict(),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ day, court }) => {
    try {
      const data = await availability(day, court);
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      return { isError: true, content: [{ type: 'text', text: error.message }] };
    }
  });
  server.registerTool('xem_don_cua_toi', {
    description: 'Xem các đơn của tài khoản đã cấp bearer token MCP. Không nhận mã người dùng.',
    inputSchema: z.object({}).strict(),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async () => {
    const account = currentMcpGrant.getStore()?.account;
    if (!account) {
      return { isError: true, content: [{ type: 'text', text: 'Cần bearer token MCP từ trang đặt sân để xem đơn.' }] };
    }
    const { bookings, generation } = await snapshot(account);
    const data = { account, bookings, generation };
    return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
  });
  server.registerTool('doi_lich', {
    description: 'Lưu trực tiếp lịch mới cho đơn của tài khoản cấp token ghi. Lấy version và generation từ xem_don_cua_toi trước khi gọi.',
    inputSchema: customerInput.extend({ bookingId: z.string().regex(/^DS-\d+$/) }).strict(),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, async ({ bookingId, ...input }) => {
    const grant = currentMcpGrant.getStore();
    if (!grant?.allowWrite) {
      return { isError: true, content: [{ type: 'text', text: 'Cần token MCP được cấp quyền đổi lịch.' }] };
    }
    try {
      const booking = await updateBooking(bookingId, input, grant.account);
      const data = { saved: true, booking };
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      const data = { code: error.code, message: error.message };
      return { isError: true, content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    }
  });
  return server;
}, { responseMode: 'json' }));

app.all('/mcp', (req, res) => {
  const origin = req.get('Origin');
  if (origin !== undefined && !origins.has(origin)) {
    return res.status(403).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Origin not allowed' } });
  }
  const authorization = req.get('Authorization');
  let grant: McpGrant | undefined;
  if (authorization !== undefined) {
    const match = /^Bearer ([a-f0-9]{64})$/i.exec(authorization);
    grant = match ? mcpGrants.get(secret(match[1]).toString('hex')) : undefined;
    if (!grant || grant.expires <= Date.now()) {
      res.set('WWW-Authenticate', 'Bearer realm="san-nha", error="invalid_token"');
      return res.status(401).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Token MCP không hợp lệ hoặc đã hết hạn.' } });
    }
  }
  return currentMcpGrant.run(grant, () => mcp(req, res));
});

app.use('/api', express.json({ limit: '16kb' }), (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const read = req.method === 'GET' || req.method === 'HEAD';
  if (!read && (req.get('Origin') !== `http://${req.get('Host')}` || req.get('X-Lab-Request') !== '1')) {
    return res.status(403).json({ error: 'Yêu cầu ghi phải đi từ trang lab.' });
  }
  next();
});
app.get('/api/health', async (_req, res) => {
  await health();
  res.json({ ready: true });
});
app.get('/api/booking', async (req, res) => {
  const user = currentSession(req, 'customer');
  res.json({ ...(await snapshot(user?.account)), account: user?.account ?? null, csrf: user?.csrf ?? null, names });
});
app.post('/api/session/login', async (req, res) => {
  const { account, password } = z.object({
    account: demoAccounts, password: z.string().min(1).max(200),
  }).strict().parse(req.body);
  const credential = passwords.get(account)!;
  const actual = await scryptAsync(password, credential.salt, 64) as Buffer;
  if (!timingSafeEqual(actual, credential.hash)) throw new HttpError(401, 'PASSWORD', 'Tài khoản hoặc mật khẩu chưa đúng.');
  establishSession(req, res, 'customer', account);
});
app.post('/api/session/logout', (req, res) => {
  requireSession(req, 'customer', true);
  endSession(sessionID(req, 'customer')!);
  res.clearCookie('san_customer', { httpOnly: true, sameSite: 'strict', path: '/api' });
  res.json({ signedOut: true });
});
app.post('/api/session/mcp-token', (req, res) => {
  const session = requireSession(req, 'customer', true);
  const { allowWrite } = z.object({ allowWrite: z.boolean().default(false) }).strict().parse(req.body ?? {});
  const token = randomBytes(32).toString('hex');
  if (session.mcpKey) mcpGrants.delete(session.mcpKey);
  session.mcpKey = secret(token).toString('hex');
  mcpGrants.set(session.mcpKey, { account: session.account!, allowWrite, expires: session.expires });
  res.json({ token, allowWrite, expiresAt: new Date(session.expires).toISOString() });
});
app.patch('/api/booking/:id', async (req, res) => {
  const user = requireSession(req, 'customer', true);
  const id = z.string().regex(/^DS-\d+$/).parse(req.params.id);
  res.json(await updateBooking(id, customerInput.parse(req.body), user.account!));
});

app.post('/api/session/admin', (req, res) => {
  const { password } = z.object({ password: z.string().min(1).max(200) }).strict().parse(req.body);
  const expected = process.env.ADMIN_PASSWORD ?? 'quantri-demo';
  if (!timingSafeEqual(secret(password), secret(expected))) throw new HttpError(401, 'PASSWORD', 'Mật khẩu quản trị chưa đúng.');
  establishSession(req, res, 'admin');
});
app.get('/api/admin/bookings', async (req, res) => {
  const session = requireSession(req, 'admin');
  res.json({ ...(await snapshot(undefined, true)), csrf: session.csrf, names });
});
app.patch('/api/admin/bookings/:id', async (req, res) => {
  requireSession(req, 'admin', true);
  const id = z.string().regex(/^DS-\d+$/).parse(req.params.id);
  res.json(await updateBooking(id, adminInput.parse(req.body)));
});
app.post('/api/admin/reset', async (req, res) => {
  requireSession(req, 'admin', true);
  res.json(await reset());
});

const publicPath = new URL('../../public/', import.meta.url).pathname;
app.use('/assets', express.static(new URL('../public/', import.meta.url).pathname));
app.use('/assets', express.static(publicPath));
app.get('/', (_req, res) => res.sendFile('booking.html', { root: publicPath }));
app.get('/dashboard', (_req, res) => res.sendFile('dashboard.html', { root: publicPath }));
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof HttpError) return res.status(error.status).json({ code: error.code, error: error.message });
  if (error instanceof z.ZodError) return res.status(422).json({ code: 'VALIDATION', error: 'Dữ liệu gửi lên không hợp lệ.' });
  if (error instanceof SyntaxError) return res.status(400).json({ error: 'JSON không hợp lệ.' });
  console.error(error);
  return res.status(500).json({ error: 'Không thể xử lý yêu cầu.' });
});

await initialize();
app.listen(port, '0.0.0.0', () => console.log(`Sân Nhà: http://127.0.0.1:${publicPort}`));
