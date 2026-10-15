# Block04 · Identity Lab

[Demo tương tác và bằng chứng theo đề](UI-DEMO-EVIDENCE.md): hai tab riêng, nút gửi ngay, HTTP/log/SQLite thật.

[Giải thích các scenario, snapshot và assertions](SCENARIOS-GUIDE.md).

**Sản phẩm nộp:** [REPORT.md](REPORT.md) · [REPORT.html — slide light mode](REPORT.html) · [Checklist](SUBMISSION-CHECKLIST.md) · [Ví dụ ký tái tạo](SIGNING-EXAMPLE.md). Mở REPORT.html bằng browser từ thư mục project; giữ nguyên thư mục evidence để ảnh hiển thị. Nhấp ảnh để phóng to.

Lab REST có Order API, Inventory, HMAC, JWT, refresh rotation/logout và Ed25519/key rotation. UI tiếng Việt giải thích hai ranh giới bằng request thật. [Plan trước code](PLAN.md) · [Kết quả và đường dẫn evidence](REPORT.md) · [Kịch bản trình bày](PRESENTATION.md).

## Chạy lại trên Windows / PowerShell

Yêu cầu Node **>=22.21.0**, npm; Internet chỉ cần để cài packages. Đã triển khai trên Node22.21.0. node:sqlite của Node22 có cảnh báo experimental; lab dùng API DatabaseSync. Không cần Docker, PostgreSQL hay protoc.

```powershell
cd 'D:\HCMUS\Nam 4\HK1\Web_NangCao\ClassEx\Block04'
npm ci
npm run setup
npm start
```

Mở **http://127.0.0.1:8080**. Dùng username **student**, password giả **Block04-demo-123!**. Đây là fixture công khai dành cho lab, không phải tài khoản thật.

- :8080 là launcher/UI và proxy cùng origin, :8081 là Order API, :9090 là Inventory. Có hai process service riêng và một process điều phối. Không chiếm hay tự dừng ứng dụng đang dùng các port này; startup sẽ báo lỗi.
- Ctrl+C dừng launcher và services. Có thể đổi LAB_PORT, ORDER_PORT, INVENTORY_PORT qua env trước khi chạy.
- Mặc định mốc **refresh**. Chọn mốc trên UI hoặc chạy `npm start -- --mode=asymmetric` (baseline/hmac/jwt/refresh/asymmetric).
- Chuyển mốc khởi động cặp services và database mới, xóa cookie/phiên UI. Không mang dữ liệu hay tài liệu từ Block03; source được viết gọn dựa trên validation, Stock và luồng Order→Inventory cũ.

## Cách dùng UI

Trong tab Demo, chọn **Baseline / Chữ ký / JWT / Refresh–Logout / Xoay khóa**. Chọn mục chỉ đổi nội dung xem; **Chuyển chế độ** tại mục demo hoặc **Reset database demo** mới tạo database mới. Hai cột hiển thị thao tác và bằng chứng liên quan. Canonical luôn hiện ở mục chữ ký; log, snapshot và kết quả được trình bày trực quan, không có vùng JSON/database thô. Mỗi mục có lịch sử riêng trong các lời gọi gần đây.

Hướng dẫn đầy đủ, gồm refresh token trước logout và tự refresh theo nhóm request: [UI-DEMO-EVIDENCE.md](UI-DEMO-EVIDENCE.md).

## Kiểm chứng

```powershell
npm run typecheck
npm test
npm run evidence:submission
# Tùy chọn khi cần regression, lượt audit sản phẩm cuối không chạy lại UI tests:
npm run test:ui
npm run check:secrets
```

- `npm test`: 36 scenarios integration qua HTTP thật, một test mỗi tình huống. Tự cấp port trống và dữ liệu cách ly, tự dừng services.
- `npm run evidence:submission`: thu logs36 scenarios và57 ảnh của28 luồng UI chính, ví dụ ký, environment và source manifest; lưu evidence/latest-submission.json. Chỉ capture UI, không chạy lại UI regression suite; dùng cặp services/DB riêng.
- `npm run evidence`: cùng bộ scenarios, xuất evidence timestamp gồm results.json, events.ndjson, environment.json và report.html; latest.json chỉ tới lần gần nhất. Giữ nguyên cả lần FAIL để trung thực lịch sử kiểm chứng.
- Chạy riêng: `npm run case:inventory-replay`, `npm run case:jwt-expired`, `npm run case:refresh-reuse`, `npm run case:key-rotation`. Mỗi case có npm script riêng; danh sách đầy đủ trong package.json. Cũng dùng được `npm run scenario -- <name>`.
- UI test dùng Edge/Chrome cài sẵn trên Windows. Có thể đặt PLAYWRIGHT_EXECUTABLE_PATH; nếu không có browser hệ thống, chạy `npx playwright install chromium`. Test ghi checks.json và ảnh desktop/mobile/rotation trong evidence/ui-\*.
- Các scenario chạy trên UI dùng **cặp services cách ly**, không trừ kho của luồng chính. Trong thời gian chạy, UI báo busy để tránh lẫn evidence.
- Test hết hạn dùng ACCESS_TTL_SECONDS=1 của process test và gọi trực tiếp Order API bằng token A. Không đổi đồng hồ hệ thống hay để UI refresh che mất401. Launcher mặc định120s.

