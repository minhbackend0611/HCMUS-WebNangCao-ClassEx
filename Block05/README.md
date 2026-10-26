# Bài Tập Block 5: Ủy Quyền OAuth2 Giữa Taxi Và Wallet

Dự án hiện thực trọn vẹn mô hình ủy quyền chuẩn **OAuth2 với PKCE (RFC 7636)**, **Refresh Token Rotation**, và **Client Credentials** giữa dịch vụ gọi xe **Taxi** và ví điện tử **Wallet**, phục vụ môn Web Nâng Cao (Tuần 3, Block 5).

---

## 1. Kiến Trúc 4 Tiến Trình Độc Lập

| Thành phần | Cổng (Port) | Vai trò OAuth2 | Trách nhiệm chính |
|---|---|---|---|
| **Wallet AS** | `http://localhost:4000` | Authorization Server | Quản lý người dùng (`Alice`, `Bob`), trang login/consent, cấp Authorization Code, xác thực Basic Auth và cấp cặp `access_token` (JWT ES256) + `refresh_token`. Công bố JWKS tại `/.well-known/jwks.json`. |
| **Wallet API** | `http://localhost:4001` | Resource Server | Thẩm định JWT ES256 **offline** qua JWKS của AS. Quản lý số dư (`GET /wallet/balance`), trừ tiền (`POST /wallet/charges`) và bảng giá (`GET /public/rates`, scope `rates:read`). |
| **Taxi Server** | `http://localhost:4002` | Confidential Client | Giữ `client_secret` và kho token server (tách biệt khỏi log/session). Sinh PKCE (`code_verifier`, `code_challenge`), nhận callback `/cb`, đổi token và kích hoạt Job thanh toán nền tuần tự (Per-user Mutex Lock). |
| **Taxi App** | `http://localhost:4003` | Frontend UI & Inspector | Giao diện mô phỏng điện thoại của Alice, Bộ điều khiển TTL phục vụ demo (3s/5s), Nút **"🔄 Reset Dữ Liệu Demo"**, và **Live Protocol Inspector** hiển thị luồng Request/Response thời gian thực (SSE). |

---

## 2. Hướng Dẫn Cài Đặt & Khởi Động

### Yêu cầu môi trường
- **Node.js**: Phiên bản 18+ (Đã kiểm thử tối ưu trên Node v20/v22/v26).
- **Trình duyệt**: Chrome, Firefox, Safari hoặc Edge.

### Bước 1: Cài đặt thư viện
```bash
npm install
```

### Bước 2: Sinh cặp khóa ECDSA P-256 (ES256)
Lệnh này sẽ tự động sinh cặp khóa bất đối xứng, lưu `keys/private.pem`, xuất `keys/jwks.json` và tạo file cấu hình `.env`:
```bash
npm run generate-keys
```

### Bước 3: Khởi động đồng thời cả 4 tiến trình
```bash
npm start
```
*Tất cả 4 tiến trình (:4000, :4001, :4002, :4003) sẽ được kích hoạt đồng thời với màu sắc log phân biệt rõ ràng trong cùng một cửa sổ terminal.*

### Bước 4: (Tùy chọn) Chạy tự động toàn bộ luồng demo trong Terminal
```bash
npm run demo
```
*Kịch bản sẽ tự động reset hệ thống, thực hiện liên kết ví, đổi token, kiểm tra số dư, giả lập Alice offline và chạy job thanh toán kèm refresh token rotation.*

---

## 3. Trải Nghiệm Demo Trực Tiếp Trên Trình Duyệt

Mở trình duyệt truy cập: **`http://localhost:4003`**

### Kịch bản 1: Luồng chuẩn Liên kết ví (Authorization Code + PKCE)
1. Bấm **"🔗 Liên Kết Ví Wallet (OAuth2)"**.
2. Trình duyệt chuyển sang `http://localhost:4000/authorize`.
3. Đăng nhập với tài khoản ví của Alice:
   - Tên đăng nhập: `alice@wallet.example`
   - Mật khẩu: `alice123`
