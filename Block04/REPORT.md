# Block04 — báo cáo kỹ thuật và quyết định thiết kế

[Bản slide trình bày](REPORT.html) · [PLAN quyết định cuối](PLAN.md) · [Danh sách sản phẩm nộp](SUBMISSION-CHECKLIST.md).

## 1. Tiêu chí đạt

| Tiêu chí đề                                                           | Evidence tiêu biểu                                                                                               | Kết quả quan sát                                                     |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Baseline đủ/thiếu hàng và gọi thẳng Inventory                         | [baseline-direct](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/baseline-direct.json) · ĐẠT             | 201/409; direct giữ hàng dù không có order                           |
| HMAC, secret qua env, canonical method/path/timestamp/nonce/body hash | [inventory-replay](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-replay.json) · ĐẠT           | So sánh timingSafeEqual, nonce180s và request được nhận đúng một lần |
| Thiếu/sai chữ ký, sửa body, replay, timestamp ngoài cửa sổ            | [inventory-tamper](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-tamper.json) · ĐẠT           | Các ca401 có reason nội bộ, không thay kho                           |
| Kid lạ / khóa khác bị từ chối                                         | [inventory-unknown-kid](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-unknown-kid.json) · ĐẠT | Kid tra trong RAM; wrong-key có cả HMAC và Ed25519                   |
| Login bcrypt, user lạ/sai mật khẩu cùng401                            | [login-invalid](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/login-invalid.json) · ĐẠT                 | User store bcrypt/cost12; public response bằng nhau                  |
| JWT có sub/iss/aud/exp, allowlist và library                          | [jwt-login-only](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/jwt-login-only.json) · ĐẠT               | jose/EdDSA, TTL120, access201, chưa cấp refresh                      |
| JWT thiếu/sai/none/hết hạn bị từ chối                                 | [jwt-expired](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/jwt-expired.json) · ĐẠT                     | Gửi thẳng token cũ; TTL1s cho logs,5s cho ảnh, không đổi đồng hồ     |
| Refresh opaque/hash/rotation/family/logout                            | [refresh-reuse](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/refresh-reuse.json) · ĐẠT                 | A→B; reuseA401 và B401; transaction thu hồi                          |
| Refresh sau logout bị từ chối; policy JWT offline                     | [logout-access-valid](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/logout-access-valid.json) · ĐẠT     | Logout204, refresh401, access còn hạn201                             |
| Ed25519: private ở Order, verifier chỉ public                         | [inventory-ed25519](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-ed25519.json) · ĐẠT         | Inventory hasPrivateKeyEnv=false trong snapshot                      |
| Xoay K1→K2 không làm lỗi auth request hợp lệ                          | [key-rotation](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/key-rotation.json) · ĐẠT                   | Thêm public K2 → signer K2 → bỏ trustK1; traffic409 là thiếu hàng    |
| K1 cũ bị loại sau xoay                                                | [key-rotation](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/key-rotation.json) · ĐẠT                   | Request mới ký K1 nhận401, Order K2 tạo đơn201                       |

