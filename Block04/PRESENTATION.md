# Trình bày Block04 — Problem / Solution / Demo / Evidence / Trade-off

## 1. Problem

Browser cần chứng minh danh tính người dùng; service cần chứng minh danh tính service. Chúng là hai credential độc lập. Khi chưa bảo vệ, gọi thẳng Inventory vẫn trừ kho dù không có order.

## 2. Solution

Browser đăng nhập nhận JWT EdDSA. Order verify chữ ký, iss/aud/exp/allowlist trước khi đọc sub. Order ký raw-body hash + method/path + timestamp + nonce bằng HMAC hoặc Ed25519. Inventory verify và chống replay bằng SQLite transaction. Refresh token opaque random được hash ở DB, rotation mỗi lần dùng; reuse A thu hồi cả B trong family.

## 3. Demo trực tiếp

Mỗi mục dùng hai cột: thao tác bên trái, bằng chứng bên phải. Chọn mục không đổi chế độ; chuyển chế độ bằng nút tại mục đang xem sẽ tạo database mới. Các nút trong Demo dùng DB hiện hành, tab Kiểm chứng dùng DB cách ly.

1. **Baseline:** chọn mục Baseline, chuyển chế độ baseline. Gửi2 →201; gửi20 →409. Gọi thẳng Inventory không ký: kho giảm, reservation tăng nhưng order không tăng.
2. **Chữ ký:** chuyển HMAC. Unsigned401; sửa body2→3 bị401; replay200→401 chỉ tạo một reservation. Xem canonical luôn hiện, từng bước verifier, timestamp và nonce. Ký sai method/path nằm trong Thử thêm.
3. **JWT:** chuyển chế độ jwt. Login sai và user lạ cùng401; login đúng nhận token. Thử thiếu/sai/none. Chọn TTL5 → áp dụng → login → đợi0s → gửi token hết hạn401. Phân biệt claims decode với kết quả Order xác minh.
4. **Refresh / Logout:** chuyển chế độ refresh, login → Refresh A thành B → reuseA → thử refreshB cũng401. Login mới → logout → thử token refresh trước logout bị401 → access cũ còn hạn vẫn tạo order201 theo policy offline.
5. **Xoay khóa:** chuyển asymmetric. Thử private K2 trước →401; thêm public K2 →thửK2 được 200; login rồi gửiorder; chuyển Order sang private K2 →gửiorder; ngừng tin public K1 →K1 mới 401, K2 vẫn 200. Đối chiếu signer/trust set, phân biệt IPC ACK và HTTP.

Mở tab cách ly khi cần các ca sai iss/aud, persistence, unavailable/timeout hoặc traffic liên tục xuyên xoay khóa. Demo hiện hành vẫn giữ nguyên dữ liệu khi chạy ca cách ly.

## 4. Evidence

Mở REPORT.html (slide light mode, ảnh có popup) và REPORT.md. Bộ nộp trỏ từ evidence/latest-submission.json; evidence/latest.json dành cho lần chạy API gần nhất. Đọc status public, reason trong events, requestId liên kết, exp, số reservation và tồn kho trước/sau. Các token được gắn nhãn, không đưa token nguyên giá trị lên slide. Bằng chứng là HTTP/database/assertion từ lần chạy thực tế, không phải ảnh code hay lời agent.

## 5. Trade-off

HMAC gọn nhưng Inventory có secret nên cũng ký giả được khi lộ khóa. Ed25519 giúp verifier chỉ giữ public key và xoay trust set. Signature không mã hóa, production vẫn cần TLS. SQLite/single instance/loopback phù hợp lab. JWT offline giúp verify độc lập nhưng logout không vô hiệu JWT tức thì. Hai DB riêng chưa giải quyết transaction phân tán khi giữ hàng xong nhưng Order crash.

## Phân công giải thích khi vấn đáp

- Ai cũng giải thích được mỗi dòng canonical và raw bytes được hash ở đâu.
- Chỉ ra transaction nonce + reserve; transaction refresh + revoke-family commit trước 401.
- Giải thích khác nhau giữa timestamp window60s, nonce retention180s, JWT TTL120s và family7ngày.
- Đối chiếu test fail có stock thay đổi hay không; không chỉ nhìn status401.
