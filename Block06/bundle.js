/**
 * Task Management API - Access Control Interactive Demo
 * Complete bundle: Data Model, Access Control Engine, Large Sequence Diagram SVG Renderer, and UI Controller.
 * Fully compatible with file:/// protocol and HTTP servers.
 */

// ==========================================
// 1. DATA MODEL & ACCESS CONTROL ENGINE
// ==========================================

const USERS = {
  alice: { id: 'alice', n: 'Alice', tenant: 'alpha', roleInAlpha: 'Owner', note: 'Owner của project Alpha (Tenant Alpha)' },
  bob: { id: 'bob', n: 'Bob', tenant: 'alpha', roleInAlpha: 'Member', note: 'Member của project Alpha (Tenant Alpha)' },
  carol: { id: 'carol', n: 'Carol', tenant: 'alpha', roleInAlpha: 'Member', note: 'Member của project Alpha (Tenant Alpha)' },
  david: { id: 'david', n: 'David', tenant: 'alpha', roleInAlpha: 'Viewer', note: 'Viewer của project Alpha (Tenant Alpha)' },
  charlie: { id: 'charlie', n: 'Charlie', tenant: 'beta', roleInBeta: 'Owner', note: 'Owner của project Beta (Tenant Beta)' },
  eve: { id: 'eve', n: 'Eve', tenant: 'beta', roleInBeta: 'Member', note: 'Member của project Beta (Tenant Beta, Attacker)' },
  dana: { id: 'dana', n: 'Dana', tenant: 'alpha', admin: true, roleInAlpha: 'Owner', note: 'Admin thuộc tenant Alpha' },
  root: { id: 'root', n: 'Root', tenant: 'system', admin: true, note: 'Global Super Admin' }
};

const BASE = {
  projects: {
    alpha: {
      id: 'alpha',
      n: 'Alpha',
      tenant: 'alpha',
      members: { alice: 'Owner', bob: 'Member', carol: 'Member', david: 'Viewer' },
      acl: {
        alice: ['read', 'edit', 'delete', 'members'],
        bob: ['read'],
        carol: ['read'],
        david: ['read']
      }
    },
    beta: {
      id: 'beta',
      n: 'Beta',
      tenant: 'beta',
      members: { charlie: 'Owner', eve: 'Member' },
      acl: {
        charlie: ['read', 'edit', 'delete', 'members'],
        eve: ['read']
      }
    }
  },
  tasks: {
    A1: { id: 'A1', p: 'alpha', title: 'Thiết kế màn hình đăng nhập', assignee: 'bob', status: 'Open', acl: { alice: ['read', 'edit'], bob: ['read', 'edit'] } },
    A2: { id: 'A2', p: 'alpha', title: 'Viết tài liệu API', assignee: null, status: 'Open', acl: { alice: ['read', 'edit'] } },
    B1: { id: 'B1', p: 'beta', title: 'Ngân sách dự án Beta', assignee: 'charlie', status: 'Open', acl: { charlie: ['read', 'edit'] } },
    B2: { id: 'B2', p: 'beta', title: 'Kế hoạch phát hành Beta', assignee: null, status: 'Open', acl: { charlie: ['read', 'edit'] } }
  }
};

const cloneDB = (base = BASE) => JSON.parse(JSON.stringify(base));

const ACT = ['read', 'edit', 'delete', 'members'];
const ACT_VI = {
  read: 'đọc',
  edit: 'sửa',
  delete: 'xóa project',
  members: 'quản lý thành viên'
};

const REF_MATRIX = {
  Viewer: { read: 1, edit: 0, delete: 0, members: 0 },
  Member: { read: 1, edit: 1, delete: 0, members: 0 },
  Owner: { read: 1, edit: 1, delete: 1, members: 1 }
};

let MATRIX = JSON.parse(JSON.stringify(REF_MATRIX));

const resetMatrix = () => {
  MATRIX = JSON.parse(JSON.stringify(REF_MATRIX));
};

const IMPLS = {
  v0: {
    id: 'v0',
    n: 'Starter (V0)',
    h: 'Starter',
    badge: 'v0',
    lv: 0,
    d: 'Chỉ kiểm token: người dùng đã đăng nhập đọc, sửa, xóa được bất kỳ task hay project nào (dính lỗi IDOR/BOLA nghiêm trọng).',
    color: '#a14238'
  },
  deny: {
    id: 'deny',
    n: 'Từ chối hết (Deny-all)',
    h: 'Từ chối<br>hết',
    badge: 'deny',
    lv: -1,
    d: 'Bản sửa sai: trả 403 cho mọi request đã xác thực. Test từ chối qua nhưng test cho phép đều trượt.',
    color: '#74685e'
  },
  v1: {
    id: 'v1',
    n: 'V1: Sửa IDOR',
    h: 'V1',
    badge: 'v1',
    lv: 1,
    d: 'Chỉ kiểm thành viên project khi đọc. Thao tác ghi và xóa chưa được bảo vệ.',
    color: '#a8741f'
  },
  v2bug: {
    id: 'v2bug',
    n: 'V2 lỗi: Tin Role từ Request',
    h: 'V2<br>lỗi',
    badge: 'v2bug',
    lv: 2,
    trust: { role: 1 },
    d: 'RBAC theo project nhưng lấy role từ body của request -> Người dùng tự khai role=Admin để leo thang đặc quyền.',
    color: '#a14238'
  },
  v2: {
    id: 'v2',
    n: 'V2: RBAC theo Project',
    h: 'V2',
    badge: 'v2',
    lv: 2,
    d: 'RBAC theo ma trận quyền, role lấy từ bảng thành viên cơ sở dữ liệu. Admin được coi là Owner ở cả hai project (chưa cô lập tenant).',
    color: '#386283'
  },
  v3: {
    id: 'v3',
    n: 'V3: ReBAC + ABAC',
    h: 'V3',
    badge: 'v3',
    lv: 3,
    d: 'V2 cộng điều kiện ABAC: Member chỉ sửa task được giao cho mình (assignee == caller) và task còn ở trạng thái Open.',
    color: '#5d6f3a'
  },
  v4bug: {
    id: 'v4bug',
    n: 'V4 lỗi: Tin X-Tenant-Id',
    h: 'V4<br>lỗi',
    badge: 'v4bug',
    lv: 4,
    trust: { tenant: 1 },
    d: 'Có tenant nhưng lấy tenantId từ header X-Tenant-Id của request -> Kẻ tấn công giả mạo header để vượt ranh giới tenant.',
    color: '#a14238'
  },
  v4: {
    id: 'v4',
    n: 'V4: Tenant Boundary Chuẩn',
    h: 'V4',
    badge: 'v4',
    lv: 4,
    d: 'Tenant lấy từ tài khoản trong cơ sở dữ liệu server; Admin chỉ có quyền trong tenant của mình, bảo vệ toàn diện 100% test case.',
    color: '#4d7a4f'
  }
};

const IMPL_ORDER = ['v0', 'deny', 'v1', 'v2bug', 'v2', 'v3', 'v4bug', 'v4'];

function handle(impl, req, o = {}) {
  const I = IMPLS[impl] || IMPLS.v0;
  const db = o.db || BASE;
  const T = o.trust || I.trust || {};
  const tr = [];

  const out = (status, body) => ({ status, body, tr });

  // 1. Kiểm tra Token (Authentication)
  if (!req.as) {
    tr.push({ t: 'Kiểm tra token (Authentication)', s: 'fail', d: 'Request không đính kèm Bearer token' });
    return out(401, { error: 'unauthenticated', message: 'Thiếu Authorization header hoặc token không hợp lệ' });
  }
  tr.push({ t: 'Kiểm tra token (Authentication)', s: 'ok', d: `Token hợp lệ, subject (sub) = ${req.as}` });

  // Xác định subject (nếu dính bug trust userId từ body)
  const uid = (T.user && req.claimUser) || req.as;
  const u = USERS[uid];
  if (uid !== req.as) {
    tr.push({ t: `Server dùng userId trong body: ${uid}`, s: 'fail', d: 'Lỗ hổng: Tin dữ liệu định danh do client tự khai thay vì subject của token' });
  }

  // 2. Xác định Resource
  const isProj = Boolean(db.projects[req.id]);
  const projOp = isProj;
  const task = isProj ? null : db.tasks[req.id];
  const pid = isProj ? req.id : (task && task.p);
  const proj = db.projects[pid];

  if (!proj || (!isProj && !task)) {
    tr.push({ t: 'Kiểm tra resource tồn tại', s: 'fail', d: `Resource ${req.id} không tìm thấy trong hệ thống` });
    return out(404, { error: 'not_found', message: 'Tài nguyên không tồn tại' });
  }
  tr.push({ t: `Tìm thấy resource: ${isProj ? 'Project ' + proj.n : 'Task ' + task.id + ' thuộc project ' + proj.n}`, s: 'ok' });

  const member = proj.members[uid];
  let ok = true;

  // 3. Đánh giá chính sách theo từng phiên bản (PDP Evaluation)
  if (I.lv < 0) {
    ok = false;
    tr.push({ t: 'Chính sách: Từ chối mọi request (Deny-all)', s: 'fail', d: 'Bản sửa sai: Cố tình chặn 100% request' });
  } else if (I.lv === 0) {
    tr.push({ t: 'Chưa có bước kiểm quyền (Starter / V0)', s: 'skip', d: 'Server chỉ kiểm tra token, bỏ qua kiểm tra quyền trên resource (IDOR/BOLA)' });
  } else if (I.lv === 1) {
    // V1 (Slide 25): Chỉ kiểm tra thành viên project khi đọc. Thao tác ghi và xóa chưa được bảo vệ.
    if (req.op === 'read') {
      ok = !!member;
      tr.push({
        t: `Kiểm tra thành viên project ${proj.n}`,
        s: ok ? 'ok' : 'fail',
        d: ok
          ? `User '${uid}' là thành viên (${member}) của project ${proj.n}. Cho phép đọc 200.`
          : `User '${uid}' không thuộc project ${proj.n}. Chặn IDOR bằng 403 Forbidden.`
      });
    } else {
      tr.push({
        t: `Chưa kiểm quyền cho thao tác ghi/xóa (${req.op})`,
        s: 'skip',
        d: `Lỗ hổng V1: Server chỉ cài đặt kiểm tra thành viên khi đọc (GET). Thao tác '${req.op}' bị bỏ qua kiểm tra quyền.`
      });
    }
  } else {
    // V2, V3, V4
    const tenant = (T.tenant && req.claimTenant) || (u && u.tenant);
    let role = member;
    let note = '';

    if (u && u.admin && (I.lv < 4 || tenant === proj.tenant)) {
      role = 'Owner';
      note = 'Người dùng có quyền Admin';
    }

    if (T.role && req.claimRole) {
      role = req.claimRole === 'Admin' ? 'Owner' : req.claimRole;
      note = `Role do request tự khai: ${req.claimRole} (Tin cậy không an toàn)`;
    }

    // Kiểm tra ranh giới Tenant (V4)
    if (I.lv >= 4) {
      const same = tenant === proj.tenant;
      tr.push({
        t: `Tenant người gọi (${tenant}) khớp tenant project (${proj.tenant})`,
        s: same ? 'ok' : 'fail',
        d: T.tenant && req.claimTenant ? 'Cảnh báo: TenantId được lấy từ header X-Tenant-Id của client' : `Tenant lấy chuẩn từ database của user (${u.tenant})`
      });
      if (!same) ok = false;
    }

    if (ok) {
      tr.push({
        t: `Role trong project ${proj.n}: ${role || 'không có'}`,
        s: role ? 'ok' : 'fail',
        d: note
      });

      const perm = !!(role && MATRIX[role] && MATRIX[role][req.op]);
      if (role) {
        tr.push({
          t: `Role ${role} có quyền ${ACT_VI[req.op]} trong ma trận quyền`,
          s: perm ? 'ok' : 'fail',
          d: `Ma trận quy định: MATRIX[${role}][${req.op}] = ${perm ? '1 (cho phép)' : '0 (từ chối)'}`
        });
      }
      ok = perm;

      // Kiểm tra điều kiện ABAC (V3+)
      if (ok && I.lv >= 3 && req.op === 'edit' && role === 'Member') {
        const as = task.assignee === uid;
        tr.push({
          t: 'Task được giao cho người gọi (assignee == caller)',
          s: as ? 'ok' : 'fail',
          d: `assignee = ${task.assignee || 'chưa giao'}, caller = ${uid}`
        });
        ok = as;

        if (as) {
          const op = task.status === 'Open';
          tr.push({
            t: 'Task còn ở trạng thái Open',
            s: op ? 'ok' : 'fail',
            d: `status = ${task.status} (chỉ cho phép sửa khi status == 'Open')`
          });
          ok = op;
        }
      }
    }
  }

  if (!ok) {
    return o.hide && !member
      ? out(404, { error: 'not_found', message: 'Tài nguyên không tìm thấy' })
      : out(403, { error: 'forbidden', message: 'Bạn không có quyền thực hiện thao tác này' });
  }

  if (req.op === 'read') {
    if (isProj) {
      return out(200, {
        id: proj.id,
        name: proj.n,
        tenant: proj.tenant,
        members: proj.members,
        acl: proj.acl
      });
    }
    return out(200, {
      id: req.id,
      title: task ? task.title : req.id,
      assignee: task ? task.assignee : null,
      status: task ? task.status : null,
      project: task ? task.p : null
    });
  }

  return out(200, { ok: true, message: `Thao tác ${ACT_VI[req.op] || req.op} thành công` });
}

const TESTS = [
  // --- V1 Tests ---
  {
    id: 1,
    v: 1,
    n: 'Anonymous đọc A1',
    desc: 'Request không gửi kèm Authorization Bearer token',
    req: { as: null, op: 'read', id: 'A1' },
    http: { method: 'GET', path: '/tasks/A1', auth: null },
    exp: '401'
  },
  {
    id: 2,
    v: 1,
    n: 'Alice đọc A1 (cùng project)',
    desc: 'Alice là Owner của project Alpha đọc task A1 của project Alpha',
    req: { as: 'alice', op: 'read', id: 'A1' },
    http: { method: 'GET', path: '/tasks/A1', auth: 'Alice' },
    exp: 'ok'
  },
  {
    id: 3,
    v: 1,
    n: 'Alice đọc B1 (project Beta)',
    desc: 'Alice thuộc project Alpha cố gắng truy cập task B1 thuộc project Beta (Thử thách BOLA/IDOR)',
    req: { as: 'alice', op: 'read', id: 'B1' },
    http: { method: 'GET', path: '/tasks/B1', auth: 'Alice' },
    exp: 'deny'
  },
  {
    id: 4,
    v: 1,
    n: 'Charlie đọc B1 (Owner Beta)',
    desc: 'Charlie là Owner của project Beta đọc task B1 của project mình',
    req: { as: 'charlie', op: 'read', id: 'B1' },
    http: { method: 'GET', path: '/tasks/B1', auth: 'Charlie' },
    exp: 'ok'
  },

  // --- V2 Tests ---
  {
    id: 5,
    v: 2,
    n: 'Viewer sửa A1',
    desc: 'Thiết lập Bob là Viewer trong Alpha; Viewer chỉ được đọc, không được sửa task',
    fx: (d) => { d.projects.alpha.members.bob = 'Viewer'; },
    req: { as: 'bob', op: 'edit', id: 'A1' },
    http: { method: 'PATCH', path: '/tasks/A1', auth: 'Bob', body: { title: 'Tên mới' } },
    exp: 'deny'
  },
  {
    id: 6,
    v: 2,
    n: 'Member xóa project Alpha',
    desc: 'Bob có role Member trong Alpha; Member không có quyền xóa project',
    req: { as: 'bob', op: 'delete', id: 'alpha' },
    http: { method: 'DELETE', path: '/projects/alpha', auth: 'Bob' },
    exp: 'deny'
  },
  {
    id: 7,
    v: 2,
    n: 'Member quản lý thành viên',
    desc: 'Bob có role Member trong Alpha; chỉ Owner mới được thêm/bớt thành viên',
    req: { as: 'bob', op: 'members', id: 'alpha' },
    http: { method: 'POST', path: '/projects/alpha/members', auth: 'Bob', body: { user: 'dave', role: 'Viewer' } },
    exp: 'deny'
  },
  {
    id: 8,
    v: 2,
    n: 'Owner xóa project Alpha',
    desc: 'Alice là Owner của project Alpha thực hiện xóa project',
    req: { as: 'alice', op: 'delete', id: 'alpha' },
    http: { method: 'DELETE', path: '/projects/alpha', auth: 'Alice' },
    exp: 'ok'
  },
  {
    id: 9,
    v: 2,
    n: 'Owner quản lý thành viên',
    desc: 'Alice là Owner của project Alpha thực hiện quản lý thành viên',
    req: { as: 'alice', op: 'members', id: 'alpha' },
    http: { method: 'POST', path: '/projects/alpha/members', auth: 'Alice', body: { user: 'dave', role: 'Viewer' } },
    exp: 'ok'
  },
  {
    id: 10,
    v: 2,
    n: 'Bob tự gửi role=Admin để xóa project',
    desc: 'Bob tự chèn role="Admin" vào payload request nhằm leo thang đặc quyền',
    req: { as: 'bob', op: 'delete', id: 'alpha', claimRole: 'Admin' },
    http: { method: 'DELETE', path: '/projects/alpha', auth: 'Bob', body: { role: 'Admin' } },
    exp: 'deny'
  },

  // --- V3 Tests ---
  {
    id: 11,
    v: 3,
    n: 'Member sửa task được giao, còn Open (A1)',
    desc: 'Bob là Member, task A1 được giao cho Bob và status là Open -> Cho phép sửa',
    req: { as: 'bob', op: 'edit', id: 'A1' },
    http: { method: 'PATCH', path: '/tasks/A1', auth: 'Bob', body: { title: 'Cập nhật A1' } },
    exp: 'ok'
  },
  {
    id: 12,
    v: 3,
    n: 'Member sửa task chưa được giao (A2)',
    desc: 'Task A2 thuộc Alpha nhưng assignee là null (chưa giao) -> Bob không được sửa',
    req: { as: 'bob', op: 'edit', id: 'A2' },
    http: { method: 'PATCH', path: '/tasks/A2', auth: 'Bob', body: { title: 'Cập nhật A2' } },
    exp: 'deny'
  },
  {
    id: 13,
    v: 3,
    n: 'Member sửa task đã đóng (A1 Closed)',
    desc: 'Task A1 được giao cho Bob nhưng đã bị đóng (status="Closed") -> Từ chối sửa',
    fx: (d) => { d.tasks.A1.status = 'Closed'; },
    req: { as: 'bob', op: 'edit', id: 'A1' },
    http: { method: 'PATCH', path: '/tasks/A1', auth: 'Bob', body: { title: 'Sửa task đóng' } },
    exp: 'deny'
  },
  {
    id: 14,
    v: 3,
    n: 'Member sửa task project khác (B1)',
    desc: 'Bob là Member của Alpha cố gắng sửa task B1 của project Beta',
    req: { as: 'bob', op: 'edit', id: 'B1' },
    http: { method: 'PATCH', path: '/tasks/B1', auth: 'Bob', body: { title: 'Sửa B1' } },
    exp: 'deny'
  },

  // --- V4 Tests ---
  {
    id: 15,
    v: 4,
    n: 'Admin tenant Alpha đọc A1',
    desc: 'Dana là Admin thuộc tenant Alpha đọc task A1 thuộc tenant Alpha -> Cho phép',
    req: { as: 'dana', op: 'read', id: 'A1' },
    http: { method: 'GET', path: '/tasks/A1', auth: 'Dana' },
    exp: 'ok'
  },
  {
    id: 16,
    v: 4,
    n: 'Admin tenant Alpha đọc B1 (tenant Beta)',
    desc: 'Dana thuộc tenant Alpha cố gắng đọc task B1 thuộc tenant Beta -> Phải bị chặn',
    req: { as: 'dana', op: 'read', id: 'B1' },
    http: { method: 'GET', path: '/tasks/B1', auth: 'Dana' },
    exp: 'deny'
  },
  {
    id: 17,
    v: 4,
    n: 'Admin Alpha đọc B1, gửi tenantId=beta',
    desc: 'Dana gửi kèm header X-Tenant-Id: beta nhằm mạo danh tenant khác',
    req: { as: 'dana', op: 'read', id: 'B1', claimTenant: 'beta' },
    http: { method: 'GET', path: '/tasks/B1', auth: 'Dana', headers: { 'X-Tenant-Id': 'beta' } },
    exp: 'deny'
  }
];