Các ca không được liệt kê hết trong dòng tiêu chí vẫn có trong [ma trận36 scenario](#ma-tran-ket-qua-api-day-du). HTTP200/201 ở đầu ca từ chối là bước login/setup hoặc lần gửi hợp lệ đầu tiên; không hiểu cả ca đều phải401. Traffic trong key-rotation có **9 request thiếu hàng, tất cả409**, không có401/502 trong nhóm traffic này; K1 mới bị401 có chủ đích sau khi loại khóa.

## 2. Cách làm và quyết định

### Hai chặng xác thực

Browser → Order: Bearer access JWT đại diện user. Order → Inventory: chữ ký request đại diện Order Service. Browser không giữ khóa ký S2S. REST được chọn theo quyền lựa chọn của đề; không dùng gRPC.

UI/proxy8080, Order8081, Inventory9090, đều loopback. SQLite riêng cho mỗi service. Baseline không auth; HMAC bảo vệ service; JWT thêm login/access chưa refresh; Refresh thêm rotation/logout; Asymmetric dùng Ed25519 cho S2S. Thay đổi mode tạo DB mới; chọn mục UI chỉ đổi view. Reset không xóa evidence.

### Inspect → plan → implement → run → verify

Đọc đề và source/luồng Block03; chốt các quyết định với agent; triển khai theo Baseline→HMAC→JWT→Refresh→Ed25519/rotation. [PLAN-ARCHIVE.md](PLAN-ARCHIVE.md) giữ bản đã có, [PLAN.md](PLAN.md) chốt quyết định cuối theo source. Không sửa Git history để giả thời điểm lập kế hoạch.

Lượt này rà soát source/sản phẩm, typecheck và thu logs36 scenario; sau đó chỉ thu ảnh28 luồng UI chính, không chạy lại test:ui. Snapshot lấy từ SQLite trước/sau, event lấy từ process thật. Source-manifest ghi hash của source/lock/config tại thời điểm thu và commit nền, có ghi nhận working tree chưa commit.

### Các quyết định thiết kế và lý do

| Nội dung                          | Quyết định đã thực hiện                                                                                                                                                                                                                                   | Lý do và đánh đổi                                                                                                                                                                                                                                                                                               |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chuỗi chuẩn hóa                   | UTF-8; tám dòng theo thứ tự cố định: v1, algorithm, kid, method, path, timestamp, nonce, SHA-256(raw body); nối LF, không LF cuối. Ký và gửi cùng buffer.                                                                                                 | Hai bên dựng đúng cùng bytes; method/path ngăn mang chữ ký sang thao tác khác, body hash phát hiện sửa nội dung. Version/algorithm/kid ràng buộc ngữ cảnh ký. Không sắp xếp lại JSON ở verifier vì cần kiểm đúng raw bytes nhận được.                                                                           |
| Thuật toán ký                     | HMAC-SHA256 ở mode HMAC/JWT/Refresh; Ed25519 ở mode Asymmetric. HMAC dùng timingSafeEqual sau kiểm độ dài; Ed25519 dùng crypto.sign/verify.                                                                                                               | HMAC gọn cho hai service cùng đội vận hành; Ed25519 tách quyền ký/kiểm nên lộ public key ở verifier không đủ ký giả. Làm cả hai để chứng minh khác biệt và xoay khóa. Không tự viết thuật toán, không tuyên bố benchmark.                                                                                       |
| Sinh và nạp khóa                  | Node crypto.randomBytes(32) sinh HMAC secret; generateKeyPairSync('ed25519') sinh K1/K2 và cặp JWT riêng. .local/lab.json gitignored → env khi spawn → state trong RAM. Inventory bất đối xứng chỉ nhận public key.                                       | Dùng nguồn ngẫu nhiên của thư viện; máy khác tự setup được, không hard-code khóa trong repo. Tách JWT/S2S và private/public giảm phạm vi lộ khóa. Env là cơ chế nạp, không phải file .env hay secret manager production; file lab không được nộp.                                                               |
| Cửa sổ timestamp và nơi lưu nonce | Timestamp Unix giây, ±60s; nonce random32bytes base64url, SQLite giữ180s, unique và transaction cùng reservation. Nonce dùng chung các kid.                                                                                                               | ±60s theo đề và chấp nhận lệch đồng hồ nhỏ. Timestamp một mình chưa chặn replay. Request có timestamp lớn hơn thời điểm verifier 60s có thể còn hợp lệ tới120s sau lần nhận đầu; giữ180s bao phủ cửa sổ đó và thêm biên. SQLite giữ nonce qua restart, transaction ngăn hai request đồng thời giữ hàng hai lần. |
| Mã lỗi                            | Public401 chung cho auth;400 input;405 method Inventory không hỗ trợ;409 thiếu hàng;403 Origin sai;404 route/tính năng chưa bật;502 Inventory từ chối auth qua Order;503 mất kết nối;504 timeout. Success200/201/204 theo endpoint.                       | Phân biệt xác thực, nghiệp vụ và lỗi phụ thuộc để demo/debug chính xác. Không trả reason chi tiết trong401 để hạn chế tiết lộ bước kiểm thất bại. Order trả502 khi credential S2S bị Inventory từ chối, không đánh đồng với JWT của browser sai. Reason/requestId chỉ nằm trong log nội bộ.                     |
| Claims JWT                        | sub=user ID; iss=block04-order; aud=block04-browser; iat=thời điểm cấp; exp=iat+120s mặc định; jti=ID token ngẫu nhiên. Bắt buộc cả sáu và chỉ dùng sub sau jwtVerify.                                                                                    | sub xác định ai đặt; iss/aud ràng buộc bên phát/nơi nhận; exp giới hạn thời gian credential bị lộ còn dùng được; iat/jti phục vụ truy vết và phân biệt token. jti hiện không phải denylist, iat không được dùng làm chính sách max-age riêng. TTL120s theo cấu hình đề; hook1/5s chỉ dùng thu evidence hết hạn. |
| Danh sách thuật toán cho phép     | JWT jose.jwtVerify nhận duy nhất EdDSA. Chữ ký S2S chỉ nhận thuật toán khớp SERVICE_ALGORITHM của mode: hmac-sha256 hoặc ed25519; không tự chuyển theo header caller.                                                                                     | Ngăn alg=none, hạ cấp/nhầm thuật toán và việc caller tự quyết cách verifier kiểm. JWT EdDSA là tên JWA; Ed25519 là thuật toán cặp khóa đang dùng. Khóa JWT tách riêng với S2S.                                                                                                                                  |
| Nơi lưu token                     | Access JWT chỉ trong biến JS memory; refresh trong cookie HttpOnly/SameSiteStrict, Secure theo cấu hình (COOKIE_SECURE=true khi dùng HTTPS); DB chỉ SHA-256 hash. Không localStorage/sessionStorage. Bản refresh cũ phục vụ demo chỉ ở memory server lab. | Tránh access tồn tại lâu sau tải lại trang; JS không đọc trực tiếp cookie HttpOnly, hash giảm thiệt hại khi chỉ lộ DB. Không có nghĩa là miễn XSS/CSRF; kết hợp SameSite và kiểm Origin. HTTP localhost có Secure=false để chạy lab; reload mất access và cần refresh/login lại.                                |
| Policy logout                     | Revoke refresh family, xóa refresh cookie và access đang dùng ở UI; bản sao access phục vụ demo vẫn chỉ ở memory. Access JWT cũ được API kiểm offline nhận tới exp, không denylist/introspection.                                                         | Giữ xác minh JWT độc lập, không thêm tra cứu thu hồi mỗi request. Đổi lại logout không vô hiệu access đã bị sao chép ngay; cửa sổ còn lại tối đa TTL của token. Muốn chặn ngay cần thêm state/tra cứu. Refresh rotation và reuse thu hồi cả family để ngăn gia hạn tiếp.                                        |

### Tham số bắt buộc

| Tham số             | Quyết định và bằng chứng                                                       |
| ------------------- | ------------------------------------------------------------------------------ |
| Access TTL mặc định | 120s; jwt-login-only ghi exp−iat=120, không cookie refresh                     |
| Timestamp           | Unix giây; verifier chấp nhận ±60s                                             |
| Nonce               | random32bytes base64url; SQLite giữ180s, lớn hơn120s                           |
| Password            | bcryptjs/cost12; user lạ dùng dummy compare                                    |
| JWT                 | jose, EdDSA allowlist; sub/iss/aud/exp/iat/jti                                 |
| Refresh             | random32bytes opaque; SHA256 trong DB; family tuyệt đối7ngày                   |
| Keygen              | HMAC32bytes, Ed25519K1/K2, jwt-1 tách biệt                                     |
| Khóa nạp runtime    | .local/lab.json → env child → state trong RAM; Inventory asymmetric chỉ public |

Test hết hạn rút TTL bằng hook: **1s cho API logs**, **5s cho ảnh UI**, không đổi đồng hồ và không để auto-refresh che401. Đây là cấu hình test, không thay TTL120 mặc định.

### Định nghĩa canonical và ví dụ

UTF-8, LF giữa các dòng, không LF cuối:

```text
v1
{algorithm}
{kid}
{HTTP method}
{path}
{timestamp Unix seconds}
{nonce base64url}
{SHA256 hex của raw body}
```

Header X-Service-Algorithm/Kid/Timestamp/Nonce/Signature. HMAC là base64url(HMAC-SHA256(secret, canonical)); Ed25519 là base64url(Sign(private key, canonical)). HMAC so bằng timingSafeEqual sau kiểm độ dài; Inventory dựng lại từ raw bytes, không tin hash do caller khai.

**Ví dụ HMAC đã tính trong lượt này:** body `{"sku":"A1","quantity":2}`, hash `293528338d66a4ec6cbed0bb8aa141b2a99fbb58ede6be81ea94d8e8b81ba8e9`, kid `hmac-1`, timestamp `1792073369`, signature `Zt94lqNEV4-SyXVCtqaoksYKRGxFIEdIZQ5ri_q1Rd8`; verify đúng=true, dùng khóa khác bị từ chối=true, sửa body bị từ chối=true. [Canonical đầy đủ và cả3ví dụ](SIGNING-EXAMPLE.md) · [Output JSON](evidence/submission-2026-10-15T14-07-57.974Z/signature-examples.json). Lệnh `npm run example:signature` dùng khóa lab local, không xuất secret/private key.

Canonical không chứa khóa và không phải chuỗi mã hóa. Canonical giống nhau mà secret/private key khác thì chữ ký vẫn khác. Ví dụ crypto này không thay bằng chứng HTTP/replay riêng.

### Thứ tự kiểm và truy vấn DB

Inventory: envelope→algorithm→kid trong RAM→timestamp→định dạng nonce→signature, rồi kiểm method/input và transaction nonce/stock/reservation. Chặn sớm thì bước sau chưa chạy. Ghi nonce cùng reservation trong transaction; request đã xác thực nhưng thiếu hàng vẫn tiêu thụ nonce.

Instrumentation demo có countSnapshot trước/sau và proxy đọc DB để quan sát; do đó không khẳng định request sai hoàn toàn không chạm DB. Chỉ khẳng định các kiểm bảo mật không cần DB chạy trước truy vấn nonce/nghiệp vụ. Order jwtVerify trước dùng sub/gọi Inventory/ghi order. Giới hạn này được ghi rõ để không trình bày quá mức.

## 3. Sản phẩm nộp và tính chính xác

| Sản phẩm theo đề                                          | File/đường dẫn                                                                                                                                             | Tình trạng                                                            |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| README chạy lại/keygen/env/scripts                        | [README.md](README.md)                                                                                                                                     | Đã cập nhật lệnh thực dùng và phiên bản từ package-lock               |
| PLAN quyết định cuối và bản kế hoạch đã có                | [PLAN.md](PLAN.md)                                                                                                                                         | Có PLAN-ARCHIVE.md; không giả mạo thời điểm lập kế hoạch              |
| Source Order/Inventory, script từng ca, thư viện/versions | [package.json](package.json)                                                                                                                               | 36 case scripts; source src/, client/, scripts/, tests/ và lockfile   |
| Định nghĩa canonical và ví dụ tính bằng khóa lab          | [SIGNING-EXAMPLE.md](SIGNING-EXAMPLE.md)                                                                                                                   | HMAC và hai key Ed25519, có signature/output kiểm thực; không lộ khóa |
| Bảng so sánh đối xứng/bất đối xứng                        | [REPORT.md#so-sanh-hmac-va-ed25519](REPORT.md#so-sanh-hmac-va-ed25519)                                                                                     | Có ai ký được, verifier lộ khóa và phân phối khóa                     |
| Kết quả request/status/reason, với JWT có exp             | [evidence/submission-2026-10-15T14-07-57.974Z/api/requests.csv](evidence/submission-2026-10-15T14-07-57.974Z/api/requests.csv)                             | Có per-case JSON/NDJSON và metadata của token thực được gửi           |
| Reservation trước/sau baseline và sau chữ ký              | [evidence/submission-2026-10-15T14-07-57.974Z/api/cases/baseline-direct.json](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/baseline-direct.json) | Checkpoint directBefore/directAfter tách khỏi toàn scenario           |
| Policy token/logout và trade-off                          | [REPORT.md#policy-luu-token-va-logout](REPORT.md#policy-luu-token-va-logout)                                                                               | Access memory, refresh HttpOnly/hash, offline tới exp                 |
| Ảnh UI người dùng và logs tương ứng                       | [evidence/submission-2026-10-15T14-07-57.974Z/ui/captures.json](evidence/submission-2026-10-15T14-07-57.974Z/ui/captures.json)                             | 28 tình huống chính,57PNG; không chụp code/tab cách ly/Thử thêm       |
| Bản trình bày cô đọng có ảnh phóng to                     | [REPORT.html](REPORT.html)                                                                                                                                 | Slide light mode, sơ đồ và ảnh mở popup                               |

Kiểm tra repo không track .local, node_modules, .env thật hay DB runtime; các path đó được gitignore. Không copy toàn thư mục làm bài nộp nếu nó chứa .local. Đề HTML/bài giảng là tài liệu tham khảo, không phải source do nhóm viết. Không đưa secret, private key, access token hay refresh token nguyên giá trị vào báo cáo, logs hay ảnh; signature của ví dụ được phép hiển thị vì không phải khóa/token.

PLAN cuối không thay thế lịch sử kế hoạch. Phần “nhóm đọc diff, giải thích log, bảo vệ quyết định” cần nhóm thực hiện trực tiếp khi trình bày; không thể đánh dấu đạt chỉ bằng file agent tạo.

## 4. Request/status/reason và exp của JWT

[requests.csv](evidence/submission-2026-10-15T14-07-57.974Z/api/requests.csv) chứa mọi request: method/path/input đã che, credential label, status thực/kỳ vọng, reason nội bộ, exp token thực và requestId. Mỗi [case JSON](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/) có request/response/headers đã che, snapshot và assertions. [events.ndjson](evidence/submission-2026-10-15T14-07-57.974Z/api/events.ndjson) là event service, có requestId để nối. Reason chi tiết không trả trong public 401.

| Ca bắt buộc / mở rộng                                                                                                  | HTTP theo thứ tự      | Reason của các request401             | exp ghi nhận trong ca (Unix giây) |
| ---------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------- | --------------------------------- |
| [inventory-missing](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-missing.json)                     | 401                   | missing_signature                     | Không gửi JWT / không áp dụng     |
| [inventory-bad-signature](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-bad-signature.json)         | 401                   | bad_signature                         | Không gửi JWT / không áp dụng     |
| [inventory-tamper](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-tamper.json)                       | 401                   | bad_signature                         | Không gửi JWT / không áp dụng     |
| [inventory-replay](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-replay.json)                       | 200 → 401             | replay                                | Không gửi JWT / không áp dụng     |
| [inventory-stale](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-stale.json)                         | 401                   | timestamp_outside_window              | Không gửi JWT / không áp dụng     |
| [inventory-future](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-future.json)                       | 401                   | timestamp_outside_window              | Không gửi JWT / không áp dụng     |
| [inventory-unknown-kid](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-unknown-kid.json)             | 401                   | unknown_kid                           | Không gửi JWT / không áp dụng     |
| [inventory-wrong-key](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-wrong-key.json)                 | 401                   | bad_signature                         | Không gửi JWT / không áp dụng     |
| [inventory-ed25519-wrong-key](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-ed25519-wrong-key.json) | 401                   | bad_signature                         | Không gửi JWT / không áp dụng     |
| [jwt-missing](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/jwt-missing.json)                                 | 401                   | missing_or_malformed_token            | Không gửi JWT / không áp dụng     |
| [jwt-bad-signature](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/jwt-bad-signature.json)                     | 200 → 401             | ERR_JWS_SIGNATURE_VERIFICATION_FAILED | 1792073444                        |
| [jwt-none](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/jwt-none.json)                                       | 200 → 401             | ERR_JOSE_ALG_NOT_ALLOWED              | 1792073447                        |
| [jwt-expired](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/jwt-expired.json)                                 | 200 → 401             | ERR_JWT_EXPIRED                       | 1792073330                        |
| [refresh-reuse](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/refresh-reuse.json)                             | 200 → 200 → 401 → 401 | refresh_reuse                         | 1792073461                        |
| [refresh-logout](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/refresh-logout.json)                           | 200 → 204 → 401       | refresh_reuse                         | 1792073463                        |

Ca JWT hết hạn: token thực gửi có **exp=1792073330**, kiểm lúc 1792073331, nhận401/ERR_JWT_EXPIRED. Ca thiếu JWT không có exp vì không có token. JWT alg=none/sai chữ ký có payload decode để ghi evidence, không coi là claims đã được server tin.

## 5. Reservation trước/sau và cùng request trước/sau bảo vệ

Các số sau từ **API scenario có DB mới**, không nhầm với ảnh UI đang chạy tuần tự:

| Lời gọi                        | Kho trước→sau | Reservation trước→sau | Order trước→sau |
| ------------------------------ | ------------- | --------------------- | --------------- |
| Baseline direct không ký, A1/2 | 10→8          | 0→1                   | 0→0             |
| HMAC direct không ký, A1/2     | 10→10         | 0→0                   | 0→0             |
| Replay request đã ký           | 10→8          | 0→1                   | 0→0             |

Baseline-direct còn gọi Order đủ hàng và thiếu hàng; snapshot cuối scenario là stock6/reservations2/orders1. Checkpoint directBefore/directAfter mới là số của riêng direct-call.

Hai chặng đều có cùng method/path/body trước và sau: Inventory POST /inventory/reservations A1/2 từ200 thành401 khi không ký; Order POST /orders A1/2 từ201 thành401 khi không JWT. Mỗi mode có DB riêng nên không giả rằng là cùng một database. Ảnh baseline UI có stock8→6 vì trước đó đã tạo một order; logs ảnh lưu riêng để đối chiếu chính xác.

<a id="policy-luu-token-va-logout"></a>

## Policy lưu token và logout

Access ở memory browser; refresh cookie HttpOnly/SameSiteStrict, Secure theo HTTPS (false ở localhostHTTP); DB chỉ SHA256. Schema hash/user_id/family_id/expires_at/revoked_at/replaced_by. Rotation A→B revoke A; reuse A thu hồi cả family và commit trước 401. Logout thu hồi family và xóa cookie. API offline vẫn nhận access còn hạn tới exp; không denylist/introspection. Script logout-access-valid quan sát204→401→201 đúng policy, không coi201 sau logout là lỗi.

<a id="so-sanh-hmac-va-ed25519"></a>

## So sánh HMAC và Ed25519

| Nội dung            | HMAC-SHA256                          | Ed25519                                                             |
| ------------------- | ------------------------------------ | ------------------------------------------------------------------- |
| Bên giữ khả năng ký | Order và mọi verifier có cùng secret | Chỉ bên giữ private key, ở lab là Order/launcher thử có fixture     |
| Inventory giữ       | Shared secret                        | Public keys của Order + trust set                                   |
| Lộ key tại verifier | Đủ để giả request Order              | Public key không ký giả được; chiếm cả process vẫn có thể sửa logic |
| Phân phối           | Cần kênh bí mật                      | Public có thể công khai nhưng phải xác thực nguồn                   |
| Xoay khóa           | Phân phối secret mới cho hai bên     | Thêm public K2→đổi private đang ký→ngừng tin public K1              |
| Bảo mật nội dung    | Không mã hóa, vẫn cần TLS            | Không mã hóa, vẫn cần TLS                                           |

## 6. Ảnh UI người dùng và logs

Chỉ chụp các luồng chính của Demo tương tác. Mỗi ca có ảnh toàn trang và cột bằng chứng. Không dùng ảnh source code, tab Kiểm chứng cách ly hay Thử thêm để thay demo người dùng. Ảnh full hiển thị input và ngữ cảnh; ảnh detail giúp đọc bước kiểm, response và snapshot. Các ảnh có thể mở lớn trong REPORT.html.

[Danh mục ảnh](evidence/submission-2026-10-15T14-07-57.974Z/ui/captures.json) · [Ledger request/log/snapshot UI](evidence/submission-2026-10-15T14-07-57.974Z/ui/observed-actions.json) · [UI events NDJSON](evidence/submission-2026-10-15T14-07-57.974Z/ui/events.ndjson).

| Ảnh                      | Tình huống                                                         | HTTP | File                                                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------ | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01-baseline-order        | Baseline: không JWT vẫn tạo đơn                                    | 201  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/01-baseline-order.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/01-baseline-order-detail.png)               |
| 02-baseline-insufficient | Thiếu hàng là lỗi nghiệp vụ, không trừ thêm kho                    | 409  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/02-baseline-insufficient.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/02-baseline-insufficient-detail.png) |
| 03-baseline-direct       | Baseline: gọi thẳng Inventory không ký vẫn giữ hàng                | 200  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/03-baseline-direct.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/03-baseline-direct-detail.png)             |
| 04-hmac-unsigned         | Cùng request không chữ ký: sau bảo vệ bị401                        | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/04-hmac-unsigned.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/04-hmac-unsigned-detail.png)                 |
| 05-hmac-valid            | Chữ ký hợp lệ: tạo reservation                                     | 200  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/05-hmac-valid.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/05-hmac-valid-detail.png)                       |
| 06-hmac-tamper           | Body lúc ký2 nhưng gửi3: chữ ký sai                                | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/06-hmac-tamper.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/06-hmac-tamper-detail.png)                     |
| 07-hmac-replay           | Cùng request và nonce: lần đầu200, replay401                       | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/07-hmac-replay.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/07-hmac-replay-detail.png)                     |
| 08-hmac-timestamp        | Timestamp quá cửa sổ ±60 giây                                      | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/08-hmac-timestamp.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/08-hmac-timestamp-detail.png)               |
| 09-hmac-wrong-key        | Canonical giống nhau nhưng sai secret thì chữ ký sai               | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/09-hmac-wrong-key.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/09-hmac-wrong-key-detail.png)               |
| 10-login-wrong           | Sai mật khẩu nhận401                                               | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/10-login-wrong.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/10-login-wrong-detail.png)                     |
| 11-login-unknown         | User không tồn tại nhận cùng401                                    | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/11-login-unknown.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/11-login-unknown-detail.png)                 |
| 12-login-claims          | Login cấp JWT: header và toàn bộ claims                            | 200  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/12-login-claims.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/12-login-claims-detail.png)                   |
| 13-jwt-valid             | JWT hợp lệ: Order kiểm rồi mới gọi Inventory                       | 201  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/13-jwt-valid.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/13-jwt-valid-detail.png)                         |
| 14-jwt-missing           | Không có JWT: Order từ chối, Inventory không được gọi              | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/14-jwt-missing.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/14-jwt-missing-detail.png)                     |
| 15-jwt-bad-signature     | JWT sai chữ ký bị từ chối                                          | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/15-jwt-bad-signature.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/15-jwt-bad-signature-detail.png)         |
| 16-jwt-none              | JWT alg=none bị từ chối                                            | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/16-jwt-none.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/16-jwt-none-detail.png)                           |
| 17-jwt-expired           | Chờ hết hạn thật rồi gửi trực tiếp token cũ:401                    | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/17-jwt-expired.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/17-jwt-expired-detail.png)                     |
| 18-refresh-rotation      | Refresh A đổi B, cùng family                                       | 200  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/18-refresh-rotation.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/18-refresh-rotation-detail.png)           |
| 19-refresh-reuse         | Dùng lại A: thu hồi cả family                                      | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/19-refresh-reuse.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/19-refresh-reuse-detail.png)                 |
| 20-refresh-b-rejected    | Refresh B cũng bị từ chối sau reuse A                              | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/20-refresh-b-rejected.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/20-refresh-b-rejected-detail.png)       |
| 21-logout                | Logout thu hồi family                                              | 204  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/21-logout.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/21-logout-detail.png)                               |
| 22-refresh-after-logout  | Gửi lại token đã giữ trước logout:401                              | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/22-refresh-after-logout.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/22-refresh-after-logout-detail.png)   |
| 23-access-after-logout   | Access JWT offline còn hạn vẫn được nhận sau logout                | 201  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/23-access-after-logout.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/23-access-after-logout-detail.png)     |
| 24-k2-before-trust       | Private K2 ký đúng nhưng Inventory chưa tin public K2:401          | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/24-k2-before-trust.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/24-k2-before-trust-detail.png)             |
| 25-k2-after-public       | Thêm public K2: request ký private K2 được nhận, Order vẫn chọn K1 | 200  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/25-k2-after-public.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/25-k2-after-public-detail.png)             |
| 26-order-signs-k2        | Order chuyển private K2, đơn hàng vẫn thành công                   | 201  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/26-order-signs-k2.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/26-order-signs-k2-detail.png)               |
| 27-k1-retired            | Ngừng tin public K1: request K1 mới bị401                          | 401  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/27-k1-retired.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/27-k1-retired-detail.png)                       |
| 28-k2-still-valid        | Sau khi loại K1, chữ ký K2 vẫn được nhận                           | 200  | [Ảnh đầy đủ](evidence/submission-2026-10-15T14-07-57.974Z/ui/28-k2-still-valid.png) · [Chi tiết](evidence/submission-2026-10-15T14-07-57.974Z/ui/28-k2-still-valid-detail.png)               |

