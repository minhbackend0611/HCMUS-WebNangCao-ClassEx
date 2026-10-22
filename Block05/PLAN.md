# Kế hoạch hiện thực Bài tập Block 5: Ủy quyền OAuth2 giữa Taxi và Wallet

Tài liệu này tổng hợp toàn bộ quyết định thiết kế đã chốt giữa nhóm và coding agent dựa trên đề bài (`Bài tập Block 5_ Ủy quyền OAuth2 giữa Taxi và Wallet.pdf`) và slide bài giảng (`Bảo mật API_ server-to-server, JWT và OAuth2.html`).

---

## 1. Quyết định Công nghệ & Kiến trúc Hệ thống

- **Ngôn ngữ & Runtime**: **Node.js** (ES Modules / CommonJS).
- **Thư viện sử dụng**:
  - `express`, `cookie-parser`, `cors`: HTTP server & quản lý session cookie.
  - `better-sqlite3`: Cơ sở dữ liệu SQLite hỗ trợ transaction đồng bộ, nguyên tử (`db.transaction(...)`).
  - `jose`: Ký và kiểm chứng JWT chuẩn `ES256` (ECDSA P-256) và xuất `/.well-known/jwks.json`.
  - `bcryptjs` (hoặc `argon2`): Băm mật khẩu người dùng (`Alice`, `Bob`) và `client_secret`.
  - `openid-client`: Thư viện OAuth2 client chuẩn trên **Taxi Server** để sinh `state`, `code_verifier`, `code_challenge` (`S256`) và gọi `/token` chuẩn giao thức.
- **Phạm vi thực hiện**:
  - Tập trung hoàn thiện **phần cốt lõi** (Dựng khung & Baseline, `/authorize` + PKCE + Consent, `/token` đổi code với atomic transaction, Refresh token rotation + Reuse detection + Job thanh toán nền, Script tấn công trước/sau, Bảng Grant).
  - **Không làm phần mở rộng** (bỏ qua chức năng Gỡ quyền trên trang tài khoản AS và bỏ qua luồng cấp token `client_credentials`; tuy nhiên vẫn khởi tạo bản ghi `taxi-m2m` trong bảng `clients` theo đúng bối cảnh đề bài để phục vụ kịch bản tấn công *"đổi code bằng client khác"* và *"refresh bằng client khác"*).

### Phân tách 5 Thành phần độc lập

| Thành phần | Vai trò | Port | Trách nhiệm chính |
|---|---|---|---|
| **Wallet AS** | Authorization Server | `http://localhost:4000` | Xác thực user (`Alice`, `Bob`), hiển thị trang login/consent, kiểm tra và cấp/xoay/thu hồi code & token tại `/authorize`, `/token`, công bố JWKS tại `/.well-known/jwks.json`, hỗ trợ API cấu hình nhanh TTL phục vụ demo. |
| **Wallet API** | Resource Server | `http://localhost:4001` | Kiểm chứng JWT access token offline qua JWKS của Wallet AS; phục vụ `GET /wallet/balance` (`wallet:read`) và `POST /wallet/charges` (`wallet:charge` + `principal_type=user`, kèm `Idempotency-Key` và bộ đếm số lần trừ tiền). |
| **Taxi Server** | Confidential Client (Backend) | `http://localhost:4002` | Giữ `client_secret` và kho `refresh_token` phía server (tách khỏi log), dùng `openid-client` để sinh `state` + PKCE (`S256`), nhận callback `/cb`, gọi Wallet API đọc số dư và chạy job thanh toán nền tuần tự theo từng user (per-user mutex). |
| **Taxi App** | Demo UI & Inspector (Frontend) | `http://localhost:4003` | Giao diện web trực quan gồm: (1) **Màn hình ứng dụng Taxi của Alice** (trạng thái liên kết ví, số dư, nút Liên kết ví, Thoát phiên, Chạy job thanh toán), (2) **Bảng điều khiển TTL trực tiếp** (sửa nhanh TTL của `code`, `access_token`, `refresh_token` để demo hết hạn tức thì), và (3) **Live Protocol Inspector** hiển thị thời gian thực trạng thái, HTTP Request & Response giữa `Taxi App ↔ Taxi Server ↔ Wallet AS ↔ Wallet API` (đã che/nhãn hóa giá trị nhạy cảm). |
| **Attack Suite** | Script tấn công CLI / UI | CLI & UI trigger | Gửi HTTP request trực tiếp tới Wallet AS cho 9 kịch bản tấn công bắt buộc, so sánh kết quả **Baseline (Before)** và **Hardened (After)**. |

