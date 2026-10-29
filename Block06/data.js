/**
 * Data Model & Access Control Engine for Block 06 - Part D
 * Based on HCMUS Advanced Web Development - Block 06: Authorization & Access Control
 */

export const USERS = {
  alice: { id: 'alice', n: 'Alice', tenant: 'alpha', roleInAlpha: 'Owner', note: 'Owner của project Alpha' },
  bob: { id: 'bob', n: 'Bob', tenant: 'alpha', roleInAlpha: 'Member', note: 'Member của project Alpha' },
  carol: { id: 'carol', n: 'Carol', tenant: 'alpha', roleInAlpha: 'Member', note: 'Member của project Alpha' },
  david: { id: 'david', n: 'David', tenant: 'alpha', roleInAlpha: 'Viewer', note: 'Viewer của project Alpha' },
  charlie: { id: 'charlie', n: 'Charlie', tenant: 'beta', roleInBeta: 'Owner', note: 'Owner của project Beta' },
  eve: { id: 'eve', n: 'Eve', tenant: 'beta', roleInBeta: 'Member', note: 'Member của project Beta / Hacker' },
  dana: { id: 'dana', n: 'Dana', tenant: 'alpha', admin: true, note: 'Admin thuộc tenant Alpha' },
  root: { id: 'root', n: 'Root', tenant: 'system', admin: true, note: 'Global Super Admin' }
};

export const BASE = {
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
    A1: { id: 'A1', p: 'alpha', title: 'Thiết kế màn hình đăng nhập', assignee: 'bob', status: 'Open', acl: { alice: ['read', 'edit', 'delete'], bob: ['read', 'edit'] } },
    A2: { id: 'A2', p: 'alpha', title: 'Viết tài liệu API', assignee: null, status: 'Open', acl: { alice: ['read', 'edit', 'delete'] } },
    B1: { id: 'B1', p: 'beta', title: 'Ngân sách dự án Beta', assignee: 'charlie', status: 'Open', acl: { charlie: ['read', 'edit', 'delete'] } },
    B2: { id: 'B2', p: 'beta', title: 'Kế hoạch phát hành Beta', assignee: null, status: 'Open', acl: { charlie: ['read', 'edit', 'delete'] } }
  }
};

export const cloneDB = (base = BASE) => JSON.parse(JSON.stringify(base));

export const ACT = ['read', 'edit', 'delete', 'members'];
export const ACT_VI = {
  read: 'đọc',
  edit: 'sửa',
  delete: 'xóa project',
  members: 'quản lý thành viên'
};

export const REF_MATRIX = {
  Viewer: { read: 1, edit: 0, delete: 0, members: 0 },
  Member: { read: 1, edit: 1, delete: 0, members: 0 },
  Owner: { read: 1, edit: 1, delete: 1, members: 1 }
};

export let MATRIX = JSON.parse(JSON.stringify(REF_MATRIX));

export const resetMatrix = () => {
  MATRIX = JSON.parse(JSON.stringify(REF_MATRIX));
};