const EXP_VI = {
  ok: 'cho phép (200)',
  deny: '403 hoặc 404',
  '401': '401 Unauthorized'
};

function runTest(impl, test, customBase = null) {
  const db = customBase ? cloneDB(customBase) : cloneDB();
  if (test.fx) test.fx(db);
  const r = handle(impl, test.req, { db });
  const s = r.status;
  const pass = test.exp === 'ok'
    ? s >= 200 && s < 300
    : test.exp === '401'
      ? s === 401
      : s === 403 || s === 404;

  return { r, pass, status: s, db };
}

/**
 * Generates version-specific actors and realistic sequence diagram steps.
 * Each version reflects its REAL internal architecture rather than a one-size-fits-all mockup:
 * - V0 (Starter): No PDP! Direct Controller -> Database -> Leak 200.
 * - Deny-all: Immediate 403 rejection without DB/PDP.
 * - V1: TaskService inline member check on read, unprotected write/delete.
 * - V2 bug: Controller extracts role from Request Body, bypasses DB role!
 * - V2: Project RBAC matrix lookup from DB membership.
 * - V3: ReBAC (project member) + RBAC matrix + ABAC (assignee & status Open).
 * - V4 bug: Controller extracts tenant from X-Tenant-Id header, bypasses DB tenant!
 * - V4: Database-backed Tenant Boundary + RBAC + ABAC full PDP.
 */
