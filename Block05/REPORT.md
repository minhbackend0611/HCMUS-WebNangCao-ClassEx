# Báo Cáo Triển Khai Bài Tập Block 5: Ủy Quyền OAuth2 Giữa Taxi và Wallet

- **Môn học**: Web Nâng Cao – Tuần 3, Block 5
- **Đề tài**: Triển khai hệ thống ủy quyền OAuth2 giữa Dịch vụ gọi xe (Taxi) và Ví điện tử (Wallet) với PKCE, Refresh Token Rotation, Client Credentials và Bộ kiểm thử an ninh 9 kịch bản.
- **Ngày hoàn thành**: 28/10/2026

---

## 1. Tổng Quan Kiến Trúc & Ngăn Xếp Triển Khai

Hệ thống được tổ chức thành 4 microservices độc lập và 1 bộ công cụ kiểm thử an ninh tự động:

```
Block05/
├── wallet-as/       # Cổng :4000 - Wallet Authorization Server (OAuth2, PKCE, JWKS, Login, Consent)
├── wallet-api/      # Cổng :4001 - Wallet Resource Server (Kiểm tra JWT qua JWKS, Trừ tiền, Idempotency)
├── taxi-server/     # Cổng :4002 - Taxi Confidential Client (Lưu refresh token, Chạy job thanh toán)
├── taxi-app/        # Cổng :4003 - Web Demo Dashboard, Live Sequence Diagram (5 Actor), Fixed Details Panel
├── attack-suite/    # Script kiểm thử 9 kịch bản tấn công (Baseline vs Hardened), Trích xuất Bảng Grant
├── evidence/        # Toàn bộ bằng chứng chạy thực tế (Log, Trace, Table, Trade-offs)
└── scripts/         # Script sinh khóa ES256 (generate-keys.js), Script live demo (live-demo.js)
```

### Thư Viện & Phiên Bản Đã Sử Dụng

| Thư viện | Phiên bản | Mục đích sử dụng |
|---|---|---|
| `node` | `v22.x` | Runtime xử lý ECMAScript Modules, Web Crypto API native |
| `express` | `5.3.0` | Xây dựng REST API và định tuyến cho cả 4 dịch vụ |
| `better-sqlite3` | `12.11.1` | Quản lý cơ sở dữ liệu SQLite cục bộ với Transaction đồng bộ, nguyên tử |
| `jose` | `6.2.13` | Ký & thẩm định JWT `ES256` (ECDSA P-256), tự sinh `kid` và xuất JWKS |
| `bcryptjs` | `3.0.3` | Băm mật khẩu người dùng (`Alice`, `Bob`) và `client_secret` an toàn |
| `cookie-parser` | `1.4.7` | Quản lý session cookie an toàn (HttpOnly) |
| `cors` | `2.8.6` | Cấu hình chia sẻ tài nguyên giữa các cổng mạng nội bộ |
| `openid-client` | `6.8.8` | Sinh state, PKCE; tạo request, đổi code và refresh token |

---

## 2. Đáp Ứng Chi Tiết Các Yêu Cầu Kỹ Thuật Trong Đề Bài

