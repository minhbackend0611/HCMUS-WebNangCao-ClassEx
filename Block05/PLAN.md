# Kế Hoạch Hiện Thực & Quyết Định Thiết Kế: Ủy Quyền OAuth2 Giữa Taxi và Wallet

Tài liệu này tổng hợp toàn diện các quyết định về kiến trúc (**Architecture**), ngăn xếp công nghệ (**Tech Stack**), và chiến thuật an ninh (**Security Tactics**) được chốt giữa nhóm phát triển và coding agent trước và trong quá trình hiện thực dự án theo đề bài (`Bài tập Block 5_ Ủy quyền OAuth2 giữa Taxi và Wallet.pdf`) và tài liệu học liệu (`Bảo mật API_ server-to-server, JWT và OAuth2.html`).

---

## 1. Ngăn Xếp Công Nghệ (Tech Stack Selection)

| Hạng mục | Công nghệ lựa chọn | Phiên bản | Lý do kỹ thuật & Quyết định thiết kế |
|---|---|---|---|
| **Runtime & Ngôn ngữ** | Node.js (ECMAScript Modules) | `v20+` / `v24` | Hỗ trợ chuẩn `import/export`, tích hợp sẵn Web Crypto API (`crypto.subtle`, `crypto.randomBytes`), `fetch()` native và luồng xử lý bất đồng bộ. |
| **Web Server Framework** | `express` | `^5.3.0` | Nhẹ, linh hoạt, hỗ trợ định tuyến middleware rõ ràng cho cả 4 tiến trình độc lập. |
| **Cơ sở dữ liệu** | `better-sqlite3` | `12.11.1` | Hỗ trợ SQLite nhúng với **WAL mode** (Write-Ahead Logging) và **Atomic Transactions đồng bộ** (`db.transaction(...)`). Cực kỳ quan trọng để đảm bảo tính nguyên tử khi đánh dấu `used = 1` cho authorization code và xoay refresh token, loại bỏ hoàn toàn nguy cơ race condition. |
| **Mã hóa & JWT** | `jose` | `^6.2.13` | Thư viện chuẩn công nghiệp cho Jose/JWT/JWKS. Hỗ trợ tạo và thẩm định chữ ký số bất đối xứng **`ES256`** (ECDSA P-256 curve) chuẩn RFC 7515, tự động quản lý `kid` và xuất định dạng JWKS (`/.well-known/jwks.json`). |
| **Băm mật khẩu & secret** | `bcryptjs` | `^3.0.3` | Băm mật khẩu người dùng (`Alice`, `Bob`) và `client_secret` với salt động an toàn, chống trích xuất dữ liệu thô từ database. |
| **Giao tiếp thời gian thực** | Server-Sent Events (SSE) | Native HTTP | Truyền trực tiếp gói tin traffic HTTP (đã qua bộ lọc redact) từ backend về Live Protocol Inspector trên Browser mà không cần polling hay phụ thuộc WebSocket phức tạp. |
| **Giao diện & Trực quan** | Vanilla HTML5 / CSS3 / SVG | Pure standard | Giao diện Light Mode sang trọng, hiển thị sơ đồ tuần tự động (SVG Sequence Diagram 5 cột Actor: User, Taxi Server, Wallet AS, Wallet API, Hacker). |

---

## 2. Kiến Trúc 4 Tiến Trình Độc Lập & Phân Định Kênh Giao Tiếp

Hệ thống được tách bạch thành 4 dịch vụ độc lập chạy trên 4 cổng mạng riêng biệt:

```mermaid
graph TB
    subgraph Browser["💻 Trình Duyệt Alice / Frontend (:4003)"]
        UI["Taxi App UI & Simulator"]
        Inspector["Live Sequence Diagram & Inspector"]
    end

    subgraph TaxiSide["🚖 Taxi System (:4002)"]
        TaxiServer["Taxi Server (Confidential Client)"]
        TokenStore[("Server Token Store<br/>Tách khỏi session/log")]
    end

    subgraph WalletSide["🛡️ Wallet System (:4000, :4001)"]
        WalletAS["Wallet AS (:4000)<br/>OAuth2 Authorization Server"]
        WalletAPI["Wallet API (:4001)<br/>Resource Server"]
        WalletDB[("SQLite WAL DB<br/>clients, auth_codes,<br/>consents, refresh_tokens")]
    end

    subgraph AttackerSide["🥷 Kẻ Tấn Công (Attack Suite)"]
        AttackScript["Script Tấn Công 9 Ca<br/>Baseline vs Hardened"]
    end

    UI -.->|"Front-channel: Redirect /auth/start"| TaxiServer
    TaxiServer -.->|"Front-channel: 302 Redirect /authorize"| UI
    UI -.->|"Front-channel: GET /authorize, POST /consent"| WalletAS
    WalletAS -.->|"Front-channel: 302 /cb?code=C1"| UI
    UI -.->|"Front-channel: GET /cb?code=C1"| TaxiServer

    TaxiServer ===|"Back-channel: POST /token (Basic Auth)"| WalletAS
    TaxiServer ===|"Back-channel: Bearer JWT"| WalletAPI
    WalletAPI -.->|"Offline JWKS Cache"| WalletAS

    AttackScript ==>|"Gọi trực tiếp HTTP"| WalletAS
    WalletAS --> WalletDB
    TaxiServer --> TokenStore
```