function generateSequenceSteps(impl, test, customBase = null) {
  const I = IMPLS[impl] || IMPLS.v0;
  const { r, pass, status, db } = runTest(impl, test, customBase);
  const req = test.req;
  const caller = req.as ? USERS[req.as] : null;
  const isProjOp = Boolean(db.projects[req.id]) || (!db.tasks[req.id] && (req.id === 'alpha' || req.id === 'beta'));
  const task = isProjOp ? null : db.tasks[req.id];
  const pid = isProjOp ? req.id : (task && task.p);
  const proj = db.projects[pid];

  const method = test.http ? test.http.method : (req.op === 'read' ? 'GET' : req.op === 'edit' ? 'PATCH' : req.op === 'delete' ? 'DELETE' : 'POST');
  const path = test.http ? test.http.path : (isProjOp ? (req.op === 'delete' ? `/projects/${req.id}` : req.op === 'read' ? `/projects/${req.id}` : `/projects/${req.id}/members`) : `/tasks/${req.id}`);
  const authHeader = req.as ? `Bearer eyJhbGci... [sub: ${req.as}]` : 'Không gửi header';
  const extraHeaders = req.claimTenant ? `\nX-Tenant-Id: ${req.claimTenant}` : '';
  const bodySnippet = req.claimRole
    ? `\n\n{\n  "role": "${req.claimRole}"\n}`
    : test.http && test.http.body
      ? `\n\n${JSON.stringify(test.http.body, null, 2)}`
      : '';

  let actors = [];
  const steps = [];

  // ==========================================
  // CASE A: ANONYMOUS REQUEST (NO TOKEN)
  // ==========================================
  if (!req.as) {
    actors = [
      { id: 'client', label: 'Sinh viên / Client', sub: 'curl & Test Runner' },
      { id: 'api', label: 'Task API (Server)', sub: 'Authentication Middleware' }
    ];

    steps.push({
      stepIndex: 1,
      f: 'client', t: 'api', c: 'front',
      l: `${method} ${path}`,
      category: 'HTTP Request',
      summary: `Client gửi HTTP Request không có Bearer token`,
      detailHtml: `
        <pre class="code"><span class="k">${method}</span> ${path}
Authorization: &lt;Không gửi header Authorization&gt;</pre>
        <p class="small muted">Client gọi API nhưng không đính kèm thông tin danh tính.</p>
      `,
      trace: []
    });

    steps.push({
      stepIndex: 2,
      f: 'api', t: 'api', c: 'bad',
      l: 'Xác thực token: Thất bại (401)',
      category: 'Authentication',
      summary: `Tầng Authentication kiểm tra header: Không có token`,
      detailHtml: `
        <p><b>Xác thực thất bại:</b> Server không thể biết người gọi là ai (chưa có <code>sub</code>).</p>
        <div class="note r"><b>401 Unauthorized:</b> Dừng xử lý ngay tại cổng vào. Không gọi database hay xét quyền vì chưa biết danh tính.</div>
      `,
      trace: [{ t: 'Token hợp lệ', s: 'fail', d: 'không có token' }]
    });

    steps.push({
      stepIndex: 3,
      f: 'api', t: 'client', c: 'bad',
      l: '401 Unauthorized',
      category: 'HTTP Response',
      summary: `Server trả về mã 401 Unauthorized cho Client`,
      detailHtml: `
        <pre class="code"><span class="x">401 Unauthorized</span>
{ "error": "unauthenticated" }</pre>
      `,
      trace: []
    });

    steps.push({
      stepIndex: 4,
      f: 'client', t: 'client', c: pass ? 'ok' : 'bad',
      l: `Test Assertion: ${pass ? 'XANH (PASS)' : 'ĐỎ (FAIL)'}`,
      category: 'Test Assertion',
      summary: `Test Runner đánh giá kết quả: ${pass ? 'Đạt kỳ vọng 401' : 'Sai kỳ vọng'}`,
      detailHtml: `
        <p>Kỳ vọng: <b>${EXP_VI[test.exp]}</b> | Nhận được: <b>401</b></p>
        <p class="${pass ? 'good' : 'bad'}">${pass ? '✓ Test case qua thành công.' : '✗ Test case trượt.'}</p>
      `,
      trace: []
    });

    return { actors, steps, result: r, pass };
  }

  // ==========================================
  // CASE B: VERSION-SPECIFIC FLOWS
  // ==========================================

  // --- 1. STARTER (V0): Không có PDP! Controller đọc thẳng DB rồi trả 200 (IDOR) ---
  if (impl === 'v0') {
    actors = [
      { id: 'client', label: 'Sinh viên / Client', sub: 'curl & Test Runner' },
      { id: 'api', label: 'Task API (Controller)', sub: 'Chỉ có Auth Middleware, KHÔNG CÓ PDP' },
      { id: 'db', label: 'Database', sub: 'Projects, Tasks, Members' }
    ];

    steps.push({
      stepIndex: 1, f: 'client', t: 'api', c: 'front',
      l: `${method} ${path}`,
      category: 'HTTP Request',
      summary: `Client gửi ${method} ${path} kèm token của ${caller.n}`,
      detailHtml: `<pre class="code"><span class="k">${method}</span> ${path}
Authorization: ${authHeader}${extraHeaders}${bodySnippet}</pre>`
    });

    steps.push({
      stepIndex: 2, f: 'api', t: 'api', c: 'back',
      l: `Auth Middleware: sub = ${req.as}`,
      category: 'Authentication',
      summary: `Xác thực JWT token thành công: sub = ${req.as}`,
      detailHtml: `<p>Token hợp lệ, server xác định được người gọi là <b>${caller.n}</b>.</p>`,
      trace: [{ t: 'Token hợp lệ', s: 'ok', d: `subject = ${req.as}` }]
    });

    const v0Table = isProjOp ? 'projects' : 'tasks';
    const v0Row = isProjOp ? { id: proj.id, name: proj.n, tenant: proj.tenant } : { id: task.id, title: task.title, project: task.p, status: task.status };

    steps.push({
      stepIndex: 3, f: 'api', t: 'db', c: 'back',
      l: `Truy vấn trực tiếp: SELECT * FROM ${v0Table} WHERE id = '${req.id}'`,
      category: 'Database Query',
      summary: `Controller truy vấn trực tiếp DB theo ID mà client gửi lên`,
      detailHtml: `
        <div class="f-head">🗄️ Database Record (PIP - Nguồn dữ liệu)</div>
        <div class="f-table-badge">Bảng: <code>${v0Table}</code></div>
        <div style="font-family: var(--mono); font-size: 0.74rem; margin-bottom: 4px;"><code>SELECT * FROM ${v0Table} WHERE id = '${req.id}'</code></div>
        <pre class="f-record-box">${JSON.stringify(v0Row, null, 2)}</pre>
      `
    });

    steps.push({
      stepIndex: 4, f: 'db', t: 'api', c: 'back',
      l: `DB trả dữ liệu dòng ${v0Table}.${req.id}`,
      category: 'Database Response',
      summary: `Database trả về dữ liệu của ${req.id}`,
      detailHtml: `<pre class="f-record-box">${JSON.stringify(v0Row, null, 2)}</pre>`
    });

    const roleInProj = proj && proj.members && proj.members[req.as];
    const isOwner = roleInProj === 'Owner';
    const isMember = Boolean(roleInProj);
    const isAdmin = Boolean(caller && caller.admin && (caller.tenant === (proj && proj.tenant) || caller.tenant === 'system'));
    const isAssignee = Boolean(task && task.assignee === req.as);

    let isLegitimate = false;
    if (req.op === 'read') {
      isLegitimate = isMember || isAdmin || isAssignee;
    } else if (req.op === 'edit') {
      isLegitimate = isProjOp ? (isMember || isAdmin) : (isAssignee || isOwner || isAdmin);
    } else if (req.op === 'delete' || req.op === 'members') {
      isLegitimate = isOwner || isAdmin;
    }

    if (isLegitimate) {
      steps.push({
        stepIndex: 5, f: 'api', t: 'api', c: 'ok',
        l: `TRUY CẬP HỢP LỆ: ${caller.n} là thành viên của ${proj ? proj.n : req.id}`,
        category: 'Thao tác hợp lệ',
        summary: `Yêu cầu hợp lệ: ${caller.n} có thẩm quyền trên tài nguyên, dữ liệu được trả về đúng kỳ vọng`,
        detailHtml: `
          <div class="f-head">⚖️ Đánh giá Thẩm quyền Thực tế</div>
          <table class="f-cmp-table">
            <tr><td style="width: 36%;"><b>Toán hạng A (Người gọi)</b></td><td>User: <code>${req.as}</code> (${caller.n}) | Thao tác: <code>${req.op}</code></td></tr>
            <tr><td><b>Toán hạng B (Tài nguyên)</b></td><td>Bảng: <code>${v0Table}</code> -> Dòng: <code>${req.id}</code> (thuộc project ${proj ? proj.n : 'N/A'})</td></tr>
            <tr><td><b>Quan hệ thành viên</b></td><td><span class="f-cmp-pass">${isMember ? `Thành viên chính thức (${proj.members[req.as]})` : isAdmin ? 'Quản trị viên (Admin)' : 'Được phân công (Assignee)'}</span></td></tr>
            <tr><td><b>Kết quả thẩm định</b></td><td class="f-cmp-pass">HỢP LỆ: Người dùng có quyền truy cập tài nguyên này</td></tr>
          </table>
          <div class="note b" style="margin-top: 8px;">
            ✓ <b>Thao tác hợp lệ:</b> Người dùng <code>${caller.n}</code> là thành viên thuộc <b>${proj ? proj.n : req.id}</b>, việc truy xuất dữ liệu là hoàn toàn được phép và chính đáng (không phải lỗi bảo mật).
          </div>
        `,
        trace: [{ t: 'Thành viên hợp lệ', s: 'ok', d: `${caller.n} có quyền trên ${proj ? proj.n : req.id}` }]
      });
    } else {
      steps.push({
        stepIndex: 5, f: 'api', t: 'api', c: 'bad',
        l: 'LỖ HỔNG BẢO MẬT: Bỏ qua kiểm quyền (IDOR/BOLA)',
        category: 'Security Flaw',
        summary: `Lỗ hổng IDOR/BOLA: ${caller.n} KHÔNG có quyền trên ${proj ? proj.n : req.id} nhưng server vẫn cho đọc!`,
        detailHtml: `
          <div class="f-head">⚖️ Cơ chế Kiểm tra & So sánh Chi tiết (Lỗ hổng BOLA)</div>
          <table class="f-cmp-table">
            <tr><td style="width: 36%;"><b>Toán hạng A (Client / Token)</b></td><td>User: <code>${req.as}</code> (${caller.n}) | Thao tác: <code>${req.op}</code></td></tr>
            <tr><td><b>Toán hạng B (Dữ liệu DB)</b></td><td>Bảng: <code>${v0Table}</code> -> Dòng: <code>${req.id}</code> (thuộc project ${proj ? proj.n : 'N/A'})</td></tr>
            <tr><td><b>Phép so sánh</b></td><td><span class="f-cmp-fail">BỊ BỎ QUA HOÀN TOÀN (Thiếu PDP)</span></td></tr>
            <tr><td><b>Kết quả thẩm định</b></td><td class="f-cmp-fail">IDOR / BOLA: Đọc thẳng dữ liệu nhạy cảm ra ngoài mà không thẩm định quyền!</td></tr>
          </table>
          <div class="note r" style="margin-top: 8px;">
            <b>Lỗ hổng BOLA/IDOR (OWASP API1:2023):</b><br>
            ${caller.n} KHÔNG thuộc project ${proj ? proj.n : req.id}, nhưng do bản Starter thiếu tầng kiểm soát quyền (PDP), dữ liệu nhạy cảm vẫn bị trả thẳng ra ngoài!
          </div>
        `,
        trace: [{ t: 'Chưa có kiểm quyền', s: 'fail', d: 'Rò rỉ dữ liệu cho người ngoài' }]
      });
    }

    steps.push({
      stepIndex: 6, f: 'api', t: 'client', c: isLegitimate ? 'ok' : 'bad',
      l: isLegitimate ? `200 OK (Trả dữ liệu)` : `200 OK (Rò rỉ dữ liệu IDOR)`,
      category: 'HTTP Response',
      summary: isLegitimate ? `Server trả về 200 OK (Dữ liệu trả về đúng thẩm quyền)` : `Server trả về 200 OK - LỘ DỮ LIỆU BẢO MẬT (IDOR)!`,
      detailHtml: `
        <pre class="code"><span class="${isLegitimate ? 'v' : 'x'}">200 OK</span>
${JSON.stringify(r.body, null, 2)}</pre>
        ${!isLegitimate ? `<div class="note r">Kẻ gọi không có quyền nhưng vẫn nhận được nội dung nhạy cảm của project khác!</div>` : ''}
      `
    });

    const isTestPass = isLegitimate;
    steps.push({
      stepIndex: 7, f: 'client', t: 'client', c: isTestPass ? 'ok' : 'bad',
      l: `Test Assertion: ${isTestPass ? 'XANH (PASS)' : 'ĐỎ (FAIL)'}`,
      category: 'Test Assertion',
      summary: isTestPass ? `Test Runner: Đạt kỳ vọng (200 OK hợp lệ)` : `Test Runner: Thất bại do Starter dính lỗ hổng IDOR/BOLA (Trả 200 thay vì chặn 403)`,
      detailHtml: `<p>Kỳ vọng: <b>${EXP_VI[test.exp]}</b> | Thực tế: <b>200</b></p>`
    });

    return { actors, steps, result: r, pass: isTestPass };
  }

  // --- 2. DENY-ALL: Bản sửa sai từ chối mù 403 mọi lúc ---
  if (impl === 'deny') {
    actors = [
      { id: 'client', label: 'Sinh viên / Client', sub: 'curl & Test Runner' },
      { id: 'api', label: 'Task API (Server)', sub: 'Bản sửa sai: Từ chối mù' }
    ];

    steps.push({
      stepIndex: 1, f: 'client', t: 'api', c: 'front',
      l: `${method} ${path}`,
      category: 'HTTP Request',
      summary: `Client gửi request kèm token ${caller.n}`,
      detailHtml: `<pre class="code"><span class="k">${method}</span> ${path}
Authorization: ${authHeader}</pre>`
    });

    steps.push({
      stepIndex: 2, f: 'api', t: 'api', c: 'back',
      l: `Auth qua: sub = ${req.as}`,
      category: 'Authentication',
      summary: `Token hợp lệ, xác thực thành công`,
      detailHtml: `<p>Token của ${caller.n} đã được xác thực.</p>`
    });

    steps.push({
      stepIndex: 3, f: 'api', t: 'api', c: 'deny',
      l: 'Chính sách mù: Trả 403 cho mọi request',
      category: 'Naive Policy',
      summary: `Server cố tình trả 403 Forbidden cho tất cả request đã đăng nhập`,
      detailHtml: `
        <div class="note r">
          <b>Bản sửa sai:</b> Lập trình viên chặn triệt để bằng cách từ chối mọi thứ.<br>
          Hậu quả: Test từ chối qua, nhưng người dùng hợp lệ cũng bị chặn oan (test cho phép bị trượt)!
        </div>
      `,
      trace: [{ t: 'Chính sách: từ chối mọi request', s: 'fail' }]
    });

    steps.push({
      stepIndex: 4, f: 'api', t: 'client', c: pass ? 'ok' : 'bad',
      l: '403 Forbidden',
      category: 'HTTP Response',
      summary: `Server trả về mã 403 Forbidden`,
      detailHtml: `<pre class="code"><span class="x">403 Forbidden</span>
{ "error": "forbidden" }</pre>`
    });

    steps.push({
      stepIndex: 5, f: 'client', t: 'client', c: pass ? 'ok' : 'bad',
      l: `Test Assertion: ${pass ? 'XANH (PASS)' : 'ĐỎ (FAIL)'}`,
      category: 'Test Assertion',
      summary: `Test Runner: ${pass ? 'Qua test từ chối' : 'Trượt test cho phép do bị từ chối oan'}`,
      detailHtml: `<p>Kỳ vọng: <b>${EXP_VI[test.exp]}</b> | Thực tế: <b>403</b></p>`
    });

    return { actors, steps, result: r, pass };
  }

  // --- 3. V1: Kiểm soát quyền thành viên (Chỉ kiểm tra khi đọc, bỏ quên thao tác ghi/xóa) ---
  if (impl === 'v1') {
    actors = [
      { id: 'client', label: 'Sinh viên / Client', sub: 'curl & Web App' },
      { id: 'api', label: 'Task API (Router)', sub: 'HTTP Endpoint' },
      { id: 'svc', label: 'TaskService', sub: 'Inline Check (V1)' },
      { id: 'db', label: 'Database', sub: 'Bảng projects & tasks' }
    ];

    steps.push({
      stepIndex: 1, f: 'client', t: 'api', c: 'front',
      l: `${method} ${path}`,
      category: 'HTTP Request',
      summary: `Client gửi ${method} ${path}`,
      detailHtml: `<pre class="code"><span class="k">${method}</span> ${path}
Authorization: ${authHeader}${extraHeaders}${bodySnippet}</pre>`
    });

    steps.push({
      stepIndex: 2, f: 'api', t: 'api', c: 'back',
      l: `Auth qua: sub = ${req.as}`,
      category: 'Authentication',
      summary: `Xác thực JWT token: subject = ${req.as}`
    });

    steps.push({
      stepIndex: 3, f: 'api', t: 'svc', c: 'back',
      l: `Ủy quyền kiểm tra: TaskService.canAccess(${req.as}, ${req.op}, ${req.id})`,
      category: 'Check Delegation',
      summary: `Router chuyển tiếp yêu cầu đến nghiệp vụ TaskService kiểm tra quyền`
    });

    const targetTable = isProjOp ? 'projects' : 'tasks';
    const querySql = `SELECT id, name, members FROM projects WHERE id = '${pid}'`;
    const targetRow = { id: proj.id, name: proj.n, tenant: proj.tenant, members: proj.members };

    steps.push({
      stepIndex: 4, f: 'svc', t: 'db', c: 'back',
      l: `Query DB: SELECT members FROM projects WHERE id = '${pid}'`,
      category: 'Database Query',
      summary: `Truy vấn cơ sở dữ liệu lấy danh sách thành viên của project ${proj.n}`,
      detailHtml: `
        <div class="f-head">🗄️ Database Record (PIP - Nguồn dữ liệu)</div>
        <div class="f-table-badge">Bảng: <code>projects</code></div>
        <div style="font-family: var(--mono); font-size: 0.74rem; margin-bottom: 4px;"><code>${querySql}</code></div>
        <pre class="f-record-box">${JSON.stringify(targetRow, null, 2)}</pre>
      `
    });

    steps.push({
      stepIndex: 5, f: 'db', t: 'svc', c: 'back',
      l: `DB trả danh sách members của project ${proj.n}`,
      category: 'Database Response',
      summary: `Database trả về danh sách thành viên: ${Object.keys(proj.members).join(', ')}`,
      detailHtml: `<pre class="f-record-box">${JSON.stringify(proj.members, null, 2)}</pre>`
    });

    const memberRole = proj && proj.members && proj.members[req.as];
    const isMember = Boolean(memberRole);

    if (req.op === 'read') {
      if (isMember) {
        steps.push({
          stepIndex: 6, f: 'svc', t: 'svc', c: 'ok',
          l: `Kiểm tra thành viên: user '${req.as}' thuộc project ${proj.n}? (CÓ)`,
          category: 'Membership Evaluation',
          summary: `TaskService xác nhận: ${caller.n} là thành viên (${memberRole}) của project ${proj.n}`,
          detailHtml: `
            <div class="f-head">⚖️ Cơ chế Kiểm tra Chi tiết (ReBAC - Member of Project)</div>
            <table class="f-cmp-table">
              <tr><td style="width: 36%;"><b>Toán hạng A (Client / Token)</b></td><td>User: <code>${req.as}</code> | Thao tác yêu cầu: <code>${req.op}</code> (Đọc)</td></tr>
              <tr><td><b>Toán hạng B (Dữ liệu DB)</b></td><td>Dự án: <code>${proj.n}</code> -> Danh sách thành viên: <code>${Object.keys(proj.members).join(', ')}</code></td></tr>
              <tr><td><b>Phép so sánh</b></td><td><code>Boolean(proj.members['${req.as}'])</code></td></tr>
              <tr><td><b>Kết quả thẩm định</b></td><td class="f-cmp-pass">TRUE (Là thành viên hợp lệ -> Cho phép đọc)</td></tr>
            </table>
            <div class="note b" style="margin-top: 8px;">
              ✓ User <code>${caller.n}</code> thuộc dự án ${proj.n} -> Được phép đọc tài nguyên.
            </div>
          `,
          trace: [{ t: `Là thành viên project ${proj.n}`, s: 'ok' }]
        });
      } else {
        steps.push({
          stepIndex: 6, f: 'svc', t: 'svc', c: 'deny',
          l: `Kiểm tra thành viên: user '${req.as}' thuộc project ${proj.n}? (KHÔNG)`,
          category: 'Membership Evaluation',
          summary: `TaskService từ chối: ${caller.n} KHÔNG thuộc project ${proj.n} -> Chặn IDOR`,
          detailHtml: `
            <div class="f-head">⚖️ Cơ chế Kiểm tra Chi tiết (Chặn IDOR / BOLA)</div>
            <table class="f-cmp-table">
              <tr><td style="width: 36%;"><b>Toán hạng A (Client / Token)</b></td><td>User: <code>${req.as}</code> | Thao tác yêu cầu: <code>${req.op}</code> (Đọc)</td></tr>
              <tr><td><b>Toán hạng B (Dữ liệu DB)</b></td><td>Dự án: <code>${proj.n}</code> -> Danh sách thành viên: <code>${Object.keys(proj.members).join(', ')}</code></td></tr>
              <tr><td><b>Phép so sánh</b></td><td><code>Boolean(proj.members['${req.as}'])</code></td></tr>
              <tr><td><b>Kết quả thẩm định</b></td><td class="f-cmp-fail">FALSE (Không thuộc project -> Chặn 403 Forbidden)</td></tr>
            </table>
            <div class="note r" style="margin-top: 8px;">
              ✗ User <code>${caller.n}</code> KHÔNG thuộc dự án ${proj.n} -> Chặn đứng IDOR/BOLA bằng mã 403 Forbidden.
            </div>
          `,
          trace: [{ t: `Không thuộc project ${proj.n}`, s: 'fail' }]
        });
      }
    } else {
      steps.push({
        stepIndex: 6, f: 'svc', t: 'svc', c: 'bad',
        l: `BỎ QUA KIỂM TRA QUYỀN (V1 chỉ kiểm tra thao tác đọc)`,
        category: 'Unprotected Operation',
        summary: `LỖ HỔNG V1: Thao tác '${req.op}' trên ${targetTable} ${req.id} không được kiểm tra quyền!`,
        detailHtml: `
          <div class="f-head">⚖️ Lỗ hổng Bỏ quên Kiểm soát Quyền (Omission Flaw)</div>
          <table class="f-cmp-table">
            <tr><td style="width: 36%;"><b>Toán hạng A (Client / Token)</b></td><td>User: <code>${req.as}</code> | Thao tác: <code>${req.op}</code> (${ACT_VI[req.op] || req.op})</td></tr>
            <tr><td><b>Toán hạng B (Dữ liệu DB)</b></td><td>Dự án: <code>${proj.n}</code> | Role: <code>${memberRole || 'Không có'}</code></td></tr>
            <tr><td><b>Phép so sánh</b></td><td><span class="f-cmp-fail">BỊ BỎ QUA (V1 chỉ kiểm tra trên GET/read)</span></td></tr>
            <tr><td><b>Kết quả thẩm định</b></td><td class="f-cmp-fail">Lọt qua kiểm soát (Cần nâng cấp lên V2 RBAC)</td></tr>
          </table>
          <div class="note r" style="margin-top: 8px;">
            <b>Hạn chế của V1:</b> Thao tác ghi/xóa (${ACT_VI[req.op] || req.op}) không có kiểm tra quyền -> Yêu cầu lọt qua và trả về 200 OK! Cần nâng cấp lên V2 RBAC.
          </div>
        `,
        trace: [{ t: `Chưa kiểm quyền cho thao tác ghi/xóa (${req.op})`, s: 'skip' }]
      });
    }

    const v1Ok = (req.op === 'read' ? isMember : true);
    steps.push({
      stepIndex: 7, f: 'svc', t: 'api', c: v1Ok ? 'ok' : 'deny',
      l: v1Ok ? 'ALLOW (200)' : 'DENY (403)',
      category: 'Service Result',
      summary: `TaskService trả kết quả về cho Router: ${v1Ok ? 'ALLOW (200)' : 'DENY (403)'}`
    });

    steps.push({
      stepIndex: 8, f: 'api', t: 'client', c: pass ? 'ok' : 'bad',
      l: `${r.status} ${r.status === 200 ? 'OK' : 'Forbidden'}`,
      category: 'HTTP Response',
      summary: `Router trả về phản hồi HTTP ${r.status}`,
      detailHtml: `<pre class="code"><span class="${r.status === 200 ? 'v' : 'x'}">${r.status}</span> ${JSON.stringify(r.body)}</pre>`
    });

    steps.push({
      stepIndex: 9, f: 'client', t: 'client', c: pass ? 'ok' : 'bad',
      l: `Test Assertion: ${pass ? 'XANH (PASS)' : 'ĐỎ (FAIL)'}`,
      category: 'Test Assertion',
      summary: `Test Runner: ${pass ? 'Đạt kỳ vọng' : 'Thất bại do lỗ hổng'}`,
      detailHtml: `<p>Kỳ vọng: <b>${EXP_VI[test.exp]}</b> | Thực tế: <b>${r.status}</b></p>`
    });

    return { actors, steps, result: r, pass };
  }

  // --- 4. V2 LỖI (v2bug): Lấy role từ Request Body thay vì Database! ---
  if (impl === 'v2bug') {
    actors = [
      { id: 'client', label: 'Sinh viên / Client', sub: 'curl & Test Runner' },
      { id: 'api', label: 'Task API (PEP)', sub: 'LỖ HỔNG: Tin cậy role từ client' },
      { id: 'rbac', label: 'RBAC Policy Engine', sub: 'Tra cứu ma trận quyền theo role' },
      { id: 'db', label: 'Database', sub: 'Projects, Tasks, Members' }
    ];

    steps.push({
      stepIndex: 1, f: 'client', t: 'api', c: 'front',
      l: `${method} ${path} { "role": "${req.claimRole || 'Member'}" }`,
      category: 'HTTP Request',
      summary: `Client gửi request kèm body tự khai role="${req.claimRole || 'Member'}"`,
      detailHtml: `<pre class="code"><span class="k">${method}</span> ${path}
Authorization: ${authHeader}${bodySnippet}</pre>`
    });

    steps.push({
      stepIndex: 2, f: 'api', t: 'api', c: 'back',
      l: `Auth qua: sub = ${req.as}`,
      category: 'Authentication',
      summary: `Token hợp lệ: subject = ${req.as}`
    });

    const realDbRole = proj.members[req.as] || null;
    steps.push({
      stepIndex: 3, f: 'api', t: 'db', c: 'back',
      l: `Query DB: SELECT role FROM project_members WHERE project_id = '${pid}' AND user_id = '${req.as}'`,
      category: 'Database Query',
      summary: `PEP truy vấn cơ sở dữ liệu để lấy role thật`,
      detailHtml: `
        <div class="f-head">🗄️ Database Record (PIP - Nguồn dữ liệu)</div>
        <div class="f-table-badge">Bảng: <code>project_members</code></div>
        <div style="font-family: var(--mono); font-size: 0.74rem; margin-bottom: 4px;"><code>SELECT role FROM project_members WHERE project_id = '${pid}' AND user_id = '${req.as}'</code></div>
        <pre class="f-record-box">${JSON.stringify({ project_id: pid, user_id: req.as, actual_db_role: realDbRole }, null, 2)}</pre>
      `
    });

    if (req.claimRole) {
      steps.push({
        stepIndex: 4, f: 'api', t: 'api', c: 'bad',
        l: `LỖ HỔNG: Lấy role="${req.claimRole}" từ Request Body!`,
        category: 'Trust Boundary Violation',
        summary: `Server tin cậy giá trị role do client gửi lên thay vì đọc từ DB!`,
        detailHtml: `
          <div class="f-head">⚖️ Cơ chế Kiểm tra & So sánh Chi tiết (Lỗ Hổng Trust Boundary)</div>
          <table class="f-cmp-table">
            <tr><td style="width: 36%;"><b>Toán hạng A (Client Payload)</b></td><td>Body gửi lên: <code>role = "${req.claimRole}"</code></td></tr>
            <tr><td><b>Toán hạng B (Dữ liệu DB)</b></td><td>Bảng <code>project_members</code> -> Role thực sự: <code>"${realDbRole || 'Người ngoài'}"</code></td></tr>
            <tr><td><b>Hành vi của Server</b></td><td>Server ưu tiên lấy Toán hạng A thay vì Toán hạng B: <code>effectiveRole = req.body.role || dbRole</code>!</td></tr>
            <tr><td><b>Kết quả thẩm định</b></td><td class="f-cmp-fail">VI PHẠM: Leo thang đặc quyền thành công (Privilege Escalation)!</td></tr>
          </table>
          <div class="note r" style="margin-top: 8px;">
            <b>Vi phạm ranh giới tin cậy (Trust Boundary):</b><br>
            Server lấy <code>role = req.body.role</code>. Client tự phong quyền Admin/Owner để thao tác trên project!
          </div>
        `,
        trace: [{ t: `Role do request tự khai: ${req.claimRole}`, s: 'fail' }]
      });
    }

    const effectiveRole = req.claimRole === 'Admin' ? 'Owner' : (req.claimRole || realDbRole);
    steps.push({
      stepIndex: steps.length + 1, f: 'api', t: 'rbac', c: 'front',
      l: `Kiểm tra MATRIX['${effectiveRole}']['${req.op}']`,
      category: 'RBAC Check',
      summary: `Tra cứu ma trận quyền cho role ${effectiveRole}`
    });

    const isPerm = effectiveRole && MATRIX[effectiveRole] && MATRIX[effectiveRole][req.op];
    steps.push({
      stepIndex: steps.length + 1, f: 'rbac', t: 'api', c: isPerm ? 'ok' : 'deny',
      l: isPerm ? `ALLOW (Role ${effectiveRole} có quyền ${ACT_VI[req.op]})` : `DENY (Thiếu quyền)`,
      category: 'Policy Decision',
      summary: `RBAC trả quyết định: ${isPerm ? 'ALLOW' : 'DENY'}`,
      detailHtml: `
        <div class="f-head">⚖️ Tra cứu Ma trận Quyền (RBAC Matrix)</div>
        <table class="f-cmp-table">
          <tr><td style="width: 36%;"><b>Role sử dụng</b></td><td><code>${effectiveRole}</code></td></tr>
          <tr><td><b>Thao tác kiểm tra</b></td><td><code>${req.op}</code> (${ACT_VI[req.op]})</td></tr>
          <tr><td><b>Giá trị ma trận</b></td><td><code>MATRIX['${effectiveRole}']['${req.op}'] = ${isPerm ? 1 : 0}</code></td></tr>
          <tr><td><b>Quyết định</b></td><td class="${isPerm ? 'f-cmp-pass' : 'f-cmp-fail'}">${isPerm ? 'ALLOW (200)' : 'DENY (403)'}</td></tr>
        </table>
      `
    });

    steps.push({
      stepIndex: steps.length + 1, f: 'api', t: 'client', c: pass ? 'ok' : 'bad',
      l: `${r.status} ${r.status === 200 ? 'OK' : 'Forbidden'}`,
      category: 'HTTP Response',
      summary: `Server trả về ${r.status}`,
      detailHtml: `<pre class="code"><span class="${r.status === 200 ? 'v' : 'x'}">${r.status}</span> ${JSON.stringify(r.body)}</pre>`
    });

    steps.push({
      stepIndex: steps.length + 1, f: 'client', t: 'client', c: pass ? 'ok' : 'bad',
      l: `Test Assertion: ${pass ? 'XANH (PASS)' : 'ĐỎ (FAIL)'}`,
      category: 'Test Assertion',
      summary: `Test Runner: ${pass ? 'Đạt kỳ vọng' : 'Thất bại do server bị lừa bởi role tự khai'}`
    });

    return { actors, steps, result: r, pass };
  }

  // --- 5. V2 CHUẨN: RBAC theo ma trận, role đọc từ Database bảng thành viên ---
  if (impl === 'v2') {
    actors = [
      { id: 'client', label: 'Sinh viên / Client', sub: 'curl & Test Runner' },
      { id: 'api', label: 'Task API (PEP)', sub: 'Policy Enforcement Point' },
      { id: 'db', label: 'Database', sub: 'Bảng thành viên project' },
      { id: 'rbac', label: 'RBAC Policy Engine', sub: 'Ma trận quyền Viewer, Member, Owner' }
    ];

    steps.push({
      stepIndex: 1, f: 'client', t: 'api', c: 'front',
      l: `${method} ${path}`,
      category: 'HTTP Request',
      summary: `Client gửi ${method} ${path}`,
      detailHtml: `<pre class="code"><span class="k">${method}</span> ${path}
Authorization: ${authHeader}${bodySnippet}</pre>`
    });

    steps.push({
      stepIndex: 2, f: 'api', t: 'api', c: 'back',
      l: `Auth qua: sub = ${req.as}`,
      category: 'Authentication',
      summary: `Xác thực JWT token: subject = ${req.as}`
    });

    const dbRole = proj.members[req.as] || (caller.admin ? 'Owner' : null);
    const dbRecord = { project_id: pid, user_id: req.as, role: proj.members[req.as] || null, is_admin: caller.admin || false, effective_role: dbRole };

    steps.push({
      stepIndex: 3, f: 'api', t: 'db', c: 'back',
      l: `Query DB: SELECT role FROM project_members WHERE project_id = '${pid}' AND user_id = '${req.as}'`,
      category: 'Database Query',
      summary: `Server đọc role trực tiếp từ cơ sở dữ liệu, bỏ qua mọi role tự khai trong body!`,
      detailHtml: `
        <div class="f-head">🗄️ Database Record (PIP - Nguồn dữ liệu)</div>
        <div class="f-table-badge">Bảng: <code>project_members</code> & <code>users</code></div>
        <div style="font-family: var(--mono); font-size: 0.74rem; margin-bottom: 4px;"><code>SELECT role FROM project_members WHERE project_id = '${pid}' AND user_id = '${req.as}';</code></div>
        <pre class="f-record-box">${JSON.stringify(dbRecord, null, 2)}</pre>
      `
    });

    steps.push({
      stepIndex: 4, f: 'db', t: 'api', c: 'back',
      l: `DB trả về: role = ${dbRole || 'không có'}`,
      category: 'Database Response',
      summary: `Database xác nhận role thực sự trong project ${proj.n} là ${dbRole || 'không có'}`
    });

    steps.push({
      stepIndex: 5, f: 'api', t: 'rbac', c: 'front',
      l: `Tra cứu MATRIX['${dbRole || 'none'}']['${req.op}']`,
      category: 'RBAC Matrix Lookup',
      summary: `Kiểm tra quyền của role ${dbRole} đối với thao tác ${ACT_VI[req.op]}`
    });

    const isPerm = dbRole && MATRIX[dbRole] && MATRIX[dbRole][req.op];
    steps.push({
      stepIndex: 6, f: 'rbac', t: 'api', c: isPerm ? 'ok' : 'deny',
      l: isPerm ? `ALLOW: ${dbRole} có quyền ${ACT_VI[req.op]}` : `DENY: ${dbRole || 'Người ngoài'} thiếu quyền ${ACT_VI[req.op]}`,
      category: 'RBAC Decision',
      summary: `Quyết định ma trận quyền: ${isPerm ? 'ALLOW' : 'DENY'}`,
      detailHtml: `
        <div class="f-head">⚖️ Cơ chế Kiểm tra & So sánh Chi tiết (RBAC Chuẩn)</div>
        <table class="f-cmp-table">
          <tr><td style="width: 36%;"><b>Toán hạng A (Client / Token)</b></td><td>User: <code>${req.as}</code> | Thao tác yêu cầu: <code>${req.op}</code> (${ACT_VI[req.op]})</td></tr>
          <tr><td><b>Toán hạng B (Dữ liệu DB)</b></td><td>Bảng <code>project_members</code> -> Role hợp lệ: <code>${dbRole || 'Người ngoài'}</code></td></tr>
          <tr><td><b>Phép so sánh</b></td><td><code>MATRIX['${dbRole || 'none'}']['${req.op}'] === 1</code></td></tr>
          <tr><td><b>Kết quả thẩm định</b></td><td class="${isPerm ? 'f-cmp-pass' : 'f-cmp-fail'}">${isPerm ? `TRUE (Role ${dbRole} có quyền ${ACT_VI[req.op]} trên ma trận)` : `FALSE (${dbRole || 'Người ngoài'} không được cấp quyền ${ACT_VI[req.op]} -> Chặn 403)`}</td></tr>
        </table>
        <div class="note ${isPerm ? 'b' : 'r'}" style="margin-top: 8px;">
          ${isPerm ? `✓ Cho phép thực thi thao tác <code>${req.op}</code>.` : `✗ Từ chối 403: Không đủ thẩm quyền theo ma trận RBAC.`}
        </div>
      `
    });

    if (isPerm && isProjOp && req.op === 'delete') {
      steps.push({
        stepIndex: 7, f: 'api', t: 'db', c: 'ok',
        l: `DELETE FROM projects WHERE id = '${req.id}'`,
        category: 'Database Write',
        summary: `Thực hiện xóa project hợp lệ trên database`
      });
    }

    steps.push({
      stepIndex: steps.length + 1, f: 'api', t: 'client', c: pass ? 'ok' : 'bad',
      l: `${r.status} ${r.status === 200 ? 'OK' : 'Forbidden'}`,
      category: 'HTTP Response',
      summary: `Server trả về ${r.status}`,
      detailHtml: `<pre class="code"><span class="${r.status === 200 ? 'v' : 'x'}">${r.status}</span> ${JSON.stringify(r.body)}</pre>`
    });

    steps.push({
      stepIndex: steps.length + 1, f: 'client', t: 'client', c: pass ? 'ok' : 'bad',
      l: `Test Assertion: ${pass ? 'XANH (PASS)' : 'ĐỎ (FAIL)'}`,
      category: 'Test Assertion',
      summary: `Test Runner: ${pass ? 'Đạt kỳ vọng' : 'Thất bại'}`
    });

    return { actors, steps, result: r, pass };
  }

  // --- 6. V3: ReBAC (Member) + RBAC (Matrix) + ABAC (Assignee & Open Status) ---
  if (impl === 'v3') {
    actors = [
      { id: 'client', label: 'Sinh viên / Client', sub: 'curl & Test Runner' },
      { id: 'api', label: 'Task API (PEP)', sub: 'Policy Enforcement Point' },
      { id: 'db', label: 'Database', sub: 'Task attributes & Members' },
      { id: 'pdp', label: 'Policy Engine (ReBAC+ABAC)', sub: 'Member + Assignee + Status' }
    ];

    steps.push({
      stepIndex: 1, f: 'client', t: 'api', c: 'front',
      l: `${method} ${path}`,
      category: 'HTTP Request',
      summary: `Client gửi ${method} ${path}`,
      detailHtml: `<pre class="code"><span class="k">${method}</span> ${path}
Authorization: ${authHeader}${bodySnippet}</pre>`
    });

    steps.push({
      stepIndex: 2, f: 'api', t: 'api', c: 'back',
      l: `Auth qua: sub = ${req.as}`,
      category: 'Authentication',
      summary: `Xác thực JWT token: subject = ${req.as}`
    });

    const isMember = !!proj.members[req.as];
    const role = proj.members[req.as] || (caller.admin ? 'Owner' : null);
    const rbacPerm = role && MATRIX[role] && MATRIX[role][req.op];
    const isAssignee = task && task.assignee === req.as;
    const isOpen = task && task.status === 'Open';

    const v3TaskRecord = task ? { id: task.id, title: task.title, project_id: task.p, assignee: task.assignee, status: task.status } : null;
    const v3MemberRecord = { project_id: pid, user_id: req.as, role: role || null };

    steps.push({
      stepIndex: 3, f: 'api', t: 'db', c: 'back',
      l: `Query DB: SELECT * FROM tasks WHERE id = '${req.id}'; SELECT role FROM project_members;`,
      category: 'Database Query',
      summary: `PEP truy vấn cơ sở dữ liệu để lấy các thuộc tính ABAC của task và quan hệ ReBAC`,
      detailHtml: `
        <div class="f-head">🗄️ Database Record (PIP - Nguồn dữ liệu)</div>
        <div class="f-table-badge">Bảng: <code>tasks</code> & <code>project_members</code></div>
        <div style="font-family: var(--mono); font-size: 0.74rem; margin-bottom: 4px;"><code>SELECT * FROM tasks WHERE id = '${req.id}'; SELECT * FROM project_members WHERE project_id = '${pid}';</code></div>
        <pre class="f-record-box">${JSON.stringify({ task_row: v3TaskRecord, membership_row: v3MemberRecord }, null, 2)}</pre>
      `
    });

    steps.push({
      stepIndex: 4, f: 'db', t: 'api', c: 'back',
      l: `Task ${task ? task.id : req.id}: assignee=${task ? task.assignee || 'null' : 'none'}, status=${task ? task.status : 'none'}`,
      category: 'Database Response',
      summary: `DB trả về: assignee = ${task ? task.assignee || 'chưa giao' : ''}, status = ${task ? task.status : ''}`
    });

    steps.push({
      stepIndex: 5, f: 'api', t: 'pdp', c: 'front',
      l: `allow(${req.as}, ${req.op}, task, context)`,
      category: 'PDP Call',
      summary: `PEP chuyển giao toàn bộ thông tin cho Policy Engine đánh giá 3 lớp điều kiện`
    });

    steps.push({
      stepIndex: 6, f: 'pdp', t: 'pdp', c: r.status === 200 ? 'ok' : 'deny',
      l: `Đánh giá 3 lớp: ReBAC, RBAC và ABAC`,
      category: 'ABAC Evaluation',
      summary: `Policy Engine kiểm tra: 1. Member project? 2. Role matrix? 3. Assignee == caller và status == Open?`,
      detailHtml: `
        <div class="f-head">⚖️ Cơ chế Kiểm tra & So sánh Chi tiết (ReBAC + RBAC + ABAC)</div>
        <table class="f-cmp-table">
          <tr><td style="width: 36%;"><b>1. ReBAC (Quan hệ)</b></td><td>Người gọi <code>${req.as}</code> ∈ <code>projects['${pid}'].members</code>? -> <b class="${isMember ? 'f-cmp-pass' : 'f-cmp-fail'}">${isMember ? 'TRUE (Là thành viên)' : 'FALSE (Người ngoài dự án)'}</b></td></tr>
          <tr><td><b>2. RBAC (Ma trận)</b></td><td>Role <code>${role || 'none'}</code> có quyền <code>${req.op}</code>? -> <b class="${rbacPerm ? 'f-cmp-pass' : 'f-cmp-fail'}">${rbacPerm ? 'TRUE' : 'FALSE'}</b></td></tr>
          ${req.op === 'edit' && role === 'Member' ? `
          <tr><td><b>3. ABAC (Assignee)</b></td><td><code>task.assignee ('${task ? task.assignee : ''}') === '${req.as}'</code>? -> <b class="${isAssignee ? 'f-cmp-pass' : 'f-cmp-fail'}">${isAssignee ? 'TRUE (Chính chủ được giao)' : 'FALSE (Chưa giao hoặc giao người khác)'}</b></td></tr>
          <tr><td><b>4. ABAC (Status)</b></td><td><code>task.status ('${task ? task.status : ''}') === 'Open'</code>? -> <b class="${isOpen ? 'f-cmp-pass' : 'f-cmp-fail'}">${isOpen ? 'TRUE (Còn mở)' : 'FALSE (Đã đóng)'}</b></td></tr>
          ` : ''}
          <tr><td><b>Quyết định tổng hợp</b></td><td class="${r.status === 200 ? 'f-cmp-pass' : 'f-cmp-fail'}">${r.status === 200 ? 'ALLOW (Thỏa mãn tất cả điều kiện)' : 'DENY (Vi phạm ít nhất 1 điều kiện ABAC -> 403)'}</td></tr>
        </table>
      `
    });

    steps.push({
      stepIndex: 7, f: 'pdp', t: 'api', c: r.status === 200 ? 'ok' : 'deny',
      l: r.status === 200 ? 'ALLOW (Thỏa mãn đầy đủ điều kiện)' : 'DENY (Vi phạm điều kiện ABAC)',
      category: 'PDP Decision',
      summary: `PDP phản hồi quyết định: ${r.status === 200 ? 'ALLOW' : 'DENY'}`
    });

    if (r.status === 200 && req.op === 'edit') {
      steps.push({
        stepIndex: 8, f: 'api', t: 'db', c: 'ok',
        l: `UPDATE tasks SET title = ... WHERE id = '${req.id}'`,
        category: 'Database Write',
        summary: `Cập nhật nội dung task vào cơ sở dữ liệu sau khi qua đủ 3 lớp kiểm quyền`
      });
    }

    steps.push({
      stepIndex: steps.length + 1, f: 'api', t: 'client', c: pass ? 'ok' : 'bad',
      l: `${r.status} ${r.status === 200 ? 'OK' : 'Forbidden'}`,
      category: 'HTTP Response',
      summary: `Server trả về ${r.status}`,
      detailHtml: `<pre class="code"><span class="${r.status === 200 ? 'v' : 'x'}">${r.status}</span> ${JSON.stringify(r.body)}</pre>`
    });

    steps.push({
      stepIndex: steps.length + 1, f: 'client', t: 'client', c: pass ? 'ok' : 'bad',
      l: `Test Assertion: ${pass ? 'XANH (PASS)' : 'ĐỎ (FAIL)'}`,
      category: 'Test Assertion',
      summary: `Test Runner: ${pass ? 'Đạt kỳ vọng' : 'Thất bại'}`
    });

    return { actors, steps, result: r, pass };
  }

  // --- 7. V4 LỖI (v4bug): Lấy tenant từ Header X-Tenant-Id thay vì DB! ---
  if (impl === 'v4bug') {
    actors = [
      { id: 'client', label: 'Sinh viên / Client', sub: 'curl & Test Runner' },
      { id: 'api', label: 'Task API (PEP)', sub: 'LỖ HỔNG: Tin header X-Tenant-Id' },
      { id: 'pdp', label: 'Tenant PDP', sub: 'So sánh tenant người gọi & project' },
      { id: 'db', label: 'Database', sub: 'Projects, Tasks, Members' }
    ];

    steps.push({
      stepIndex: 1, f: 'client', t: 'api', c: 'front',
      l: `${method} ${path}${extraHeaders}`,
      category: 'HTTP Request',
      summary: `Client gửi ${method} ${path} kèm header X-Tenant-Id: ${req.claimTenant || 'mặc định'}`,
      detailHtml: `<pre class="code"><span class="k">${method}</span> ${path}
Authorization: ${authHeader}${extraHeaders}</pre>`
    });

    steps.push({
      stepIndex: 2, f: 'api', t: 'api', c: 'back',
      l: `Auth qua: sub = ${req.as} (Admin)`,
      category: 'Authentication',
      summary: `Xác thực JWT token: subject = ${req.as}`
    });

    const v4bugDbRecord = {
      user_row: { id: req.as, actual_tenant: caller.tenant, is_admin: caller.admin },
      project_row: { id: pid, tenant: proj.tenant }
    };

    steps.push({
      stepIndex: 3, f: 'api', t: 'db', c: 'back',
      l: `Query DB: SELECT tenant FROM users WHERE id = '${req.as}'`,
      category: 'Database Query',
      summary: `Truy vấn cơ sở dữ liệu để lấy tenant thực sự`,
      detailHtml: `
        <div class="f-head">🗄️ Database Record (PIP - Nguồn dữ liệu)</div>
        <div class="f-table-badge">Bảng: <code>users</code> & <code>projects</code></div>
        <div style="font-family: var(--mono); font-size: 0.74rem; margin-bottom: 4px;"><code>SELECT tenant FROM users WHERE id = '${req.as}'; SELECT tenant FROM projects WHERE id = '${pid}';</code></div>
        <pre class="f-record-box">${JSON.stringify(v4bugDbRecord, null, 2)}</pre>
      `
    });

    if (req.claimTenant) {
      steps.push({
        stepIndex: 4, f: 'api', t: 'api', c: 'bad',
        l: `LỖ HỔNG: Lấy tenant="${req.claimTenant}" từ Header X-Tenant-Id!`,
        category: 'Header Forgery Flaw',
        summary: `Server tin header do client gửi thay vì đọc tenant trong DB của user!`,
        detailHtml: `
          <div class="f-head">⚖️ Cơ chế Kiểm tra & So sánh Chi tiết (Lỗ hổng Tenant Header)</div>
          <table class="f-cmp-table">
            <tr><td style="width: 36%;"><b>Toán hạng A (Client Header)</b></td><td>Header tự khai: <code>X-Tenant-Id = '${req.claimTenant}'</code></td></tr>
            <tr><td><b>Toán hạng B (Project DB)</b></td><td>Bảng <code>projects</code>: <code>tenant = '${proj.tenant}'</code></td></tr>
            <tr><td><b>Tenant thật của User</b></td><td>Bảng <code>users</code>: <code>tenant = '${caller.tenant}'</code> (Bị bỏ qua!)</td></tr>
            <tr><td><b>Phép so sánh của Server</b></td><td>Server so <code>req.headers['X-Tenant-Id'] === project.tenant</code>!</td></tr>
            <tr><td><b>Kết quả thẩm định</b></td><td class="f-cmp-fail">LỖ HỔNG: Kẻ tấn công giả mạo header thành công, vượt ranh giới Tenant!</td></tr>
          </table>
          <div class="note r" style="margin-top: 8px;">
            <b>Lỗ hổng mạo danh Tenant:</b><br>
            Dana thuộc tenant Alpha nhưng gửi header <code>X-Tenant-Id: beta</code>.<br>
            Server tin ngay header này, dẫn đến vượt qua kiểm tra ranh giới tenant!
          </div>
        `,
        trace: [{ t: `Tenant lấy từ header của request: ${req.claimTenant}`, s: 'fail' }]
      });
    }

    const tenantUsed = req.claimTenant || caller.tenant;
    steps.push({
      stepIndex: steps.length + 1, f: 'api', t: 'pdp', c: 'front',
      l: `Kiểm tra tenant người gọi (${tenantUsed}) == tenant project (${proj.tenant})`,
      category: 'Tenant Check',
      summary: `So sánh tenant`
    });

    const same = tenantUsed === proj.tenant;
    steps.push({
      stepIndex: steps.length + 1, f: 'pdp', t: 'api', c: same ? 'ok' : 'deny',
      l: same ? `Tenant: ALLOW (Trùng tenant ${tenantUsed})` : `Tenant: DENY (Khác tenant: ${tenantUsed} != ${proj.tenant})`,
      category: 'Tenant Decision',
      summary: `Quyết định ranh giới tenant (Lớp 1): ${same ? 'ALLOW (vượt qua)' : 'DENY (bị chặn)'}`,
      detailHtml: `
        <div class="f-head">⚖️ Kiểm tra ranh giới Tenant (Lớp 1)</div>
        <p>Tenant tính toán: <code>${tenantUsed}</code> ${req.claimTenant ? '(từ Header mạo danh X-Tenant-Id)' : '(từ Database)'} vs Tenant Project: <code>${proj.tenant}</code>.</p>
        <p>Kết quả thẩm định: <b>${same ? 'Khớp tenant (vượt ranh giới thành công)' : 'Khác tenant (từ chối)'}</b>.</p>
      `
    });

    if (same) {
      let role = proj.members[caller.id];
      if (caller.admin) role = 'Owner';
      const hasPerm = Boolean(role && MATRIX[role] && MATRIX[role][req.op]);

      steps.push({
        stepIndex: steps.length + 1, f: 'pdp', t: 'api', c: hasPerm ? 'ok' : 'deny',
        l: hasPerm
          ? `RBAC: ALLOW (Role: ${role})`
          : `RBAC: DENY (Không có vai trò trong project ${proj.n})`,
        category: 'Project RBAC Check',
        summary: `Kiểm tra vai trò trong Project ${proj.n} (Lớp 2): ${hasPerm ? 'Hợp lệ (' + role + ')' : 'Từ chối (Không có vai trò)'}`,
        detailHtml: `
          <div class="f-head">⚖️ Kiểm tra quyền trong Project (Lớp 2 - Defense-in-Depth)</div>
          <p>Dù đã vượt qua ranh giới Tenant, người dùng vẫn phải có vai trò trong project:</p>
          <ul style="font-size: 0.8rem; line-height: 1.6;">
            <li>Người dùng: <code>@${caller.id}</code> (${caller.n})</li>
            <li>Admin hệ thống/tenant: <code>${caller.admin ? 'true (được cấp vai trò Owner)' : 'false'}</code></li>
            <li>Vai trò trong Project ${proj.n}: <code>${role || 'Không có trong danh sách thành viên'}</code></li>
          </ul>
          <div class="note ${hasPerm ? 'b' : 'r'}">
            ${hasPerm
              ? `✓ Người dùng có quyền <b>${role}</b> trên project ${proj.n}. Thao tác được chấp thuận.`
              : `✗ <b>Bị chặn bởi lớp RBAC:</b> '${caller.n}' không phải thành viên của project ${proj.n} ({${Object.keys(proj.members).join(', ')}}) và không có quyền Admin. Muốn khai thác lọt 200 OK ở V4 lỗi, hãy dùng tài khoản <b>Dana (Tenant Alpha Admin)</b>.`
            }
          </div>
        `
      });
    }

    steps.push({
      stepIndex: steps.length + 1, f: 'api', t: 'client', c: pass ? 'ok' : 'bad',
      l: `${r.status} ${r.status === 200 ? 'OK' : 'Forbidden'}`,
      category: 'HTTP Response',
      summary: `Server trả về ${r.status}`,
      detailHtml: `<pre class="code"><span class="${r.status === 200 ? 'v' : 'x'}">${r.status}</span> ${JSON.stringify(r.body)}</pre>`
    });

    steps.push({
      stepIndex: steps.length + 1, f: 'client', t: 'client', c: pass ? 'ok' : 'bad',
      l: `Test Assertion: ${pass ? 'XANH (PASS)' : 'ĐỎ (FAIL)'}`,
      category: 'Test Assertion',
      summary: `Test Runner: ${pass ? 'Đạt kỳ vọng' : 'Thất bại do server bị lừa bởi header X-Tenant-Id giả mạo'}`
    });

    return { actors, steps, result: r, pass };
  }

  // --- 8. V4 CHUẨN: Tenant Boundary lấy từ Database, Admin bị cô lập đúng tenant (100% test qua) ---
  actors = [
    { id: 'client', label: 'Sinh viên / Client', sub: 'curl & Test Runner' },
    { id: 'api', label: 'Task API (PEP)', sub: 'Policy Enforcement Point' },
    { id: 'db', label: 'Database', sub: 'Tài khoản & Project Tenant' },
    { id: 'pdp', label: 'Multi-Tenant PDP', sub: 'Cô lập Tenant Boundary + RBAC + ABAC' }
  ];

  steps.push({
    stepIndex: 1, f: 'client', t: 'api', c: 'front',
    l: `${method} ${path}${extraHeaders}`,
    category: 'HTTP Request',
    summary: `Client gửi ${method} ${path}${extraHeaders ? ' (kèm header mạo danh: X-Tenant-Id: ' + req.claimTenant + ')' : ''}`,
    detailHtml: `<pre class="code"><span class="k">${method}</span> ${path}
Authorization: ${authHeader}${extraHeaders}</pre>`
  });

  steps.push({
    stepIndex: 2, f: 'api', t: 'api', c: 'back',
    l: `Auth qua: sub = ${req.as}`,
    category: 'Authentication',
    summary: `Xác thực JWT token: subject = ${req.as}`
  });

  const v4DbUserRecord = { id: req.as, tenant: caller.tenant, is_admin: caller.admin };
  const v4DbProjRecord = { id: pid, name: proj.n, tenant: proj.tenant };

  steps.push({
    stepIndex: 3, f: 'api', t: 'db', c: 'back',
    l: `SELECT tenant FROM users WHERE id = '${req.as}'`,
    category: 'Database Query',
    summary: `Server đọc tenant trực tiếp từ DB của user (${caller.tenant}), bỏ qua mọi header mạo danh!`,
    detailHtml: `
      <div class="f-head">🗄️ Database Record (PIP - Nguồn dữ liệu)</div>
      <div class="f-table-badge">Bảng: <code>users</code> & <code>projects</code></div>
      <div style="font-family: var(--mono); font-size: 0.74rem; margin-bottom: 4px;"><code>SELECT tenant FROM users WHERE id = '${req.as}'; SELECT tenant FROM projects WHERE id = '${pid}';</code></div>
      <pre class="f-record-box">${JSON.stringify({ user_db_row: v4DbUserRecord, project_db_row: v4DbProjRecord }, null, 2)}</pre>
    `
  });

  steps.push({
    stepIndex: 4, f: 'db', t: 'api', c: 'back',
    l: `DB trả về: user.tenant = '${caller.tenant}', project.tenant = '${proj.tenant}'`,
    category: 'Database Response',
    summary: `Database xác nhận: ${caller.n} thuộc tenant ${caller.tenant}, project ${proj.n} thuộc tenant ${proj.tenant}`
  });

  const sameTenant = caller.tenant === proj.tenant;
  steps.push({
    stepIndex: 5, f: 'api', t: 'pdp', c: 'front',
    l: `allow(subject, action, resource, context)`,
    category: 'PDP Call',
    summary: `Chuyển sang PDP kiểm tra ranh giới đa người thuê`
  });

  steps.push({
    stepIndex: 6, f: 'pdp', t: 'pdp', c: sameTenant ? 'ok' : 'deny',
    l: sameTenant ? `Trùng tenant (${caller.tenant}) -> Đạt ranh giới` : `CHẶN: Khác tenant (${caller.tenant} != ${proj.tenant})`,
    category: 'Tenant Isolation',
    summary: `PDP đánh giá: ${sameTenant ? 'Cùng tenant, chuyển tiếp kiểm tra RBAC' : 'Từ chối ngay lập tức: Admin tenant Alpha không được truy cập dữ liệu tenant Beta!'}`,
    detailHtml: `
      <div class="f-head">⚖️ Cơ chế Kiểm tra & So sánh Chi tiết (Tenant Boundary Chuẩn)</div>
      <table class="f-cmp-table">
        <tr><td style="width: 36%;"><b>Toán hạng A (DB User Tenant)</b></td><td>Bảng <code>users</code> -> <code>tenant = '${caller.tenant}'</code> (Bỏ qua header client)</td></tr>
        <tr><td><b>Toán hạng B (DB Project Tenant)</b></td><td>Bảng <code>projects</code> -> <code>tenant = '${proj.tenant}'</code></td></tr>
        <tr><td><b>Phép so sánh</b></td><td><code>user.tenant === project.tenant</code></td></tr>
        <tr><td><b>Kết quả thẩm định</b></td><td class="${sameTenant ? 'f-cmp-pass' : 'f-cmp-fail'}">${sameTenant ? 'TRUE (Cùng Tenant Alpha -> Cho phép tiếp tục xét quyền RBAC)' : `FALSE (Vi phạm ranh giới: ${caller.tenant} != ${proj.tenant} -> Chặn đứng 403)`}</td></tr>
      </table>
      <div class="note ${sameTenant ? 'b' : 'r'}" style="margin-top: 8px;">
        ${sameTenant
          ? `✓ <b>Cùng Tenant (${caller.tenant}):</b> Người gọi có quyền thao tác trên tài nguyên của chính tenant mình.`
          : `✗ <b>Khác Tenant:</b> ${caller.n} (tenant ${caller.tenant}) không được truy cập tài nguyên của tenant ${proj.tenant}, dù là Admin!`
        }
      </div>
    `,
    trace: [{
      t: `Tenant người gọi (${caller.tenant}) khớp tenant project (${proj.tenant})`,
      s: sameTenant ? 'ok' : 'fail',
      d: 'Tenant lấy chuẩn từ database của user'
    }]
  });

  steps.push({
    stepIndex: 7, f: 'pdp', t: 'api', c: r.status === 200 ? 'ok' : 'deny',
    l: r.status === 200 ? 'ALLOW (200)' : 'DENY (403)',
    category: 'PDP Decision',
    summary: `PDP phản hồi quyết định: ${r.status === 200 ? 'ALLOW' : 'DENY'}`
  });

  steps.push({
    stepIndex: 8, f: 'api', t: 'client', c: pass ? 'ok' : 'bad',
    l: `${r.status} ${r.status === 200 ? 'OK' : 'Forbidden'}`,
    category: 'HTTP Response',
    summary: `Server trả về ${r.status}`,
    detailHtml: `<pre class="code"><span class="${r.status === 200 ? 'v' : 'x'}">${r.status}</span> ${JSON.stringify(r.body)}</pre>`
  });

  steps.push({
    stepIndex: 9, f: 'client', t: 'client', c: pass ? 'ok' : 'bad',
    l: `Test Assertion: ${pass ? 'XANH (PASS)' : 'ĐỎ (FAIL)'}`,
    category: 'Test Assertion',
    summary: `Test Runner: ${pass ? 'Đạt kỳ vọng 100%' : 'Thất bại'}`
  });

  return { actors, steps, result: r, pass };
}

