# Bài Tập Block 5: Ủy Quyền OAuth2 Giữa Taxi Và Wallet

Dự án hiện thực trọn vẹn mô hình ủy quyền chuẩn **OAuth2 với PKCE (RFC 7636)**, **Refresh Token Rotation & Reuse Detection (RFC 6749 mục 6)**, và **Client Credentials (RFC 6749 mục 4.4)** giữa dịch vụ gọi xe **Taxi** và ví điện tử **Wallet**, phục vụ môn Web Nâng Cao (Tuần 3, Block 5).

---

## 1. Danh Mục Sản Phẩm Nộp Theo Yêu Cầu Đề Bài

| Sản phẩm | Tên file / Vị trí | Mô tả |
|---|---|---|
| **Hướng dẫn cài đặt & chạy** | [`README.md`](./README.md) | Tài liệu hướng dẫn setup, sinh khóa, chạy 4 tiến trình và chạy kiểm thử (file này). |
| **Kế hoạch & Quyết định thiết kế** | [`PLAN.md`](./PLAN.md) | Ghi nhận các quyết định kiến trúc, tech stack, contract JWT, 10 lớp bảo mật đã chốt trước khi code. |
| **Báo cáo triển khai chi tiết** | [`REPORT.md`](./REPORT.md) | Báo cáo chi tiết cách đáp ứng mọi yêu cầu đề bài, bảng kiểm tra AS, bảng grant, policy thu hồi, phân tích trade-offs. |
| **Slide thuyết trình 5 phần** | [`PRESENTATION.html`](./PRESENTATION.html) | Bản trình chiếu tương tác hiện đại trình bày đủ 5 phần: **Problem, Solution, Demo, Evidence, Trade-off**. |
| **Mã nguồn 4 tiến trình** | `wallet-as/`, `wallet-api/`, `taxi-server/`, `taxi-app/` | Toàn bộ mã nguồn Node.js (ESM), SQLite, Express, Jose, Bcrypt, OpenID Client. |
| **Script kiểm thử an ninh 9 ca** | `attack-suite/run-attacks.js` | Tự động hóa 9 kịch bản tấn công, hỗ trợ chạy lẻ từng ca hoặc chạy toàn bộ ở 2 chế độ Before/After. |
| **Bằng chứng chạy thực tế** | `evidence/` | Thư mục chứa bằng chứng thực tế: `attack_before.txt`, `attack_after.txt`, `redirect_trace.txt`, `log_job_charge.txt`, `grant_table.md`, `tradeoffs.md`. |

---

## 2. Kiến Trúc 4 Tiến Trình Độc Lập

| Thành phần | Cổng (Port) | Vai trò OAuth2 | Trách nhiệm chính |
|---|---|---|---|
| **Wallet AS** | `http://localhost:4000` | Authorization Server | Quản lý người dùng (`Alice`, `Bob`), trang login/consent, cấp Authorization Code, xác thực Basic Auth và cấp cặp `access_token` (JWT ES256) + `refresh_token`. Công bố JWKS tại `/.well-known/jwks.json`. |
| **Wallet API** | `http://localhost:4001` | Resource Server | Thẩm định JWT ES256 **offline** qua JWKS của AS. Quản lý số dư (`GET /wallet/balance`), trừ tiền (`POST /wallet/charges`) và bảng giá (`GET /public/rates`, scope `rates:read`). Hỗ trợ `Idempotency-Key`. |
| **Taxi Server** | `http://localhost:4002` | Confidential Client | Giữ `client_secret` và kho token server (tách biệt khỏi log/session). Sinh PKCE (`code_verifier`, `code_challenge`), nhận callback `/cb`, đổi token và kích hoạt Job thanh toán nền tuần tự (Per-user Mutex Lock). |
| **Taxi App** | `http://localhost:4003` | Frontend UI & Inspector | Giao diện Light Mode mô phỏng 2 app (Taxi & Wallet có màn hình đăng nhập riêng), Sơ đồ tuần tự Sequence Diagram thời gian thực (5 Actor), Ô cố định soi gói tin giao thức, Bộ điều khiển TTL (3s/5s), và Nút **"🔄 Reset Dữ Liệu Demo"**. |