### Cấu trúc thư mục Repo

```text
oauth2/
├── README.md                  # Hướng dẫn sinh khóa, khởi động 4 tiến trình, chạy demo & script tấn công
├── PLAN.md                    # Bản kế hoạch và các quyết định thiết kế (file này)
├── package.json               # Khai báo dependencies (express, better-sqlite3, jose, bcryptjs, openid-client)
├── docs/                      # Tài liệu kỹ thuật
│   └── sequence_diagram.md    # Đặc tả chi tiết Sequence Diagram luồng chuẩn & reset demo
├── scripts/
│   └── generate-keys.js       # Sinh cặp khóa ECDSA P-256 (ES256) + kid tự sinh nạp vào .env
├── shared/
│   └── telemetry.js           # Module ghi nhận & phát sự kiện Request/Response (SSE) đã redact về Taxi App UI
├── wallet-as/                 # Ứng dụng 1: Wallet Authorization Server (:4000)
│   ├── server.js              # Routes /authorize, /token, /.well-known/jwks.json, /login, /admin/ttl, /admin/reset
│   ├── db.js                  # Schema SQLite (users, clients, consents, auth_codes, refresh_tokens)
│   ├── validators.js          # Logic kiểm tra giao thức OAuth2 + PKCE + Rotation (tự viết)
│   └── views/                 # Giao diện login, consent và trang báo lỗi của AS
├── wallet-api/                # Ứng dụng 2: Wallet Resource Server (:4001)
│   ├── server.js              # GET /wallet/balance, POST /wallet/charges (idempotency + charge counter), /admin/reset
│   └── jwt-verifier.js        # Kiểm tra JWT ES256 qua JWKS của Wallet AS
├── taxi-server/               # Ứng dụng 3: Taxi Backend Confidential Client (:4002)
│   ├── server.js              # API cho Taxi App, /auth/start, /cb, /api/balance, /jobs/charge, /api/demo/reset
│   └── token-store.js         # Kho lưu refresh_token phía server tách khỏi log + per-user lock
├── taxi-app/                  # Ứng dụng 4: Taxi Frontend App + Live Protocol Inspector + TTL Controller (:4003)
│   ├── server.js              # Phục vụ giao diện Demo Dashboard
│   └── public/                # Giao diện chia 3 vùng: Màn hình Taxi App, Bộ chỉnh TTL & Reset, Luồng Request/Response
├── attack-suite/              # Ứng dụng 5: Script tấn công & xuất Bảng Grant
│   ├── run-attacks.js         # Chạy 9 kịch bản tấn công ở chế độ Baseline và Hardened
│   └── inspect-grants.js      # Thu thập response thực tế từ /token đối chiếu RFC 6749 mục 5.1
└── evidence/                  # Kết quả chạy thật đã redact để nộp
    ├── attack_before.txt
    ├── attack_after.txt
    ├── redirect_trace.txt
    ├── billing_job.log
    ├── grant_table.md
    └── tradeoffs.md
```

### 1.1. Sequence Diagram Giữa 4 Thành Phần Cho Luồng Chuẩn & Reset Demo

Hệ thống phân định nghiêm ngặt:
- **Đường nét đứt (Front-channel)**: Đi qua trình duyệt Alice (kẻ tấn công hoặc extension độc hại có thể dòm ngó; tuyệt đối không truyền `client_secret`, `access_token` hay `refresh_token`).
- **Đường nét liền (Back-channel)**: Trực tiếp server-to-server (bảo mật bằng HTTPS/mạng nội bộ, Basic Auth client_secret, thẩm định chữ ký JWT ES256 offline).

#### A. Luồng Chuẩn: Liên Kết Ví & Job Thanh Toán Nền