### 2.1. Wallet Authorization Server (Wallet AS - Cổng 4000)
- **Tài khoản người dùng**: Quản lý `Alice` và `Bob`. Mật khẩu được băm bằng `bcryptjs` trước khi lưu vào bảng `users`.
- **Trang Login & Trang Consent**: Giao diện Light Mode trực quan tại Wallet AS. Người dùng nhập mật khẩu trên trang của AS, Taxi Server tuyệt đối không nhìn thấy thông tin đăng nhập. Màn hình Consent hiển thị rõ ràng từng quyền xin truy cập (`wallet:read`, `wallet:charge`, `offline_access`) kèm quyết định Đồng ý hoặc Từ chối.
- **Cặp khóa ES256 & JWKS**: Sử dụng ECDSA P-256 (`ES256`). Đường dẫn khóa riêng được lấy từ `AS_PRIVATE_KEY_PATH`; file khóa và client secret sinh cục bộ, không đưa vào repo. Khóa công khai được công bố tại `http://localhost:4000/.well-known/jwks.json`.
- **Bảng dữ liệu trong SQLite**:
  - `clients`: Lưu danh sách client (`taxi-web`, `taxi-m2m`), `client_secret` băm, `redirect_uris`, `allowed_scopes`, `allowed_grant_types`.
  - `auth_codes`: Lưu mã băm code (`code_hash`), `client_id`, `user_id`, `redirect_uri`, `scope`, `code_challenge`, `code_challenge_method`, `expires_at`, `used`.
  - `consents`: Quản lý việc cấp quyền của người dùng theo từng client, trạng thái thu hồi (`revoked_at`).
  - `refresh_tokens`: Lưu mã băm token, `family_id`, `client_id`, `user_id`, `scope`, `expires_at`, `revoked_at`, `replaced_by`.

### 2.2. Contract Access Token & Thẩm Định Tại Wallet API (Cổng 4001)
- **Cấu trúc JWT Access Token**:
  - Ký bằng thuật toán `ES256`.
  - `iss`: `"http://localhost:4000"` (issuer được Wallet API kiểm tra).
  - `aud`: `"wallet-api"` (Đảm bảo token chỉ có giá trị tại Wallet API).
  - `sub`: `"u_alice"` (khi là user) hoặc `"taxi-m2m"` (khi là M2M client).
  - `client_id`: `"taxi-web"` hoặc `"taxi-m2m"`.
  - `scope`: Chuỗi danh sách quyền được cấp cách nhau bởi dấu cách.
  - `principal_type`: `"user"` hoặc `"client"`.
  - `exp`: Hạn sử dụng sau 120 giây.
- **Thẩm định Offline tại Wallet API**:
  - Wallet API nạp và cache JWKS từ Wallet AS qua `jose.createRemoteJWKSet`.
  - Mọi request đều được kiểm tra chữ ký số offline không cần truy vấn ngược AS.
  - `GET /wallet/balance`: Yêu cầu scope `wallet:read`.
  - `POST /wallet/charges`: Yêu cầu scope `wallet:charge` VÀ bắt buộc `principal_type === "user"`. Client M2M dù có token cũng bị từ chối với `403 Forbidden`.
  - `GET /public/rates`: Yêu cầu scope `rates:read` (hỗ trợ cả token user và token M2M).
- **Idempotency Key**: Bắt buộc header `Idempotency-Key` khi trừ tiền. Wallet API lưu các key trong `Map` của tiến trình. Trong cùng một lần chạy, request lặp được trả kết quả cũ mà không trừ tiền lần 2. Dữ liệu này mất khi Wallet API khởi động lại.

### 2.3. Taxi Server (Confidential Client - Cổng 4002)
- **Bảo mật Secret**: `client_secret` của `taxi-web` chỉ được lưu trên server, không bao giờ lộ ra trình duyệt.
- **PKCE & Session**: Sử dụng thư viện chuẩn sinh chuỗi ngẫu nhiên `state` và `code_verifier`, tính `code_challenge` S256 và lưu vào session server của Taxi.
- **Kho lưu Refresh Token**: Lưu trữ trong `token-store.js` tách biệt hoàn toàn khỏi console log và session trình duyệt.
- **Job thanh toán nền**: Hoạt động khi Alice vắng mặt (Offline, không có session). Sử dụng Per-user Mutex Lock để đảm bảo chỉ một tiến trình refresh token và thanh toán diễn ra tuần tự tại một thời điểm, tránh race condition.

### 2.4. Phân Tích Chuyên Sâu: Lý Do Lựa Chọn Các Quyết Định Kỹ Thuật (Rationales)

Thay vì chỉ liệt kê các tính năng, bảng dưới đây làm rõ **LÝ DO KỸ THUẬT (WHY)** tại sao nhóm lại đưa ra các quyết định kiến trúc và chiến thuật bảo mật này, cùng rủi ro nếu chọn giải pháp thay thế thông thường:

| Lựa chọn kỹ thuật / An ninh | Lý do lựa chọn cốt lõi (Tại sao chọn?) | Rủi ro nếu không chọn / Giải pháp thay thế yếu hơn |
|---|---|---|
| **1. Tách 4 tiến trình độc lập (:4000, :4001, :4002, :4003)** | Phản ánh đúng **Ranh giới tin cậy (Trust Boundaries)** trong thế giới thực. Dịch vụ Taxi và Ví điện tử thuộc hai pháp nhân độc lập, chạy trên hạ tầng mạng khác nhau. Không được chia sẻ bộ nhớ (In-memory state) hay gọi hàm trực tiếp mà bắt buộc phải chuẩn hóa giao thức qua REST API và JWKS. | Nếu gộp chung tiến trình (Monolith) hoặc dùng in-memory bus, bài tập sẽ mất đi giá trị mô phỏng thực tế về tấn công mạng, rò rỉ Front-channel và độ trễ phân tán. |
| **2. Bắt buộc PKCE S256 cho cả Confidential Client** | Tuân thủ khuyến nghị bảo mật mới nhất **RFC 9700 (OAuth 2.0 Security BCP)**. Dù `taxi-web` là confidential client có `client_secret` ở back-channel, mã Authorization Code vẫn phải đi qua Front-channel (trình duyệt). PKCE tạo ra cơ chế **Phòng thủ theo chiều sâu (Defense-in-Depth)**: mã code bị gắn chặt với `code_verifier` chỉ sinh ra và lưu tại server của Taxi. | Nếu không có PKCE, kẻ tấn công nghe lén được mã code trên mạng Wi-Fi công cộng hoặc qua history trình duyệt có thể dùng chính mã code đó để tấn công **Authorization Code Injection** hoặc đổi token nếu kết hợp với lỗ hổng rò rỉ secret. |
| **3. Ký `ES256`** | AS ký bằng khóa riêng; Wallet API chỉ cần khóa công khai để xác minh. | Khóa riêng phải được giữ ngoài repo và bảo vệ khi triển khai. |
| **4. Công bố JWKS** | Wallet API tải và cache khóa công khai theo `kid`. | Lab đọc khóa khi AS khởi động; chưa triển khai xoay khóa không gián đoạn. |
| **5. Kiểm JWT offline** | Wallet API dùng JWKS thay vì gọi introspection cho từng request. | JWT đã cấp còn hiệu lực đến `exp` sau khi refresh token bị thu hồi; chưa có phép đo hiệu năng. |
| **6. Refresh Token Rotation & Family Reuse Detection** | Mỗi lần refresh xoay refresh token. Khi token đã xoay được dùng lại, AS thu hồi refresh family. | JWT đã cấp vẫn có thể được dùng tới `exp`; refresh token tĩnh làm tăng thời gian khai thác khi bị lộ. |
| **7. `Idempotency-Key` & per-user mutex** | Map lưu kết quả theo key trong một tiến trình; mutex tuần tự hóa job của cùng user. | Map mất khi restart và không bảo vệ nhiều instance; production cần lưu bền vững và đồng bộ. |
| **8. Phân quyền thực thể qua Claim `principal_type: user vs client`** | Phân định rõ ràng giữa quyền ủy quyền của con người (`user`) và quyền của ứng dụng máy móc (`client`). Endpoint trừ tiền `POST /wallet/charges` kiểm tra đồng thời cả 2 điều kiện: scope `wallet:charge` VÀ `principal_type === 'user'`. Do đó, Client Credentials M2M (`taxi-m2m`) dù có thể xin cấp token cũng tuyệt đối không thể gọi API trừ tiền tài khoản người dùng (nhận ngay `403 Forbidden`). | Nếu chỉ kiểm tra scope dạng chuỗi thô mà không kiểm tra ngữ cảnh thực thể (`principal_type`), một ứng dụng M2M nội bộ bị lộ secret có thể lạm quyền trừ sạch tiền ví của các hành khách. |
| **9. Khớp chuỗi chính xác 100% (Exact Match) cho `redirect_uri`** | Chặn đứng kỹ thuật tấn công **Open Redirect** và **Path Traversal**. Chỉ cho phép chuyển hướng đúng URL đã khai báo trước (`http://localhost:4002/cb`). | Nếu dùng kiểm tra tiền tố (Prefix matching) hoặc Wildcard (`*.taxi.example`), kẻ tấn công có thể tạo domain lừa đảo dạng `http://localhost:4002.evil.com` hoặc dùng `../evil/cb` để chiếm đoạt Authorization Code. |
| **10. SQLite WAL và transaction** | Sau các bước kiểm tra, cập nhật code với điều kiện chưa dùng và ghi refresh token được thực hiện trong một transaction. | JWT được ký sau transaction; cần xử lý và kiểm thử thêm lỗi ký token trong hệ thống production. |

