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
| `node` | `v20.x` / `v24.x` | Runtime xử lý ECMAScript Modules, Web Crypto API native |
| `express` | `5.3.0` | Xây dựng REST API và định tuyến cho cả 4 dịch vụ |
| `better-sqlite3` | `12.11.1` | Quản lý cơ sở dữ liệu SQLite cục bộ với Transaction đồng bộ, nguyên tử |
| `jose` | `6.2.13` | Ký & thẩm định JWT `ES256` (ECDSA P-256), tự sinh `kid` và xuất JWKS |
| `bcryptjs` | `3.0.3` | Băm mật khẩu người dùng (`Alice`, `Bob`) và `client_secret` an toàn |
| `cookie-parser` | `1.4.7` | Quản lý session cookie an toàn (HttpOnly) |
| `cors` | `2.8.6` | Cấu hình chia sẻ tài nguyên giữa các cổng mạng nội bộ |

---

## 2. Đáp Ứng Chi Tiết Các Yêu Cầu Kỹ Thuật Trong Đề Bài

### 2.1. Wallet Authorization Server (Wallet AS - Cổng 4000)
- **Tài khoản người dùng**: Quản lý `Alice` và `Bob`. Mật khẩu được băm bằng `bcryptjs` trước khi lưu vào bảng `users`.
- **Trang Login & Trang Consent**: Giao diện Light Mode trực quan tại Wallet AS. Người dùng nhập mật khẩu trên trang của AS, Taxi Server tuyệt đối không nhìn thấy thông tin đăng nhập. Màn hình Consent hiển thị rõ ràng từng quyền xin truy cập (`wallet:read`, `wallet:charge`, `offline_access`) kèm quyết định Đồng ý hoặc Từ chối.
- **Cặp khóa ES256 & JWKS**: Sử dụng thuật toán bất đối xứng ECDSA P-256 (`ES256`). Khóa bí mật lưu tại `keys/private.pem` được nạp qua biến môi trường. Khóa công khai được công bố tự động tại `http://localhost:4000/.well-known/jwks.json`.
- **Bảng dữ liệu trong SQLite**:
  - `clients`: Lưu danh sách client (`taxi-web`, `taxi-m2m`), `client_secret` băm, `redirect_uris`, `allowed_scopes`, `allowed_grant_types`.
  - `auth_codes`: Lưu mã băm code (`code_hash`), `client_id`, `user_id`, `redirect_uri`, `scope`, `code_challenge`, `code_challenge_method`, `expires_at`, `used`.
  - `consents`: Quản lý việc cấp quyền của người dùng theo từng client, trạng thái thu hồi (`revoked_at`).
  - `refresh_tokens`: Lưu mã băm token, `family_id`, `client_id`, `user_id`, `scope`, `expires_at`, `revoked_at`, `replaced_by`.

