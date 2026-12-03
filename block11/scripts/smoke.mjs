import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

if (process.env.LAB_TEST_RESET !== '1') {
  throw new Error('Smoke test resets demo bookings. Run on demo data with LAB_TEST_RESET=1.');
}

const base = process.env.LAB_URL ?? 'http://127.0.0.1:3000';
function agent() {
  let cookie = '';
  let csrf = '';
  return async (path, method = 'GET', data, options = {}) => {
    const result = await fetch(new URL(path, base), {
      method,
      headers: {
        Cookie: cookie,
        Origin: options.origin ?? base,
        'Content-Type': 'application/json',
        'X-Lab-Request': '1',
        'X-CSRF-Token': options.omitCsrf ? '' : csrf,
      },
      body: JSON.stringify(data),
    });
    if (result.headers.has('set-cookie')) cookie = result.headers.get('set-cookie').split(';')[0];
    const body = await result.json();
    if (body.csrf) csrf = body.csrf;
    return { status: result.status, body };
  };
}
const visitor = agent();
const minh = agent();
const lan = agent();
const khoa = agent();
const admin = agent();

function ok({ status, body }) {
  assert.equal(status, 200, JSON.stringify(body));
  return body;
}
const addDays = (day, days) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
const pathAdmin = '/api/admin/bookings';
const pathOrders = '/api/booking';
for (const page of ['/', '/dashboard', '/assets/booking.js', '/assets/dashboard.js', '/assets/style.css']) {
  assert.equal((await fetch(new URL(page, base))).status, 200, page);
}
assert.deepEqual(ok(await visitor(pathOrders)).bookings, []);
assert.equal((await visitor(pathAdmin)).status, 401);
ok(await admin('/api/session/admin', 'POST', { password: process.env.ADMIN_PASSWORD ?? 'quantri-demo' }));
assert.equal((await admin('/api/admin/reset', 'POST', undefined, { omitCsrf: true })).status, 403);
ok(await admin('/api/admin/reset', 'POST'));
try {
  const accounts = [[minh, 'minh'], [lan, 'lan'], [khoa, 'khoa']];
  for (const [person, account] of accounts) {
    const password = process.env[`BOOKING_PASSWORD_${account.toUpperCase()}`] ?? `${account}-san-nha`;
    assert.equal((await person('/api/session/login', 'POST', { account, password: '' + password + '-wrong' })).status, 401);
    ok(await person('/api/session/login', 'POST', { account, password }));
    const { bookings, start, end } = ok(await person(pathOrders));
    assert.equal(end, addDays(start, 20));
    assert.ok(bookings.every(row => row.account === account));
    for (const week of [0, 1, 2]) {
      assert.ok(bookings.some(row => row.day >= addDays(start, week * 7) && row.day <= addDays(start, week * 7 + 6)));
    }
  }
  assert.equal((await minh(pathAdmin)).status, 403);
  assert.equal((await minh('/api/admin/reset', 'POST')).status, 403);
  const original = ok(await admin(pathAdmin));
  const target = { day: addDays(original.start, 2), court: 1, hour: 18 };
  const booking42 = original.bookings.find(row => row.id === 'DS-1042');
  const booking44 = original.bookings.find(row => row.id === 'DS-1044');
  const draft = { ...target, generation: original.generation, version: booking42.version };
  assert.equal((await lan(pathOrders + '/DS-1042', 'PATCH', draft)).status, 404);
  assert.equal((await minh(pathOrders + '/DS-1042', 'PATCH', draft, { origin: 'http://invalid.test' })).status, 403);
  assert.equal((await minh(pathOrders + '/DS-1042', 'PATCH', draft, { omitCsrf: true })).status, 403);

  const client = new Client({ name: 'lab-smoke', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base)));
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name).sort(), ['doi_lich', 'tra_gio_trong', 'xem_don_cua_toi']);
    assert.equal((await client.callTool({ name: 'xem_don_cua_toi', arguments: {} })).isError, true);
    const change = { ...draft, bookingId: 'DS-1043', hour: 21 };
    assert.equal((await client.callTool({ name: 'doi_lich', arguments: change })).isError, true);
    const { token } = ok(await minh('/api/session/mcp-token', 'POST'));
    const authenticated = new Client({ name: 'lab-smoke-auth', version: '1.0.0' });
    await authenticated.connect(new StreamableHTTPClientTransport(new URL('/mcp', base), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }));
    try {
      const own = await authenticated.callTool({ name: 'xem_don_cua_toi', arguments: {} });
      assert.equal(own.structuredContent.account, 'minh');
      assert.ok(own.structuredContent.bookings.every(row => row.account === 'minh'));
      assert.equal((await authenticated.callTool({ name: 'xem_don_cua_toi', arguments: { account: 'lan' } })).isError, true);
      assert.equal((await authenticated.callTool({ name: 'doi_lich', arguments: change })).isError, true);
      const { token: writeToken } = ok(await minh('/api/session/mcp-token', 'POST', { allowWrite: true }));
      const revoked = await fetch(new URL('/mcp', base), { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      assert.equal(revoked.status, 401);
      const writer = new Client({ name: 'lab-smoke-write', version: '1.0.0' });
      await writer.connect(new StreamableHTTPClientTransport(new URL('/mcp', base), {
        requestInit: { headers: { Authorization: `Bearer ${writeToken}` } },
      }));
      try {
        assert.equal((await writer.callTool({ name: 'doi_lich', arguments: { ...change, bookingId: 'DS-1044' } })).isError, true);
        const changed = await writer.callTool({ name: 'doi_lich', arguments: change });
        assert.equal(changed.structuredContent?.saved, true, JSON.stringify(changed));
        assert.equal(changed.structuredContent.booking.id, 'DS-1043');
        assert.equal(ok(await minh(pathOrders)).bookings.find(row => row.id === 'DS-1043').hour, 21);
        assert.equal((await writer.callTool({ name: 'doi_lich', arguments: change })).isError, true);
      } finally {
        await writer.close();
      }
    } finally {
      await authenticated.close();
    }
    const args = { day: target.day, court: target.court };
    const before = await client.callTool({ name: 'tra_gio_trong', arguments: args });
    assert.ok(before.structuredContent.slots.some(slot => slot.hour === target.hour));
    const blockedOrigin = await fetch(new URL('/mcp', base), { method: 'POST', headers: { Origin: 'http://invalid.test' } });
    assert.equal(blockedOrigin.status, 403);

    ok(await admin(pathAdmin + '/DS-1044', 'PATCH', {
      ...target, version: booking44.version, generation: original.generation, account: 'lan', status: 'confirmed',
    }));
    const after = await client.callTool({ name: 'tra_gio_trong', arguments: args });
    assert.ok(!after.structuredContent.slots.some(slot => slot.hour === target.hour));
    const conflict = await minh(pathOrders + '/DS-1042', 'PATCH', draft);
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.code, 'SLOT_TAKEN');
    assert.deepEqual(ok(await minh(pathOrders)).bookings.find(row => row.id === 'DS-1042'), booking42);

    const rescheduled = ok(await minh(pathOrders + '/DS-1042', 'PATCH', { ...draft, hour: 20 }));
    assert.equal(rescheduled.version, booking42.version + 1);
    assert.equal(rescheduled.hour, 20);
    assert.equal((await minh(pathOrders + '/DS-1042', 'PATCH', { ...draft, hour: 21 })).body.code, 'STALE');

    const reset = ok(await admin('/api/admin/reset', 'POST'));
    assert.equal(reset.generation, original.generation + 1);
    assert.equal((await minh(pathOrders + '/DS-1042', 'PATCH', draft)).body.code, 'RESET');
    assert.deepEqual(ok(await admin(pathAdmin)).bookings, original.bookings);
  } finally {
    await client.close();
  }
} finally {
  ok(await admin('/api/admin/reset', 'POST'));
}
console.log('OK: hai trang, đăng nhập, quyền, CSRF, lịch ba tuần, cập nhật, xung đột, reset và MCP.');