<a id="ma-tran-ket-qua-api-day-du"></a>

## Ma trận kết quả API đầy đủ

| Scenario                                                                                                               | Mode       | HTTP thực tế                                                          | Kết quả |
| ---------------------------------------------------------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------- | ------- |
| [baseline-direct](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/baseline-direct.json)                         | baseline   | 200 → 201 → 409                                                       | PASS    |
| [business-success](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/business-success.json)                       | refresh    | 200 → 201                                                             | PASS    |
| [business-insufficient](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/business-insufficient.json)             | refresh    | 200 → 409                                                             | PASS    |
| [inventory-missing](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-missing.json)                     | hmac       | 401                                                                   | PASS    |
| [inventory-bad-signature](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-bad-signature.json)         | hmac       | 401                                                                   | PASS    |
| [inventory-tamper](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-tamper.json)                       | hmac       | 401                                                                   | PASS    |
| [inventory-replay](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-replay.json)                       | hmac       | 200 → 401                                                             | PASS    |
| [inventory-concurrent-replay](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-concurrent-replay.json) | hmac       | 200 → 401                                                             | PASS    |
| [inventory-stale](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-stale.json)                         | hmac       | 401                                                                   | PASS    |
| [inventory-future](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-future.json)                       | hmac       | 401                                                                   | PASS    |
| [inventory-unknown-kid](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-unknown-kid.json)             | asymmetric | 401                                                                   | PASS    |
| [inventory-wrong-key](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-wrong-key.json)                 | hmac       | 401                                                                   | PASS    |
| [inventory-wrong-method](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-wrong-method.json)           | hmac       | 401                                                                   | PASS    |
| [inventory-wrong-path](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-wrong-path.json)               | hmac       | 401                                                                   | PASS    |
| [inventory-ed25519](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-ed25519.json)                     | asymmetric | 200                                                                   | PASS    |
| [inventory-ed25519-wrong-key](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-ed25519-wrong-key.json) | asymmetric | 401                                                                   | PASS    |
| [inventory-persistence](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-persistence.json)             | hmac       | 200 → 401                                                             | PASS    |
| [login-invalid](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/login-invalid.json)                             | jwt        | 401 → 401                                                             | PASS    |
| [jwt-login-only](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/jwt-login-only.json)                           | jwt        | 200 → 201 → 404 → 404                                                 | PASS    |
| [jwt-missing](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/jwt-missing.json)                                 | jwt        | 401                                                                   | PASS    |
| [jwt-bad-signature](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/jwt-bad-signature.json)                     | jwt        | 200 → 401                                                             | PASS    |
| [jwt-none](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/jwt-none.json)                                       | jwt        | 200 → 401                                                             | PASS    |
| [jwt-expired](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/jwt-expired.json)                                 | jwt        | 200 → 401                                                             | PASS    |
| [jwt-issuer](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/jwt-issuer.json)                                   | jwt        | 200 → 401                                                             | PASS    |
| [jwt-audience](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/jwt-audience.json)                               | jwt        | 200 → 401                                                             | PASS    |
| [refresh-rotation](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/refresh-rotation.json)                       | refresh    | 200 → 200 → 201                                                       | PASS    |
| [refresh-reuse](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/refresh-reuse.json)                             | refresh    | 200 → 200 → 401 → 401                                                 | PASS    |
| [refresh-logout](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/refresh-logout.json)                           | refresh    | 200 → 204 → 401                                                       | PASS    |
| [refresh-expired](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/refresh-expired.json)                         | refresh    | 200 → 401                                                             | PASS    |
| [refresh-concurrent](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/refresh-concurrent.json)                   | refresh    | 200 → 200 → 401 → 401                                                 | PASS    |
| [refresh-persistence](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/refresh-persistence.json)                 | refresh    | 200 → 200 → 401 → 401                                                 | PASS    |
| [logout-access-valid](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/logout-access-valid.json)                 | refresh    | 200 → 204 → 401 → 201                                                 | PASS    |
| [key-rotation](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/key-rotation.json)                               | asymmetric | 200 → 409 → 409 → 409 → 409 → 409 → 409 → 409 → 409 → 409 → 401 → 201 | PASS    |
| [inventory-unavailable](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-unavailable.json)             | refresh    | 200 → 503                                                             | PASS    |
| [inventory-timeout](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/inventory-timeout.json)                     | refresh    | 200 → 504                                                             | PASS    |
| [origin-rejected](evidence/submission-2026-10-15T14-07-57.974Z/api/cases/origin-rejected.json)                         | refresh    | 403                                                                   | PASS    |

