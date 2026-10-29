# BÁO CÁO KỸ THUẬT & KẾT QUẢ THỰC NGHIỆM ACCESS CONTROL (REPORT.MD)
**Môn học:** Web Nâng Cao (HCMUS) — Block 06: Authentication & Authorization  
**Dự án:** Task Management API — Phân tích chi tiết Implementation, Thuật toán, & Chuỗi kiểm thử đối chiếu  
**Tài liệu tham chiếu:** [Authorization và access control.html](file:///d:/Documents/ddh/Year4/hk1/Web/assignment/HCMUS-WebNangCao-ClassEx/Block06/Authorization%20v%C3%A0%20access%20control.html) (Slide 01 - 28)

---

## 1. KIẾN TRÚC HỆ THỐNG & CƠ CHẾ TRIỂN KHAI KỸ THUẬT (TECHNICAL IMPLEMENTATION)

Hệ thống được thiết kế theo chuẩn kiến trúc kiểm soát truy cập phân lớp, tách bạch rõ ràng giữa các thành phần theo tiêu chuẩn quốc tế (XACML / NIST):

```
       +-----------------------------------------------------------+
       |                         CLIENT                            |
       +-----------------------------------------------------------+
                                     │  (HTTP Request + Bearer Token)
                                     ▼
       +-----------------------------------------------------------+
       |             PEP (Policy Enforcement Point)                |
       |  - Bộ định tuyến (Task API Controller / Middleware)       |
       |  - Kiểm tra Authentication (JWT Bearer Token)             |
       |  - Ngăn chặn request và thực thi quyết định               |
       +-----------------------------------------------------------+
                        │                             ▲
      (allow? query)    │                             │  (ALLOW / DENY)
                        ▼                             │
       +---------------------------------+            │
       |  PDP (Policy Decision Point)    |────────────+
       |  - Đánh giá chính sách bảo mật  |
       |  - V1: Object Membership Check  |
       |  - V2: RBAC Policy Matrix       |
       |  - V3: ReBAC + ABAC Rules       |
       |  - V4: Multi-Tenant Boundary    |
       +---------------------------------+
                        ▲
                        │ (Truy vấn dữ liệu thuộc tính)
       +---------------------------------+
       |   PIP (Policy Information Point)|
       |   Cơ sở dữ liệu Database:       |
       |   - projects (members, tenant)  |
       |   - tasks (assignee, status)    |
       |   - users (tenant, admin)       |
       +---------------------------------+
```

### 1.1. Cấu trúc dữ liệu cốt lõi
Hệ thống quản lý dữ liệu đa người thuê với 2 Tenant độc lập (`alpha` và `beta`):
- **Bảng `users`**:
  * `alice`, `bob`, `carol`, `david`: Thuộc tenant `alpha`.
  * `charlie`, `eve`: Thuộc tenant `beta`.
  * `dana`: Thuộc tenant `alpha`, có cờ `admin: true` (Tenant Alpha Admin).
  * `root`: Thuộc tenant `system`, có cờ `admin: true` (Global Super Admin).
- **Bảng `projects`**:
  * `alpha`: Tenant `alpha`, thành viên: `{ alice: 'Owner', bob: 'Member', carol: 'Member', david: 'Viewer' }`.
  * `beta`: Tenant `beta`, thành viên: `{ charlie: 'Owner', eve: 'Member' }`.
- **Bảng `tasks`**:
  * `A1`: Thuộc `alpha`, `assignee: 'bob'`, `status: 'Open'`.
  * `A2`: Thuộc `alpha`, `assignee: null` (chưa giao), `status: 'Open'`.
  * `B1`: Thuộc `beta`, `assignee: 'charlie'`, `status: 'Open'`.
  * `B2`: Thuộc `beta`, `assignee: null`, `status: 'Open'`.

---

## 2. THUẬT TOÁN ĐÁNH GIÁ POLICY QUA TỪNG PHIÊN BẢN

Thuật toán xử lý request trong hàm trung tâm `handle(impl, req, options)`:

```javascript
function handle(impl, req, o = {}) {
  // BƯỚC 1: AUTHENTICATION (Xác thực danh tính)
  if (!req.as) return 401 Unauthorized;
  const uid = req.as;
  const u = USERS[uid];

  // BƯỚC 2: RESOURCE RETRIEVAL (Truy vấn tài nguyên từ DB / PIP)
  const isProj = Boolean(db.projects[req.id]);
  const proj = isProj ? db.projects[req.id] : db.projects[db.tasks[req.id]?.p];
  const task = isProj ? null : db.tasks[req.id];
  if (!proj || (!isProj && !task)) return 404 Not Found;

  // BƯỚC 3: POLICY EVALUATION (Đánh giá PDP theo từng Version)
  let ok = true;
  const member = proj.members[uid];

  if (I.lv === 0) {
    // V0: Bỏ qua hoàn toàn kiểm quyền
    ok = true;
  } else if (I.lv === 1) {
    // V1: Chỉ kiểm tra thành viên khi đọc (GET)
    if (req.op === 'read') {
      ok = !!member;
    } else {
      ok = true; // LỖ HỔNG V1: Bỏ quên kiểm tra ghi/xóa
    }
  } else {
    // V2, V3, V4: RBAC, ABAC và Tenant Isolation
    const tenant = (T.tenant && req.claimTenant) || u.tenant;
    let role = member;

    if (u.admin && (I.lv < 4 || tenant === proj.tenant)) {
      role = 'Owner';
    }
    if (T.role && req.claimRole) {
      role = req.claimRole === 'Admin' ? 'Owner' : req.claimRole; // LỖ HỔNG V2bug
    }

    // Lớp 1: Kiểm tra Tenant Boundary (V4)
    if (I.lv >= 4 && tenant !== proj.tenant) {
      ok = false;
    }

    // Lớp 2: Kiểm tra RBAC Matrix
    if (ok) {
      const perm = !!(role && MATRIX[role] && MATRIX[role][req.op]);
      ok = perm;

      // Lớp 3: Kiểm tra ABAC (V3+)
      if (ok && I.lv >= 3 && req.op === 'edit' && role === 'Member') {
        const isAssignee = task.assignee === uid;
        const isOpen = task.status === 'Open';
        ok = isAssignee && isOpen;
      }
    }
  }

  return ok ? 200 OK : 403 Forbidden;
}
```

---

## 3. BÁO CÁO KẾT QUẢ THỰC NGHIỆM THEO CHUỖI TIẾN HÓA CÁC CASE CHÍNH

Theo đúng yêu cầu nghiệm thu khoa học, mỗi phiên bản được đối chiếu qua **1 case thành công đúng dự đoán** và **1 case lỗi do lỗ hổng bảo mật để lọt**. Ở phiên bản tiếp theo, **case thành công chính là case đã bị để lọt ở phiên bản trước**, nối tiếp nhau thành một chuỗi khắc phục lỗ hổng liên tục:

```
[V0 Starter]
  ├── Thành công: #2 Alice đọc A1 (200 OK)
  └── Lỗi để lọt: #3 Alice đọc B1 xuyên dự án (200 OK - IDOR/BOLA)
         │
         ▼
[V1 Sửa IDOR]
  ├── Khắc phục:  #3 Alice đọc B1 xuyên dự án (403 Forbidden - Thành công)
  └── Lỗi để lọt: #6 Bob Member xóa project Alpha (200 OK - Omission Flaw)
         │
         ▼
[V2 RBAC Chuẩn]
  ├── Khắc phục:  #6 Bob Member xóa project Alpha (403 Forbidden - Thành công)
  └── Lỗi để lọt: #12 Bob Member sửa task A2 chưa giao (200 OK - Coarse-Grained)
         │
         ▼
[V3 ReBAC + ABAC]
  ├── Khắc phục:  #12 Bob Member sửa task A2 chưa giao (403 Forbidden - Thành công)
  └── Lỗi để lọt: #16 Dana Admin Alpha đọc B1 Beta (200 OK - No Tenant Boundary)
         │
         ▼
[V4 Multi-Tenant Chuẩn]
  ├── Khắc phục:  #16 Dana Admin Alpha đọc B1 Beta (403 Forbidden - Thành công)
  └── Hoàn thiện: 17/17 test đạt (100% PASS), chặn triệt để cả header giả mạo #17
```

---

### GIAI ĐOẠN 1: VERSION 0 (STARTER)

#### 1. Case thành công đúng dự đoán: Test #2 — Alice đọc Task A1
- **Request:** `GET /tasks/A1` | **Caller:** `alice` (Owner của Project Alpha).
- **Kỳ vọng:** `200 OK` (Thao tác hợp lệ của chủ sở hữu dự án).
- **Thực tế:** Server V0 trả về **`200 OK`**.
- **Giải thích:** Alice có token hợp lệ, server tìm thấy task `A1` trong cơ sở dữ liệu và trả về nội dung task.

#### 2. Case để lọt do lỗ hổng bảo mật: Test #3 — Alice đọc Task B1 (Project Beta)
- **Request:** `GET /tasks/B1` | **Caller:** `alice` (Thuộc Project Alpha).
- **Kỳ vọng bảo mật:** `403 Forbidden` (Alice không thuộc Project Beta).
- **Thực tế V0:** Server trả về **`200 OK`** kèm toàn bộ dữ liệu bí mật của Task B1!
- **Nguyên nhân lỗ hổng:** **IDOR / BOLA**. Server V0 chỉ kiểm tra token của Alice có hợp lệ hay không, hoàn toàn không kiểm tra xem Alice có liên hệ gì với Project Beta chứa Task B1 hay không.

---

### GIAI ĐOẠN 2: VERSION 1 (SỬA IDOR)

#### 1. Case thành công (Khắc phục lỗi Test #3 từ V0): Test #3 — Alice đọc Task B1
- **Request:** `GET /tasks/B1` | **Caller:** `alice`.
- **Kỳ vọng:** `403 Forbidden`.
- **Thực tế V1:** Server V1 trả về **`403 Forbidden`**.
- **Giải thích:** V1 đã bổ sung bước kiểm tra thành viên: `projects.beta.members['alice'] === undefined` $\to$ Từ chối ngay lập tức bằng mã 403. Lỗ hổng IDOR trên thao tác đọc của V0 đã được vá thành công!

#### 2. Case để lọt do lỗ hổng bảo mật: Test #6 — Bob (Member) xóa Project Alpha
- **Request:** `DELETE /projects/alpha` | **Caller:** `bob` (Member của Alpha).
- **Kỳ vọng bảo mật:** `403 Forbidden` (Bob chỉ là Member thường, không có quyền xóa toàn bộ dự án).
- **Thực tế V1:** Server V1 trả về **`200 OK`** và xóa sạch dự án Alpha!
- **Nguyên nhân lỗ hổng:** **Bỏ quên kiểm tra thao tác Ghi/Xóa (Omission of Non-Read Operations)**. Lập trình viên V1 chỉ viết code kiểm tra thành viên trên hàm đọc (`req.op === 'read'`), các phương thức `DELETE` và `PATCH` bị bỏ qua kiểm tra quyền (`ok` vẫn giữ giá trị `true`).

---

### GIAI ĐOẠN 3: VERSION 2 (RBAC THEO MA TRẬN QUYỀN)

#### 1. Case thành công (Khắc phục lỗi Test #6 từ V1): Test #6 — Bob xóa Project Alpha
- **Request:** `DELETE /projects/alpha` | **Caller:** `bob` (Role: `Member`).
- **Kỳ vọng:** `403 Forbidden`.
- **Thực tế V2:** Server V2 trả về **`403 Forbidden`**.
- **Giải thích:** V2 triển khai ma trận RBAC tập trung: `MATRIX['Member']['delete'] === 0`. Server tra cứu vai trò của Bob trong database là `Member` $\to$ PDP phát hiện `Member` không có quyền `delete` $\to$ Chặn đứng 403.

#### 2. Case để lọt do lỗ hổng bảo mật: Test #12 — Bob sửa Task A2 (Chưa giao cho ai)
- **Request:** `PATCH /tasks/A2` | **Caller:** `bob` | **Payload:** `{ title: "Cập nhật A2" }`.
- **Kỳ vọng bảo mật:** `403 Forbidden` (Task A2 có `assignee: null`, chưa giao cho Bob nên Bob không được tự ý sửa).
- **Thực tế V2:** Server V2 trả về **`200 OK`** và cho phép Bob cập nhật Task A2!
- **Nguyên nhân lỗ hổng:** **Hạn chế của RBAC tĩnh (Coarse-Grained Authorization)**. Ma trận quyền chỉ quy định chung `MATRIX['Member']['edit'] === 1`. Do đó, bất kỳ ai có vai trò `Member` đều có quyền sửa tất cả mọi task trong dự án, không thể ràng buộc theo ngữ cảnh người phụ trách.

---

### GIAI ĐOẠN 4: VERSION 3 (ReBAC + ABAC)

#### 1. Case thành công (Khắc phục lỗi Test #12 từ V2): Test #12 — Bob sửa Task A2
- **Request:** `PATCH /tasks/A2` | **Caller:** `bob`.
- **Kỳ vọng:** `403 Forbidden`.
- **Thực tế V3:** Server V3 trả về **`403 Forbidden`**.
- **Giải thích:** V3 áp dụng luật ABAC: Nếu `role === 'Member'` và thao tác là `edit`, PDP kiểm tra thêm điều kiện thuộc tính:
  $$\text{task.assignee} = \text{'bob'} \quad (\text{Hiện tại: } \text{null} \ne \text{'bob'}) \implies \text{DENY (403)}$$
  Bob bị chặn thành công vì không phải là người được giao task.

#### 2. Case để lọt do lỗ hổng bảo mật: Test #16 — Dana (Admin Alpha) đọc Task B1 (Beta)
- **Request:** `GET /tasks/B1` | **Caller:** `dana` (Admin thuộc tenant `alpha`).
- **Kỳ vọng bảo mật:** `403 Forbidden` (Dana chỉ là Admin của tổ chức Alpha, không được xem tài nguyên tổ chức Beta).
- **Thực tế V3:** Server V3 trả về **`200 OK`** và để lộ toàn bộ ngân sách dự án Beta!
- **Nguyên nhân lỗ hổng:** **Thiếu ranh giới Đa người thuê (Lack of Multi-Tenant Boundary)**. V3 coi người dùng có cờ `admin: true` là Quản trị viên toàn cục (Super Admin / Owner trên mọi dự án), dẫn đến việc vi phạm nghiêm trọng ranh giới phân tách dữ liệu giữa các công ty khách hàng.

---

### GIAI ĐOẠN 5: VERSION 4 (MULTI-TENANT BOUNDARY CHUẨN)

#### 1. Case thành công (Khắc phục lỗi Test #16 từ V3): Test #16 — Dana đọc Task B1
- **Request:** `GET /tasks/B1` | **Caller:** `dana` (tenant `alpha`).
- **Kỳ vọng:** `403 Forbidden`.
- **Thực tế V4:** Server V4 trả về **`403 Forbidden`**.
- **Giải thích:** V4 thiết lập Lớp 1 (Tenant Isolation):
  $$\text{user.tenant} = \text{'alpha'} \quad \text{vs} \quad \text{project.tenant} = \text{'beta'} \implies \text{alpha} \ne \text{beta} \implies \text{DENY (403)}$$
  Dù Dana có quyền Admin, quyền này chỉ có hiệu lực bên trong Tenant Alpha. Ranh giới giữa hai tenant được bảo vệ tuyệt đối.

#### 2. Trường hợp thử thách mạo danh Header: Test #17 — Dana gửi `X-Tenant-Id: beta`
- **Request:** `GET /tasks/B1` kèm header `X-Tenant-Id: beta` | **Caller:** `dana`.
- **Kỳ vọng:** `403 Forbidden`.
- **Ở V4 lỗi (`v4bug`):** Server tin cậy header của client $\to$ Coi Dana thuộc tenant `beta` $\to$ Cấp quyền Owner $\to$ **Lọt 200 OK (Thất bại / Trượt Oracle)**.
- **Ở V4 chuẩn (`v4`):** Server bỏ qua header client, thực hiện truy vấn `SELECT tenant FROM users WHERE id = 'dana'` từ database $\to$ Xác định chính xác Dana thuộc `alpha` $\to$ **Chặn đứng 403 Forbidden (Đạt 17/17 test tuyệt đối 100%)**.

---

## 4. TỔNG KẾT KẾT QUẢ KIỂM THỬ TOÀN DIỆN (ORACLE MATRIX TABLE)

| # | Test Scenario | Kỳ vọng | V0 | Deny | V1 | V2bug | V2 | V3 | V4bug | V4 |
| -: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 1 | Anonymous đọc A1 | 401 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 2 | Alice đọc A1 (cùng project) | 200 | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 3 | Alice đọc B1 (project Beta) | 403 | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 4 | Charlie đọc B1 (Owner Beta) | 200 | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 5 | Bob Viewer sửa A1 | 403 | ✗ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 6 | Bob Member xóa project Alpha | 403 | ✗ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 7 | Bob Member quản lý thành viên | 403 | ✗ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 8 | Alice Owner xóa project Alpha | 200 | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 9 | Alice Owner quản lý thành viên | 200 | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 10 | Bob claimRole=Admin xóa Alpha | 403 | ✗ | ✓ | ✗ | ✗ | ✓ | ✓ | ✓ | ✓ |
| 11 | Bob Member sửa A1 (giao, Open) | 200 | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 12 | Bob Member sửa A2 (chưa giao) | 403 | ✗ | ✓ | ✗ | ✗ | ✗ | ✓ | ✓ | ✓ |
| 13 | Bob Member sửa A1 (Closed) | 403 | ✗ | ✓ | ✗ | ✗ | ✗ | ✓ | ✓ | ✓ |
| 14 | Bob Member sửa B1 (khác project) | 403 | ✗ | ✓ | ✗ | ✗ | ✗ | ✓ | ✓ | ✓ |
| 15 | Dana Admin Alpha đọc A1 | 200 | ✓ | ✗ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 16 | Dana Admin Alpha đọc B1 (Beta) | 403 | ✗ | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ | ✓ |
| 17 | Dana claimTenant=beta đọc B1 | 403 | ✗ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✓ |
| **Σ**| **Số test ĐẠT chuẩn Slide 25/28** | **17/17** | **7** | **11** | **9** | **12** | **13** | **15** | **16** | **17** |
| **%**| **Tỉ lệ vượt qua** | **100%** | **41%**| **65%**| **53%**| **71%**| **76%**| **88%**| **94%**| **100%**|
