# Đặc Tả Kỹ Thuật: Sequence Diagram Luồng Chuẩn & Reset Demo OAuth2

Tài liệu này mô tả chi tiết biểu đồ tuần tự (Sequence Diagram) và các cơ chế bảo mật trao đổi dữ liệu giữa **4 thành phần** trong hệ thống ủy quyền OAuth2 giữa dịch vụ Taxi và ví điện tử Wallet (Block 5).

---

## 1. Bốn Thành Phần Tham Gia

| Thành phần | Vai trò OAuth2 | Địa chỉ / Port | Trách nhiệm bảo mật |
|---|---|---|---|
| **Trình duyệt của Alice** | User-Agent / Resource Owner | Web Browser | Tương tác trực tiếp với người dùng. Nhập mật khẩu ví trên trang của AS. Tuyệt đối **không lưu trữ hay nhận** `client_secret`, `access_token`, `refresh_token`. |
| **Taxi Server** | Confidential Client (Backend) | `http://localhost:4002` | Lưu giữ an toàn `client_secret` và kho lưu trữ `refresh_token`. Sinh PKCE (`code_verifier`, `code_challenge`) và `state` chống CSRF. Gọi đổi token trực tiếp qua kênh an toàn (back-channel). |
| **Wallet AS** | Authorization Server | `http://localhost:4000` | Xác thực Alice, hiển thị màn hình cấp quyền (Consent), kiểm tra điều kiện PKCE, sinh mã Authorization Code ngắn hạn (60s), phát hành cặp `access_token` (JWT ES256) và `refresh_token`. Cung cấp endpoint công khai `/.well-known/jwks.json`. |
| **Wallet API** | Resource Server | `http://localhost:4001` | Quản lý tài nguyên số dư (`GET /wallet/balance`) và giao dịch trừ tiền (`POST /wallet/charges`). Thẩm định chữ ký JWT ES256 **offline** thông qua JWKS của Wallet AS. Đảm bảo tính bất biến giao dịch qua `Idempotency-Key`. |

---

## 2. Nguyên Tắc Phân Định Kênh Trao Đổi (Channels)

- **Front-channel (Kênh phía trước - Đường nét đứt trên biểu đồ)**:
  - Trao đổi gián tiếp thông qua trình duyệt của Alice (URL redirects `302`, form POST).
  - Bất kỳ ai kiểm soát hoặc theo dõi trình duyệt (network proxy, browser extension, attacker) đều có thể thấy dữ liệu đi qua kênh này.
  - *Dữ liệu chỉ bao gồm*: `code_challenge`, `state`, `authorization_code` (sống 60s, chỉ dùng được 1 lần kèm `verifier`).
  - *Tuyệt đối cấm*: `client_secret`, `access_token`, `refresh_token`.
- **Back-channel (Kênh phía sau - Đường nét liền trên biểu đồ)**:
  - Trao đổi trực tiếp server-to-server (`Taxi Server ↔ Wallet AS`, `Taxi Server ↔ Wallet API`).
  - Trình duyệt và người dùng bên ngoài hoàn toàn không thấy và không thể can thiệp luồng dữ liệu này.
  - Sử dụng HTTP Basic Auth với `client_secret` để xác thực định danh của Taxi Server.

---

## 3. Sequence Diagram 1: Luồng Chuẩn Liên Kết Ví (Authorization Code + PKCE)