### 2.2. Contract Access Token & Thẩm Định Tại Wallet API (Cổng 4001)
- **Cấu trúc JWT Access Token**:
  - Ký bằng thuật toán `ES256`.
  - `iss`: `"http://localhost:4000"` (Ngăn ngừa AS Mix-Up theo RFC 9207).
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
  - **Idempotency Key**: Bắt buộc header `Idempotency-Key` khi trừ tiền. Wallet API lưu khóa trong bảng `idempotent_keys`. Nếu nhận key đã xử lý, trả lại kết quả cũ ngay lập tức mà không trừ tiền lần 2 và không tăng bộ đếm giao dịch (`charge_count`).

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
| **3. Thuật toán ký `ES256` (ECDSA P-256) thay vì RS256 hay HS256** | - **So với HS256 (Symmetric):** HS256 dùng chung một secret giữa AS và Resource Server. Nếu Resource Server bị thỏa hiệp, hacker có thể tự tạo và ký giả mạo access token cho bất kỳ ai. `ES256` là chữ ký bất đối xứng: chỉ Wallet AS giữ private key để ký, Resource Server chỉ cần public key để kiểm tra.<br>- **So với RS256 (RSA 2048-bit):** `ES256` có độ an toàn mật mã tương đương RSA 3072-bit nhưng kích thước khóa và chữ ký nhỏ hơn gấp 4 lần (~64 bytes vs ~256 bytes). Giúp tiết kiệm băng thông mạng 4G/5G khi truyền Bearer token trong mỗi request gọi xe và giảm tải CPU khi tính toán chữ ký số. | Dùng HS256 vi phạm nguyên tắc Zero-Trust giữa các dịch vụ. Dùng RS256 làm tăng kích thước HTTP Header và tiêu tốn CPU máy chủ hơn gấp nhiều lần khi xác thực lưu lượng lớn. |
| **4. Công bố JWKS động tại `/.well-known/jwks.json`** | Giúp Resource Server (Wallet API) tự động tải và cache khóa công khai dựa vào `kid` (Key ID) trong JWT Header. Cho phép **Xoay khóa định kỳ (Zero-downtime Key Rotation)**: khi AS sinh cặp khóa mới, Resource Server tự động lấy khóa mới qua mạng mà không cần restart server hay sửa file cấu hình tĩnh. | Nếu dùng hardcoded public key file, mỗi lần đổi khóa ký sẽ gây gián đoạn toàn bộ dịch vụ ví và đòi hỏi cập nhật thủ công trên tất cả các Resource Server vệ tinh. |
| **5. Thẩm định JWT Offline tại Resource Server thay vì Introspection (RFC 7662)** | Vào giờ cao điểm tan tầm, hàng vạn chuyến xe taxi kết thúc đồng thời. Nếu mỗi giao dịch trừ tiền Wallet API đều phải gọi ngược Wallet AS (Token Introspection) qua HTTP để hỏi: AS sẽ ngay lập tức trở thành **Nút thắt cổ chai (Bottleneck)** và **Điểm sụp đổ duy nhất (Single Point of Failure)**. Thẩm định offline qua JWKS cho phép Wallet API kiểm tra tính hợp lệ của token trong chưa đầy 1 mili-giây với chi phí tài nguyên cực thấp. | Introspection làm tăng độ trễ thanh toán gấp hàng chục lần và gây sập toàn bộ hệ thống ví nếu AS gặp sự cố quá tải. |
| **6. Refresh Token Rotation & Family Reuse Detection** | Refresh token có thời hạn sống dài (7 ngày) để phục vụ thanh toán nền khi người dùng offline. Nếu refresh token bị hacker trộm qua database breach hoặc rò rỉ đường truyền, hacker có thể âm thầm chiếm quyền lâu dài. Rotation buộc mỗi lần dùng token phải đổi lấy một token mới. Nếu token cũ đã dùng xuất hiện lại (Reuse), AS phát hiện ngay hành vi rò rỉ và **Lập tức thu hồi toàn bộ Token Family**, chặn đứng kẻ gian. | Nếu dùng static refresh token, một khi token bị lộ, hacker sẽ duy trì quyền truy cập vĩnh viễn cho đến khi người dùng phát hiện và đổi mật khẩu ví. |
| **7. Bắt buộc `Idempotency-Key` & Per-user Mutex Lock** | Khi xe di chuyển qua hầm hoặc vùng sóng yếu, kết nối mạng giữa Taxi Server và Wallet API dễ bị timeout hoặc chập chờn. Phía client thường tự động gửi lại request (Network Retry). Bảng `idempotent_keys` đảm bảo dù cùng một yêu cầu thanh toán được gửi lại 10 hay 100 lần, ví của Alice **chỉ bị trừ tiền đúng 1 lần duy nhất** (`charge_count` không tăng). Mutex Lock trên từng User ID đảm bảo các chuyến đi liên tiếp được xử lý tuần tự, loại bỏ race condition khi refresh token. | Nếu không có Idempotency, mạng chập chờn sẽ khiến hành khách bị trừ tiền 2 hoặc nhiều lần cho cùng một chuyến đi, gây khiếu nại nghiêm trọng trong dịch vụ tài chính. |
| **8. Phân quyền thực thể qua Claim `principal_type: user vs client`** | Phân định rõ ràng giữa quyền ủy quyền của con người (`user`) và quyền của ứng dụng máy móc (`client`). Endpoint trừ tiền `POST /wallet/charges` kiểm tra đồng thời cả 2 điều kiện: scope `wallet:charge` VÀ `principal_type === 'user'`. Do đó, Client Credentials M2M (`taxi-m2m`) dù có thể xin cấp token cũng tuyệt đối không thể gọi API trừ tiền tài khoản người dùng (nhận ngay `403 Forbidden`). | Nếu chỉ kiểm tra scope dạng chuỗi thô mà không kiểm tra ngữ cảnh thực thể (`principal_type`), một ứng dụng M2M nội bộ bị lộ secret có thể lạm quyền trừ sạch tiền ví của các hành khách. |
| **9. Khớp chuỗi chính xác 100% (Exact Match) cho `redirect_uri`** | Chặn đứng kỹ thuật tấn công **Open Redirect** và **Path Traversal**. Chỉ cho phép chuyển hướng đúng URL đã khai báo trước (`http://localhost:4002/cb`). | Nếu dùng kiểm tra tiền tố (Prefix matching) hoặc Wildcard (`*.taxi.example`), kẻ tấn công có thể tạo domain lừa đảo dạng `http://localhost:4002.evil.com` hoặc dùng `../evil/cb` để chiếm đoạt Authorization Code. |
| **10. SQLite WAL Mode kết hợp Synchronous Atomic Transactions** | Sử dụng chế độ Write-Ahead Logging (WAL) của `better-sqlite3` kết hợp khối lệnh đồng bộ `db.transaction(...)`. Khi đổi code lấy token, việc kiểm tra code, đánh dấu `used = 1` và ghi nhận refresh token diễn ra trong **Một giao dịch nguyên tử duy nhất (Atomic Transaction)**. | Nếu dùng các thư viện async không có lock hoặc chia thành nhiều câu lệnh SQL rời rạc, hai request gửi tới cùng một thời điểm có thể gây ra hiện tượng Race Condition (Time-of-Check to Time-of-Use - TOCTOU), cho phép đổi 1 mã code thành 2 cặp token hợp lệ. |