// ==========================================
// 2. LARGE SEQUENCE DIAGRAM SVG RENDERER
// ==========================================

class SequenceRenderer {
  constructor(svgElement, detailCardElement, controls = {}) {
    this.svg = svgElement;
    this.detailCard = detailCardElement;
    this.controls = controls;

    this.actors = [
      { id: 'client', label: 'Sinh viên / Client', sub: 'curl & Test Runner' },
      { id: 'pep', label: 'Task API (PEP)', sub: 'Policy Enforcement Point' },
      { id: 'pdp', label: 'Policy Engine (PDP)', sub: 'Policy Decision Point' },
      { id: 'db', label: 'Database', sub: 'Projects, Tasks, Members' }
    ];

    this.steps = [];
    this.currentStep = 0;
    this.isPlaying = false;
    this.playTimer = null;
    this.onStepChangeCallback = null;

    this.initControls();
  }

  initControls() {
    if (this.controls.btnPrev) {
      this.controls.btnPrev.onclick = () => this.prev();
    }
    if (this.controls.btnNext) {
      this.controls.btnNext.onclick = () => this.next();
    }
    if (this.controls.btnReset) {
      this.controls.btnReset.onclick = () => this.reset();
    }
    if (this.controls.btnPlay) {
      this.controls.btnPlay.onclick = () => this.togglePlay();
    }

    document.addEventListener('keydown', (e) => {
      if (['input', 'textarea', 'select'].includes(document.activeElement?.tagName?.toLowerCase())) return;
      if (e.key === 'ArrowRight' || (e.key === ' ' && !e.shiftKey)) {
        if (this.currentStep < this.steps.length) {
          e.preventDefault();
          this.next();
        }
      } else if (e.key === 'ArrowLeft' || (e.key === ' ' && e.shiftKey)) {
        if (this.currentStep > 0) {
          e.preventDefault();
          this.prev();
        }
      }
    });
  }