---


## 3. Bảng Kiểm Tra Của Authorization Server (AS Security Matrix)

Bảng tổng hợp toàn bộ các chốt chặn kiểm tra được hiện thực tại Wallet AS, chỉ rõ endpoint, hành vi khi sai và mục tiêu ngăn chặn tấn công:

| Điểm cuối (Endpoint) | Điều kiện kiểm tra an ninh | Hành vi phản hồi khi không hợp lệ | Ngăn chặn kịch bản tấn công nào |
|---|---|---|---|
| `GET /authorize` | `client_id` tồn tại trong bảng `clients` | Hiện thông báo lỗi trực tiếp tại trang AS (`HTTP 400`), **không redirect** | Giả mạo Client ID, lừa người dùng cấp quyền cho ứng dụng ma |
| `GET /authorize` | `redirect_uri` phải khớp chính xác 100% với cấu hình đăng ký | Báo lỗi trực tiếp tại trang AS (`HTTP 400 invalid_redirect_uri`), **không redirect** | **Kịch bản 1**: Tấn công Open Redirect đánh cắp mã code sang `evil.example` (RFC 6749 mục 10.6) |
| `GET /authorize` | Bắt buộc có `code_challenge` với `method === 'S256'` | `302 Redirect` về client kèm `error=invalid_request` & giữ nguyên `state` | **Kịch bản 2**: Tấn công hạ cấp bỏ qua PKCE trên mobile/SPA (RFC 7636 & RFC 9700) |
| `GET /authorize` | Mọi `scope` yêu cầu phải nằm trong danh mục `allowed_scopes` của client | `302 Redirect` về client kèm `error=invalid_scope` & giữ nguyên `state` | **Kịch bản 3**: Leo thang đặc quyền, tiêm scope trái phép `wallet:admin` |
| `POST /consent` | Phiên Wallet đã xác thực và yêu cầu đã được kiểm tra được giữ phía server | `401 unauthorized` nếu chưa đăng nhập; `400 invalid_request` nếu không có yêu cầu hợp lệ | Không cho giả `user_id` hoặc đổi redirect/scope trong form consent |
| `POST /consent` | Người dùng bấm Từ chối (Deny) | `302 Redirect` về client kèm `error=access_denied` & giữ nguyên `state` | Tôn trọng quyền của người dùng khi không muốn liên kết |
| `POST /token` | Xác thực danh tính Client qua HTTP Basic Auth (`client_id` + `client_secret`) | Trả về `401 Unauthorized` kèm `{"error": "invalid_client"}` | **Kịch bản 4**: Mạo danh Client ID gọi token endpoint với secret giả mạo |
| `POST /token` | Mã Authorization Code phải tồn tại và chưa bị đánh dấu `used` | Trả về `400 Bad Request` kèm `{"error": "invalid_grant"}` | Đổi code không hợp lệ hoặc code giả |
| `POST /token` | Thời gian sống của code chưa vượt quá hạn (`expires_at >= NOW`) | Trả về `400 Bad Request` kèm `{"error": "invalid_grant", "error_description": "code expired"}` | **Kịch bản 7**: Kẻ tấn công thu thập và sử dụng mã code cũ đã hết hạn TTL |
| `POST /token` | Client ID xác thực phải khớp với Client ID đã cấp mã code | Trả về `400 Bad Request` kèm `{"error": "invalid_grant", "error_description": "Client ID mismatch"}` | **Kịch bản 6**: Client lạ (`taxi-m2m`) trộm code của `taxi-web` đem đi đổi token |
| `POST /token` | `redirect_uri` gửi lúc đổi token phải trùng khớp với lúc `/authorize` | Trả về `400 Bad Request` kèm `{"error": "invalid_grant"}` | Tấn công tráo đổi redirect_uri ở bước 2 |
| `POST /token` | Thẩm định PKCE: $\text{BASE64URL}(\text{SHA-256}(\text{code\_verifier})) == \text{code\_challenge}$ | Trả về `400 Bad Request` kèm `{"error": "invalid_grant", "error_description": "PKCE failed"}` | **Kịch bản 5**: Kẻ tấn công chặn bắt được code trên front-channel nhưng không có verifier (Slide 32) |
| `POST /token` | **Phát hiện tái sử dụng Authorization Code (Code Replay)** | Trả `400 invalid_grant` và thu hồi refresh family; JWT đã cấp vẫn còn hiệu lực đến `exp` | **Kịch bản 8**: Tấn công Code Replay theo chuẩn RFC 6749 mục 4.1.2 |
| `POST /token` | **Phát hiện tái sử dụng Refresh Token cũ (Reuse Detection)** | Trả về `400 Bad Request` (`invalid_grant`) **VÀ lập tức thu hồi toàn bộ Token Family** | **Kịch bản 9**: Kẻ tấn công replay Refresh Token cũ đã bị xoay vòng (Slide 22 & RFC 6749 mục 6) |
| `POST /token` | Ràng buộc Client ID khi refresh: Refresh Token phải thuộc về client đang xác thực | Trả về `400 Bad Request` kèm `{"error": "invalid_grant"}` | **Kịch bản 9B**: Client khác (`taxi-m2m`) đem refresh token của `taxi-web` đi gia hạn |
| `POST /token` | Kiểm tra trạng thái Consent: Người dùng chưa gỡ quyền (`revoked_at IS NULL`) | Trả về `400 Bad Request` kèm `{"error": "invalid_grant", "error_description": "consent was revoked"}` | **Gỡ quyền**: Ngăn chặn client tiếp tục refresh sau khi Alice hủy liên kết |
| `POST /token` | Scope khi refresh không được mở rộng hơn lúc consent ban đầu | Trả về `400 Bad Request` kèm `{"error": "invalid_scope"}` | Ngăn chặn leo thang đặc quyền khi gia hạn token |
| `POST /token` (M2M) | `grant_type=client_credentials` chỉ cấp cho client được phép | Trả về `400 Bad Request` hoặc `401 Unauthorized` | Ngăn chặn client thông thường dùng grant M2M |