```mermaid
sequenceDiagram
    autonumber
    actor Alice as 👤 Alice (Trình duyệt)
    participant Taxi as 🚖 Taxi Server (:4002)
    participant AS as 🛡️ Wallet AS (:4000)
    participant API as 💰 Wallet API (:4001)

    %% GIAI ĐOẠN 1: BẮT ĐẦU LIÊN KẾT VÍ & PKCE
    rect rgb(240, 248, 255)
    Note over Alice, Taxi: Giai đoạn 1: Khởi tạo liên kết ví & PKCE (Front-channel + Back-channel)
    Alice->>Taxi: 1. Bấm "Liên kết ví Wallet" (GET /auth/start)
    activate Taxi
    Note over Taxi: Sinh state (chống CSRF)<br/>Sinh code_verifier (ngẫu nhiên 32 bytes)<br/>Tính: code_challenge = BASE64URL(SHA-256(verifier))<br/>Lưu state & code_verifier vào session server
    Taxi-->>Alice: 2. 302 Redirect tới Wallet AS /authorize
    deactivate Taxi
    end

    %% GIAI ĐOẠN 2: AUTHORIZE & CONSENT
    rect rgb(255, 250, 240)
    Note over Alice, AS: Giai đoạn 2: Xác thực & Cấp quyền tại AS (Front-channel)
    Alice->>AS: 3. GET /authorize?client_id=taxi-web&redirect_uri=...&scope=wallet:read+wallet:charge+offline_access&state=xyz&code_challenge=E9Mr...&code_challenge_method=S256
    activate AS
    Note over AS: Kiểm tra 1: client_id có tồn tại?<br/>Kiểm tra 2: redirect_uri khớp chính xác?<br/>Kiểm tra 3: response_type == 'code'?<br/>Kiểm tra 4: PKCE method == 'S256'?<br/>Kiểm tra 5: Scope hợp lệ?
    AS-->>Alice: 4. Hiển thị trang Đăng nhập & Bảng Consent
    Alice->>AS: 5. Nhập password ví & bấm "Đồng ý liên kết" (POST /login & /consent)
    Note over AS: Lưu consent vào DB<br/>Sinh Authorization Code (C1, sống 60s)<br/>Lưu DB: SHA-256(C1) + challenge + client_id + scope
    AS-->>Alice: 6. 302 Redirect về redirect_uri: /cb?code=C1&state=xyz
    deactivate AS
    end

    %% GIAI ĐOẠN 3: CALLBACK & ĐỔI CODE LẤY TOKEN
    rect rgb(245, 255, 245)
    Note over Alice, Taxi: Giai đoạn 3: Taxi nhận Callback & kiểm tra CSRF
    Alice->>Taxi: 7. GET /cb?code=C1&state=xyz
    activate Taxi
    Note over Taxi: Kiểm tra: state nhận được == state trong session?<br/>(Chống tấn công CSRF ở callback)

    Note over Taxi, AS: Giai đoạn 4: Đổi Code lấy Token (Back-channel trực tiếp)
    Taxi->>AS: 8. POST /token (HTTP Basic Auth: client_id + client_secret)<br/>Body: grant_type=authorization_code & code=C1 & code_verifier=dBjf... & redirect_uri=...
    activate AS
    Note over AS: Kiểm tra Basic Auth client_secret<br/>Kiểm tra code C1 chưa dùng (used_at IS NULL)<br/>Kiểm tra code còn hạn (< 60s)<br/>Kiểm tra đúng client_id & redirect_uri<br/>Kiểm tra PKCE: BASE64URL(SHA-256(verifier)) == challenge<br/>Atomic Transaction: đánh dấu C1 used_at = now
    AS-->>Taxi: 9. 200 OK: { access_token (JWT ES256, exp 120s), refresh_token (opaque), expires_in: 120 }
    deactivate AS
    Note over Taxi: Lưu an toàn refresh_token và access_token<br/>(Tách khỏi log, liên kết với session Alice)
    end

    %% GIAI ĐOẠN 4: GỌI RESOURCE SERVER ĐỌC SỐ DƯ
    rect rgb(255, 245, 245)
    Note over Taxi, API: Giai đoạn 5: Gọi Wallet API đọc số dư (Back-channel)
    Taxi->>API: 10. GET /wallet/balance (Header: Authorization: Bearer <access_token>)
    activate API
    Note over API: Thẩm định JWT offline:<br/>- Xác thực chữ ký ES256 qua JWKS của AS<br/>- Kiểm iss, aud == 'wallet-api', exp > now<br/>- Kiểm tra có scope 'wallet:read'
    API-->>Taxi: 11. 200 OK: { balance: 500000, currency: "VND" }
    deactivate API
    Taxi-->>Alice: 12. Hiển thị màn hình Taxi: "Đã liên kết ví", Số dư: 500.000đ
    deactivate Taxi
    end

    %% GIAI ĐOẠN 5: JOB THANH TOÁN NỀN & TOKEN ROTATION
    rect rgb(248, 248, 255)
    Note over Taxi, API: Giai đoạn 6: Job thanh toán nền sau chuyến đi (Alice đã offline, Access Token đã hết hạn)
    Note over Taxi: Alice kết thúc chuyến đi (85.000đ)<br/>Alice đã đóng app / thoát session<br/>Access token cũ đã hết hạn (> 120s)<br/>Kích hoạt Per-user lock để chạy job
    Taxi->>AS: 13. POST /token (Basic Auth: client_id + secret)<br/>Body: grant_type=refresh_token & refresh_token=RT1
    activate AS
    Note over AS: Kiểm tra RT1 tồn tại, đúng client, chưa hết hạn<br/>Kiểm tra Reuse: replaced_by IS NULL (chưa từng bị xoay)<br/>Kiểm tra Consent của Alice vẫn còn hiệu lực<br/>Transaction nguyên tử: đánh dấu RT1 replaced_by = RT2, revoked_at = now<br/>Phát RT2 mới và JWT access_token mới
    AS-->>Taxi: 14. 200 OK: { access_token (JWT mới), refresh_token: RT2, expires_in: 120 }
    deactivate AS
    Note over Taxi: Cập nhật RT2 vào kho bảo mật

    Taxi->>API: 15. POST /wallet/charges<br/>Header: Authorization: Bearer <access_token mới><br/>Header: Idempotency-Key: trip_abc_123<br/>Body: { amount: 85000, trip_id: "trip_abc_123" }
    activate API
    Note over API: Thẩm định JWT: scope 'wallet:charge' & principal_type == 'user'<br/>Kiểm tra Idempotency-Key (đảm bảo trừ tiền đúng 1 lần)<br/>Trừ số dư: 500.000 - 85.000 = 415.000đ<br/>Tăng charge_count = charge_count + 1
    API-->>Taxi: 16. 200 OK: { status: "success", charge_id: "ch_001", new_balance: 415000 }
    deactivate API
    end
```