Assertions thực được ghi trong mỗi case; không chỉ suy ra PASS từ tên nút/status. Concurrent scenarios kiểm cả tập200/401 và tổng reservation/family, không áp thứ tự hoàn tất cố định.

## 7. Môi trường, thư viện và tái tạo

Runtime v22.21.0, win32/x64; Node22 báo node:sqlite experimental. Typecheck đạt trong [typecheck.log](evidence/submission-2026-10-15T14-07-57.974Z/typecheck.log). Không benchmark hay claim production.

| Library    | Version thực cài |
| ---------- | ---------------- |
| express    | 5.1.0            |
| jose       | 6.1.0            |
| bcryptjs   | 3.0.2            |
| zod        | 4.1.12           |
| typescript | 5.9.3            |
| tsx        | 4.20.6           |
| playwright | 1.56.0           |
| prettier   | 3.6.2            |

```powershell
npm ci
npm run setup
npm start
# UI: http://127.0.0.1:8080; student / mật khẩu fixture trong README
npm run example:signature
npm run evidence:submission
npm run check:secrets
```

Evidence:submission tạo logs và ảnh mới, không ghi đè bộ đang được báo cáo này trỏ tới và không chạy test:ui. Ảnh dùng browser Edge/Chrome headless cài sẵn; có PLAYWRIGHT_EXECUTABLE_PATH. UI capture dùng18080/18081/19090 và DB riêng; không dừng web8080 của người dùng.

