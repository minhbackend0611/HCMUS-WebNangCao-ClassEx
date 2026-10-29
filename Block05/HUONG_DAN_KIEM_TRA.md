# Hướng dẫn kiểm tra Block05

Các lệnh bên dưới chạy trong PowerShell tại thư mục `Block05`. Các script kiểm thử dùng tài khoản lab và **reset trạng thái OAuth, liên kết ví hoặc số dư lab**; lưu dữ liệu bạn cần trước khi chạy.

## 1. Chuẩn bị và chạy

```powershell
cd D:\Uni\Web\HCMUS-WebNangCao-ClassEx\Block05
npm.cmd install
npm.cmd run generate-keys
npm.cmd start
```

`generate-keys` tạo khóa ES256, JWKS và hai client secret ngẫu nhiên trong `.env`. Lệnh **ghi đè `.env` và khóa cũ**: dừng app trước, sao lưu cấu hình tùy chỉnh nếu cần. AS đồng bộ hash của secret mới trong SQLite khi khởi động. Token ký bằng khóa cũ không còn sử dụng được. Không đưa `.env` hoặc `keys/private.pem` vào commit.

Giữ terminal này mở. Khi bốn dịch vụ đã chạy, mở <http://localhost:4003>. Các lệnh sau chạy trong **terminal PowerShell thứ hai**, cũng tại `Block05`.

## 2. Tự kiểm tra trên web

1. Bấm **Liên kết ví**. Trình duyệt chuyển sang trang của Wallet AS. Đăng nhập `alice@wallet.example` / `alice123`, xem các quyền rồi đồng ý. Taxi phải báo đã liên kết và hiện số dư.
2. Bấm nút chuyển **Offline**, sau đó chạy job thanh toán. Với dữ liệu vừa reset, số dư giảm 500.000 → 415.000 đ và bộ đếm bằng 1. Gửi lại cùng idempotency key: số dư và bộ đếm giữ nguyên.
3. Ở phần **9 kịch bản tấn công**, chạy Baseline rồi Hardened. Xem status, mã lỗi và sơ đồ; sau khi chạy, reset và liên kết ví lại để trình diễn bình thường.
4. Chạy kiểm tra **Client Credentials / M2M** trên web. Kỳ vọng: lấy token và đọc bảng giá thành công; xin `wallet:charge` bị `invalid_scope`; dùng token M2M trừ tiền nhận HTTP 403; không có refresh token.
5. Bấm **Kiểm tra bổ sung** để kiểm tra consent giả, scope refresh, gỡ quyền và M2M. Kết quả PASS/FAIL xuất hiện trong khung log. Nút này reset dữ liệu OAuth lab.

Nút **Ép hết hạn & refresh** trên giao diện chủ động yêu cầu nhánh refresh. Để chứng minh JWT đã thực sự qua `exp`, dùng bước 3 bên dưới.

## 3. Ghi lại luồng thật và kiểm thử tự động

```powershell
npm.cmd run evidence
npm.cmd run attack:before
npm.cmd run attack:after
npm.cmd run verify:security
npm.cmd run inspect:grants
```

- `evidence` chạy luồng thật qua Taxi và Wallet, xóa phiên Taxi, dùng TTL thử nghiệm 15 giây và chờ qua `exp` trước job thứ hai. Kiểm tra `evidence/redirect_trace.txt` và `evidence/log_job_charge.txt`: các dòng có thời gian, HTTP status, số dư và `charge_count`. TTL sau lần chạy thành công được đưa về 120 giây.
- `attack:before` và `attack:after` ghi kết quả từng ca vào `evidence/attack_before.txt` và `evidence/attack_after.txt`. Mở file để xem status và OAuth error; giá trị token được che.
- `verify:security` in năm dòng `PASS`: consent không đăng nhập hoặc cookie giả bị chặn; nội dung consent bị sửa không thay đổi redirect/scope đã lưu; refresh vượt scope bị `invalid_scope`; gỡ quyền cần đăng nhập và refresh sau đó bị `invalid_grant`; Client Credentials đáp ứng ba kiểm tra M2M.
- `inspect:grants` ghi bảng grant từ response vào `evidence/grant_table.md`.

Sau các script, bấm **Reset dữ liệu demo** và liên kết lại ví trước khi tiếp tục. Nếu script báo `FAIL`, đọc dòng lỗi và kiểm tra cả bốn dịch vụ đang chạy.

## 4. Kiểm tra báo cáo và file nộp

Đọc [REPORT.md](REPORT.md), đối chiếu phần 5 với các file trong `evidence/`. Wallet API chỉ giữ idempotency và số dư trong bộ nhớ; khi restart, dữ liệu này mất. JWT còn hạn có thể được Wallet API chấp nhận đến `exp` sau khi refresh token bị thu hồi.

Kiểm tra `git status` trước khi commit: `.env`, khóa riêng, JWKS cục bộ và SQLite WAL/SHM không thuộc bản nộp. Khóa và token cũ từng được commit trước đây vẫn có thể tồn tại trong lịch sử Git/remote; chỉ xóa chúng khỏi phiên bản mới không xóa lịch sử đó. Không sử dụng lại khóa và secret cũ.