export const IMPLS = {
  v0: {
    id: 'v0',
    n: 'Starter (V0)',
    h: 'Starter',
    badge: 'v0',
    lv: 0,
    d: 'Chỉ kiểm token: người dùng đã đăng nhập đọc, sửa, xóa được bất kỳ task hay project nào (dính lỗ hổng IDOR/BOLA nghiêm trọng).',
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
    n: 'V1: Sửa IDOR/BOLA',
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

export const IMPL_ORDER = ['v0', 'deny', 'v1', 'v2bug', 'v2', 'v3', 'v4bug', 'v4'];

/**
 * Handle authorization for a request
 * @param {string} impl - implementation version key
 * @param {object} req - request details { as, op, id, claimUser, claimRole, claimTenant }
 * @param {object} o - options { db, trust, hide }
 */
export function handle(impl, req, o = {}) {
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
  const projOp = isProj || req.op === 'delete' || req.op === 'members';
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
    // V1: Mô hình ACL (Access Control List trên từng tài nguyên)
    const projectAcl = (proj && proj.acl) || {};
    const taskAcl = (task && task.acl) || {};
    const userProjectPerms = projectAcl[uid] || [];
    const userTaskPerms = (task && task.acl && task.acl[uid]) || [];
    const effectivePerms = [...new Set([...userProjectPerms, ...userTaskPerms])];

    if (req.op === 'read') {
      ok = effectivePerms.includes('read');
      tr.push({
        t: `Kiểm tra ACL (Access Control List) của ${projOp ? 'project ' + proj.n : 'task ' + task.id}`,
        s: ok ? 'ok' : 'fail',
        d: ok
          ? `Bảng '${projOp ? 'projects' : 'tasks'}' -> Dòng '${req.id}' -> Cột 'acl' chứa quyền 'read' cho user '${uid}'. Cho phép.`
          : `Bảng '${projOp ? 'projects' : 'tasks'}' -> Dòng '${req.id}' -> Cột 'acl' KHÔNG CÓ quyền 'read' cho user '${uid}'. Từ chối 403.`
      });
    } else {
      // V1 lỗ hổng: Lập trình viên chỉ mới cài đặt kiểm tra ACL trên phương thức GET (read), bỏ quên các thao tác 'edit', 'delete', 'members'
      tr.push({
        t: `Lỗ hổng V1: Chưa cài đặt kiểm tra ACL cho thao tác ghi/xóa (${req.op})`,
        s: 'skip',
        d: `Thao tác '${req.op}' bị lọt kiểm soát do thiếu bộ lọc ACL cho các HTTP method ngoài GET.`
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

/**
 * All 17 Test Cases exactly matching Slide 25/28
 */
export const TESTS = [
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

export const EXP_VI = {
  ok: 'cho phép (200)',
  deny: '403 hoặc 404',
  '401': '401 Unauthorized'
};

/**
 * Execute a single test against an implementation
 */
export function runTest(impl, test, customBase = null) {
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
export function generateSequenceSteps(impl, test, customBase = null) {
  const I = IMPLS[impl] || IMPLS.v0;
  const { r, pass, status, db } = runTest(impl, test, customBase);
  const req = test.req;
  const caller = req.as ? USERS[req.as] : null;
  const isProjOp = Boolean(db.projects[req.id]) || req.op === 'delete' || req.op === 'members';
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

    steps.push({
      stepIndex: 3, f: 'api', t: 'db', c: 'back',
      l: `Truy vấn trực tiếp: ${isProjOp ? 'project ' + req.id : 'task ' + req.id}`,
      category: 'Database Query',
      summary: `Controller truy vấn trực tiếp DB theo ID mà client gửi lên`,
      detailHtml: `<pre class="code">${isProjOp ? `SELECT * FROM projects WHERE id = '${req.id}'` : `SELECT * FROM tasks WHERE id = '${req.id}'`}</pre>`
    });

    steps.push({
      stepIndex: 4, f: 'db', t: 'api', c: 'back',
      l: `DB trả dữ liệu ${req.id}`,
      category: 'Database Response',
      summary: `Database trả về dữ liệu của ${req.id}`,
      detailHtml: `<pre class="code">${JSON.stringify(isProjOp ? proj : task, null, 2)}</pre>`
    });

    steps.push({
      stepIndex: 5, f: 'api', t: 'api', c: 'bad',
      l: 'KHÔNG KIỂM QUYỀN (Không có PDP)',
      category: 'Security Flaw',
      summary: `Ở bản Starter, API không có bất kỳ bước kiểm tra quyền nào trên tài nguyên!`,
      detailHtml: `
        <div class="note r">
          <b>Lỗ hổng BOLA/IDOR (OWASP API1:2023):</b><br>
          Mã nguồn Starter trả thẳng dữ liệu từ DB ra ngoài mà không hề kiểm tra người gọi có thuộc project chứa tài nguyên này hay không!
        </div>
      `,
      trace: [{ t: 'Chưa có kiểm quyền', s: 'skip', d: 'chỉ kiểm token' }]
    });

    steps.push({
      stepIndex: 6, f: 'api', t: 'client', c: pass ? 'ok' : 'bad',
      l: `200 OK (Trả dữ liệu)`,
      category: 'HTTP Response',
      summary: `Server trả về 200 OK ${!pass ? '- LỘ DỮ LIỆU BẢO MẬT!' : ''}`,
      detailHtml: `
        <pre class="code"><span class="${pass ? 'v' : 'x'}">200 OK</span>
${JSON.stringify(r.body, null, 2)}</pre>
        ${!pass ? `<div class="note r">Kẻ gọi không có quyền nhưng vẫn nhận được nội dung nhạy cảm của project khác!</div>` : ''}
      `
    });

    steps.push({
      stepIndex: 7, f: 'client', t: 'client', c: pass ? 'ok' : 'bad',
      l: `Test Assertion: ${pass ? 'XANH (PASS)' : 'ĐỎ (FAIL)'}`,
      category: 'Test Assertion',
      summary: `Test Runner: ${pass ? 'Đạt kỳ vọng' : 'Thất bại do Starter dính IDOR'}`,
      detailHtml: `<p>Kỳ vọng: <b>${EXP_VI[test.exp]}</b> | Thực tế: <b>200</b></p>`
    });

    return { actors, steps, result: r, pass };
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

  // --- 3. V1: Sửa IDOR trong TaskService (Kiểm tra thành viên project khi đọc) ---
  if (impl === 'v1') {
    actors = [
      { id: 'client', label: 'Sinh viên / Client', sub: 'curl & Test Runner' },
      { id: 'api', label: 'Task API (Router)', sub: 'HTTP Endpoint' },
      { id: 'svc', label: 'TaskService (Business)', sub: 'Kiểm tra thành viên project khi đọc' },
      { id: 'db', label: 'Database', sub: 'Projects, Tasks, Members' }
    ];

    steps.push({
      stepIndex: 1, f: 'client', t: 'api', c: 'front',
      l: `${method} ${path}`,
      category: 'HTTP Request',
      summary: `Client gửi ${method} ${path}`,
      detailHtml: `<pre class="code"><span class="k">${method}</span> ${path}
Authorization: ${authHeader}</pre>`
    });

    steps.push({
      stepIndex: 2, f: 'api', t: 'api', c: 'back',
      l: `Auth qua: sub = ${req.as}`,
      category: 'Authentication',
      summary: `Xác thực JWT token: subject = ${req.as}`
    });

    steps.push({
      stepIndex: 3, f: 'api', t: 'svc', c: 'back',
      l: `Gọi TaskService.${req.op}(${req.id}, user)`,
      category: 'Service Call',
      summary: `Router chuyển tiếp request vào Business Layer (TaskService)`
    });

    steps.push({
      stepIndex: 4, f: 'svc', t: 'db', c: 'back',
      l: `Đọc dữ liệu ${req.id} & thành viên project`,
      category: 'Database Query',
      summary: `TaskService truy vấn task và danh sách thành viên của project chứa task`
    });

    steps.push({
      stepIndex: 5, f: 'db', t: 'svc', c: 'back',
      l: `Trả dữ liệu project ${proj.n}`,
      category: 'Database Response',
      summary: `DB trả về: Thành viên project ${proj.n} gồm ${Object.keys(proj.members).join(', ')}`
    });

    const isMember = !!proj.members[req.as];
    if (req.op === 'read') {
      steps.push({
        stepIndex: 6, f: 'svc', t: 'svc', c: isMember ? 'ok' : 'deny',
        l: `Kiểm tra: ${caller.n} là member của ${proj.n}? (${isMember ? 'CÓ' : 'KHÔNG'})`,
        category: 'Member Check',
        summary: `TaskService kiểm tra quan hệ thành viên: ${isMember ? 'Cho phép đọc' : 'Chặn IDOR thành công!'}`,
        detailHtml: `
          <p><b>V1 sửa lỗi IDOR trên GET:</b> Đặt điều kiện kiểm tra người gọi phải thuộc danh sách <code>members</code> của project chứa task.</p>
          <div class="note ${isMember ? 'b' : 'r'}">
            ${isMember ? `✓ ${caller.n} thuộc project ${proj.n} -> Hợp lệ.` : `✗ ${caller.n} KHÔNG thuộc project ${proj.n} -> Bị chặn 403.`}
          </div>
        `,
        trace: [{ t: `Là thành viên project ${proj.n}`, s: isMember ? 'ok' : 'fail' }]
      });
    } else {
      steps.push({
        stepIndex: 6, f: 'svc', t: 'svc', c: 'bad',
        l: 'BỎ QUA KIỂM TRA (V1 chưa bảo vệ ghi/xóa)',
        category: 'Unprotected Operation',
        summary: `V1 chỉ kiểm tra quyền khi đọc (GET). Thao tác ghi/xóa chưa có chính sách!`,
        detailHtml: `<div class="note r"><b>Hạn chế của V1:</b> Thao tác ${ACT_VI[req.op]} không được kiểm tra role -> Lọt qua! Cần nâng cấp lên V2 RBAC.</div>`,
        trace: [{ t: 'Chưa kiểm quyền cho thao tác ghi', s: 'skip' }]
      });
    }

    const v1Ok = (req.op === 'read' ? isMember : true);
    steps.push({
      stepIndex: 7, f: 'svc', t: 'api', c: v1Ok ? 'ok' : 'deny',
      l: v1Ok ? 'ALLOW (200)' : 'DENY (403)',
      category: 'Service Result',
      summary: `TaskService trả kết quả về cho Router: ${v1Ok ? 'ALLOW' : 'DENY'}`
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
      summary: `Test Runner: ${pass ? 'Đạt kỳ vọng' : 'Thất bại'}`,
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

    if (req.claimRole) {
      steps.push({
        stepIndex: 3, f: 'api', t: 'api', c: 'bad',
        l: `LỖ HỔNG: Lấy role="${req.claimRole}" từ Request Body!`,
        category: 'Trust Boundary Violation',
        summary: `Server tin cậy giá trị role do client gửi lên thay vì đọc từ DB!`,
        detailHtml: `
          <div class="note r">
            <b>Vi phạm ranh giới tin cậy (Trust Boundary):</b><br>
            Server lấy <code>role = req.body.role</code>. Client tự phong quyền Admin/Owner để xóa project!
          </div>
        `,
        trace: [{ t: `Role do request tự khai: ${req.claimRole}`, s: 'fail' }]
      });
    }

    const effectiveRole = req.claimRole === 'Admin' ? 'Owner' : (req.claimRole || proj.members[req.as]);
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
      summary: `RBAC trả quyết định: ${isPerm ? 'ALLOW' : 'DENY'}`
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

    steps.push({
      stepIndex: 3, f: 'api', t: 'db', c: 'back',
      l: `SELECT role FROM project_members WHERE user = '${req.as}'`,
      category: 'Database Query',
      summary: `Server đọc role trực tiếp từ cơ sở dữ liệu, bỏ qua mọi role tự khai trong body!`,
      detailHtml: `<p><b>An toàn ranh giới tin cậy:</b> Không bao giờ tin role do client tự gửi.</p>`
    });

    const dbRole = proj.members[req.as] || (caller.admin ? 'Owner' : null);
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
      summary: `Quyết định ma trận quyền: ${isPerm ? 'ALLOW' : 'DENY'}`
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

    steps.push({
      stepIndex: 3, f: 'api', t: 'db', c: 'back',
      l: `Đọc task ${req.id} (assignee, status) & project members`,
      category: 'Database Query',
      summary: `PEP truy vấn cơ sở dữ liệu để lấy các thuộc tính ABAC của task và quan hệ ReBAC`
    });

    steps.push({
      stepIndex: 4, f: 'db', t: 'api', c: 'back',
      l: `Task ${task ? task.id : req.id}: assignee=${task ? task.assignee || 'null' : 'none'}, status=${task ? task.status : 'none'}`,
      category: 'Database Response',
      summary: `DB trả về: assignee = ${task ? task.assignee || 'chưa giao' : ''}, status = ${task ? task.status : ''}`
    });

    const isMember = !!proj.members[req.as];
    const role = proj.members[req.as] || (caller.admin ? 'Owner' : null);
    const rbacPerm = role && MATRIX[role] && MATRIX[role][req.op];
    const isAssignee = task && task.assignee === req.as;
    const isOpen = task && task.status === 'Open';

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
        <ul class="chk-list">
          <li class="${isMember ? 'ok' : 'fail'}">
            <span class="chk-st">${isMember ? '✓' : '✗'}</span>
            <div><b>1. ReBAC:</b> ${req.as} có phải thành viên project ${proj.n}? (${isMember ? 'Đạt' : 'Không thuộc project'})</div>
          </li>
          <li class="${rbacPerm ? 'ok' : 'fail'}">
            <span class="chk-st">${rbacPerm ? '✓' : '✗'}</span>
            <div><b>2. RBAC:</b> Role ${role} có quyền ${ACT_VI[req.op]} trong ma trận? (${rbacPerm ? 'Đạt' : 'Thiếu quyền'})</div>
          </li>
          ${req.op === 'edit' && role === 'Member' ? `
            <li class="${isAssignee ? 'ok' : 'fail'}">
              <span class="chk-st">${isAssignee ? '✓' : '✗'}</span>
              <div><b>3. ABAC (Assignee):</b> Task được giao cho ${req.as}? (${isAssignee ? 'Đạt: ' + task.assignee : 'Chưa giao hoặc giao cho người khác: ' + (task.assignee || 'null')})</div>
            </li>
            <li class="${isOpen ? 'ok' : 'fail'}">
              <span class="chk-st">${isOpen ? '✓' : '✗'}</span>
              <div><b>4. ABAC (Status):</b> Task còn Open? (${isOpen ? 'Đạt: Open' : 'Từ chối: ' + task.status})</div>
            </li>
          ` : ''}
        </ul>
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

    if (req.claimTenant) {
      steps.push({
        stepIndex: 3, f: 'api', t: 'api', c: 'bad',
        l: `LỖ HỔNG: Lấy tenant="${req.claimTenant}" từ Header X-Tenant-Id!`,
        category: 'Header Forgery Flaw',
        summary: `Server tin header do client gửi thay vì đọc tenant trong DB của user!`,
        detailHtml: `
          <div class="note r">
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
      l: same ? `ALLOW (Trùng tenant ${tenantUsed})` : `DENY (Khác tenant: ${tenantUsed} != ${proj.tenant})`,
      category: 'Tenant Decision',
      summary: `Quyết định tenant: ${same ? 'ALLOW' : 'DENY'}`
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

  steps.push({
    stepIndex: 3, f: 'api', t: 'db', c: 'back',
    l: `SELECT tenant FROM users WHERE id = '${req.as}'`,
    category: 'Database Query',
    summary: `Server đọc tenant trực tiếp từ DB của user (${caller.tenant}), bỏ qua mọi header mạo danh!`,
    detailHtml: `<p><b>An toàn ranh giới Tenant:</b> Bỏ qua header <code>X-Tenant-Id</code> của client. Tenant phải lấy từ tài khoản được xác thực.</p>`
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
      <div class="note ${sameTenant ? 'b' : 'r'}">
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