Biểu đồ mô tả quy trình từ lúc Alice bấm nút liên kết ví trên ứng dụng Taxi, đăng nhập và ủy quyền trên Wallet AS, cho đến khi Taxi Server nhận token và hiển thị số dư ví.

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
    Note over Taxi: Sinh state (chuỗi ngẫu nhiên chống CSRF)<br/>Sinh code_verifier (ngẫu nhiên 32 bytes URL-safe)<br/>Tính: code_challenge = BASE64URL(SHA-256(verifier))<br/>Lưu state & code_verifier vào session server của Alice
    Taxi-->>Alice: 2. 302 Redirect tới Wallet AS /authorize
    deactivate Taxi
    end

    %% GIAI ĐOẠN 2: AUTHORIZE & CONSENT TẠI WALLET AS
    rect rgb(255, 250, 240)
    Note over Alice, AS: Giai đoạn 2: Xác thực & Cấp quyền tại AS (Front-channel)
    Alice->>AS: 3. GET /authorize?client_id=taxi-web&redirect_uri=http://localhost:4002/cb&scope=wallet:read+wallet:charge+offline_access&state=xyz&code_challenge=E9Mr...&code_challenge_method=S256
    activate AS
    Note over AS: Kiểm tra 1: client_id có trong danh sách clients?<br/>Kiểm tra 2: redirect_uri khớp chính xác chuỗi đăng ký?<br/>(Nếu sai 1 trong 2: hiện lỗi 400 tại AS, KHÔNG redirect)<br/>Kiểm tra 3: response_type === 'code'<br/>Kiểm tra 4: method === 'S256' và có code_challenge<br/>Kiểm tra 5: scope hợp lệ với client
    AS-->>Alice: 4. Hiển thị Form Đăng nhập & Màn hình Consent
    Alice->>AS: 5. Nhập password ví & bấm "Đồng ý ủy quyền" (POST /login & /consent)
    Note over AS: Ghi nhận bản ghi consent vào database<br/>Sinh mã authorization_code ngẫu nhiên (C1, sống 60s)<br/>Lưu DB: SHA-256(C1) + client_id + redirect_uri + user_id + scope + challenge
    AS-->>Alice: 6. 302 Redirect về redirect_uri: http://localhost:4002/cb?code=C1&state=xyz
    deactivate AS
    end

    %% GIAI ĐOẠN 3: CALLBACK & ĐỔI TOKEN
    rect rgb(245, 255, 245)
    Note over Alice, Taxi: Giai đoạn 3: Taxi nhận Callback & kiểm tra CSRF
    Alice->>Taxi: 7. GET /cb?code=C1&state=xyz
    activate Taxi
    Note over Taxi: Kiểm tra: state từ query === state lưu trong session của Alice?<br/>(Ngăn chặn kẻ tấn công lừa mở callback gắn ví người khác)

    Note over Taxi, AS: Giai đoạn 4: Đổi Code lấy Token (Back-channel trực tiếp)
    Taxi->>AS: 8. POST /token<br/>Header: Authorization: Basic base64(client_id:client_secret)<br/>Body: grant_type=authorization_code & code=C1 & code_verifier=dBjf... & redirect_uri=http://localhost:4002/cb
    activate AS
    Note over AS: Thẩm định nguyên tử trong Database Transaction:<br/>1. Xác thực Basic Auth: client_id & client_secret_hash<br/>2. Tra cứu SHA-256(code): kiểm tra code còn hạn (< 60s)<br/>3. Kiểm tra code chưa dùng: used_at IS NULL<br/>4. Đối chiếu client_id & redirect_uri khớp bản ghi lúc cấp<br/>5. Tính SHA-256(code_verifier) đối chiếu khớp code_challenge<br/>6. Đánh dấu used_at = now, phát hành tokens
    AS-->>Taxi: 9. 200 OK: { access_token: "jwt.es256...", token_type: "Bearer", expires_in: 120, refresh_token: "rt_random_string..." }
    deactivate AS
    Note over Taxi: Lưu trữ refresh_token và access_token vào kho an toàn<br/>(Tách biệt hoàn toàn khỏi log hệ thống)
    end

    %% GIAI ĐOẠN 4: ĐỌC SỐ DƯ TẠI RESOURCE SERVER
    rect rgb(255, 245, 245)
    Note over Taxi, API: Giai đoạn 5: Gọi Wallet API đọc số dư ví (Back-channel)
    Taxi->>API: 10. GET /wallet/balance<br/>Header: Authorization: Bearer <access_token>
    activate API
    Note over API: Thẩm định JWT ES256 Offline:<br/>- Lấy JWKS từ http://localhost:4000/.well-known/jwks.json (có cache)<br/>- Kiểm tra chữ ký số ES256 bằng public key có kid khớp<br/>- Kiểm tra iss === 'http://localhost:4000', aud === 'wallet-api'<br/>- Kiểm tra exp > now<br/>- Kiểm tra token chứa scope 'wallet:read'
    API-->>Taxi: 11. 200 OK: { balance: 500000, currency: "VND", user_id: "u_alice" }
    deactivate API
    Taxi-->>Alice: 12. Hiển thị giao diện Taxi: "Đã liên kết ví thành công!", Số dư: 500.000đ
    deactivate Taxi
    end