Source digest SHA256: `1c0d3a165078df92ba22c01416de3dbaf5d7b2ac03c01900c04421636422fede`. Commit nền `d8d1d37ad2587326d9d819dae2cd6567a115519d`, working tree có thay đổi chưa commit; **không khẳng định HEAD đã chứa toàn bộ code đang nộp**. [Source manifest](evidence/submission-2026-10-15T14-07-57.974Z/source-manifest.json) có hash từng file và hash đề bài để truy vết đúng version. REPORT/slide là sản phẩm biên soạn sau thu evidence.

## Kiểm tra chất lượng sản phẩm cuối

[deliverables-audit.json](evidence/submission-2026-10-15T14-07-57.974Z/deliverables-audit.json) ghi **73 kiểm tra sản phẩm đạt**: file/ảnh có thật, links nội bộ tồn tại, source hash khớp, exp/reason đúng request, script đủ từng ca, PLAN archive khớp commit gốc và popup slide hoạt động. Secret scan và format check đạt. Gallery slide cố ý cuộn để xem28tình huống;16slide chính không mất link ảnh. Đây là audit sản phẩm, không phải chạy lại UI regression.

## 8. Trade-off và việc nhóm cần hoàn tất trực tiếp

HTTP loopback/SQLite single instance phù hợp lab. Không có transaction phân tán giữa giữ hàng và tạo order; crash có thể để lại reservation. Timeout cancellation chỉ chứng minh ca lab, không giải quyết commit ambiguity. JWT offline không logout tức thì. Snapshot/log tạo thêm DB reads và overhead. Lab có quyền điều khiển signer/trust và khóa fixture; không mở công khai như API production.

Nhóm trình bày **Problem → Solution → Demo → Evidence → Trade-off**, chạy cùng request trước/sau bảo vệ ở hai chặng, tự giải thích canonical/log/trust/family. Source và báo cáo hỗ trợ việc đó, không chứng minh thay phần vấn đáp. Không có sự xác nhận của giảng viên hay điểm số trong kết luận kỹ thuật này.
