# Block04 — plan trước implementation

Chốt với người dùng: project độc lập, REST, đủ HMAC + JWT + refresh rotation/logout + Ed25519/key rotation. UI bảng lab tiếng Việt, refresh thủ công mặc định, tùy chọn tự refresh.

## Nền và các mốc

Tái sử dụng luồng validation/giữ hàng/tạo order Block03; không mang build đóng băng, báo cáo hay evidence cũ. Hai process Order :8080 và Inventory :9090, loopback; SQLite riêng. Các mốc baseline / hmac / jwt / refresh (mặc định) / asymmetric. Launcher restart cặp service và dùng dữ liệu mới khi đổi mốc. Node, TypeScript/tsx, Express, Zod, jose, bcryptjs, node:sqlite; lock phiên bản thực cài.

## Quyết định bảo mật

Canonical UTF-8 LF, không LF cuối: v1, algorithm, kid, POST, /inventory/reservations, timestamp Unix seconds, nonce base64url 32 bytes, SHA256 hex raw body. Header X-Service-{Algorithm,Kid,Timestamp,Nonce,Signature}. HMAC-SHA256 với secret ngẫu nhiên 32 bytes, so sánh constant time. Ed25519 cùng canonical. Verifier tự chọn algorithm cấu hình, timestamp ±60s, nonce SQLite giữ 180s, unique insert và nghiệp vụ trong transaction. Không query/content encoding.
JWT EdDSA qua jose, key riêng với S2S; sub/iss=block04-order/aud=block04-browser/iat/exp/jti, TTL120s, hook TTL test. Bcrypt cost12, dummy hash cho user không tồn tại. Token access chỉ trong memory UI. Refresh random32bytes, DB chỉ SHA256 với family_id/expires_at/revoked_at/replaced_by; lifetime family tuyệt đối7ngày. Rotation transaction; reuse thu hồi cả family và commit trước401. Logout revoke family; JWT offline còn dùng đến exp. Cookie HttpOnly/SameSiteStrict/Path=/, Secure theo HTTPS; kiểm Origin nếu có, không CORS.
Keys sinh local, ignored, qua env của mỗi child. Inventory asymmetric chỉ nhận public keys. Xoay bằng IPC acknowledged: thêm K2 ở verifier -> signer K2 -> gỡ K1, không restart hay reset nonce.

## API và UI

POST /login, /refresh, /logout, /orders; POST Inventory /inventory/reservations; GET /health. 201 order,409 thiếu hàng,400 input,401 auth chung,502 lỗi auth upstream,503 unavailable,504 timeout2s, không retry. Fixture A1=10, transaction stock/reservation. UI lab loopback có selector mốc, login/order/refresh/logout, exp countdown, sơ đồ hai chặng và trace request thật, allowlist scenarios. Không log credential/password/private key/token nguyên giá trị. Evidence JSON/NDJSON/HTML có status/reason/exp/snapshot/actual assertions.

## Thứ tự và nghiệm thu

Baseline -> HMAC -> JWT -> refresh/logout -> asymmetric/rotation -> UI -> evidence/docs. Các ca: đủ/thiếu hàng; direct unsigned trước/sau; missing/bad signature/tamper/replay/concurrent replay/stale/future/unknown kid/wrong key/method/path; login sai/user lạ; JWT missing/bad/none/expired/iss/aud; refresh/reuse/family/concurrent/logout/expiry/persistence; logout JWT offline; traffic xuyên key rotation và reject K1 mới. Script riêng mỗi ca + suite; Playwright desktop/mobile. Evidence chỉ PASS khi chạy thật.

## Sản phẩm và giới hạn

README chạy PowerShell, keygen, versions, canonical example không lộ secret, bảng HMAC vs Ed25519, policy và tradeoffs; REPORT/evidence; talk track Problem/Solution/Demo/Evidence/Trade-off. Local HTTP, single-instance SQLite, no distributed order/reservation transaction, no production claim. Giữ nguyên Block03 và đề HTML.

## Điều chỉnh môi trường đã xác minh trước code

Máy có Node v22.21.0 (không phải24). Dùng Node >=22.21 với node:sqlite DatabaseSync sẵn có thay vì yêu cầu nâng runtime. Đây là thay đổi tương thích môi trường, không thay chức năng. Shell unified exec lỗi khởi tạo; chạy Node/npm qua child_process của Node tool và ghi kết quả thật.

## Ghi nhận sau triển khai

UI/launcher giữ port8080, proxy Order process8081 và Inventory9090 để selector thay mốc không đổi origin/cookie. Đây là bố trí port cụ thể của launcher đã nêu trong plan. Test có thêm snapshot checkpoint riêng cho direct baseline và log acknowledged từng bước xoay khóa. Không thay đổi phạm vi đã chốt.