### Phân định Front-channel vs Back-channel
1. **Front-channel (Đường nét đứt trên sơ đồ)**:
   - Đi qua trình duyệt người dùng (User-Agent): các bước điều hướng 302, hiển thị màn hình đăng nhập, consent.
   - **Ranh giới an ninh**: Môi trường không tin cậy (kẻ tấn công có thể nghe lén qua history, proxy mạng công cộng, hoặc malware/extension).
   - **Quy tắc vàng**: Tuyệt đối **không truyền `client_secret`**, **không trả trực tiếp `access_token` hay `refresh_token`** qua front-channel (bỏ hoàn toàn Implicit Flow theo RFC 9700 BCP).
2. **Back-channel (Đường nét liền trên sơ đồ)**:
   - Trao đổi trực tiếp server-to-server giữa Taxi Server, Wallet AS và Wallet API qua giao thức HTTPS/mạng nội bộ tin cậy.
   - Dùng để: đổi code lấy token (`POST /token`), refresh token, gọi API trừ tiền (`POST /wallet/charges`).
   - Xác thực client bằng HTTP Basic Auth với `client_secret` được băm bảo vệ.

---

## 3. Quyết Định Thiết Kế & Hợp Đồng Dữ Liệu (Contracts)

### 3.1. Hợp đồng Access Token (JWT ES256)
- **Thuật toán ký**: `ES256` (ECDSA sử dụng đường cong P-256 và SHA-256).
- **Header JWT**:
  ```json
  {
    "alg": "ES256",
    "typ": "JWT",
    "kid": "wallet-as-key-xxxx"
  }
  ```
- **Payload Claims (Bắt buộc theo đề bài)**:
  ```json
  {
    "iss": "http://localhost:4000",
    "aud": "wallet-api",
    "sub": "u_alice",
    "client_id": "taxi-web",
    "scope": "wallet:read wallet:charge offline_access",
    "principal_type": "user",
    "iat": 1793198000,
    "exp": 1793198120
  }
  ```
- **Ý nghĩa các trường an ninh**:
  - `iss`: Ngăn chặn tấn công **AS Mix-Up (RFC 9207)**; Resource Server chỉ chấp nhận token phát hành từ Wallet AS chính danh.
  - `aud`: Giới hạn phạm vi sử dụng cho `wallet-api`; ngăn việc đem token này gọi sang các dịch vụ khác.
  - `principal_type`: Nhận giá trị `'user'` (khi cấp qua Authorization Code) hoặc `'client'` (khi cấp qua Client Credentials). Wallet API bắt buộc `principal_type === 'user'` mới cho phép trừ tiền ví (`POST /wallet/charges`).
  - `exp`: Thời gian sống ngắn (120 giây trong môi trường lab) để giới hạn cửa sổ rủi ro nếu token bị lộ.

### 3.2. Cấu hình Thời Gian Sống (TTL)
- **Authorization Code TTL**: 60 giây (hỗ trợ nút chỉnh nhanh xuống 3 giây để demo hết hạn).
- **Access Token TTL**: 120 giây (hỗ trợ nút chỉnh nhanh xuống 5 giây để demo refresh).
- **Refresh Token TTL**: 7 ngày (lưu dạng băm SHA-256 trong DB, hỗ trợ xoay vòng và thu hồi).

---

## 4. Chiến Thuật Bảo Mật 10 Lớp Được Lựa Chọn

### Lớp 1: Bắt buộc PKCE với phương thức S256 (RFC 7636 & RFC 9700)
- **Chiến thuật**: Taxi Server sinh chuỗi ngẫu nhiên cryptographically secure `code_verifier` (43–128 ký tự URL-safe), tính toán:
  $$\text{code\_challenge} = \text{BASE64URL}(\text{SHA-256}(\text{code\_verifier}))$$
- **Tại `/authorize`**: AS bắt buộc phải có `code_challenge` và `code_challenge_method === 'S256'`. Nếu thiếu hoặc dùng `plain`, từ chối ngay lập tức bằng `302 /cb?error=invalid_request`.
- **Tại `/token`**: AS tính lại $\text{SHA-256}(\text{code\_verifier})$ từ tham số client gửi lên và đối chiếu với challenge đã lưu. Nếu sai lệch, trả về `400 invalid_grant`.
- **Mục tiêu**: Ngăn chặn tuyệt đối app độc hoặc kẻ tấn công trên mạng chặn bắt được mã `code` nhưng không có `code_verifier` thì không thể đổi lấy token.