## Sinh và nạp khóa

`npm run setup` dùng crypto của Node sinh HMAC32bytes, hai cặp Ed25519 s2s-k1/s2s-k2 và cặp Ed25519 jwt-1 riêng biệt. Chạy lại giữ nguyên khóa local. File **.local/lab.json** được ignore, không nộp; không copy nội dung vào prompt hay log.

Launcher đọc .local/lab.json và nạp giá trị khóa trực tiếp qua env từng process, không nhúng khóa vào source. File .env.example chỉ mô tả cấu hình; launcher không tự load file .env, muốn đổi cấu hình hãy đặt `$env:LAB_PORT=...` trong PowerShell trước khi chạy. Khóa không cần ghi vào .env.

| Chế độ / service          | Environment nhận được                              |
| ------------------------- | -------------------------------------------------- |
| HMAC / Order và Inventory | SERVICE_ALGORITHM, SERVICE_HMAC_SECRET             |
| Ed25519 / Order           | SERVICE_PRIVATE_KEYS (K1/K2); signer ban đầu K1    |
| Ed25519 / Inventory       | SERVICE_PUBLIC_KEYS (ban đầu chỉ public K1)        |
| JWT / Order               | JWT_PRIVATE_KEY, JWT_PUBLIC_KEY; key tách biệt S2S |

Inventory bất đối xứng không nhận HMAC secret, private key service hay private key JWT. Thiếu khóa cần thiết thì startup fail. .local chứa DB/khóa/cache phát sinh; source/evidence không chứa các giá trị bí mật.

Xoay thật qua IPC có acknowledgement: thêm public K2 và trust K1+K2 ở Inventory → chuyển Order ký K2 → gỡ K1 khỏi trust. Không restart, không reset nonce store. Scenario gửi traffic liên tục, yêu cầu toàn bộ request thiếu hàng trả409 (không401/502), rồi xác nhận request mới ký K1 bị401 và Order ký K2 tạo đơn201. Sau khi gỡ, public K1 còn trong bộ nhớ cache nhưng không được trust hay dùng xác minh.

## Hợp đồng HTTP

| API                                    | Input / credential                                 | Kết quả                                                                |
| -------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------- |
| POST /login                            | username/password JSON                             | 200 accessToken/tokenType/expiresAt/expiresIn; cookie refresh ở mốc4/5 |
| POST /refresh                          | cookie refresh_token                               | 200 access JWT mới + cookie B;401 khi không hợp lệ                     |
| POST /logout                           | cookie refresh_token, không cần access JWT còn hạn | 204, thu hồi family, xóa cookie; idempotent                            |
| POST /orders                           | sku/quantity JSON; Bearer JWT ở mốc3–5             | 201 orderId/sku/quantity/status;409 thiếu hàng                         |
| POST Inventory /inventory/reservations | sku/quantity JSON + chữ ký mốc2–5                  | 200 reserved/reservationId/available;401 auth                          |
| GET /health                            | không credential                                   | tình trạng service/mốc                                                 |

`sku` là chuỗi trim không rỗng tối đa80 ký tự; quantity là integer1..2147483647, từ chối field thừa. A1 fixture10, SKU khác tồn0. Lỗi input400, Order→Inventory auth fail502, unavailable503, timeout2s trả504. Không retry nội bộ. Reset lab bằng nút Reset database hoặc chuyển mốc; không có reset-stock public bypass xác thực.

## Chuỗi chuẩn hóa

UTF-8, các dòng ngăn bằng LF, **không LF cuối**:

```text
v1
{algorithm}
{kid}
POST
/inventory/reservations
{timestamp}
{nonce}
{sha256(rawBody)}
```