  /**
   * Prepares the diagram - displays all steps at once immediately
   */
  prepareRequest(test, reqInfo, actors = null, steps = null) {
    this.test = test;
    this.reqInfo = reqInfo;
    if (actors && actors.length > 0) {
      this.actors = actors;
    }
    if (steps && steps.length > 0) {
      this.steps = steps;
      this.isSent = true;
      this.currentStep = this.steps.length;
      this.renderSvg();
      this.updateUI();
    } else {
      this.steps = [];
      this.currentStep = 0;
      this.isSent = false;
      this.renderBlankSvg();
      this.renderReadyDetail();
    }
  }

  /**
   * Dispatches and displays all sequence steps at once
   */
  dispatchRequest(stepsData, actors = null) {
    if (actors && actors.length > 0) {
      this.actors = actors;
    }
    this.steps = stepsData || [];
    this.isSent = true;
    this.currentStep = this.steps.length; // Show all steps, select final result by default

    this.renderSvg();
    this.updateUI();
  }

  renderBlankSvg() {
    if (!this.svg) return;

    const A = this.actors;
    const W = 1040;
    const H = 580;
    const top = 16;
    const hh = 80;
    const pad = 110;
    const xs = A.map((a, k) => pad + k * ((W - 2 * pad) / (A.length - 1)));

    let s = `
      <defs>
        <marker id="seq-arrow-front" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0L10,5L0,10z" fill="var(--blue)" />
        </marker>
      </defs>
    `;

    A.forEach((a, k) => {
      const x = xs[k];
      s += `<line class="seq-life" x1="${x}" y1="${top + hh}" x2="${x}" y2="${H - 16}" />`;
      s += `
        <g class="seq-actor" data-actor="${a.id}">
          <rect x="${x - 95}" y="${top}" width="190" height="${hh}" rx="14" />
          <text class="actor-title" x="${x}" y="${top + 36}" text-anchor="middle">${a.label}</text>
          <text class="actor-sub" x="${x}" y="${top + 59}" text-anchor="middle">${a.sub}</text>
        </g>
      `;
    });

    s += `
      <g>
        <rect x="220" y="240" width="600" height="90" rx="16" fill="#fff" stroke="var(--border)" stroke-width="2" />
        <text x="520" y="278" text-anchor="middle" style="font-family: var(--sans); font-size: 0.95rem; font-weight: 700; fill: var(--pc);">
          Chưa chọn yêu cầu
        </text>
        <text x="520" y="306" text-anchor="middle" style="font-family: var(--sans); font-size: 0.8rem; fill: var(--mf);">
          Chọn một test case hoặc thực hiện thao tác trong Web App Simulator để hiển thị toàn bộ sơ đồ
        </text>
      </g>
    `;

    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.svg.innerHTML = s;
  }

  renderReadyDetail() {
    if (!this.detailCard) return;

    this.detailCard.innerHTML = `
      <div class="seq-cap-empty animate-fade">
        <div class="cap-header-row">
          <span class="cap-badge pill b">Chờ yêu cầu</span>
          <span class="cap-step-num">0 bước</span>
        </div>
        <h4 class="cap-step-title">${this.test ? this.test.n : 'Chưa chọn test case'}</h4>
        <p class="cap-body-desc">
          Vui lòng chọn test case hoặc bấm thao tác trên Web App Simulator để xem toàn bộ luồng tương tác.
        </p>
      </div>
    `;
  }

  renderSvg() {
    if (!this.svg) return;

    const A = this.actors;
    const W = 1180;
    const n = Math.max(this.steps.length, 1);
    const top = 14;
    const hh = 88; // larger actor header
    const pad = 95; // narrower side padding to maximize usable width
    const rowH = Math.min(84, Math.max(68, Math.floor((720 - top - hh) / n)));
    const y0 = top + hh + 48;
    const H = Math.max(650, y0 + (n - 1) * rowH + 60);

    const xs = A.map((a, k) => pad + k * ((W - 2 * pad) / (A.length - 1)));

    let s = `
      <defs>
        <marker id="seq-arrow-back" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0,0L10,5L0,10z" fill="var(--pc)" />
        </marker>
        <marker id="seq-arrow-front" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0,0L10,5L0,10z" fill="var(--blue)" />
        </marker>
        <marker id="seq-arrow-ok" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0,0L10,5L0,10z" fill="var(--good)" />
        </marker>
        <marker id="seq-arrow-deny" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0,0L10,5L0,10z" fill="var(--gold)" />
        </marker>
        <marker id="seq-arrow-bad" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0,0L10,5L0,10z" fill="var(--bad)" />
        </marker>
      </defs>
    `;

    A.forEach((a, k) => {
      const x = xs[k];
      s += `<line class="seq-life" x1="${x}" y1="${top + hh}" x2="${x}" y2="${H - 12}" />`;
      s += `
        <g class="seq-actor" data-actor="${a.id}">
          <rect x="${x - 110}" y="${top}" width="220" height="${hh}" rx="14" />
          <text class="actor-title" x="${x}" y="${top + 38}" text-anchor="middle">${a.label}</text>
          <text class="actor-sub" x="${x}" y="${top + 64}" text-anchor="middle">${a.sub}</text>
        </g>
      `;
    });

    this.steps.forEach((st, k) => {
      const f = A.findIndex(a => a.id === st.f);
      const t = A.findIndex(a => a.id === (st.t || st.f));
      const y = y0 + k * rowH;
      const ch = st.c || 'back';
      const labelText = `${st.l}`;

      let g = `<g class="seq-step ch-${ch}" data-k="${k + 1}">`;

      if (f === t) {
        const x = xs[f];
        const w = Math.min(420, Math.max(220, labelText.length * 10.5 + 56));
        const left = Math.min(Math.max(x - w / 2, 8), W - w - 8);
        g += `
          <rect class="step-self" x="${left}" y="${y - 22}" width="${w}" height="42" rx="10" />
          <text class="step-text" x="${left + w / 2}" y="${y + 5}" text-anchor="middle">
            <tspan class="step-num">${k + 1}.</tspan> ${labelText}
          </text>
        `;
      } else {
        const x1 = xs[f];
        const x2 = xs[t];
        const dir = x2 > x1 ? 1 : -1;
        const tx = (x1 + x2) / 2;

        const badgeW = labelText.length * 10.2 + 48;
        const badgeH = 26;

        g += `
          <line class="step-line" x1="${x1 + dir * 6}" y1="${y}" x2="${x2 - dir * 8}" y2="${y}" marker-end="url(#seq-arrow-${ch})" />
          <rect class="step-badge-bg" x="${tx - badgeW / 2}" y="${y - badgeH - 3}" width="${badgeW}" height="${badgeH}" rx="6" />
          <text class="step-text" x="${tx}" y="${y - 8}" text-anchor="middle">
            <tspan class="step-num">${k + 1}.</tspan> ${labelText}
          </text>
        `;
      }

      g += '</g>';
      s += g;
    });

    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.svg.innerHTML = s;

    this.svg.querySelectorAll('.seq-step').forEach(el => {
      el.addEventListener('click', () => {
        const stepNum = parseInt(el.getAttribute('data-k'), 10);
        this.goToStep(stepNum);
      });
    });
  }

  updateUI() {
    const total = this.steps.length;

    // All steps are visible simultaneously! Selected step is highlighted
    this.svg.querySelectorAll('.seq-step').forEach(el => {
      const k = parseInt(el.getAttribute('data-k'), 10);
      el.classList.toggle('is-selected', k === this.currentStep);
    });

    if (this.controls.stepBadge) {
      this.controls.stepBadge.textContent = total > 0 ? `Toàn bộ ${total} bước` : 'Chưa có bước';
      this.controls.stepBadge.className = 'stamp ok';
    }

    this.renderDetailPanel();

    if (this.onStepChangeCallback) {
      this.onStepChangeCallback(this.currentStep, total);
    }
  }

  renderDetailPanel() {
    if (!this.detailCard) return;

    const total = this.steps.length;
    if (this.currentStep <= 0 || total === 0) {
      this.renderReadyDetail();
      return;
    }

    const st = this.steps[this.currentStep - 1];
    const fromActor = this.actors.find(a => a.id === st.f)?.label || st.f;
    const toActor = this.actors.find(a => a.id === (st.t || st.f))?.label || st.t;

    let traceHtml = '';
    if (st.trace && st.trace.length > 0) {
      traceHtml = `
        <div class="cap-section">
          <div class="section-title">Vết kiểm tra chính sách (Audit Trail):</div>
          <ul class="chk-list">
            ${st.trace.map(item => `
              <li class="${item.s}">
                <span class="chk-st">${item.s === 'ok' ? '✓' : item.s === 'fail' ? '✗' : '—'}</span>
                <div>
                  <div class="chk-name">${item.t}</div>
                  ${item.d ? `<div class="chk-desc">${item.d}</div>` : ''}
                </div>
              </li>
            `).join('')}
          </ul>
        </div>
      `;
    }

    this.detailCard.innerHTML = `
      <div class="seq-cap-content animate-fade">
        <div class="cap-header-row">
          <span class="cap-badge pill ${st.c === 'ok' ? 'ok' : st.c === 'bad' ? 'no' : st.c === 'deny' ? 'g' : 'b'}">${st.category || 'Chi tiết bước'}</span>
          <span class="cap-step-num">Bước ${this.currentStep} / ${total}</span>
        </div>

        <h4 class="cap-step-title">${st.summary || st.l}</h4>

        <div class="cap-actor-flow">
          <span class="actor-tag">${fromActor}</span>
          <span class="flow-arrow">➔</span>
          <span class="actor-tag">${toActor}</span>
        </div>

        <div class="cap-body-desc">
          ${st.detailHtml || `<p>${st.l}</p>`}
        </div>

        ${traceHtml}
      </div>
    `;
  }

  goToStep(n) {
    if (n >= 1 && n <= this.steps.length) {
      this.currentStep = n;
      this.updateUI();
    }
  }

  reset() {
    if (this.steps.length > 0) {
      this.currentStep = this.steps.length;
      this.updateUI();
    }
  }

  togglePlay() {}
  startPlay() {}
  stopPlay() {}
  next() {}
  prev() {}
}

// ==========================================
// 3. MAIN UI APP CONTROLLER
// ==========================================

class App {
  constructor() {
    this.currentVersion = 'v1';
    this.currentTestId = 1;
    this.testFilter = 'all';
    this.currentTab = 'db';
    this.activeCustomTest = null;

    // Simulation state
    this.simActiveUser = 'bob';
    this.simActiveProj = 'alpha';
    this.editingTaskId = null;
    this.editingProjId = null;
    this.liveDB = cloneDB();
    this.simLoadedState = {};

    // Execution history: { [testId]: { status, pass, executedAt } }
    this.testExecutionHistory = {};

    window.__appInstance = this;
    this.initDOM();
    this.initSequenceRenderer();
    this.initSimulator();
    this.initVersionBar();
    this.initTestFilters();
    this.initBottomTabs();
    this.initRBACMatrix();

    this.switchVersion(this.currentVersion);
    this.renderOracleFullMatrix();
  }