---


## 3. Bảng Kiểm Tra Của Authorization Server (AS Security Matrix)

Bảng tổng hợp toàn bộ các chốt chặn kiểm tra được hiện thực tại Wallet AS, chỉ rõ endpoint, hành vi khi sai và mục tiêu ngăn chặn tấn công:

| Điểm cuối (Endpoint) | Điều kiện kiểm tra an ninh | Hành vi phản hồi khi không hợp lệ | Ngăn chặn kịch bản tấn công nào |
|---|---|---|---|
| `GET /authorize` | `client_id` tồn tại trong bảng `clients` | Hiện thông báo lỗi trực tiếp tại trang AS (`HTTP 400`), **không redirect** | Giả mạo Client ID, lừa người dùng cấp quyền cho ứng dụng ma |
| `GET /authorize` | `redirect_uri` phải khớp chính xác 100% với cấu hình đăng ký | Báo lỗi trực tiếp tại trang AS (`HTTP 400 invalid_redirect_uri`), **tuyệt đối không redirect** | **Kịch bản 1**: Tấn công Open Redirect đánh cắp mã code sang `evil.example` (RFC 6749 mục 10.6) |
| `GET /authorize` | Bắt buộc có `code_challenge` với `method === 'S256'` | `302 Redirect` về client kèm `error=invalid_request` & giữ nguyên `state` | **Kịch bản 2**: Tấn công hạ cấp bỏ qua PKCE trên mobile/SPA (RFC 7636 & RFC 9700) |
| `GET /authorize` | Mọi `scope` yêu cầu phải nằm trong danh mục `allowed_scopes` của client | `302 Redirect` về client kèm `error=invalid_scope` & giữ nguyên `state` | **Kịch bản 3**: Leo thang đặc quyền, tiêm scope trái phép `wallet:admin` |
| `POST /consent` | Người dùng bấm Từ chối (Deny) | `302 Redirect` về client kèm `error=access_denied` & giữ nguyên `state` | Tôn trọng quyền của người dùng khi không muốn liên kết |
| `POST /token` | Xác thực danh tính Client qua HTTP Basic Auth (`client_id` + `client_secret`) | Trả về `401 Unauthorized` kèm `{"error": "invalid_client"}` | **Kịch bản 4**: Mạo danh Client ID gọi token endpoint với secret giả mạo |
| `POST /token` | Mã Authorization Code phải tồn tại và chưa bị đánh dấu `used` | Trả về `400 Bad Request` kèm `{"error": "invalid_grant"}` | Đổi code không hợp lệ hoặc code giả |
| `POST /token` | Thời gian sống của code chưa vượt quá hạn (`expires_at >= NOW`) | Trả về `400 Bad Request` kèm `{"error": "invalid_grant", "error_description": "code expired"}` | **Kịch bản 7**: Kẻ tấn công thu thập và sử dụng mã code cũ đã hết hạn TTL |
| `POST /token` | Client ID xác thực phải khớp với Client ID đã cấp mã code | Trả về `400 Bad Request` kèm `{"error": "invalid_grant", "error_description": "Client ID mismatch"}` | **Kịch bản 6**: Client lạ (`taxi-m2m`) trộm code của `taxi-web` đem đi đổi token |
| `POST /token` | `redirect_uri` gửi lúc đổi token phải trùng khớp với lúc `/authorize` | Trả về `400 Bad Request` kèm `{"error": "invalid_grant"}` | Tấn công tráo đổi redirect_uri ở bước 2 |
| `POST /token` | Thẩm định PKCE: $\text{BASE64URL}(\text{SHA-256}(\text{code\_verifier})) == \text{code\_challenge}$ | Trả về `400 Bad Request` kèm `{"error": "invalid_grant", "error_description": "PKCE failed"}` | **Kịch bản 5**: Kẻ tấn công chặn bắt được code trên front-channel nhưng không có verifier (Slide 32) |
| `POST /token` | **Phát hiện tái sử dụng Authorization Code (Code Replay)** | Trả về `400 Bad Request` (`invalid_grant`) **VÀ lập tức thu hồi khẩn cấp toàn bộ Token Family đã cấp ở lần 1** | **Kịch bản 8**: Tấn công Code Replay theo chuẩn RFC 6749 mục 4.1.2 |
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
| **token_type** | `Bearer` | `Bearer` | `Bearer` | Bắt buộc (RFC 6749 quy định kiểu Bearer) |
| **expires_in** | `120` (giây) | `120` (giây) | `120` (giây) | Khuyến nghị (thời gian sống của access token) |
| **refresh_token** | Có (`rt_xxxx...`) | Có (`rt_yyyy...`) | **Không có** | Bắt buộc không phát refresh token cho Client Credentials (RFC 6749 mục 4.4.3) |
| **scope** | `wallet:read wallet:charge offline_access` | `wallet:read wallet:charge offline_access` | `rates:read` | Scope thực tế được cấp sau khi duyệt |
| **JWT sub (Subject)** | `u_alice` | `u_alice` | `taxi-m2m` | Định danh thực thể được ủy quyền |
| **JWT aud (Audience)** | `wallet-api` | `wallet-api` | `wallet-api` | Định danh Resource Server tiếp nhận token |
| **JWT principal_type** | `user` | `user` | `client` | Phân biệt quyền người dùng và quyền ứng dụng máy |
| **JWT alg (Chữ ký số)** | `ES256` (ECDSA P-256) | `ES256` (ECDSA P-256) | `ES256` (ECDSA P-256) | Ký bằng elliptic curve bất đối xứng an toàn cao |