Algorithm cố định theo verifier: hmac-sha256 hoặc ed25519; không tin thuật toán do client tự chọn. Timestamp Unix seconds nguyên, cửa sổ ±60s. Nonce random32bytes base64url, giữ SQLite180s; unique nonce dùng chung mọi kid. Header X-Service-Algorithm/Kid/Timestamp/Nonce/Signature. Signature base64url.

Order serialize JSON một lần, hash/ký và gửi chính buffer đó. Inventory hash raw bytes trước khi xử lý nghiệp vụ. Method/path được ràng buộc; route không nhận query hoặc Content-Encoding. HMAC compare bằng timingSafeEqual sau khi kiểm tra độ dài. Xác minh trước transaction; ghi nonce và stock/reservation trong cùng transaction. Request hợp lệ nhưng thiếu hàng cũng tiêu thụ nonce. Nonce tồn tại sau restart, không chỉ ở RAM.

Ví dụ tái tạo bằng khóa lab: `npm run example:signature`. [SIGNING-EXAMPLE.md](SIGNING-EXAMPLE.md) có canonical và signature thực của lượt thu hiện tại, cùng verify đúng/khóa sai/body sửa. Script chỉ xuất output crypto, không xuất secret/private key. Chống replay đầy đủ được chứng minh riêng trong inventory-replay/concurrent/persistence.

## JWT, refresh và logout

- Password băm bcrypt qua bcryptjs, cost12. User không tồn tại vẫn chạy dummy compare và cùng response401 với password sai. Không log password.
- JWT dùng jose EdDSA allowlist duy nhất; kiểm signature, iss=block04-order, aud=block04-browser, exp và required claims trước khi dùng sub. Có iat/jti; TTL120s. Khóa JWT riêng, không tái sử dụng HMAC/service key.
- UI chỉ giữ access JWT trong biến bộ nhớ; không localStorage/sessionStorage. Refresh manual mặc định, tự refresh một lần sau401 là opt-in. Reload không tự gửi refresh; có thể bấm Refresh để khôi phục phiên từ cookie.
- Refresh random32bytes, DB chỉ SHA256. Schema có hash, user_id, family_id, expires_at, revoked_at, replaced_by; lifetime family tuyệt đối7ngày, rotation không kéo dài family.
- Refresh A đổi B trong transaction; A dùng lại thu hồi toàn family, **commit thu hồi rồi mới trả 401**. Hai refresh đồng thời chỉ một lần thành công, request reuse tiếp theo thu hồi cả B. UI không tự retry refresh song song.
- Cookie HttpOnly, SameSite=Strict, Path=/, Secure=false cho HTTP localhost. COOKIE_SECURE=true chỉ dùng khi có HTTPS phù hợp; lab không tự cấp TLS. Các POST ở Order/UI kiểm Origin nếu có và không bật CORS.
- Logout thu hồi family, xóa cookie và access trong UI. Access JWT cũ vẫn hợp lệ đến exp vì API kiểm offline; scenario logout-access-valid chứng minh điều này. Không có denylist.

## So sánh và giới hạn

| Thuộc tính       | HMAC-SHA256                              | Ed25519                                                                               |
| ---------------- | ---------------------------------------- | ------------------------------------------------------------------------------------- |
| Ai ký được       | Mọi bên có shared secret, gồm Inventory  | Order giữ private key                                                                 |
| Inventory giữ gì | Shared secret                            | Public keys + trust set                                                               |
| Verifier lộ key  | Attacker ký được như Order               | Public key không cho phép giả chữ ký; verifier bị chiếm quyền vẫn có thể bị sửa logic |
| Xoay khóa        | Phải phân phối secret mới cho cả hai bên | Public key mới trước, signer mới sau, gỡ key cũ cuối                                  |
| Bảo mật nội dung | Không mã hóa                             | Không mã hóa                                                                          |

Giới hạn chủ động: HTTP localhost chỉ lab, single-instance SQLite, synchronous DB phù hợp tải nhỏ, lab-control/IPC không phải admin API production. Không có giao dịch phân tán giữa giữ hàng và tạo order: crash ở giữa có thể để lại reservation; timeout cancellation chỉ giảm rủi ro, không giải quyết commit ambiguity. Request signature chống sửa/replay, không thay TLS. JWT offline không logout ngay lập tức. Không có benchmark, HA, browser XSS hardening hay production acceptance claim.

Evidence dùng dữ liệu giả; credential che bằng nhãn A/B, giữ exp và status/reason. Phân biệt status public 401 chung với log chi tiết; source code hay câu trả lời agent không thay thế bằng chứng chạy.