```

---

## 4. Sequence Diagram 2: Job Thanh Toán Nền & Token Rotation (Alice Vắng Mặt)

Biểu đồ mô tả quy trình sau khi chuyến đi kết thúc, Alice đã đóng ứng dụng hoặc thoát phiên (`Offline`), và `access_token` cũ đã hết hạn (`> 120s`). Hệ thống thực hiện xoay vòng `refresh_token` và thanh toán tự động đúng 1 lần.

```mermaid
sequenceDiagram
    autonumber
    actor Alice as 👤 Alice (Đã Offline)
    participant Taxi as 🚖 Taxi Server (:4002)
    participant AS as 🛡️ Wallet AS (:4000)
    participant API as 💰 Wallet API (:4001)

    Note over Alice, API: Bối cảnh: Alice đã hoàn thành chuyến xe (85.000đ), đã đóng app.<br/>access_token ban đầu đã quá 120 giây (hết hạn).<br/>Taxi Server kích hoạt Job Thanh toán nền theo cơ chế khóa tuần tự (Per-user Lock).

    rect rgb(248, 248, 255)
    Note over Taxi, AS: Bước 1: Xoay vòng Refresh Token (Refresh Token Rotation)
    Taxi->>AS: 1. POST /token<br/>Header: Authorization: Basic base64(client_id:client_secret)<br/>Body: grant_type=refresh_token & refresh_token=RT1
    activate AS
    Note over AS: Thẩm định nguyên tử trong Database Transaction:<br/>1. Xác thực Basic Auth: client_id & client_secret<br/>2. Tra cứu SHA-256(RT1): kiểm tra tồn tại và còn hạn (7 ngày)<br/>3. Kiểm tra Reuse Detection: replaced_by IS NULL<br/>   (Nếu token đã bị thay thế mà vẫn dùng lại: THU HỒI TOÀN BỘ FAMILY)<br/>4. Kiểm tra consent của Alice vẫn còn hiệu lực (chưa bị gỡ)<br/>5. Cập nhật RT1: replaced_by = RT2_hash, revoked_at = now<br/>6. Sinh cặp token mới: JWT access_token mới + RT2 mới
    AS-->>Taxi: 2. 200 OK: { access_token: "jwt_es256_moi...", refresh_token: "RT2", expires_in: 120 }
    deactivate AS
    Note over Taxi: Cập nhật RT2 và access_token mới vào kho lưu trữ bí mật

    Note over Taxi, API: Bước 2: Trừ tiền tự động kèm Idempotency-Key
    Taxi->>API: 3. POST /wallet/charges<br/>Header: Authorization: Bearer <access_token mới><br/>Header: Idempotency-Key: trip_alice_20261022_001<br/>Body: { amount: 85000, trip_id: "trip_alice_20261022_001", description: "Cước chuyến đi" }
    activate API
    Note over API: Thẩm định JWT offline: scope 'wallet:charge' & principal_type === 'user'<br/>Kiểm tra Idempotency-Key trong bảng processed_charges:<br/>- Chưa từng xử lý key này: thực hiện trừ số dư (500k - 85k = 415k),<br/>  tăng charge_count = charge_count + 1, lưu Idempotency-Key vào DB.<br/>- Đã từng xử lý: trả lại kết quả giao dịch cũ, KHÔNG trừ tiền lần 2.
    API-->>Taxi: 4. 200 OK: { status: "success", charge_id: "ch_9876", new_balance: 415000, charge_count: 1 }
    deactivate API
    Note over Taxi: Job thanh toán thành công, ghi nhận lịch sử giao dịch
    end