---

## 4. Bảng Thống Kê Response Tại `/token` Đối Chiếu RFC 6749 Mục 5.1

Dữ liệu được thu thập trực tiếp từ hệ thống thực tế qua script `inspect-grants.js`:

| Thuộc tính phản hồi / Claims JWT | `authorization_code` (Taxi Web) | `refresh_token` (Taxi Server) | `client_credentials` (Taxi M2M) | Đối chiếu chuẩn RFC 6749 mục 5.1 |
|---|---|---|---|---|
| **HTTP Status Code** | `200 OK` | `200 OK` | `200 OK` | Bắt buộc `200 OK` khi yêu cầu hợp lệ |
| **token_type** | `Bearer` | `Bearer` | `Bearer` | RFC 6749 yêu cầu `token_type`; lab chọn Bearer. |
| **expires_in** | `120` (giây) | `120` (giây) | `120` (giây) | Khuyến nghị (thời gian sống của access token) |
| **refresh_token** | Có (đã che) | Có (đã che) | **Không có** | Theo yêu cầu của bài, client credentials không nhận refresh token. |
| **scope** | `wallet:read wallet:charge offline_access` | `wallet:read wallet:charge offline_access` | `rates:read` | Scope thực tế được cấp sau khi duyệt |
| **JWT sub (Subject)** | `u_alice` | `u_alice` | `taxi-m2m` | Định danh thực thể được ủy quyền |
| **JWT aud (Audience)** | `wallet-api` | `wallet-api` | `wallet-api` | Định danh Resource Server tiếp nhận token |
| **JWT principal_type** | `user` | `user` | `client` | Phân biệt quyền người dùng và quyền ứng dụng máy |
| **JWT alg (Chữ ký số)** | `ES256` (ECDSA P-256) | `ES256` (ECDSA P-256) | `ES256` (ECDSA P-256) | Ký bằng elliptic curve bất đối xứng an toàn cao |