4. Xem màn hình **Consent** liệt kê các quyền: `wallet:read`, `wallet:charge`, `offline_access`.
5. Bấm **"Đồng ý cấp quyền"**.
6. AS cấp code, chuyển hướng về Taxi Server `http://localhost:4002/cb`, Taxi Server đổi code lấy token qua back-channel và hiển thị trạng thái **"Đã liên kết"** cùng số dư **500.000 đ** trên giao diện Taxi App!
7. Quan sát cột phải **Live Protocol Inspector**: từng bước giao tiếp được ghi lại và che (`redact`) các thông tin nhạy cảm.

### Kịch bản 2: Job thanh toán nền sau chuyến đi khi Alice đã Offline
1. Bấm nút **"● Đang mở app (Online)"** $\rightarrow$ Chuyển thành **"○ Đã thoát app (Offline)"** (Xóa session trên trình duyệt để giả lập Alice vắng mặt).
2. Bấm **"⚡ Chạy Job Thanh Toán (85.000 đ)"**:
   - Taxi Server dùng per-user mutex lock, tự động gọi Wallet API trừ tiền thành công.
   - Số dư ví giảm còn **415.000 đ**, bộ đếm trừ tiền tăng lên **1**.
3. Bấm **"🔁 Gửi Lại Cùng Idempotency-Key"**:
   - Wallet API phát hiện `Idempotency-Key` trùng lặp, trả về kết quả cũ mà **KHÔNG trừ tiền lần 2** và **KHÔNG tăng bộ đếm**!
4. Thử nghiệm **Refresh Token Rotation**:
   - Trên bộ điều khiển TTL, bấm nút **5s** cho Access Token.
   - Bấm **"⏳ Ép Hết Hạn Token & Kích Hoạt Refresh"**: Taxi Server tự động dùng `refresh_token` để lấy cặp token mới rồi mới trừ tiền!

### Kịch bản 3: Nút Reset Dữ Liệu Demo (1-Click Reset)
- Bấm nút đỏ **"🔄 Reset Dữ Liệu Demo"** trên thanh tiêu đề:
  - Tự động xóa token và session tại Taxi Server.
  - Xóa sạch `auth_codes`, `refresh_tokens`, `consents` tại Wallet AS.
  - Khôi phục số dư ví Alice về `500.000 đ`, `charge_count = 0` tại Wallet API.
  - Xóa trắng log inspector, sẵn sàng cho lượt trình diễn mới tức thì.

### Theo dõi luồng và chạy bộ kiểm thử ngay trên web
- Hai sơ đồ **Liên kết ví** và **Thanh toán nền** ở đầu trang tô sáng theo sự kiện thật từ các service và Protocol Inspector.
- Phần **Kiểm thử bảo mật** ở cuối trang có hai nút chạy đủ 9 kịch bản:
  - **Baseline (before)**: chạy trước khi bật các kiểm tra bảo vệ để thấy trường hợp nào bị lọt.
  - **Hardened (after)**: chạy lại sau khi gia cố; từng kịch bản hiển thị **Bị chặn** hoặc **Lọt qua** và log được stream ngay trên trang.
- Kết quả vẫn được lưu vào evidence/attack_before.txt hoặc evidence/attack_after.txt, giống khi chạy bằng npm.
- Bộ kiểm thử reset dữ liệu OAuth của Wallet AS và thay đổi mode bảo vệ. Sau khi so sánh, bấm **Reset Dữ Liệu Demo** rồi liên kết ví lại trước khi demo thanh toán.
- Nút **Chạy kiểm tra M2M** kiểm tra Client Credentials: taxi-m2m nhận token không có refresh token, đọc được bảng giá với scope rates:read, bị từ chối nếu xin wallet:charge và không thể gọi API trừ tiền. Secret và access token không được gửi về trình duyệt.

---

## 4. Chạy Script Tấn Công & Thẩm Định An Ninh