---

## 5. Bằng Chứng Thực Tế (Evidence Trích Xuất)

### 5.1. Trace Redirect Của Lần Liên Kết Ví (Đã Che Mã Nhạy Cảm)
*(Trích xuất từ `evidence/redirect_trace.txt`)*

```http
[BƯỚC 1] Alice bấm "Liên kết ví Wallet" trên Taxi App
  URL: http://localhost:4002/auth/start

[BƯỚC 2] Taxi Server trả 302 Redirect sang Wallet AS /authorize
  URL: http://localhost:4000/authorize?client_id=taxi-web&redirect_uri=http://localhost:4002/cb&response_type=code&scope=wallet:read+wallet:charge+offline_access&state=xyz_1dab6f212cbf&code_challenge=GHpV4vntQE...&code_challenge_method=S256

[BƯỚC 3] Alice đăng nhập tài khoản ví tại Wallet AS
  URL: http://localhost:4000/login
  Body: {"username":"alice@wallet.example","password":"[PASSWORD_REDACTED]"}

[BƯỚC 4] Alice bấm "Đồng ý cấp quyền" trên màn hình Consent của AS
  URL: http://localhost:4000/consent
  Body: {"decision":"approve","scopes":["wallet:read","wallet:charge","offline_access"]}

[BƯỚC 5] Wallet AS cấp Authorization Code (sống 60s), 302 Redirect về Taxi Callback
  URL: http://localhost:4002/cb?code=[CODE_#O3qZMBdG... @ 11:09:15 AM]&state=xyz_1dab6f212cbf

[BƯỚC 6] Taxi Server gọi /token bằng HTTP Basic Auth (Back-channel)
  URL: http://localhost:4000/token
  Headers: {"Authorization":"Basic [CLIENT_BASIC_AUTH_REDACTED]"}
  Body: {"grant_type":"authorization_code","code":"[CODE_REDACTED]","code_verifier":"[CODE_VERIFIER_REDACTED]"}

[BƯỚC 7] Wallet AS trả về cặp Access Token (JWT ES256) và Refresh Token
  URL: http://localhost:4000/token
  Body: {"token_type":"Bearer","expires_in":120,"access_token":"[JWT_ES256_REDACTED exp=11:11:15 AM]","refresh_token":"[REFRESH_TOKEN_GEN_1_REDACTED]"}

[BƯỚC 8] Taxi Server gọi Wallet API đọc số dư khởi tạo qua JWT Bearer token
  URL: http://localhost:4001/wallet/balance
  Headers: {"Authorization":"Bearer [JWT_REDACTED]"}
  Body: {"user_id":"u_alice","balance":500000,"currency":"VND","principal_type":"user","client_id":"taxi-web"}
```