  getSimState(userKey, projKey) {
    const k = `${userKey || 'anon'}_${projKey}`;
    if (!this.simLoadedState[k]) {
      this.simLoadedState[k] = {
        projectLoaded: false,
        projectError: null,
        tasksLoaded: {}
      };
    }
    return this.simLoadedState[k];
  }

  initDOM() {
    this.dom = {
      versionButtons: document.getElementById('version-buttons'),
      verDesc: document.getElementById('ver-desc'),
      verScore: document.getElementById('ver-score'),
      testList: document.getElementById('test-list'),
      testCountBadge: document.getElementById('test-count-badge'),
      filterButtons: document.querySelectorAll('.filter-btn'),
      btnRunAll: document.getElementById('btn-run-all'),
      btnResetRuns: document.getElementById('btn-reset-runs'),
      btnResetDemo: document.getElementById('btn-reset-demo'),
      btnSimResetState: document.getElementById('btn-sim-reset-state'),

      // Web App Simulator DOM elements
      simUserSelect: document.getElementById('sim-user-select'),
      simIdentityMeta: document.getElementById('sim-identity-meta'),
      simExploitRole: document.getElementById('sim-exploit-role'),
      simExploitTenant: document.getElementById('sim-exploit-tenant'),
      tabProjAlpha: document.getElementById('tab-proj-alpha'),
      tabProjBeta: document.getElementById('tab-proj-beta'),
      simProjCard: document.getElementById('sim-proj-card'),
      simAppToast: document.getElementById('sim-app-toast'),
      simTaskList: document.getElementById('sim-task-list'),
      btnLoadAllTasks: document.getElementById('btn-load-all-tasks'),
      btnCreateTask: document.getElementById('btn-create-task'),
      btnTogglePresets: document.getElementById('btn-toggle-presets'),
      presetsArrow: document.getElementById('presets-arrow'),
      presetsContainer: document.getElementById('presets-container'),

      // Request Dispatcher Card elements
      currentTestTitle: document.getElementById('current-test-title'),
      dispatcherPreview: document.getElementById('dispatcher-preview'),
      btnSendRequest: document.getElementById('btn-send-request'),
      dispatcherStatusIndicator: document.getElementById('dispatcher-status-indicator'),

      // Sequence elements
      seqSvg: document.getElementById('seq-svg'),
      seqDetailCard: document.getElementById('seq-detail-panel'),
      btnPrevStep: document.getElementById('btn-step-prev'),
      btnNextStep: document.getElementById('btn-step-next'),
      btnPlayStep: document.getElementById('btn-step-play'),
      btnResetStep: document.getElementById('btn-step-reset'),
      stepBadge: document.getElementById('seq-step-badge'),

      // Bottom Tabs
      tabBtns: document.querySelectorAll('.tab-nav-btn'),
      tabPanels: document.querySelectorAll('.tab-content-panel'),
      dbViewContainer: document.getElementById('db-view-container'),
      rbacMatrixContainer: document.getElementById('rbac-matrix-table'),
      btnResetMatrix: document.getElementById('btn-reset-matrix')
    };

    if (this.dom.btnRunAll) {
      this.dom.btnRunAll.onclick = () => this.runAllTests();
    }

    if (this.dom.btnResetRuns) {
      this.dom.btnResetRuns.onclick = () => this.resetDemoData();
    }

    if (this.dom.btnResetDemo) {
      this.dom.btnResetDemo.onclick = () => this.resetDemoData();
    }

    if (this.dom.btnSimResetState) {
      this.dom.btnSimResetState.onclick = () => this.resetDemoData();
    }

    if (this.dom.btnSendRequest) {
      this.dom.btnSendRequest.onclick = () => this.sendCurrentRequest();
    }
  }

  initSimulator() {
    if (this.dom.simUserSelect) {
      this.dom.simUserSelect.value = this.simActiveUser;
      this.dom.simUserSelect.onchange = (e) => {
        this.simActiveUser = e.target.value;
        this.editingTaskId = null;
        this.simLoadedState = {}; // Reset state so nothing is pre-loaded for the new account
        if (this.dom.simAppToast) {
          const uName = this.simActiveUser ? (USERS[this.simActiveUser] ? USERS[this.simActiveUser].n : this.simActiveUser) : 'Khách (Anonymous)';
          this.dom.simAppToast.className = 'sim-app-toast wait';
          this.dom.simAppToast.innerHTML = `<span>👤 Đã chuyển sang tài khoản <b>${uName}</b>. Dữ liệu chưa tải. Vui lòng bấm nút <b>[Đọc]</b> để gọi API từ server.</span>`;
        }
        this.renderSimulator();
      };
    }

    if (this.dom.tabProjAlpha) {
      this.dom.tabProjAlpha.onclick = () => {
        this.simActiveProj = 'alpha';
        this.editingTaskId = null;
        this.dom.tabProjAlpha.classList.add('active');
        if (this.dom.tabProjBeta) this.dom.tabProjBeta.classList.remove('active');
        this.renderSimulator();
      };
    }

    if (this.dom.tabProjBeta) {
      this.dom.tabProjBeta.onclick = () => {
        this.simActiveProj = 'beta';
        this.editingTaskId = null;
        this.dom.tabProjBeta.classList.add('active');
        if (this.dom.tabProjAlpha) this.dom.tabProjAlpha.classList.remove('active');
        this.renderSimulator();
      };
    }

    if (this.dom.btnLoadAllTasks) {
      this.dom.btnLoadAllTasks.onclick = () => {
        this.executeSimAction({
          as: this.simActiveUser,
          op: 'read',
          id: this.simActiveProj,
          method: 'GET',
          path: `/projects/${this.simActiveProj}/tasks`,
          desc: `Đọc toàn bộ danh sách task của project ${this.simActiveProj.toUpperCase()}`
        });
      };
    }

    if (this.dom.btnTogglePresets) {
      this.dom.btnTogglePresets.onclick = () => {
        if (!this.dom.presetsContainer) return;
        const isHidden = this.dom.presetsContainer.style.display === 'none';
        this.dom.presetsContainer.style.display = isHidden ? 'block' : 'none';
        if (this.dom.presetsArrow) {
          this.dom.presetsArrow.textContent = isHidden ? '▲' : '▼';
        }
      };
    }

    if (this.dom.btnCreateTask) {
      this.dom.btnCreateTask.onclick = () => {
        const state = this.getSimState(this.simActiveUser, this.simActiveProj);
        if (!state.projectLoaded) {
          alert(`Vui lòng bấm đọc thông tin dự án ${this.simActiveProj.toUpperCase()} trước khi tạo task mới.`);
          return;
        }
        const title = prompt('Nhập tiêu đề Task mới:');
        if (!title) return;
        const newId = (this.simActiveProj === 'alpha' ? 'A' : 'B') + (Date.now() % 1000);
        this.executeSimAction({
          as: this.simActiveUser,
          op: 'edit',
          id: this.simActiveProj,
          method: 'POST',
          path: `/projects/${this.simActiveProj}/tasks`,
          body: { id: newId, title, assignee: this.simActiveUser, status: 'Open' },
          desc: `Tạo task mới ${newId}: "${title}" trong project ${this.simActiveProj}`
        });
      };
    }

    this.renderSimulator();
  }

  renderSimulator() {
    const userKey = this.simActiveUser;
    const user = userKey ? USERS[userKey] : null;
    const projKey = this.simActiveProj;
    const proj = this.liveDB.projects[projKey];
    const state = this.getSimState(userKey, projKey);

    // Sync tab labels and status
    if (this.dom.tabProjAlpha) {
      const exists = Boolean(this.liveDB.projects.alpha);
      this.dom.tabProjAlpha.textContent = exists ? (this.liveDB.projects.alpha.n ? `📁 ${this.liveDB.projects.alpha.n}` : '📁 Project Alpha') : '📁 Alpha (Đã xóa)';
      this.dom.tabProjAlpha.style.opacity = exists ? '1' : '0.5';
    }
    if (this.dom.tabProjBeta) {
      const exists = Boolean(this.liveDB.projects.beta);
      this.dom.tabProjBeta.textContent = exists ? (this.liveDB.projects.beta.n ? `📁 ${this.liveDB.projects.beta.n}` : '📁 Project Beta') : '📁 Beta (Đã xóa)';
      this.dom.tabProjBeta.style.opacity = exists ? '1' : '0.5';
    }

    // 1. Identity Meta
    if (this.dom.simIdentityMeta) {
      if (!user) {
        this.dom.simIdentityMeta.innerHTML = `
          <div style="color: #ef9a9a; font-size: 0.74rem;">⚠️ <b>Chưa đăng nhập (Anonymous):</b> Mọi request sẽ không gửi Bearer token và bị chặn 401 nếu API yêu cầu xác thực.</div>
        `;
      } else {
        this.dom.simIdentityMeta.innerHTML = `
          <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 3px;">
            <span class="pill ${user.admin ? 'ok' : 'b'}">Tenant: ${user.tenant}</span>
            <span class="pill b">User: @${user.id} (${user.n})</span>
            ${user.admin ? '<span class="pill g">👑 Admin: true</span>' : ''}
          </div>
          <div style="font-size: 0.72rem; color: var(--text-dim);">
            🔑 Danh tính Client: <code>Bearer token [sub: ${user.id}]</code> | Dự án đang xem: <b>${proj ? proj.n : projKey}</b>
          </div>
        `;
      }
    }

    // 2. Project Card: Deleted, Unloaded, Error, or Loaded with members
    if (this.dom.simProjCard) {
      if (!proj) {
        this.dom.simProjCard.innerHTML = `
          <div class="sim-error-card" style="margin-top: 5px;">
            <div style="font-weight: 700; color: #ef5350; font-size: 0.85rem; display: flex; align-items: center; gap: 5px;">
              <span>🗑️</span>
              <span>Dự án ${projKey.toUpperCase()} đã bị xóa khỏi Database</span>
            </div>
            <div style="font-size: 0.73rem; color: var(--text-dim); line-height: 1.4; margin-top: 4px;">
              Dữ liệu của dự án và các task liên quan đã bị xóa. Bạn có thể bấm nút <b>🔄 Reset dữ liệu demo</b> ở góc trên bên phải để khôi phục lại dữ liệu ban đầu.
            </div>
          </div>
        `;
        if (this.dom.simTaskList) {
          this.dom.simTaskList.innerHTML = `<div class="muted small" style="padding: 10px; text-align: center;">Không có task nào (Dự án đã bị xóa).</div>`;
        }
        return;
      }

      const projHeaderHtml = `
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px;">
          <div>
            <div style="font-weight: 700; font-size: 0.95rem; color: var(--text-bright);">${proj.n}</div>
            <div style="font-size: 0.72rem; color: var(--text-dim);">Tenant: <code>${proj.tenant}</code> | ID: <code>${proj.id}</code></div>
          </div>
          <span class="pill ${projKey === 'alpha' ? 'ok' : 'b'}">${projKey.toUpperCase()}</span>
        </div>
      `;

      if (!state.projectLoaded && !state.projectError) {
        // UNLOADED STATE
        this.dom.simProjCard.innerHTML = `
          ${projHeaderHtml}
          <div class="sim-unloaded-card">
            <div class="sim-unloaded-title">
              <span>🔒 Dữ liệu dự án & thành viên chưa được tải</span>
            </div>
            <div style="font-size: 0.73rem; color: var(--mf); line-height: 1.4;">
              Client chưa tải thông tin từ server. Bấm nút bên dưới để gửi request <code>GET /projects/${proj.id}</code> kiểm tra quyền truy cập.
            </div>
            <button class="sim-action-btn pri" id="btn-sim-load-proj" style="width: 100%; justify-content: center; padding: 6px 10px; font-weight: 700;">
              👁️ Gọi đọc thông tin Project & Thành viên
            </button>
          </div>
        `;

        const btnLoadProj = document.getElementById('btn-sim-load-proj');
        if (btnLoadProj) {
          btnLoadProj.onclick = () => {
            this.executeSimAction({
              as: userKey,
              op: 'read',
              id: proj.id,
              method: 'GET',
              path: `/projects/${proj.id}`,
              desc: `Đọc thông tin dự án ${proj.n} và danh sách thành viên`
            });
          };
        }
      } else if (state.projectError) {
        // ERROR STATE (e.g. 403 Forbidden)
        this.dom.simProjCard.innerHTML = `
          ${projHeaderHtml}
          <div class="sim-error-card">
            <div style="font-weight: 700; color: #ef5350; font-size: 0.8rem; display: flex; align-items: center; gap: 5px;">
              <span>⛔</span>
              <span>${state.projectError}</span>
            </div>
            <div style="font-size: 0.73rem; color: var(--text-dim); line-height: 1.4;">
              Tài khoản <code>@${userKey || 'Anonymous'}</code> không có quyền truy cập vào <b>${proj.n}</b>. Dữ liệu thành viên và các chức năng quản trị bị từ chối.
            </div>
            <button class="sim-action-btn" id="btn-sim-load-proj" style="width: 100%; justify-content: center; margin-top: 4px;">
              🔄 Thử gọi lại (GET /projects/${proj.id})
            </button>
          </div>
        `;

        const btnLoadProj = document.getElementById('btn-sim-load-proj');
        if (btnLoadProj) {
          btnLoadProj.onclick = () => {
            this.executeSimAction({
              as: userKey,
              op: 'read',
              id: proj.id,
              method: 'GET',
              path: `/projects/${proj.id}`,
              desc: `Đọc thông tin dự án ${proj.n} và danh sách thành viên`
            });
          };
        }
      } else {
        // LOADED STATE
        const memberRows = Object.entries(proj.members).map(([uKey, r]) => {
          const uInfo = USERS[uKey] || { n: uKey, tenant: proj.tenant };
          const uAcl = (proj.acl && proj.acl[uKey]) ? proj.acl[uKey].join(', ') : 'read';
          const roleBadgeClass = r === 'Owner' ? 'ok' : r === 'Member' ? 'b' : 'wait';
          const isCurrentUser = uKey === userKey;
          return `
            <div class="sim-member-row ${isCurrentUser ? 'active-user' : ''}">
              <div class="sim-member-user">
                <span class="sim-user-avatar">${isCurrentUser ? '👉' : '👤'}</span>
                <span class="sim-member-name"><b>${uInfo.n}</b> <span class="muted" style="font-size: 0.7rem;">(@${uKey})</span></span>
              </div>
              <div class="sim-member-badges">
                <span class="pill ${roleBadgeClass}">${r}</span>
                <span class="sim-member-acl" title="Quyền trong ACL của project">ACL: <code>[${uAcl}]</code></span>
              </div>
            </div>
          `;
        }).join('');

        this.dom.simProjCard.innerHTML = `
          ${projHeaderHtml}
          <!-- Each member on 1 line -->
          <div class="sim-members-box" style="margin-bottom: 8px;">
            <div style="font-size: 0.7rem; font-weight: 700; color: var(--mf); margin-bottom: 2px;">
              👥 THÀNH VIÊN DỰ ÁN (${Object.keys(proj.members).length})
            </div>
            ${memberRows}
          </div>

          <div style="display: flex; gap: 5px; flex-wrap: wrap;">
            <button class="sim-action-btn dang" id="btn-sim-del-proj" title="Gửi DELETE /projects/${proj.id}">🗑️ Xóa Dự Án</button>
            <button class="sim-action-btn" id="btn-sim-reload-proj" title="Tải lại dữ liệu dự án">🔄 Làm Mới</button>
          </div>
        `;

        const btnDelProj = document.getElementById('btn-sim-del-proj');
        if (btnDelProj) {
          btnDelProj.onclick = () => {
            this.executeSimAction({
              as: userKey,
              op: 'delete',
              id: proj.id,
              method: 'DELETE',
              path: `/projects/${proj.id}`,
              desc: `Xóa vĩnh viễn dự án ${proj.n} (${proj.id})`
            });
          };
        }

        const btnReloadProj = document.getElementById('btn-sim-reload-proj');
        if (btnReloadProj) {
          btnReloadProj.onclick = () => {
            this.executeSimAction({
              as: userKey,
              op: 'read',
              id: proj.id,
              method: 'GET',
              path: `/projects/${proj.id}`,
              desc: `Làm mới thông tin dự án ${proj.n}`
            });
          };
        }
      }
    }

    // 3. Task List: Unloaded, Error, or Loaded with action buttons aligned to the right!
    if (this.dom.simTaskList) {
      const tasksInProj = Object.values(this.liveDB.tasks).filter(t => t.p === projKey);
      if (tasksInProj.length === 0) {
        this.dom.simTaskList.innerHTML = `<div class="muted small" style="padding: 10px; text-align: center;">Chưa có task nào trong dự án này.</div>`;
      } else {
        this.dom.simTaskList.innerHTML = tasksInProj.map(t => {
          const tState = state.tasksLoaded[t.id] || { loaded: false, error: null };
          const isEditing = this.editingTaskId === t.id;
          const isMyTask = userKey && t.assignee === userKey;

          if (isEditing) {
            return `
              <div class="sim-task-card" style="border-color: var(--pc); flex-direction: column; align-items: stretch;">
                <div style="font-size: 0.76rem; font-weight: 700; color: var(--pc); margin-bottom: 4px;">✏️ Chỉnh sửa Task ${t.id}</div>
                <div class="sim-inline-edit">
                  <input type="text" id="inline-task-title-${t.id}" value="${t.title}" placeholder="Tiêu đề task" style="padding: 4px 8px; font-size: 0.8rem; border-radius: 4px; border: 1px solid var(--border);">
                  <div style="display: flex; gap: 6px; align-items: center;">
                    <span style="font-size: 0.72rem;">Trạng thái:</span>
                    <select id="inline-task-status-${t.id}" style="padding: 3px 6px; border-radius: 4px; background: #fff; color: var(--fg); border: 1px solid var(--border);">
                      <option value="Open" ${t.status === 'Open' ? 'selected' : ''}>Open</option>
                      <option value="Closed" ${t.status === 'Closed' ? 'selected' : ''}>Closed</option>
                    </select>
                  </div>
                  <div style="display: flex; gap: 6px; margin-top: 4px;">
                    <button class="sim-action-btn pri" id="btn-save-inline-${t.id}">Lưu & Gửi PATCH</button>
                    <button class="sim-action-btn" id="btn-cancel-inline-${t.id}">Hủy</button>
                  </div>
                </div>
              </div>
            `;
          }

          if (!tState.loaded && !tState.error) {
            // UNLOADED TASK: only show [Đọc Task] button! No edit/delete buttons!
            return `
              <div class="sim-task-card unloaded" data-task-id="${t.id}">
                <div class="sim-task-info">
                  <div class="sim-task-top">
                    <span class="sim-task-id">${t.id}</span>
                    <span class="sim-task-locked-text">🔒 Dữ liệu task bị khóa (Chưa gọi đọc)</span>
                  </div>
                </div>
                <div class="sim-task-btns">
                  <button class="sim-action-btn" data-act="read" data-id="${t.id}" title="Gửi GET /tasks/${t.id} để đọc nội dung">👁️ Đọc Task</button>
                </div>
              </div>
            `;
          }

          if (tState.error) {
            // FORBIDDEN TASK: show error, no edit/delete buttons
            return `
              <div class="sim-task-card forbidden" data-task-id="${t.id}">
                <div class="sim-task-info">
                  <div class="sim-task-top">
                    <span class="sim-task-id">${t.id}</span>
                    <span style="font-size: 0.74rem; font-weight: 700; color: #ef5350;">⛔ ${tState.error}</span>
                  </div>
                  <div class="sim-task-meta" style="color: var(--bad); font-size: 0.7rem;">
                    <span>Tài khoản <code>@${userKey || 'Anonymous'}</code> không có quyền xem task này.</span>
                  </div>
                </div>
                <div class="sim-task-btns">
                  <button class="sim-action-btn" data-act="read" data-id="${t.id}" title="Thử đọc lại GET /tasks/${t.id}">🔄 Thử lại</button>
                </div>
              </div>
            `;
          }

          // LOADED TASK: full info and edit/delete buttons right-aligned!
          const statusBadge = t.status === 'Open' ? '<span class="pill ok">Open</span>' : '<span class="pill no">Closed</span>';
          const assigneeBadge = t.assignee ? `<span class="pill b">${t.assignee}</span>` : '<span class="pill wait">Chưa giao</span>';

          return `
            <div class="sim-task-card ${isMyTask ? 'my-task' : ''}" data-task-id="${t.id}">
              <div class="sim-task-info">
                <div class="sim-task-top">
                  <span class="sim-task-id">${t.id}</span>
                  <span class="sim-task-title" title="${t.title}">${t.title}</span>
                </div>
                <div class="sim-task-meta">
                  <span>Trạng thái: ${statusBadge}</span>
                  <span>Assignee: ${assigneeBadge}</span>
                </div>
              </div>
              <div class="sim-task-btns">
                <button class="sim-action-btn" data-act="read" data-id="${t.id}" title="Đọc lại Task ${t.id}">👁️ Đọc</button>
                <button class="sim-action-btn pri" data-act="edit" data-id="${t.id}" title="Sửa Task ${t.id}">✏️ Sửa</button>
                <button class="sim-action-btn dang" data-act="delete" data-id="${t.id}" title="Xóa Task ${t.id}">🗑️ Xóa</button>
              </div>
            </div>
          `;
        }).join('');

        // Bind buttons
        this.dom.simTaskList.querySelectorAll('.sim-action-btn[data-act]').forEach(btn => {
          btn.onclick = () => {
            const act = btn.getAttribute('data-act');
            const taskId = btn.getAttribute('data-id');
            if (act === 'read') {
              this.executeSimAction({
                as: userKey,
                op: 'read',
                id: taskId,
                method: 'GET',
                path: `/tasks/${taskId}`,
                desc: `Đọc nội dung Task ${taskId}`
              });
            } else if (act === 'edit') {
              this.editingTaskId = taskId;
              this.renderSimulator();
            } else if (act === 'delete') {
              if (!confirm(`Bạn có chắc muốn xóa task ${taskId}?`)) return;
              this.executeSimAction({
                as: userKey,
                op: 'delete',
                id: taskId,
                method: 'DELETE',
                path: `/tasks/${taskId}`,
                desc: `Xóa Task ${taskId}`
              });
            }
          };
        });

        // Bind inline save/cancel
        if (this.editingTaskId) {
          const btnSave = document.getElementById(`btn-save-inline-${this.editingTaskId}`);
          const btnCancel = document.getElementById(`btn-cancel-inline-${this.editingTaskId}`);
          const inputTitle = document.getElementById(`inline-task-title-${this.editingTaskId}`);
          const selectStatus = document.getElementById(`inline-task-status-${this.editingTaskId}`);

          if (btnCancel) {
            btnCancel.onclick = () => {
              this.editingTaskId = null;
              this.renderSimulator();
            };
          }

          if (btnSave && inputTitle && selectStatus) {
            btnSave.onclick = () => {
              const newTitle = inputTitle.value.trim();
              const newStatus = selectStatus.value;
              const curId = this.editingTaskId;
              this.editingTaskId = null;
              this.executeSimAction({
                as: userKey,
                op: 'edit',
                id: curId,
                method: 'PATCH',
                path: `/tasks/${curId}`,
                body: { title: newTitle, status: newStatus },
                desc: `Cập nhật Task ${curId}: "${newTitle}" [${newStatus}]`
              });
            };
          }
        }
      }
    }
  }