Dự án cung cấp bộ kịch bản tự động kiểm thử **9 kịch bản tấn công** bắt buộc theo đề bài:

### Chạy chế độ Hardened (Đã gia cố an ninh):
```bash
npm run attack:after
```
*Kết quả chi tiết được xuất ra màn hình và lưu vào file `evidence/attack_after.txt`.*

### Chạy chế độ Baseline (Trước khi gia cố để so sánh):
```bash
npm run attack:before
```
*Kết quả được lưu vào file `evidence/attack_before.txt`.*

### Xuất Bảng Thống Kê Grant RFC 6749:
```bash
npm run inspect:grants
```
*Kết quả thu thập thực tế từ endpoint `/token` được ghi vào `evidence/grant_table.md`.*

---

## 5. Bảng Danh Sách Kiểm Tra An Ninh Của Wallet AS

| STT | Endpoint | Kiểm tra an ninh | Khi vi phạm | Kịch bản chặn đứng |
|---|---|---|---|---|
| **1** | `GET /authorize` | `client_id` có đăng ký | Báo lỗi **HTTP 400 tại AS, KHÔNG redirect** | Client giả mạo |
| **2** | `GET /authorize` | `redirect_uri` khớp chính xác chuỗi đăng ký | Báo lỗi **HTTP 400 tại AS, KHÔNG redirect** | Open Redirect, đánh cắp code |
| **3** | `GET /authorize` | `response_type === "code"` | Redirect 302 kèm `error=unsupported_response_type` | Ép hạ cấp giao thức |
| **4** | `GET /authorize` | Có `code_challenge` với method `S256` | Redirect 302 kèm `error=invalid_request` | Chặn bắt code trên thiết bị |
| **5** | `GET /authorize` | `scope` nằm trong `allowed_scopes` | Redirect 302 kèm `error=invalid_scope` | Xin vượt quyền client |
| **6** | `POST /token` | HTTP Basic Auth `client_secret` | Trả mã `401 {"error": "invalid_client"}` | Giả mạo Client |
| **7** | `POST /token` | PKCE `SHA-256(verifier) == challenge` | Trả mã `400 {"error": "invalid_grant"}` | Kẻ tấn công cướp được code |
| **8** | `POST /token` | Code cấp đúng cho client đang gọi | Trả mã `400 {"error": "invalid_grant"}` | Client khác đổi trộm code |
| **9** | `POST /token` | Code còn hạn sử dụng (< 60s) | Trả mã `400 {"error": "invalid_grant"}` | Đổi code quá hạn |
| **10** | `POST /token` | Code dùng 1 lần (Single-use atomic transaction) | Thu hồi toàn bộ token family đã cấp | Code Replay Attack |
| **11** | `POST /token` | Refresh Token Reuse Detection (`replaced_by`) | Thu hồi toàn bộ Refresh Family | Replay Token cũ bị lộ |

---

## 6. Trade-offs và So Sánh Với Production AS

1. **Lưu trữ Token**:
   - *Lab*: Dùng SQLite với transaction nguyên tử `better-sqlite3`, lưu SHA-256 hash của code và refresh token.
   - *Production (như Keycloak / Auth0)*: Cần lưu trữ phân tán (Redis Cluster, CockroachDB) với hỗ trợ clustering, multi-region replication và distributed locks.
2. **Access Token Revocation**:
   - *Lab*: Wallet API kiểm tra JWT **offline** thông qua public key từ JWKS; access token sống ngắn (120s) nên nếu người dùng gỡ quyền, token vẫn có hiệu lực tối đa tới thời điểm `exp`.
   - *Production*: Kết hợp token sống ngắn (30s - 60s) hoặc sử dụng Token Revocation List / Bloom filter / Back-channel Logout (RFC 8693) khi cần thu hồi tức thì.
3. **Cơ chế PKCE**:
   - Bắt buộc phương pháp `S256`, cấm hoàn toàn method `plain` để đảm bảo an toàn tuyệt đối ngay cả khi traffic front-channel bị giám sát.