---

### 5.2. Log Job Thanh Toán Nền Kèm Mốc Exp Và Bộ Đếm Trừ Tiền Wallet API
*(Trích xuất từ `evidence/log_job_charge.txt`)*

- **Giao dịch 1 (Khi token còn hạn)**:
  - Alice Offline. Taxi Server gửi `POST /wallet/charges` kèm `Idempotency-Key: trip_alice_demo_01`.
  - Wallet API kiểm tra exp còn 118s $\rightarrow$ Trừ 85.000 đ thành công.
  - Số dư: $500.000 \rightarrow 415.000$ đ. **`charge_count = 1`**.
- **Giao dịch 2 (Thử nghiệm Idempotency-Key replay)**:
  - Gửi lại cùng request với `Idempotency-Key: trip_alice_demo_01`.
  - Wallet API phát hiện key đã tồn tại: trả lại kết quả cũ.
  - Số dư giữ nguyên: 415.000 đ. **`charge_count = 1` (Không tăng bộ đếm)**.
- **Giao dịch 3 (Token hết hạn & Tự động Refresh Token Rotation)**:
  - Token cũ hết hạn (`exp` đã qua). Taxi Server dùng `RT_Gen1` gửi lên `/token`.
  - Wallet AS xoay vòng: vô hiệu hóa `RT_Gen1`, phát hành `RT_Gen2` và Access Token mới.
  - Taxi Server dùng token mới trừ 85.000 đ cho chuyến thứ hai.
  - Số dư: $415.000 \rightarrow 330.000$ đ. **`charge_count = 2`**.

---

### 5.3. So Sánh Kết Quả Tấn Công Baseline (Before) vs Hardened (After)