---

## 3. Hướng Dẫn Cài Đặt & Khởi Động Nhanh (Quick Start)

### Yêu cầu môi trường
- **Node.js**: Node 22 đã được dùng để kiểm tra; dependencies yêu cầu Node 20 trở lên.
- **Trình duyệt**: Chrome, Firefox, Safari hoặc Edge.

### Bước 1: Cài đặt thư viện dependencies
```bash
npm install
```

### Bước 2: Sinh cặp khóa ECDSA P-256 (ES256)
Lệnh này sinh cặp khóa bất đối xứng, hai client secret ngẫu nhiên và file `.env` cục bộ:
```bash
npm run generate-keys
```
Lệnh ghi đè `.env` và cặp khóa cũ. Dừng app và lưu lại các cấu hình tùy chỉnh trước khi chạy; token đã ký bằng khóa cũ sẽ không còn dùng được. AS cập nhật hash secret lab trong SQLite khi khởi động.

### Bước 3: Khởi động đồng thời cả 4 tiến trình
```bash
npm start
```
*Tất cả 4 tiến trình (:4000, :4001, :4002, :4003) sẽ được kích hoạt đồng thời với màu sắc log phân biệt rõ ràng trong cùng một cửa sổ terminal.*

### Bước 4: Chạy tự động luồng Demo mẫu trong Terminal
```bash
npm run demo
```
*Kịch bản tự động reset hệ thống, thực hiện liên kết ví, đổi token, kiểm tra số dư, giả lập Alice offline và chạy job thanh toán kèm refresh token rotation.*

---

## 4. Trải Nghiệm Demo Trực Tiếp Trên Trình Duyệt

Mở trình duyệt truy cập: **`http://localhost:4003`** (Giao diện Light Mode).

### Kịch bản 1: Luồng chuẩn Liên kết ví (Authorization Code + PKCE)
1. Trên màn hình Taxi App (cột trái), bấm **"🔗 Liên Kết Ví Wallet (OAuth2)"**.
2. Trình duyệt mở trang `http://localhost:4000/authorize`.
3. Đăng nhập tài khoản ví của Alice (`alice@wallet.example` / `alice123`).
4. Xem màn hình **Consent** liệt kê các quyền: `wallet:read`, `wallet:charge`, `offline_access`.
5. Bấm **"Đồng ý cấp quyền"**.
6. AS cấp code, chuyển hướng về Taxi Server `http://localhost:4002/cb`, Taxi Server đổi code lấy token qua back-channel và hiển thị trạng thái **"Đã liên kết"** cùng số dư **500.000 đ** trên giao diện Taxi App!
7. **Sơ đồ tuần tự (Sequence Diagram)**:
   - Các bước giao tiếp được vẽ trực tiếp bằng đường mũi tên giữa các Actor: **Trình duyệt**, **Taxi Server**, **Wallet AS**, **Wallet API**.
   - **Ô cố định (Fixed Details Panel)**: Bấm vào bất kỳ mũi tên nào trên sơ đồ để xem URL đầy đủ, bóc tách tham số và payload JSON.

### Kịch bản 2: Job thanh toán nền sau chuyến đi khi Alice đã Offline
1. Bấm nút **"● Đang mở app (Online)"** $\rightarrow$ Chuyển thành **"○ Đã thoát app (Offline)"** (Giả lập Alice đã thoát ứng dụng).
2. Bấm **"⚡ Chạy Job Thanh Toán (85.000 đ)"**:
   - Taxi Server dùng per-user mutex lock, tự động gọi Wallet API trừ tiền thành công.
   - Số dư ví giảm còn **415.000 đ**, bộ đếm trừ tiền tăng lên **1**.
3. Bấm **"🔁 Gửi Lại Cùng Idempotency-Key"**:
   - Wallet API phát hiện `Idempotency-Key` trùng lặp, trả về kết quả cũ mà **KHÔNG trừ tiền lần 2** và **KHÔNG tăng bộ đếm**!