#### B. Luồng Reset Trạng Thái & Dữ Liệu Demo (1-Click Reset)

```mermaid
sequenceDiagram
    autonumber
    actor Demo as 👤 Người Thuyết Trình / Alice
    participant App as 🖥️ Taxi App UI (:4003)
    participant Taxi as 🚖 Taxi Server (:4002)
    participant AS as 🛡️ Wallet AS (:4000)
    participant API as 💰 Wallet API (:4001)

    rect rgb(255, 240, 245)
    Note over Demo, API: Luồng Reset Dữ Liệu & Trạng Thái Demo
    Demo->>App: 1. Bấm nút "🔄 Reset Dữ Liệu Demo"
    activate App
    App->>Taxi: 2. POST /api/demo/reset
    activate Taxi

    par Xóa token tại Taxi Server
        Taxi->>Taxi: Xóa session & refresh_tokens của Alice trong kho bảo mật
    and Reset dữ liệu tại Wallet AS
        Taxi->>AS: 3. POST /admin/reset
        activate AS
        Note over AS: Xóa dữ liệu bảng auth_codes, refresh_tokens, consents.<br/>Giữ nguyên users (Alice, Bob) & clients (taxi-web, taxi-m2m)
        AS-->>Taxi: 4. 200 OK { reset: true }
        deactivate AS
    and Reset dữ liệu tại Wallet API
        Taxi->>API: 5. POST /admin/reset
        activate API
        Note over API: Đặt lại số dư Alice = 500.000đ<br/>Đặt lại charge_count = 0<br/>Xóa bảng Idempotency-Keys
        API-->>Taxi: 6. 200 OK { reset: true }
        deactivate API
    end

    Taxi-->>App: 7. 200 OK { status: "reset_complete" }
    deactivate Taxi
    App->>App: Cập nhật UI: Trạng thái "Chưa liên kết ví", Số dư "--", Xóa log Inspector
    App-->>Demo: 8. Hiển thị thông báo "Đã reset toàn bộ dữ liệu demo sẵn sàng cho lượt chạy mới!"
    deactivate App
    end
```