| Mã Ca | Kịch bản tấn công | Kết quả Baseline (`attack_before.txt`) | Kết quả Hardened (`attack_after.txt`) | Đánh giá an ninh |
|---|---|---|---|---|
| **Ca 1** | `redirect_uri` lạ (`evil.example`) | `Status 302` $\rightarrow$ Redirect sang `http://evil.example/cb` | **`Status 400`** $\rightarrow$ `invalid_redirect_uri` (Báo lỗi tại chỗ) | **Đã bảo vệ**: Ngăn chặn hoàn toàn rò rỉ mã code sang server hacker. |
| **Ca 2** | Thiếu PKCE `code_challenge` | `Status 200` $\rightarrow$ Chấp nhận request không có PKCE | **`Status 302`** $\rightarrow$ `error=invalid_request` (Bắt buộc PKCE) | **Đã bảo vệ**: Chống lại việc app độc hoặc attacker hạ cấp giao thức. |
| **Ca 3** | Xin scope ngoài quyền (`wallet:admin`) | `Status 200` $\rightarrow$ Bỏ qua kiểm tra danh mục scope | **`Status 302`** $\rightarrow$ `error=invalid_scope` | **Đã bảo vệ**: Chặn đứng leo thang đặc quyền quản trị ví. |
| **Ca 4** | Sai `client_secret` tại `/token` | `Status 400` $\rightarrow$ Báo lỗi thiếu tham số (không kiểm tra secret) | **`Status 401`** $\rightarrow$ `invalid_client` | **Đã bảo vệ**: Buộc mọi confidential client phải xác thực Basic Auth. |
| **Ca 5** | Sai `code_verifier` (Trộm code) | `Status 200` $\rightarrow$ Bỏ qua PKCE, cấp token cho Hacker | **`Status 400`** $\rightarrow$ `invalid_grant` (PKCE verification failed) | **Đã bảo vệ**: Kẻ trộm code không có verifier thì không thể lấy token. |
| **Ca 6** | Client lạ đổi code (`taxi-m2m`) | `Status 200` $\rightarrow$ Client lạ đổi được code của người khác | **`Status 400`** $\rightarrow$ `invalid_grant` (Client ID mismatch) | **Đã bảo vệ**: Khóa chặt quyền đổi code cho đúng client đã yêu cầu. |
| **Ca 7** | Đổi code đã hết hạn TTL | `Status 200` $\rightarrow$ Chấp nhận code đã hết hạn | **`Status 400`** $\rightarrow$ `invalid_grant` (code expired) | **Đã bảo vệ**: Giới hạn cửa sổ khai thác code rò rỉ trong thời gian ngắn. |
| **Ca 8** | Dùng lại code lần 2 (Code Replay) | `Status 200` $\rightarrow$ Cho phép đổi mã code lần thứ hai | **`Status 400`** $\rightarrow$ `invalid_grant` **& Thu hồi khẩn cấp token lần 1** | **Đã bảo vệ**: Thực thi nghiêm ngặt RFC 6749 4.1.2. |
| **Ca 9** | Replay Refresh Token cũ đã xoay | `Status 200` $\rightarrow$ Cho phép tái sử dụng refresh token cũ | **`Status 400`** $\rightarrow$ `invalid_grant` **& Thu hồi toàn bộ Token Family** | **Đã bảo vệ**: Phát hiện rò rỉ token và bảo vệ ngay lập tức cả chuỗi token. |

---

## 6. Chính Sách Thu Hồi Quyền (Revocation Policy)

### Kịch bản Alice Bấm Gỡ Quyền Trên Màn Hình Ví
1. **Tại Wallet AS**:
   - Route `POST /consents/revoke` đánh dấu `revoked_at = NOW` trong bảng `consents`.
   - Lập tức vô hiệu hóa (`revoked_at = NOW`) toàn bộ Refresh Token Family của cặp `(u_alice, taxi-web)`.
2. **Đối với Refresh Token**:
   - Lần gọi tiếp theo của Taxi Server tới `POST /token grant_type=refresh_token` sẽ bị Wallet AS từ chối ngay lập tức:
     ```json
     HTTP 400 Bad Request
     {
       "error": "invalid_grant",
       "error_description": "User consent was revoked"
     }
     ```
   - Taxi Server nhận phản hồi này sẽ lập tức xóa token khỏi kho lưu trữ và cập nhật trạng thái sang `"Chưa liên kết ví"`.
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

Dự án đã hoàn thành **100% các yêu cầu cốt lõi và các phần mở rộng** của đề bài:
1. Độc lập 4 tiến trình với phân định Front-channel / Back-channel chuẩn xác.
2. Quy trình liên kết ví với PKCE S256 và Consent minh bạch, trình duyệt không chạm token.
3. Job thanh toán nền chạy khi người dùng Offline, Idempotency-Key chống trừ tiền 2 lần, và Refresh Token Rotation & Reuse Detection vững chắc.
4. Client Credentials M2M grant được phân quyền chặt chẽ qua claim `principal_type`.
5. Bộ kiểm thử an ninh 9 kịch bản tự động mô phỏng đầy đủ luồng User, kẽ hở hệ thống và phản ứng ngăn chặn của AS, trực quan hóa trên Sơ đồ tuần tự Live Sequence Diagram 5 cột sống động.