---

## 5. Bằng Chứng Thực Tế (Evidence Trích Xuất)

### 5.1. Trace liên kết ví

Trace được ghi khi chạy `npm run evidence`: Taxi tạo request qua `openid-client`, trình duyệt đi qua `/authorize`, đăng nhập và consent, rồi callback về Taxi để đổi code và đọc số dư. File [redirect_trace.txt](evidence/redirect_trace.txt) ghi status và thời gian quan sát; code, state, verifier, token, cookie và secret không ghi nguyên giá trị.

### 5.2. Job thanh toán khi không có phiên và token đã hết hạn

Script evidence đặt TTL access token là **15 giây cho riêng lần kiểm thử**, xóa phiên Taxi, gọi job không gửi cookie và đợi qua mốc hết hạn trước khi gọi job tiếp theo. Cấu hình mặc định sau đó được đưa về 120 giây.

- Lần đầu trừ 85.000 đ: số dư 500.000 → 415.000 đ, `charge_count = 1`.
- Gửi lại cùng idempotency key: `idempotency_replayed = true`, bộ đếm vẫn là 1.
- Sau mốc hết hạn, Taxi refresh rồi trừ chuyến thứ hai: số dư 330.000 đ, `charge_count = 2`.

Thời gian và trạng thái HTTP thực tế nằm trong [log_job_charge.txt](evidence/log_job_charge.txt). Bài kiểm tra này dùng một tiến trình Wallet API; Map idempotency bị xóa khi tiến trình khởi động lại.

---

### 5.3. So Sánh Kết Quả Tấn Công Baseline (Before) vs Hardened (After)