---

## 2. Thiết kế Giao diện Demo (`Taxi App` `:4003`) & Bộ chỉnh TTL & Nút Reset

Để phục vụ trình bày và demo trực tiếp trên lớp, giao diện `Taxi App` (`http://localhost:4003`) được thiết kế thành **3 khu vực hiển thị đồng thời**:

1. **Cột trái — Màn hình Ứng dụng Taxi của Alice**:
   - Hiển thị trạng thái phiên đăng nhập của Alice trên Taxi (`Đang có phiên` / `Đã thoát app - Offline`).
   - Hiển thị trạng thái liên kết ví Wallet (`Chưa liên kết` / `Đã liên kết`), số dư ví hiện tại và bộ đếm số lần trừ tiền (`charge_count`) bên Wallet API.
   - Các nút thao tác:
     - **Liên kết ví Wallet**: Khởi chạy luồng Authorization Code + PKCE.
     - **Xem số dư**: Gọi Wallet API với access token hiện tại.
     - **Alice thoát app (Xóa phiên)**: Xóa session trên trình duyệt để giả lập Alice vắng mặt.
     - **Chạy Job Thanh Toán (85.000đ)**: Giả lập Taxi trừ tiền tự động bằng refresh token khi Alice offline.
     - **Gửi lại cùng Idempotency-Key**: Thử nghiệm tính bất biến idempotency (không bị trừ trùng tiền).
2. **Thanh công cụ trên cùng — Bộ điều khiển TTL & Nút Reset Demo**:
   - **Nút "🔄 Reset Dữ Liệu Demo" (Màu đỏ/cảnh báo nổi bật)**:
     - 1-click kích hoạt `POST http://localhost:4002/api/demo/reset`.
     - Xóa session và token của Alice trên Taxi Server.
     - Xóa sạch `consents`, `auth_codes`, `refresh_tokens` trên Wallet AS (`POST :4000/admin/reset`).
     - Khôi phục số dư ví Alice về `500.000đ`, `charge_count = 0` và xóa cache idempotency trên Wallet API (`POST :4001/admin/reset`).
     - Xóa sạch traffic log trên Live Protocol Inspector để người demo bắt đầu lượt trình diễn mới tức thì mà không cần khởi động lại 4 tiến trình Node.js.
   - **Bộ chỉnh TTL trực tiếp** (gọi sang `POST http://localhost:4000/admin/config` của Wallet AS):
     - `Auth Code TTL`: Mặc định chuẩn `60s` $\leftrightarrow$ nút chỉnh nhanh `3s` (để demo code hết hạn ngay lập tức).
     - `Access Token TTL`: Mặc định chuẩn `120s` $\leftrightarrow$ nút chỉnh nhanh `5s` (để demo access token hết hạn và kích hoạt refresh token trong job thanh toán mà không phải chờ 2 phút).
     - `Refresh Token TTL`: Mặc định chuẩn `604800s` (7 ngày) $\leftrightarrow$ chỉnh tùy ý.
   - Hiển thị đồng hồ đếm ngược thời hạn (`exp`) của `access_token` hiện tại.
3. **Cột phải — Live Protocol & Traffic Inspector**:
   - Luồng sự kiện thời gian thực (qua Server-Sent Events - SSE) ghi nhận từng bước giao tiếp giữa `Browser (Taxi App)` $\leftrightarrow$ `Taxi Server` $\leftrightarrow$ `Wallet AS` $\leftrightarrow$ `Wallet API`.
   - Mỗi bước hiển thị rõ: **Hướng gọi** (ví dụ `Taxi Server → Wallet AS`), **Method & URL**, **Status Code**, **Request Headers/Body**, **Response Headers/Body**, và **Các bước kiểm tra nội bộ tại AS/API**.
   - Tự động che (`redact`) các giá trị nhạy cảm thành dạng nhãn kèm mốc thời gian (ví dụ `[CODE_#1 @ 10:45:01]`, `[ACCESS_JWT_#1 exp=10:47:01]`, `[REFRESH_TOKEN_GEN_1]`, `[CLIENT_SECRET_REDACTED]`) để vừa an toàn vừa dễ theo dõi khi thuyết trình.