4. Thử nghiệm **Refresh Token Rotation**:
   - Nút **"⏳ Ép Hết Hạn Token & Kích Hoạt Refresh"** mô phỏng nhánh refresh ngay; nó không thay đổi `exp` của JWT đã cấp.
   - Để kiểm tra token hết hạn thật và ghi thời gian `exp`, chạy `npm run evidence`; script dùng TTL thử nghiệm 15 giây và chờ qua `exp`.

### Kịch bản 3: Gỡ quyền từ App Wallet (Revoke Consent)
1. Tại màn hình Wallet App, mục Ứng dụng đã cấp quyền, bấm nút đỏ **"🚫 Gỡ Quyền (Revoke Consent)"**.
2. Wallet AS đánh dấu `revoked_at` cho consent và hủy toàn bộ refresh token family của cặp Alice - Taxi.
3. Khi Taxi Server cố gắng refresh token tiếp theo, Wallet AS trả **`invalid_grant`** và Taxi xóa token cục bộ. JWT cũ còn hạn có thể được Wallet API chấp nhận tới `exp`.

### Kịch bản 4: Nút Reset Dữ Liệu Demo (1-Click Reset)
- Bấm nút đỏ **"🔄 Reset Dữ Liệu Demo"** trên thanh tiêu đề:
  - Tự động xóa token và session tại Taxi Server.
  - Xóa sạch `auth_codes`, `refresh_tokens`, `consents` tại Wallet AS.
  - Khôi phục số dư ví Alice về `500.000 đ`, `charge_count = 0` tại Wallet API.
  - Xóa trắng sơ đồ Sequence Diagram, sẵn sàng cho lượt trình diễn mới tức thì.

---

## 5. Chạy Script Tấn Công & Thẩm Định An Ninh

Dự án cung cấp bộ kịch bản tự động kiểm thử **9 kịch bản tấn công** bắt buộc theo đề bài:

Xem [hướng dẫn kiểm tra chi tiết](HUONG_DAN_KIEM_TRA.md) để chạy demo, ghi evidence và kiểm tra bổ sung consent giả mạo, scope refresh, gỡ quyền và M2M. Các script này reset dữ liệu OAuth lab.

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

### Chạy kiểm thử từng ca riêng lẻ trực tiếp trên UI:
- Tại khu vực **"9 KỊCH BẢN TẤN CÔNG BẮT BUỘC"** trên trang `http://localhost:4003`:
  - Có các nút bấm chuyển chế độ **🔴 Baseline** $\leftrightarrow$ **🟢 Hardened**.
  - Có các nút **"▶ Test"** cho từng ca từ 1 đến 9.
  - Khi bấm Test bất kỳ ca nào, Live Sequence Diagram sẽ vẽ **toàn bộ luồng nghiệp vụ của User, điểm hở hệ thống bị lợi dụng, mũi tên tấn công từ cột Hacker (ngoài cùng bên phải) và phản ứng chặn đứng của Wallet AS**!

### Xuất Bảng Thống Kê Grant RFC 6749:
```bash
npm run inspect:grants
```
*Kết quả thu thập thực tế từ endpoint `/token` được ghi vào `evidence/grant_table.md`.*

---

## 6. Xem Slide Thuyết Trình (Presentation Deck)

Mở file [`PRESENTATION.html`](./PRESENTATION.html) trực tiếp trên bất kỳ trình duyệt nào:
- Thiết kế tương tác hiện đại với phím mũi tên `←` / `→` để chuyển slide.
- Bao gồm đầy đủ 5 phần theo chuẩn đề bài:
  1. **Problem**: Bài toán nghiệp vụ và các rủi ro an ninh trong ủy quyền OAuth2.
  2. **Solution**: Kiến trúc 4 tiến trình, PKCE S256, Refresh Token Rotation, Client Credentials.
  3. **Demo**: Hướng dẫn 5 kịch bản demo sống động trên giao diện web.
  4. **Evidence**: Dữ liệu thật từ 9 ca tấn công, trace redirect, log job charge, bảng grant.
  5. **Trade-off**: Phân tích đánh đổi giữa hệ thống Lab và Production.