| Mã Ca | Kịch bản tấn công | Kết quả Baseline (`attack_before.txt`) | Kết quả Hardened (`attack_after.txt`) | Đánh giá an ninh |
|---|---|---|---|---|
| **Ca 1** | `redirect_uri` lạ (`evil.example`) | `Status 200` $\rightarrow$ Request không bị kiểm tra tại `/authorize`; evidence chưa ghi nhận redirect sau consent | **`Status 400`** $\rightarrow$ `invalid_redirect_uri` (Báo lỗi tại chỗ) | **Đã bảo vệ**: Ngăn chặn hoàn toàn rò rỉ mã code sang server hacker. |
| **Ca 2** | Thiếu PKCE `code_challenge` | `Status 200` $\rightarrow$ Chấp nhận request không có PKCE | **`Status 302`** $\rightarrow$ `error=invalid_request` (Bắt buộc PKCE) | **Đã bảo vệ**: Chống lại việc app độc hoặc attacker hạ cấp giao thức. |
| **Ca 3** | Xin scope ngoài quyền (`wallet:admin`) | `Status 200` $\rightarrow$ Bỏ qua kiểm tra danh mục scope | **`Status 302`** $\rightarrow$ `error=invalid_scope` | **Đã bảo vệ**: Chặn đứng leo thang đặc quyền quản trị ví. |
| **Ca 4** | Sai `client_secret` tại `/token` | `Status 400` $\rightarrow$ Báo lỗi thiếu tham số (không kiểm tra secret) | **`Status 401`** $\rightarrow$ `invalid_client` | **Đã bảo vệ**: Buộc mọi confidential client phải xác thực Basic Auth. |
| **Ca 5** | Sai `code_verifier` (Trộm code) | `Status 200` $\rightarrow$ Bỏ qua PKCE, cấp token cho Hacker | **`Status 400`** $\rightarrow$ `invalid_grant` (PKCE verification failed) | **Đã bảo vệ**: Kẻ trộm code không có verifier thì không thể lấy token. |
| **Ca 6** | Client lạ đổi code (`taxi-m2m`) | `Status 200` $\rightarrow$ Client lạ đổi được code của người khác | **`Status 400`** $\rightarrow$ `invalid_grant` (Client ID mismatch) | **Đã bảo vệ**: Khóa chặt quyền đổi code cho đúng client đã yêu cầu. |
| **Ca 7** | Đổi code đã hết hạn TTL | `Status 200` $\rightarrow$ Chấp nhận code đã hết hạn | **`Status 400`** $\rightarrow$ `invalid_grant` (code expired) | **Đã bảo vệ**: Giới hạn cửa sổ khai thác code rò rỉ trong thời gian ngắn. |
| **Ca 8** | Dùng lại code lần 2 (Code Replay) | `Status 200` $\rightarrow$ Cho phép đổi mã code lần thứ hai | **`Status 400`** $\rightarrow$ `invalid_grant` và thu hồi refresh token lần 1 | JWT đã cấp vẫn được Wallet API nhận tới `exp`. |
| **Ca 9** | Replay Refresh Token cũ đã xoay | `Status 200` $\rightarrow$ Cho phép tái sử dụng refresh token cũ | **`Status 400`** $\rightarrow$ `invalid_grant` **& Thu hồi toàn bộ Token Family** | **Đã bảo vệ**: Phát hiện rò rỉ token và bảo vệ ngay lập tức cả chuỗi token. |

---

## 6. Chính Sách Thu Hồi Quyền (Revocation Policy)

### Kịch bản Alice Bấm Gỡ Quyền Trên Màn Hình Ví
1. **Tại Wallet AS**:
   - Trang `/account` của Wallet AS và API `POST /api/wallet/consents/revoke` yêu cầu phiên Wallet đã đăng nhập và đánh dấu `revoked_at = NOW` trong bảng `consents`.
   - Lập tức vô hiệu hóa (`revoked_at = NOW`) toàn bộ Refresh Token Family của cặp `(u_alice, taxi-web)`.
2. **Đối với Refresh Token**:
   - Lần gọi tiếp theo của Taxi Server tới `POST /token grant_type=refresh_token` sẽ bị Wallet AS từ chối ngay lập tức:
     ```json
     HTTP 400 Bad Request
     {
       "error": "invalid_grant",
       "error_description": "Refresh token expired or revoked"
     }
     ```
   - Khi job nhận `invalid_grant`, Taxi Server xóa token khỏi kho; lần cập nhật trạng thái kế tiếp hiển thị `"Chưa liên kết ví"`.
3. **Đối với Access Token (JWT) Còn Hạn**:
   - **Hành vi thực tế trong Lab**: Do Wallet API thẩm định JWT **offline hoàn toàn** dựa vào chữ ký số qua JWKS công khai mà không truy vấn ngược AS (nhằm tối ưu tốc độ và không tạo nút thắt cổ chai), access token đã cấp **vẫn được Wallet API chấp nhận cho tới khi chạm mốc `exp` (tối đa 120 giây)**.
   - **Đánh giá an ninh**: Đây là đặc tính đánh đổi kinh điển (Trade-off) của mô hình stateless JWT. Bằng cách thiết lập TTL ngắn (120 giây), cửa sổ rủi ro bị giới hạn trong phạm vi an toàn chấp nhận được.