---

## 3. Thiết kế Database của Wallet AS & Dữ liệu Khởi tạo

- **Mật khẩu user (`Alice`, `Bob`) và `client_secret`**: Băm bằng `bcryptjs` (`cost = 10`) hoặc `argon2id`.
- **`authorization_code` và `refresh_token`**: Sinh ngẫu nhiên 32 bytes (`crypto.randomBytes(32).toString('base64url')`), trong DB chỉ lưu băm `SHA-256` hex để tra cứu và khóa dòng nguyên tử.

### Bảng dữ liệu trong SQLite (`wallet-as`)

1. **`users`**:
   - `id` (`u_alice`, `u_bob`), `username` (`alice@wallet.example`, `bob@wallet.example`), `password_hash`.
2. **`clients`**:
   - `client_id` (PK), `client_secret_hash`, `redirect_uri`, `allowed_grants` (JSON), `allowed_scopes` (JSON), `confidential` (INTEGER).
   - **2 client đăng ký sẵn**:
     - `taxi-web`: confidential, `redirect_uri = "http://localhost:4002/cb"`, `allowed_grants = ["authorization_code", "refresh_token"]`, `allowed_scopes = ["wallet:read", "wallet:charge", "offline_access"]`.
     - `taxi-m2m`: confidential, `redirect_uri = ""`, `allowed_grants = ["client_credentials"]`, `allowed_scopes = ["rates:read"]` *(dùng để kiểm tra tấn công chéo client ở `/token`)*.
3. **`consents`**:
   - `id`, `user_id`, `client_id`, `scope`, `granted_at`, `revoked_at`.
4. **`auth_codes`**:
   - `code_hash` (PK), `client_id`, `user_id`, `redirect_uri`, `scope`, `code_challenge`, `code_challenge_method`, `expires_at`, `used_at`, `issued_family_id`.
5. **`refresh_tokens`**:
   - `token_hash` (PK), `family_id`, `client_id`, `user_id`, `scope`, `expires_at`, `revoked_at`, `replaced_by`.

---

## 4. Contract Access Token (JWT ES256)

- **Header**:
  ```json
  {
    "alg": "ES256",
    "typ": "JWT",
    "kid": "<kid-tự-sinh-nạp-từ-env>"
  }
  ```
- **Payload**:
  ```json
  {
    "iss": "http://localhost:4000",
    "aud": "wallet-api",
    "sub": "u_alice",
    "client_id": "taxi-web",
    "scope": "wallet:read wallet:charge offline_access",
    "principal_type": "user",
    "iat": 1761100000,
    "exp": 1761100120
  }
  ```
- **Cấu hình TTL mặc định (có thể chỉnh nhanh trên UI khi demo)**:
  - Authorization Code: `60 giây`
  - Access Token: `120 giây`
  - Refresh Token: `7 ngày` (`604800 giây`)

---

## 5. Danh sách & Thứ tự Kiểm tra tại Wallet AS

### 5.1. Endpoint `/authorize` (`GET` & `POST`)

**Nguyên tắc cốt lõi**: Phải kiểm tra `client_id` và `redirect_uri` **trước tiên**. Nếu 1 trong 2 không hợp lệ, AS **hiện trang lỗi 400 trực tiếp tại AS và tuyệt đối không redirect** (tránh gửi code hoặc thông tin cho URI lạ). Chỉ khi cả hai hợp lệ mới redirect về `redirect_uri` kèm mã lỗi và giữ nguyên `state`.