### Lớp 2: Kiểm tra Whitelist `redirect_uri` Chính Xác 100% (RFC 6749 10.6)
- **Chiến thuật**: So khớp chuỗi chính xác (Exact String Matching) giữa `redirect_uri` gửi lên và danh sách đã đăng ký của client (`http://localhost:4002/cb`).
- **Hành vi an toàn**: Nếu `client_id` không tồn tại hoặc `redirect_uri` không hợp lệ, **AS báo lỗi HTTP 400 trực tiếp tại chỗ trên trang của mình, tuyệt đối KHÔNG chuyển hướng (No Redirect)**.
- **Mục tiêu**: Loại bỏ triệt để tấn công **Open Redirect** và rò rỉ mã code sang máy chủ của kẻ tấn công (`evil.example`).

### Lớp 3: Kiểm soát Scope theo Nguyên Tắc Đặc Quyền Tối Thiểu (Least Privilege)
- **Chiến thuật**: Client đăng ký danh mục scope hợp lệ:
  - `taxi-web`: `wallet:read`, `wallet:charge`, `offline_access`.
  - `taxi-m2m`: chỉ có `rates:read`.
- **Hành vi an toàn**: Bất kỳ yêu cầu nào chứa scope lạ (ví dụ `wallet:admin`) đều bị từ chối bằng `302 /cb?error=invalid_scope`.

### Lớp 4: Xác thực Client Nghiêm Ngặt qua HTTP Basic Auth (RFC 6749 2.3.1)
- **Chiến thuật**: `taxi-web` và `taxi-m2m` là Confidential Clients. Khi gọi `/token`, bắt buộc gửi header `Authorization: Basic base64(client_id:client_secret)`.
- **Hành vi an toàn**: Secret lưu trong DB dưới dạng hash bcrypt. Sai secret hoặc thiếu header bị trả về `401 Unauthorized` (`invalid_client`).

### Lớp 5: Ràng buộc Client ID với Authorization Code
- **Chiến thuật**: Khi lưu Authorization Code trong DB, gắn chặt với `client_id` đã yêu cầu lúc `/authorize`.
- **Hành vi an toàn**: Khi gọi `/token`, AS kiểm tra Client ID xác thực trong HTTP Basic Auth phải trùng khớp với Client ID đã cấp code. Nếu `taxi-m2m` dùng trộm code của `taxi-web`, AS trả về `400 invalid_grant`.

### Lớp 6: Mã Ủy Quyền Một Lần & Chống Code Replay (RFC 6749 4.1.2)
- **Chiến thuật**: Dùng transaction nguyên tử SQLite:
  ```sql
  UPDATE auth_codes SET used = 1 WHERE code_hash = ? AND used = 0;
  ```
  Nếu số dòng cập nhật $= 0$, code không tồn tại hoặc đã bị sử dụng!
- **Hành vi an toàn (Code Replay Mitigation)**: Khi phát hiện code đã dùng bị gọi lại, AS lập tức từ chối `400 invalid_grant` **VÀ thu hồi khẩn cấp toàn bộ Access Token và Refresh Token đã phát hành từ mã code đó**.

### Lớp 7: Xoay Vòng Refresh Token & Phát Hiện Tái Sử Dụng (Reuse Detection)
- **Chiến thuật**: Mỗi khi gọi `grant_type=refresh_token`:
  1. Đánh dấu token cũ là đã thu hồi (`revoked_at = NOW`).
  2. Phát hành token mới trong cùng `family_id` (`replaced_by = new_token_id`).
- **Hành vi an toàn (Reuse Detection)**: Nếu một refresh token cũ đã bị thu hồi xuất hiện trở lại, AS kết luận token đã bị rò rỉ $\rightarrow$ **Lập tức thu hồi toàn bộ Family Token** (hủy luôn token mới nhất), buộc người dùng phải xác thực lại.

### Lớp 8: Phân biệt Quyền Thực Thể (Principal Type Enforcement)
- **Chiến thuật**: Gán claim `principal_type: "user"` cho luồng người dùng và `principal_type: "client"` cho luồng M2M.
- **Hành vi an toàn**: Wallet API tại route trừ tiền `POST /wallet/charges` kiểm tra đồng thời:
  1. Scope phải có `wallet:charge`.
  2. `principal_type` bắt buộc phải là `"user"`.
  Client M2M chỉ có `principal_type="client"` nên kể cả có giả mạo scope cũng bị Wallet API chặn `403 Forbidden`.