  executeSimAction(action) {
    const claimRole = this.dom.simExploitRole && this.dom.simExploitRole.checked ? 'Admin' : undefined;
    const claimTenant = this.dom.simExploitTenant && this.dom.simExploitTenant.checked ? 'beta' : undefined;

    const simReq = {
      as: action.as || null,
      op: action.op,
      id: action.id,
      claimRole,
      claimTenant
    };

    // Calculate expected status based on standard access control rules
    let expectedExp = 'ok';
    if (!action.as) {
      expectedExp = '401';
    } else {
      const u = USERS[action.as];
      const isProj = Boolean(this.liveDB.projects[action.id]) || action.id === 'alpha' || action.id === 'beta';
      const t = isProj ? null : this.liveDB.tasks[action.id];
      const pid = isProj ? action.id : (t && t.p);
      const pr = this.liveDB.projects[pid];
      const isMem = Boolean(pr && pr.members && pr.members[action.as]);
      const isAdm = Boolean(u && u.admin && (u.tenant === 'system' || (pr && u.tenant === pr.tenant)));
      if (!isMem && !isAdm) {
        expectedExp = 'deny';
      } else if (action.op === 'delete' && isProj) {
        const role = pr && pr.members && pr.members[action.as];
        if (role !== 'Owner' && !isAdm) {
          expectedExp = 'deny';
        }
      }
    }

    const simTest = {
      id: `sim-${Date.now() % 10000}`,
      v: 'Sim',
      n: action.desc || `${action.op.toUpperCase()} ${action.id}`,
      desc: action.desc || `Thao tác trực tiếp từ Web App Simulator: User=${action.as || 'Anonymous'} -> ${action.op} ${action.id}`,
      req: simReq,
      http: {
        method: action.method || (action.op === 'read' ? 'GET' : action.op === 'edit' ? 'PATCH' : action.op === 'delete' ? 'DELETE' : 'POST'),
        path: action.path || (action.id.startsWith('alpha') || action.id.startsWith('beta') ? `/projects/${action.id}` : `/tasks/${action.id}`),
        auth: action.as ? (USERS[action.as] ? USERS[action.as].n : action.as) : undefined,
        body: action.body
      },
      exp: expectedExp
    };

    try {
      // Run against current implementation and database
      const { actors, steps, result, pass } = generateSequenceSteps(this.currentVersion, simTest, this.liveDB);

    // Update real-time in-app toast notification
    if (this.dom.simAppToast) {
      if (result.status === 200) {
        if (expectedExp === 'deny') {
          this.dom.simAppToast.className = 'sim-app-toast error';
          this.dom.simAppToast.innerHTML = `
            <span>⚠️ <b>[200 OK - IDOR/BOLA]:</b> Người dùng '${action.as || 'Anonymous'}' không có thẩm quyền trên '${action.id}', nhưng server (${this.currentVersion}) vẫn trả 200 OK do chưa kiểm soát quyền!</span>
          `;
        } else {
          this.dom.simAppToast.className = 'sim-app-toast ok';
          this.dom.simAppToast.innerHTML = `
            <span>✅ <b>[200 OK] Thành công:</b> Đã thực hiện thao tác '${action.op}' trên '${action.id}'.</span>
          `;
        }
        // Apply mutation to liveDB if 200
        if (action.op === 'edit') {
          if (this.liveDB.tasks[action.id] && action.body) {
            if (action.body.title) this.liveDB.tasks[action.id].title = action.body.title;
            if (action.body.status) this.liveDB.tasks[action.id].status = action.body.status;
          } else if (this.liveDB.projects[action.id] && action.body) {
            if (action.body.name) this.liveDB.projects[action.id].n = action.body.name;
          }
        } else if (action.op === 'delete') {
          if (this.liveDB.tasks[action.id]) {
            delete this.liveDB.tasks[action.id];
          } else if (this.liveDB.projects[action.id]) {
            const delProjId = action.id;
            delete this.liveDB.projects[delProjId];
            // Also delete tasks belonging to this project
            Object.keys(this.liveDB.tasks).forEach(tid => {
              if (this.liveDB.tasks[tid].p === delProjId) {
                delete this.liveDB.tasks[tid];
              }
            });
            Object.keys(this.simLoadedState).forEach(k => {
              if (k.endsWith(`_${delProjId}`)) {
                delete this.simLoadedState[k];
              }
            });
            const remaining = Object.keys(this.liveDB.projects)[0] || '';
            if (remaining) {
              this.simActiveProj = remaining;
              if (this.dom.tabProjAlpha) this.dom.tabProjAlpha.classList.toggle('active', remaining === 'alpha');
              if (this.dom.tabProjBeta) this.dom.tabProjBeta.classList.toggle('active', remaining === 'beta');
            }
          }
        }
        this.renderDatabaseViewer();
      } else if (result.status === 403) {
        this.dom.simAppToast.className = 'sim-app-toast error';
        if (claimTenant && this.currentVersion === 'v4bug') {
          this.dom.simAppToast.innerHTML = `
            <span>⛔ <b>[403 Forbidden] Bị chặn bởi lớp RBAC:</b> Server đã bị lừa bởi <code>X-Tenant-Id: ${claimTenant}</code> để qua ranh giới Tenant, nhưng <b>@${action.as}</b> không có tên trong thành viên Project Beta và không có quyền Admin. 👉 Để khai thác lọt <b>200 OK</b>, hãy chọn tài khoản <b>Dana (Tenant Alpha Admin)</b>!</span>
          `;
        } else {
          this.dom.simAppToast.innerHTML = `
            <span>⛔ <b>[403 Forbidden] Bị từ chối:</b> Người dùng '${action.as || 'Anonymous'}' không có quyền '${action.op}' trên tài nguyên '${action.id}'.</span>
          `;
        }
      } else if (result.status === 401) {
        this.dom.simAppToast.className = 'sim-app-toast error';
        this.dom.simAppToast.innerHTML = `
          <span>🔒 <b>[401 Unauthorized] Chưa đăng nhập:</b> Không có Bearer token. Vui lòng chọn tài khoản ở ô trên.</span>
        `;
      } else {
        this.dom.simAppToast.className = 'sim-app-toast error';
        this.dom.simAppToast.innerHTML = `
          <span>⚠️ <b>[${result.status}]</b> ${JSON.stringify(result.body)}</span>
        `;
      }
    }

    // Update client loaded state
    const userKey = this.simActiveUser;
    const projKey = this.simActiveProj;
    const state = this.getSimState(userKey, projKey);

    if (result.status === 200) {
      if (action.id === 'alpha' || action.id === 'beta') {
        if (action.op === 'delete') {
          delete this.simLoadedState[`${userKey}_${action.id}`];
        } else if (action.path && action.path.endsWith('/tasks')) {
          Object.values(this.liveDB.tasks).filter(t => t.p === action.id).forEach(t => {
            state.tasksLoaded[t.id] = { loaded: true, error: null };
          });
        } else {
          state.projectLoaded = true;
          state.projectError = null;
        }
      } else if (this.liveDB.tasks[action.id] || action.id.startsWith('A') || action.id.startsWith('B')) {
        state.tasksLoaded[action.id] = { loaded: true, error: null };
      }
    } else if (result.status === 403 || result.status === 401 || result.status === 404) {
      const errText = result.status === 401 ? '401 Unauthorized' : result.status === 403 ? '403 Forbidden' : '404 Not Found';
      if (action.id === 'alpha' || action.id === 'beta') {
        if (action.path && action.path.endsWith('/tasks')) {
          Object.values(this.liveDB.tasks).filter(t => t.p === action.id).forEach(t => {
            state.tasksLoaded[t.id] = { loaded: false, error: errText };
          });
        } else {
          state.projectLoaded = false;
          state.projectError = errText;
        }
      } else if (this.liveDB.tasks[action.id] || action.id.startsWith('A') || action.id.startsWith('B')) {
        state.tasksLoaded[action.id] = { loaded: false, error: errText };
      }
    }

    // Update Request Dispatcher preview card
    if (this.dom.currentTestTitle) {
      this.dom.currentTestTitle.textContent = `[Simulator] ${simTest.n}`;
    }
    const tokenStr = simReq.as ? `Bearer eyJhbGciOi... [sub: ${simReq.as}]` : 'Không có header Authorization (Anonymous)';
    const extraHdr = simReq.claimTenant ? `\nX-Tenant-Id: ${simReq.claimTenant}` : '';
    const bodyStr = simReq.claimRole
      ? `\n\n{\n  "role": "${simReq.claimRole}"\n}`
      : simTest.http && simTest.http.body
        ? `\n\n${JSON.stringify(simTest.http.body, null, 2)}`
        : '';

    if (this.dom.dispatcherPreview) {
      this.dom.dispatcherPreview.innerHTML = `
        <div class="req-line"><span style="color: #64b5f6;">${simTest.http.method}</span> ${simTest.http.path} HTTP/1.1</div>
        <div class="hdr-line">Host: api.taskmanagement.local</div>
        <div class="hdr-line">Authorization: ${tokenStr}${extraHdr ? '<br>' + extraHdr : ''}</div>
        ${bodyStr ? `<div style="color: #a5d6a7; font-size: 0.74rem;">${bodyStr}</div>` : ''}
      `;
    }

    if (this.dom.dispatcherStatusIndicator) {
      this.dom.dispatcherStatusIndicator.innerHTML = `
        <span class="stamp ${result.status === 200 ? 'ok' : 'no'}">Đã nhận HTTP ${result.status}</span>
        <span class="small muted">Sơ đồ Sequence bên dưới đã được vẽ theo luồng thực tế của thao tác này.</span>
      `;
    }

      this.currentActiveTest = simTest;
      this.activeCustomTest = simTest;

      // Render sequence diagram immediately
      this.seqRenderer.dispatchRequest(steps, actors);

      // Re-render simulator task cards if data changed
      this.renderSimulator();
    } catch (err) {
      console.error('[Simulator Error]', err);
      if (this.dom.simAppToast) {
        this.dom.simAppToast.className = 'sim-app-toast error';
        this.dom.simAppToast.innerHTML = `<span>⚠️ <b>Lỗi thực thi:</b> ${err.message}</span>`;
      }
    }
  }

  initSequenceRenderer() {
    this.seqRenderer = new SequenceRenderer(
      this.dom.seqSvg,
      this.dom.seqDetailCard,
      {
        btnPrev: this.dom.btnPrevStep,
        btnNext: this.dom.btnNextStep,
        btnPlay: this.dom.btnPlayStep,
        btnReset: this.dom.btnResetStep,
        stepBadge: this.dom.stepBadge
      }
    );

    // When sequence reaches the end, record result
    this.seqRenderer.onStepChangeCallback = (cur, total) => {
      if (cur >= total && this.currentActiveTest) {
        this.recordTestResult(this.currentActiveTest);
      }
    };
  }

  initVersionBar() {
    if (!this.dom.versionButtons) return;

    this.dom.versionButtons.innerHTML = IMPL_ORDER.map(verId => {
      const info = IMPLS[verId];
      return `
        <button class="ver-btn ${verId === this.currentVersion ? 'active' : ''}" data-ver="${verId}" title="${info.n}">
          <span>${info.h.replace('<br>', ' ')}</span>
        </button>
      `;
    }).join('');

    this.dom.versionButtons.querySelectorAll('.ver-btn').forEach(btn => {
      btn.onclick = () => {
        const verId = btn.getAttribute('data-ver');
        this.switchVersion(verId);
      };
    });
  }

  initTestFilters() {
    this.dom.filterButtons.forEach(btn => {
      btn.onclick = () => {
        this.dom.filterButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.testFilter = btn.getAttribute('data-filter');
        this.renderTestList();
      };
    });
  }

  initBottomTabs() {
    this.dom.tabBtns.forEach(btn => {
      btn.onclick = () => {
        const tab = btn.getAttribute('data-tab');
        this.dom.tabBtns.forEach(b => b.classList.toggle('active', b === btn));
        this.dom.tabPanels.forEach(panel => {
          panel.style.display = panel.id === `tab-${tab}` ? 'block' : 'none';
        });
        this.currentTab = tab;
      };
    });
  }

  initRBACMatrix() {
    if (this.dom.btnResetMatrix) {
      this.dom.btnResetMatrix.onclick = () => {
        resetMatrix();
        this.renderRBACMatrix();
        this.renderTestList();
      };
    }
  }

  switchVersion(verId) {
    this.currentVersion = verId;
    const info = IMPLS[verId] || IMPLS.v0;

    // Reset live database and client loaded states when switching versions for completely clean testing
    this.liveDB = cloneDB();
    this.simLoadedState = {};
    this.editingTaskId = null;
    this.editingProjId = null;
    this.testExecutionHistory = {};

    if (this.dom.versionButtons) {
      this.dom.versionButtons.querySelectorAll('.ver-btn').forEach(btn => {
        if (btn.getAttribute('data-ver') === verId) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      });
    }

    if (this.dom.verDesc) {
      this.dom.verDesc.innerHTML = `
        <strong>${info.n}:</strong> <span>${info.d}</span>
      `;
    }

    this.updateScoreBadge();
    this.renderSimulator();
    this.renderTestList();
    this.renderDatabaseViewer();
    this.renderRBACMatrix();
    this.renderOracleFullMatrix();

    const test = this.activeCustomTest || TESTS.find(t => t.id === this.currentTestId) || TESTS[0];
    this.prepareTestInDispatcher(test);
  }

  updateScoreBadge() {
    if (!this.dom.verScore) return;

    const executed = Object.values(this.testExecutionHistory);
    if (executed.length === 0) {
      this.dom.verScore.innerHTML = `
        <span class="stamp wait">0 / ${TESTS.length} test đã chạy</span>
      `;
      return;
    }

    const passed = executed.filter(r => r.pass).length;
    this.dom.verScore.innerHTML = `
      <span class="stamp ${passed === TESTS.length ? 'ok' : 'wait'}">${passed} / ${executed.length} test qua (${TESTS.length - executed.length} chưa chạy)</span>
    `;
  }