| Thứ tự | Kiểm tra | Khi sai | Mã lỗi OAuth / HTTP | Tấn công bị chặn |
|---|---|---|---|---|
| **1** | `client_id` tồn tại trong bảng `clients` | **Hiện lỗi tại AS (`HTTP 400`)**, KHÔNG redirect | Trang lỗi AS (`invalid_client`) | Giả mạo client không tồn tại |
| **2** | `redirect_uri` có mặt và khớp **chính xác chuỗi** đã đăng ký của `client_id` | **Hiện lỗi tại AS (`HTTP 400`)**, KHÔNG redirect | Trang lỗi AS (`invalid_redirect_uri`) | Open Redirect & đánh cắp authorization code qua URI của kẻ tấn công |
| **3** | `response_type === "code"` | Redirect 302 về `redirect_uri?error=unsupported_response_type&state=...` | `unsupported_response_type` | Ép hạ cấp sang luồng không an toàn |
| **4** | `code_challenge` có mặt và `code_challenge_method === "S256"` | Redirect 302 về `redirect_uri?error=invalid_request&state=...` | `invalid_request` | Chặn bắt code trên trình duyệt (Auth Code Interception) hoặc hạ cấp PKCE |
| **5** | `scope` không rỗng và mọi scope nằm trong `allowed_scopes` của client | Redirect 302 về `redirect_uri?error=invalid_scope&state=...` | `invalid_scope` | Xin vượt quyền cho phép của client |
| **6** | Alice đăng nhập và bấm quyết định trên trang Consent | Nếu bấm **Từ chối**: Redirect 302 về `redirect_uri?error=access_denied&state=...` | `access_denied` | Cấp quyền trái ý muốn người dùng |

### 5.2. Endpoint `POST /token`

#### A. Xác thực Client chung (Bước 1–2)
1. Kiểm tra header `Authorization: Basic base64(client_id:client_secret)` với `client_secret_hash` trong DB $\rightarrow$ Sai trả `401 Unauthorized` kèm `{"error": "invalid_client"}`.
2. Kiểm tra `grant_type` (`authorization_code` hoặc `refresh_token`) $\rightarrow$ Sai trả `400 Bad Request` kèm `{"error": "unsupported_grant_type"}`.

#### B. Khi `grant_type=authorization_code` (Bước 3–10)
3. Có đủ `code`, `redirect_uri`, `code_verifier` $\rightarrow$ Thiếu trả `400 {"error": "invalid_request"}`.
4. Tra `SHA-256(code)` trong bảng `auth_codes` $\rightarrow$ Không tồn tại trả `400 {"error": "invalid_grant"}`.
5. **Kiểm tra Code Replay (RFC 6749 mục 4.1.2)**: Nếu `used_at IS NOT NULL` $\rightarrow$ **Thu hồi ngay lập tức** toàn bộ refresh token thuộc `issued_family_id` của code đó, rồi trả `400 {"error": "invalid_grant"}`.
6. Kiểm tra `now < expires_at` $\rightarrow$ Quá hạn trả `400 {"error": "invalid_grant"}`.
7. Kiểm tra `auth_code.client_id === authenticated_client.client_id` $\rightarrow$ Khác client (ví dụ `taxi-m2m` đem đổi code của `taxi-web`) trả `400 {"error": "invalid_grant"}`.
8. Kiểm tra `auth_code.redirect_uri === req.body.redirect_uri` $\rightarrow$ Lệch trả `400 {"error": "invalid_grant"}`.
9. Tính `BASE64URL(SHA-256(code_verifier))` và so sánh với `auth_code.code_challenge` $\rightarrow$ Lệch trả `400 {"error": "invalid_grant"}`.
10. **Transaction nguyên tử (`db.transaction`)**:
    - `UPDATE auth_codes SET used_at = ?, issued_family_id = ? WHERE code_hash = ? AND used_at IS NULL`.
    - Nếu `changes === 1`: phát JWT `access_token` và (nếu scope có `offline_access`) sinh `refresh_token` lưu hash vào bảng `refresh_tokens`.