```

---

## 5. Sequence Diagram 3: Luồng Reset Trạng Thái & Dữ Liệu Demo (1-Click Reset)

Để phục vụ giảng viên và hội đồng kiểm tra demo nhiều lần mà không phải khởi động lại các server Node.js hoặc xóa DB thủ công, giao diện tích hợp nút **Reset Dữ Liệu Demo**:

```mermaid
sequenceDiagram
    autonumber
    actor Demo as 👤 Người Thuyết Trình / Giảng Viên
    participant App as 🖥️ Taxi App UI (:4003)
    participant Taxi as 🚖 Taxi Server (:4002)
    participant AS as 🛡️ Wallet AS (:4000)
    participant API as 💰 Wallet API (:4001)

    rect rgb(255, 240, 245)
    Note over Demo, API: Luồng 1-Click Reset Toàn Bộ Trạng Thái & Dữ Liệu Demo
    Demo->>App: 1. Bấm nút "🔄 Reset Dữ Liệu Demo" (Thanh công cụ)
    activate App
    App->>Taxi: 2. POST /api/demo/reset
    activate Taxi

    par 1. Dọn dẹp cục bộ tại Taxi Server
        Taxi->>Taxi: Xóa session và toàn bộ token (access_token, refresh_token) của Alice
    and 2. Reset dữ liệu tại Wallet AS
        Taxi->>AS: 3. POST /admin/reset
        activate AS
        Note over AS: Xóa toàn bộ bản ghi trong bảng auth_codes, refresh_tokens, consents.<br/>Giữ nguyên người dùng mẫu (Alice, Bob) và clients (taxi-web, taxi-m2m).
        AS-->>Taxi: 4. 200 OK { reset: true }
        deactivate AS
    and 3. Reset dữ liệu tại Wallet API
        Taxi->>API: 5. POST /admin/reset
        activate API
        Note over API: Đặt lại số dư ví của Alice về 500.000đ.<br/>Đặt lại bộ đếm trừ tiền charge_count = 0.<br/>Xóa sạch bảng Idempotency-Keys đã ghi nhận.
        API-->>Taxi: 6. 200 OK { reset: true }
        deactivate API
    end

    Taxi-->>App: 7. 200 OK { status: "reset_complete" }
    deactivate Taxi
    App->>App: Cập nhật lại UI:<br/>- Trạng thái ví: "Chưa liên kết"<br/>- Số dư: "--"<br/>- Xóa sạch danh sách sự kiện trên Live Protocol Inspector
    App-->>Demo: 8. Hiển thị thông báo Toast: "Đã reset sạch sẽ, sẵn sàng cho lượt chạy mới!"
    deactivate App
    end
```

---

## 6. Tổng Kết Các Chốt Chặn An Ninh Đối Chiếu Với 9 Kịch Bản Tấn Công

| Chốt chặn kiểm tra | Vị trí thực hiện | Kênh truyền | Kịch bản tấn công bị chặn đứng |
|---|---|---|---|
| **Khớp chính xác `redirect_uri`** | Wallet AS (`/authorize`) | Front-channel | **Kịch bản 1**: Đăng ký URI giả mạo (`evil.example/cb`) để cướp Authorization Code. AS báo lỗi 400 tại chỗ, không redirect. |
| **Bắt buộc PKCE `S256`** | Wallet AS (`/authorize` & `/token`) | Front & Back | **Kịch bản 2 & 5**: Thiếu challenge hoặc kẻ tấn công trên thiết bị lấy được code nhưng không có `code_verifier`. |
| **Kiểm tra Scope** | Wallet AS (`/authorize`) | Front-channel | **Kịch bản 3**: Client xin vượt quyền (`wallet:admin`), AS từ chối cấp quyền. |
| **Xác thực Client Secret** | Wallet AS (`/token`) | Back-channel | **Kịch bản 4**: Client lạ hoặc nhập sai mật mã bí mật bị từ chối với `401 invalid_client`. |
| **Gắn kết Code với Client** | Wallet AS (`/token`) | Back-channel | **Kịch bản 6**: Client khác (`taxi-m2m`) lấy trộm code của `taxi-web` đem đi đổi token sẽ bị từ chối. |
| **Kiểm tra Hạn Code (60s)** | Wallet AS (`/token`) | Back-channel | **Kịch bản 7**: Code quá hạn 60 giây bị từ chối với `400 invalid_grant`. |
| **Atomic Code Single-Use** | Wallet AS (`/token`) | Back-channel | **Kịch bản 8**: Code Replay (dùng code lần 2) bị phát hiện tức thì; toàn bộ token đã cấp từ code đó bị thu hồi khẩn cấp. |
| **Reuse Detection & Rotation** | Wallet AS (`/token`) | Back-channel | **Kịch bản 9**: Replay refresh token cũ đã xoay bị phát hiện qua `replaced_by IS NOT NULL`; toàn bộ họ token (family) bị vô hiệu hóa. |