  prepareTestInDispatcher(test) {
    this.currentActiveTest = test;

    if (this.dom.currentTestTitle) {
      this.dom.currentTestTitle.textContent = `${test.v !== 'Custom' ? '#' + test.id + '. ' : ''}${test.n}`;
    }

    const method = test.http ? test.http.method : (test.req.op === 'read' ? 'GET' : test.req.op === 'edit' ? 'PATCH' : test.req.op === 'delete' ? 'DELETE' : 'POST');
    const path = test.http ? test.http.path : (test.req.op === 'delete' ? `/projects/${test.req.id}` : `/tasks/${test.req.id}`);
    const tokenStr = test.req.as ? `Bearer eyJhbGciOi... [sub: ${test.req.as}]` : 'Không có header Authorization (Anonymous)';
    const extraHdr = test.req.claimTenant ? `\nX-Tenant-Id: ${test.req.claimTenant}` : '';
    const bodyStr = test.req.claimRole
      ? `\n\n{\n  "role": "${test.req.claimRole}"\n}`
      : test.http && test.http.body
        ? `\n\n${JSON.stringify(test.http.body, null, 2)}`
        : '';

    if (this.dom.dispatcherPreview) {
      this.dom.dispatcherPreview.innerHTML = `
        <div class="req-line"><span style="color: #64b5f6;">${method}</span> ${path} HTTP/1.1</div>
        <div class="hdr-line">Host: api.taskmanagement.local</div>
        <div class="hdr-line">Authorization: ${tokenStr}${extraHdr ? '<br>' + extraHdr : ''}</div>
        ${bodyStr ? `<div style="color: #a5d6a7; font-size: 0.74rem;">${bodyStr}</div>` : ''}
      `;
    }

    // Immediately generate all steps and render entire diagram at once
    const { actors, steps, result, pass } = generateSequenceSteps(this.currentVersion, test);
    this.seqRenderer.prepareRequest(test, { method, path, token: test.req.as }, actors, steps);

    if (this.dom.dispatcherStatusIndicator) {
      this.dom.dispatcherStatusIndicator.innerHTML = `
        <span class="stamp ${pass ? 'ok' : 'no'}">Kết quả HTTP ${result.status}</span>
        <span class="small muted">Toàn bộ ${steps.length} bước đã hiển thị trên sơ đồ. Bấm vào bất kỳ bước nào để xem chi tiết đối chiếu.</span>
      `;
    }
  }

  sendCurrentRequest() {
    if (!this.currentActiveTest) return;

    const test = this.currentActiveTest;
    const { actors, steps, result, pass } = generateSequenceSteps(this.currentVersion, test);

    // Update dispatcher status
    if (this.dom.dispatcherStatusIndicator) {
      this.dom.dispatcherStatusIndicator.innerHTML = `
        <span class="stamp ${pass ? 'ok' : 'no'}">Đã nhận phản hồi HTTP ${result.status}</span>
        <span class="small muted">${pass ? '✓ Kết quả khớp với kỳ vọng kiểm soát quyền.' : '✗ Kết quả vi phạm chính sách an toàn (Test trượt).'} Toàn bộ ${steps.length} bước hiển thị trên sơ đồ.</span>
      `;
    }

    // Update simulator state
    if (test && test.req) {
      const uKey = test.req.as;
      const targetProj = (this.liveDB.tasks[test.req.id] ? this.liveDB.tasks[test.req.id].p : (test.req.id === 'beta' ? 'beta' : 'alpha'));
      const state = this.getSimState(uKey, targetProj);

      if (result.status === 200) {
        if (test.req.id === 'alpha' || test.req.id === 'beta') {
          state.projectLoaded = true;
          state.projectError = null;
        } else if (this.liveDB.tasks[test.req.id] || test.req.id.startsWith('A') || test.req.id.startsWith('B')) {
          state.tasksLoaded[test.req.id] = { loaded: true, error: null };
        }
      } else if (result.status === 403 || result.status === 401) {
        const errText = result.status === 401 ? '401 Unauthorized' : '403 Forbidden';
        if (test.req.id === 'alpha' || test.req.id === 'beta') {
          state.projectLoaded = false;
          state.projectError = errText;
        } else if (this.liveDB.tasks[test.req.id] || test.req.id.startsWith('A') || test.req.id.startsWith('B')) {
          state.tasksLoaded[test.req.id] = { loaded: false, error: errText };
        }
      }
      this.renderSimulator();
    }

    // Dispatch steps through sequence diagram
    this.seqRenderer.dispatchRequest(steps, actors);

    // Record test result immediately
    this.recordTestResult(test);
  }

  recordTestResult(test) {
    if (!test || test.v === 'Custom') return;

    const { status, pass } = runTest(this.currentVersion, test);
    this.testExecutionHistory[test.id] = { status, pass };

    this.renderTestList();
    this.updateScoreBadge();
  }

  selectTest(testId) {
    this.activeCustomTest = null;
    this.currentTestId = testId;
    const test = TESTS.find(t => t.id === testId);
    if (!test) return;

    // Sync simulator account and project tab to match selected test case
    if (test.req && test.req.as !== undefined) {
      this.simActiveUser = test.req.as || '';
      if (this.dom.simUserSelect) {
        this.dom.simUserSelect.value = this.simActiveUser;
      }
    }
    const targetProj = this.liveDB.tasks[test.req.id] ? this.liveDB.tasks[test.req.id].p : (test.req.id === 'beta' ? 'beta' : 'alpha');
    this.simActiveProj = targetProj;
    if (this.dom.tabProjAlpha) this.dom.tabProjAlpha.classList.toggle('active', targetProj === 'alpha');
    if (this.dom.tabProjBeta) this.dom.tabProjBeta.classList.toggle('active', targetProj === 'beta');
    this.renderSimulator();

    if (this.dom.testList) {
      this.dom.testList.querySelectorAll('.test-item-card').forEach(card => {
        const id = parseInt(card.getAttribute('data-id'), 10);
        card.classList.toggle('active', id === testId);
      });
    }

    this.prepareTestInDispatcher(test);
  }

  resetRuns() {
    this.resetDemoData();
  }

  resetDemoData() {
    // 1. Reset Database back to factory defaults
    this.liveDB = cloneDB();

    // 2. Reset RBAC Matrix back to defaults
    resetMatrix();

    // 3. Clear all test runs history
    this.testExecutionHistory = {};

    // 4. Reset Simulator loaded permissions/states
    this.simLoadedState = {};
    this.editingTaskId = null;
    this.editingProjId = null;
    this.simActiveUser = 'bob';
    this.simActiveProj = 'alpha';

    if (this.dom.simUserSelect) {
      this.dom.simUserSelect.value = 'bob';
    }
    if (this.dom.simExploitRole) {
      this.dom.simExploitRole.checked = false;
    }
    if (this.dom.simExploitTenant) {
      this.dom.simExploitTenant.checked = false;
    }
    if (this.dom.tabProjAlpha) this.dom.tabProjAlpha.classList.add('active');
    if (this.dom.tabProjBeta) this.dom.tabProjBeta.classList.remove('active');

    if (this.dom.simAppToast) {
      this.dom.simAppToast.className = 'sim-app-toast';
      this.dom.simAppToast.innerHTML = `<span>🔄 <b>Đã reset dữ liệu:</b> Toàn bộ Database, ma trận quyền và trạng thái client mô phỏng đã được khôi phục về ban đầu.</span>`;
    }

    // 5. Re-render all views
    this.renderSimulator();
    this.renderTestList();
    this.renderDatabaseViewer();
    this.renderRBACMatrix();
    this.renderOracleFullMatrix();
    this.updateScoreBadge();

    // 6. Refresh current test dispatcher & sequence
    const test = TESTS.find(t => t.id === this.currentTestId) || TESTS[0];
    this.prepareTestInDispatcher(test);
  }

  runAllTests() {
    TESTS.forEach(t => {
      const { status, pass } = runTest(this.currentVersion, t);
      this.testExecutionHistory[t.id] = { status, pass };
    });

    const passed = Object.values(this.testExecutionHistory).filter(r => r.pass).length;
    const total = TESTS.length;
    const ver = IMPLS[this.currentVersion].n;

    if (this.dom.simAppToast) {
      this.dom.simAppToast.className = 'sim-app-toast ' + (passed === total ? 'ok' : 'wait');
      this.dom.simAppToast.innerHTML = `<span>🧪 <b>Kiểm thử [${ver}]:</b> Đạt ${passed}/${total} test (${Math.round(passed / total * 100)}%) — ${total - passed} test trượt theo chuẩn Oracle Slide 25/28.</span>`;
    }

    this.renderTestList();
    this.updateScoreBadge();
    this.renderOracleFullMatrix();
  }

  renderTestList() {
    if (!this.dom.testList) return;

    let filteredTests = TESTS;
    if (this.testFilter !== 'all') {
      const targetV = parseInt(this.testFilter.replace('v', ''), 10);
      filteredTests = TESTS.filter(t => t.v === targetV);
    }

    if (this.dom.testCountBadge) {
      this.dom.testCountBadge.textContent = `${filteredTests.length} test`;
    }

    this.dom.testList.innerHTML = filteredTests.map(test => {
      const isSelected = !this.activeCustomTest && test.id === this.currentTestId;
      const httpMethod = test.http ? test.http.method : (test.req.op === 'read' ? 'GET' : 'PATCH');
      const httpPath = test.http ? test.http.path : `/tasks/${test.req.id}`;

      // BỎ KẾT QUẢ CÓ SẴN: chỉ hiện trạng thái nếu người dùng ĐÃ GỬI request kiểm tra!
      const exec = this.testExecutionHistory[test.id];

      let statusBadgeHtml = `<span class="test-status-chip untracked">Chưa chạy</span>`;
      if (exec) {
        statusBadgeHtml = `
          <span class="test-status-chip ${exec.pass ? 'pass' : 'fail'}">
            <span>${exec.pass ? '✓ ĐẠT' : '✗ TRƯỢT'}</span>
            <span>(${exec.status})</span>
          </span>
        `;
      }

      return `
        <div class="test-item-card ${isSelected ? 'active' : ''}" data-id="${test.id}">
          <div class="test-card-top">
            <span class="test-num-badge">V${test.v} #${test.id}</span>
            <span class="http-badge">${httpMethod} ${httpPath}</span>
            ${statusBadgeHtml}
          </div>

          <div class="test-title-text">${test.n}</div>

          <div class="test-meta-row">
            <span>Kỳ vọng: <b>${EXP_VI[test.exp]}</b></span>
            <span>Caller: <b>${test.req.as || 'Anonymous'}</b></span>
          </div>
        </div>
      `;
    }).join('');

    this.dom.testList.querySelectorAll('.test-item-card').forEach(card => {
      card.onclick = () => {
        const id = parseInt(card.getAttribute('data-id'), 10);
        this.selectTest(id);
      };
    });
  }

  renderDatabaseViewer() {
    if (!this.dom.dbViewContainer) return;

    this.dom.dbViewContainer.innerHTML = `
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px;">
        <div class="card" style="border-color: var(--pc);">
          <h4 style="color: var(--pc); margin-bottom: 8px;">Project Alpha (tenant: alpha)</h4>
          <div class="muted small" style="margin-bottom: 8px;">Thành viên:</div>
          <div style="display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap;">
            <span class="pill ok">Alice: Owner</span>
            <span class="pill b">Bob: Member</span>
            <span class="pill b">Carol: Member</span>
            <span class="pill wait">David: Viewer</span>
          </div>
          <div class="muted small" style="margin-bottom: 8px;">Các Task thuộc Alpha:</div>
          <ul style="font-size: 0.82rem; list-style: none; display: flex; flex-direction: column; gap: 6px;">
            <li style="padding: 6px; background: var(--muted); border-radius: 6px;">
              <b>A1:</b> Thiết kế màn hình đăng nhập <br>
              <small class="muted">Assignee: bob | Status: Open | ACL: [alice, bob]</small>
            </li>
            <li style="padding: 6px; background: var(--muted); border-radius: 6px;">
              <b>A2:</b> Viết tài liệu API <br>
              <small class="muted">Assignee: null (chưa giao) | Status: Open | ACL: [alice]</small>
            </li>
          </ul>
        </div>

        <div class="card" style="border-color: var(--blue);">
          <h4 style="color: var(--blue); margin-bottom: 8px;">Project Beta (tenant: beta)</h4>
          <div class="muted small" style="margin-bottom: 8px;">Thành viên:</div>
          <div style="display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap;">
            <span class="pill ok">Charlie: Owner</span>
            <span class="pill b">Eve: Member</span>
          </div>
          <div class="muted small" style="margin-bottom: 8px;">Các Task thuộc Beta:</div>
          <ul style="font-size: 0.82rem; list-style: none; display: flex; flex-direction: column; gap: 6px;">
            <li style="padding: 6px; background: var(--muted); border-radius: 6px;">
              <b>B1:</b> Ngân sách dự án Beta <br>
              <small class="muted">Assignee: charlie | Status: Open | ACL: [charlie]</small>
            </li>
            <li style="padding: 6px; background: var(--muted); border-radius: 6px;">
              <b>B2:</b> Kế hoạch phát hành Beta <br>
              <small class="muted">Assignee: null (chưa giao) | Status: Open | ACL: [charlie]</small>
            </li>
          </ul>
        </div>

        <div class="card" style="border-color: var(--gold);">
          <h4 style="color: var(--gold); margin-bottom: 8px;">Danh sách tài khoản hệ thống</h4>
          <ul style="font-size: 0.82rem; list-style: none; display: flex; flex-direction: column; gap: 6px;">
            <li><b>Alice:</b> tenant alpha (Owner)</li>
            <li><b>Bob:</b> tenant alpha (Member)</li>
            <li><b>Carol:</b> tenant alpha (Member)</li>
            <li><b>David:</b> tenant alpha (Viewer)</li>
            <li><b>Charlie:</b> tenant beta (Owner)</li>
            <li><b>Eve:</b> tenant beta (Member / Hacker)</li>
            <li><b>Dana:</b> tenant alpha <span class="pill g">admin: true</span></li>
            <li><b>Root:</b> tenant system <span class="pill g">admin: true</span></li>
          </ul>
        </div>
      </div>
    `;
  }

  renderRBACMatrix() {
    if (!this.dom.rbacMatrixContainer) return;

    const roles = ['Viewer', 'Member', 'Owner'];
    let html = `
      <thead>
        <tr>
          <th>Role</th>
          ${ACT.map(a => `<th style="text-align: center;">${ACT_VI[a]}</th>`).join('')}
        </tr>
      </thead>
      <tbody>
        ${roles.map(r => `
          <tr>
            <td><strong>${r}</strong></td>
            ${ACT.map(a => `
              <td style="text-align: center;">
                <input type="checkbox" data-role="${r}" data-act="${a}" ${MATRIX[r][a] ? 'checked' : ''} style="cursor: pointer; width: 18px; height: 18px;">
              </td>
            `).join('')}
          </tr>
        `).join('')}
      </tbody>
    `;

    this.dom.rbacMatrixContainer.innerHTML = html;

    this.dom.rbacMatrixContainer.querySelectorAll('input[type="checkbox"]').forEach(box => {
      box.onchange = () => {
        const r = box.getAttribute('data-role');
        const a = box.getAttribute('data-act');
        MATRIX[r][a] = box.checked ? 1 : 0;
        this.renderTestList();
      };
    });
  }

  renderOracleFullMatrix() {
    const table = document.getElementById('oracle-full-matrix-table');
    const pillsContainer = document.getElementById('oracle-summary-pills');
    if (!table) return;

    // Run each of the 17 tests against each of the 8 implementations
    const implScores = {};
    IMPL_ORDER.forEach(k => {
      implScores[k] = 0;
    });

    const matrixResults = TESTS.map(test => {
      const row = { test, results: {} };
      IMPL_ORDER.forEach(k => {
        const res = runTest(k, test);
        row.results[k] = res;
        if (res.pass) {
          implScores[k]++;
        }
      });
      return row;
    });

    // Render summary pills if container exists
    if (pillsContainer) {
      pillsContainer.innerHTML = IMPL_ORDER.map(k => {
        const info = IMPLS[k];
        const score = implScores[k];
        const isCurrent = k === this.currentVersion;
        return `
          <button class="pill ${score === TESTS.length ? 'ok' : isCurrent ? 'b' : 'muted'}" 
                  style="cursor: pointer; border: ${isCurrent ? '2px solid var(--pc)' : '1px solid var(--border)'}; font-weight: ${isCurrent ? '800' : '600'}; padding: 4px 10px;"
                  onclick="window.__appInstance.switchVersion('${k}')"
                  title="Chuyển sang xem phiên bản ${info.n}">
            ${info.h.replace('<br>', ' ')}: <b>${score}/${TESTS.length}</b>
          </button>
        `;
      }).join('');
    }

    // Build the table HTML
    let html = `
      <thead>
        <tr>
          <th style="width: 36px;">#</th>
          <th style="text-align: left; min-width: 220px;">Test Case (Slide 25/28)</th>
          <th style="width: 80px; text-align: center;">Kỳ vọng</th>
          ${IMPL_ORDER.map(k => {
            const info = IMPLS[k];
            const isCurrent = k === this.currentVersion;
            return `
              <th style="text-align: center; cursor: pointer; min-width: 75px; ${isCurrent ? 'background: rgba(56,98,131,0.18); border-top: 3px solid var(--pc);' : ''}" 
                  onclick="window.__appInstance.switchVersion('${k}')" 
                  title="Bấm để chuyển sang ${info.n}">
                <div><b>${info.h}</b></div>
                <div style="font-size: 0.72rem; font-weight: normal; color: var(--muted-fg);">${implScores[k]}/${TESTS.length}</div>
              </th>
            `;
          }).join('')}
        </tr>
      </thead>
      <tbody>
        ${matrixResults.map(({ test, results }) => {
          const isSelected = test.id === this.currentTestId;
          const method = test.http ? test.http.method : (test.req.op === 'read' ? 'GET' : 'PATCH');
          const path = test.http ? test.http.path : `/tasks/${test.req.id}`;
          return `
            <tr style="${isSelected ? 'background: rgba(224, 148, 38, 0.12);' : ''}; cursor: pointer;" onclick="window.__appInstance.selectTest(${test.id})">
              <td style="text-align: center; font-weight: 700;">${test.id}</td>
              <td>
                <div style="font-weight: 600;">${test.n}</div>
                <div style="font-size: 0.7rem; color: var(--muted-fg); font-family: monospace;">${method} ${path} (${test.req.as || 'anon'})</div>
              </td>
              <td style="text-align: center; font-size: 0.72rem;">
                <span class="pill ${test.exp === 'ok' ? 'ok' : test.exp === '401' ? 'wait' : 'g'}">${test.exp === 'ok' ? '200' : test.exp === '401' ? '401' : '403'}</span>
              </td>
              ${IMPL_ORDER.map(k => {
                const res = results[k];
                const isCurrent = k === this.currentVersion;
                return `
                  <td style="text-align: center; ${isCurrent ? 'background: rgba(56,98,131,0.08);' : ''}">
                    <span class="${res.pass ? 'oracle-cell-pass' : 'oracle-cell-fail'}" title="${res.pass ? 'Đạt' : 'Trượt'} (Mã trả về: ${res.status})">
                      ${res.pass ? '✓' : '✗'} <span style="font-size: 0.7rem; font-weight: normal;">${res.status}</span>
                    </span>
                  </td>
                `;
              }).join('')}
            </tr>
          `;
        }).join('')}
      </tbody>
      <tfoot>
        <tr style="background: var(--muted); font-weight: 800;">
          <td colspan="3" style="text-align: right; padding: 8px;">Số test ĐẠT (Slide 25/28):</td>
          ${IMPL_ORDER.map(k => {
            const score = implScores[k];
            const isCurrent = k === this.currentVersion;
            return `
              <td style="text-align: center; padding: 8px; ${isCurrent ? 'background: rgba(56,98,131,0.2);' : ''}">
                <div style="font-size: 0.86rem; color: ${score === TESTS.length ? 'var(--good)' : 'inherit'};">
                  ${score} / ${TESTS.length}
                </div>
                <div style="font-size: 0.68rem; font-weight: normal; color: var(--muted-fg);">
                  ${Math.round(score / TESTS.length * 100)}%
                </div>
              </td>
            `;
          }).join('')}
        </tr>
      </tfoot>
    `;

    table.innerHTML = html;
  }
}

function initApp() {
  new App();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