#### C. Khi `grant_type=refresh_token` (Bước 3–10)
3. Có `refresh_token` $\rightarrow$ Thiếu trả `400 {"error": "invalid_request"}`.
4. Tra `SHA-256(refresh_token)` trong bảng `refresh_tokens` $\rightarrow$ Không tồn tại trả `400 {"error": "invalid_grant"}`.
5. Kiểm tra `token.client_id === authenticated_client.client_id` $\rightarrow$ Khác client (`taxi-m2m` dùng refresh token của `taxi-web`) trả `400 {"error": "invalid_grant"}`.
6. **Phát hiện Replay Refresh Token (Reuse Detection)**: Nếu `replaced_by IS NOT NULL` (token cũ đã xoay được đem dùng lại) $\rightarrow$ **Thu hồi toàn bộ family** (`UPDATE refresh_tokens SET revoked_at = ? WHERE family_id = ?`) và trả `400 {"error": "invalid_grant"}`.
7. Kiểm tra `revoked_at IS NULL` và `now < expires_at` $\rightarrow$ Sai trả `400 {"error": "invalid_grant"}`.
8. Kiểm tra bảng `consents` của `(user_id, client_id)` còn hiệu lực (`revoked_at IS NULL`) $\rightarrow$ Sai trả `400 {"error": "invalid_grant"}`.
9. Kiểm tra `scope` yêu cầu (nếu có) không vượt quá scope đã cấp ban đầu $\rightarrow$ Vượt trả `400 {"error": "invalid_scope"}`.
10. **Transaction xoay token (`db.transaction`)**:
    - Sinh `new_refresh_token` cùng `family_id`, chèn vào `refresh_tokens`.
    - Đánh dấu token cũ `replaced_by = new_hash, revoked_at = now`.
    - Trả về cặp `access_token` mới + `refresh_token` mới.

---

## 6. Kiểm tra tại Wallet API & Job Thanh Toán của Taxi

1. **Wallet API (`:4001`)**:
   - Lấy JWKS từ `http://localhost:4000/.well-known/jwks.json`, kiểm chữ ký `ES256`, `iss = http://localhost:4000`, `aud = wallet-api`, `exp > now`.
   - `GET /wallet/balance`: cần scope `wallet:read`.
   - `POST /wallet/charges`: cần scope `wallet:charge` và `principal_type === "user"`. Kiểm tra `Idempotency-Key` để đảm bảo mỗi chuyến đi chỉ bị trừ tiền **đúng 1 lần** và tăng bộ đếm `charge_count`.
2. **Taxi Server (`:4002`)**:
   - Dùng `openid-client` để tạo URL `/authorize` kèm `state` + `code_challenge (S256)` và đổi code lấy token tại `/cb`.
   - Lưu `refresh_token` trong kho server tách khỏi log.
   - Khi chạy **Job Thanh Toán** (lúc Alice đã thoát phiên và `access_token` đã hết hạn): dùng per-user lock để gọi refresh tuần tự, lấy `access_token` mới và gọi `POST /wallet/charges` kèm `Idempotency-Key`.

---

## 7. Danh sách 9 Kịch bản trong Script Tấn Công (`attack-suite/run-attacks.js`)

| Mã | Kịch bản tấn công | Endpoint | Kết quả kỳ vọng (Hardened) |
|---|---|---|---|
| **1** | `redirect_uri` không đăng ký (`http://evil.example/cb`) | `GET /authorize` | `400 Bad Request` tại AS (không redirect) |
| **2** | Thiếu `code_challenge` (hoặc `method != S256`) | `GET /authorize` | `302` redirect về client kèm `error=invalid_request` & giữ nguyên `state` |
| **3** | Xin `scope` không được phép (`wallet:admin`) | `GET /authorize` | `302` redirect về client kèm `error=invalid_scope` & giữ nguyên `state` |
| **4** | Sai `client_secret` | `POST /token` | `401 Unauthorized`, `{"error": "invalid_client"}` |
| **5** | Sai `code_verifier` | `POST /token` | `400 Bad Request`, `{"error": "invalid_grant"}` |
| **6** | Đổi `code` bằng client khác (`taxi-m2m` đổi code của `taxi-web`) | `POST /token` | `400 Bad Request`, `{"error": "invalid_grant"}` |
| **7** | Đổi `code` đã hết hạn | `POST /token` | `400 Bad Request`, `{"error": "invalid_grant"}` |
| **8** | Dùng lại `code` lần 2 (Code Replay) + thử dùng token đã cấp từ code đó | `POST /token` | `400 Bad Request`, `{"error": "invalid_grant"}` và token đã cấp bị thu hồi |
| **9** | Replay `refresh_token` cũ đã xoay & Refresh bằng client khác (`taxi-m2m`) | `POST /token` | `400 Bad Request`, `{"error": "invalid_grant"}` và cả family bị thu hồi khi replay |