---

## 7. Trade-offs & Giới Hạn Của AS Lab So Với Production

| Tiêu chí | Wallet AS Trong Lab (Block 5) | Production AS (Keycloak / Auth0 / Okta) | Phân tích Trade-off |
|---|---|---|---|
| **Cơ chế thẩm định Access Token** | Thẩm định Offline qua chữ ký số ES256 & JWKS. Không tra cứu trạng thái thu hồi tức thì. | Hỗ trợ thêm Token Introspection (RFC 7662), Token Revocation List (TRL) hoặc Redis Distributed Denylist. | Lab ưu tiên hiệu năng cực đại và tính độc lập của Resource Server. Production bổ sung Introspection khi yêu cầu mức độ nhạy cảm cao (ngân hàng, tài chính). |
| **Lưu trữ CSDL** | SQLite nhúng với WAL mode, lưu trên ổ đĩa đơn. | CSDL phân tán có tính sẵn sàng cao (PostgreSQL Clustered, CockroachDB, AWS Aurora). | SQLite trong lab hỗ trợ transaction đồng bộ đơn giản, loại bỏ race condition trong cùng process. Production cần giải pháp khóa phân tán (Distributed Locks / Redlock). |
| **Quản lý Khóa ký (Key Management)** | Cặp khóa ECDSA P-256 lưu file PEM trên server, nạp qua biến môi trường. | Quản lý khóa bằng phần cứng chuyên dụng HSM (Hardware Security Module) hoặc Cloud KMS (AWS KMS, Google Cloud KMS, HashiCorp Vault). | Lab tập trung làm rõ cơ chế JWKS và kid. Production bắt buộc dùng HSM/KMS để chống rò rỉ khóa riêng tư và có lịch xoay khóa định kỳ không gián đoạn. |
| **Xác thực Đa yếu tố & Chống Brute-force** | Đăng nhập form đơn giản với mật khẩu băm bcrypt. | Tích hợp MFA (OTP, Passkey WebAuthn, SMS), Rate Limiting (Token Bucket qua Redis), CAPTCHA động và Risk-based Authentication. | Lab tối giản để người chấm dễ kiểm thử. Production cần các lớp bảo vệ vành đai chống dò quét mật khẩu và tấn công từ chối dịch vụ. |

---

## 8. Kết Luận

Kết quả trong lab được kiểm tra bằng demo và các script có thể chạy lại:
1. Độc lập 4 tiến trình với phân định Front-channel / Back-channel chuẩn xác.
2. Quy trình liên kết ví với PKCE S256 và Consent minh bạch, trình duyệt không chạm token.
3. Job thanh toán nền chạy khi người dùng Offline, Idempotency-Key chống trừ tiền 2 lần, và Refresh Token Rotation & Reuse Detection vững chắc.
4. Client Credentials M2M grant được phân quyền chặt chẽ qua claim `principal_type`.
5. Bộ kiểm thử an ninh 9 kịch bản tự động mô phỏng đầy đủ luồng User, kẽ hở hệ thống và phản ứng ngăn chặn của AS, trực quan hóa trên Sơ đồ tuần tự Live Sequence Diagram 5 cột sống động.


## 9. Cách kiểm tra và giới hạn

Xem [HUONG_DAN_KIEM_TRA.md](HUONG_DAN_KIEM_TRA.md) để chạy lại luồng, 9 ca trước/sau, kiểm tra consent giả mạo, refresh vượt scope, gỡ quyền và Client Credentials. Script kiểm thử dùng dữ liệu lab và reset trạng thái OAuth.

Wallet AS là mô phỏng một tiến trình: phiên lưu trong bộ nhớ, khóa được nạp lúc khởi động, không có xoay khóa không gián đoạn. Wallet API lưu số dư và idempotency key trong bộ nhớ. JWT đã cấp có thể được chấp nhận tới `exp` sau khi family bị thu hồi. Các phép đo hiệu năng và đảm bảo production nằm ngoài phạm vi kiểm thử này.