### Lớp 9: Chống Trừ Tiền Trùng Lặp bằng Idempotency-Key
- **Chiến thuật**: Mỗi request trừ tiền từ Taxi Server phải kèm header `Idempotency-Key: <unique_uuid>`.
- **Hành vi an toàn**: Wallet API lưu kết quả xử lý trong bảng `idempotent_keys`. Nếu nhận lại key trùng lặp, trả về nguyên vẹn kết quả cũ mà không thực hiện trừ tiền lần 2 và không tăng bộ đếm giao dịch.

### Lớp 10: Quản Lý Khóa Bất Đối Xứng & JWKS Động
- **Chiến thuật**: Khóa riêng tư ECDSA P-256 (`private.pem`) chỉ nằm duy nhất tại Wallet AS. Khóa công khai được công bố qua `http://localhost:4000/.well-known/jwks.json`.
- **Hành vi an toàn**: Wallet API nạp và cache JWKS để thẩm định JWT offline. Không cần chia sẻ shared secret, loại bỏ rủi ro lộ khóa đối xứng.

---

## 5. Danh Sách 9 Kịch Bản Tấn Công Bắt Buộc

| STT | Tên Kịch Bản Tấn Công | Endpoint Thử Nghiệm | Kỳ Vọng Chế Độ Baseline (Trước Gia Cố) | Kỳ Vọng Chế Độ Hardened (Sau Gia Cố) |
|---|---|---|---|---|
| **1** | `redirect_uri` không đăng ký (`http://evil.example/cb`) | `GET /authorize` | Chuyển hướng 302 sang URI lạ (Lộ code cho Hacker) | **400 Bad Request** tại chỗ (`invalid_redirect_uri`), tuyệt đối không redirect |
| **2** | Thiếu PKCE `code_challenge` | `GET /authorize` | 200 OK (Chấp nhận request bỏ qua PKCE) | **302 Redirect** về callback kèm `error=invalid_request` & giữ `state` |
| **3** | Xin scope ngoài danh mục (`wallet:admin`) | `GET /authorize` | 200 OK (Không kiểm tra danh mục scope) | **302 Redirect** về callback kèm `error=invalid_scope` & giữ `state` |
| **4** | Sai `client_secret` tại `/token` | `POST /token` | Chấp nhận hoặc báo lỗi không chuẩn | **401 Unauthorized** (`invalid_client`) |
| **5** | Sai `code_verifier` (PKCE mismatch) | `POST /token` | Cấp token cho Hacker dù verifier sai | **400 Bad Request** (`invalid_grant` - SHA-256(verifier) != challenge) |
| **6** | Đổi code bằng Client khác (`taxi-m2m` đổi code của `taxi-web`) | `POST /token` | Cho phép đổi token chéo client | **400 Bad Request** (`invalid_grant` - Client ID mismatch) |
| **7** | Đổi code đã hết hạn TTL | `POST /token` | Vẫn đổi được token khi code quá hạn | **400 Bad Request** (`invalid_grant` - Code expired) |
| **8** | Dùng lại Authorization Code (Code Replay) | `POST /token` | Cho phép dùng lại code lần 2 | **400 Bad Request** (`invalid_grant`) & **Thu hồi khẩn cấp token lần 1** |
| **9** | Replay Refresh Token cũ đã xoay (Reuse Detection) | `POST /token` | Cho phép đổi token bằng RT cũ | **400 Bad Request** (`invalid_grant`) & **Thu hồi toàn bộ Token Family** |

---

## 6. Mô Hình Trực Quan Hóa (Live Sequence Diagram 5 Cột)

Để hỗ trợ kiểm thử và trình diễn bảo vệ đồ án, giao diện Demo tại cổng `http://localhost:4003` được thiết kế Live Sequence Diagram với **5 Actor riêng biệt**:

1. **💻 Trình Duyệt (`User Alice`)**: Gửi request ủy quyền, đăng nhập, consent.
2. **🚖 Taxi Server (`:4002 Client`)**: Sinh PKCE, đổi code, lưu refresh token, chạy job thanh toán.
3. **🛡️ Wallet AS (`:4000 OAuth2`)**: Thẩm định tham số, cấp code, xoay token, thu hồi token.
4. **💰 Wallet API (`:4001 Resource`)**: Thẩm định JWT offline qua JWKS, trừ tiền, kiểm tra Idempotency-Key.
5. **🥷 Hacker (`Attacker - Ngoài cùng bên phải`)**: Giả lập các mũi tấn công can thiệp URL, trộm code, replay token.

Khi chạy bất kỳ ca tấn công nào, hệ thống mô phỏng đầy đủ luồng nghiệp vụ của User, điểm hở hệ thống bị lợi dụng, và hành vi phòng thủ chặn đứng của Wallet AS.
