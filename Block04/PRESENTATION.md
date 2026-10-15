# Trình bày Block04 — Problem / Solution / Demo / Evidence / Trade-off

## 1. Problem

Browser cần chứng minh danh tính người dùng; service cần chứng minh danh tính service. Chúng là hai credential độc lập. Khi chưa bảo vệ, gọi thẳng Inventory vẫn trừ kho dù không có order.

## 2. Solution

Browser đăng nhập nhận JWT EdDSA. Order verify chữ ký, iss/aud/exp/allowlist trước khi đọc sub. Order ký raw-body hash + method/path + timestamp + nonce bằng HMAC hoặc Ed25519. Inventory verify và chống replay bằng SQLite transaction. Refresh token opaque random được hash ở DB, rotation mỗi lần dùng; reuse A thu hồi cả B trong family.

## 3. Demo trực tiếp

1. Mở UI, chọn Baseline. Gửi A1 số lượng2 →201; số lượng20 →409. Chạy baseline-direct: Inventory giữ hàng dù không qua Order, reservations tăng trong cặp lab cách ly; xem before/after trong kết quả.
2. Chọn HMAC. Cùng POST /inventory/reservations không ký qua inventory-missing →401, không đổi kho. inventory-replay →200 lần đầu,401 lần hai, chỉ1reservation. inventory-tamper và inventory-stale →401. Mở canonical và log reason.
3. Chọn JWT. Gửi order khi chưa login →401; login rồi gửi lại →201. jwt-none/jwt-bad-signature/jwt-expired đều401. Ca hết hạn dùng TTL1s, gọi thẳng API bằng token cũ và hiện exp.
4. Chọn Refresh. Login, bấm Refresh thấy access A→B; refresh-reuse chứng minh A cũ làm family bị thu hồi và B không refresh được. refresh-logout chứng minh logout. logout-access-valid thể hiện JWT offline vẫn hợp lệ tới exp.
5. Chọn Asymmetric, login/gửi order, xem kid s2s-k1. Chạy key-rotation: traffic liên tục khi thêm publicK2 → signerK2 → gỡK1. Không401/502 giữa quá trình; requestK1 mới bị401, OrderK2 thành công201. Đây là cặp demo cách ly, không thay signer luồng chính.

UI trace chỉ hiện chặng đã thực sự chạy. Một kịch bản cách ly có thể không có Browser→Order (ví dụ direct Inventory); không suy diễn các bước không xuất hiện. Nút Xem luồng chính quay lại trace đơn hàng.

## 4. Evidence

Mở report.html từ evidence/latest.json. Đọc status public, reason trong events, requestId liên kết, exp, số reservation và tồn kho trước/sau. Các token được gắn nhãn, không đưa token nguyên giá trị lên slide. Bằng chứng là HTTP/database/assertion từ lần chạy thực tế, không phải ảnh code hay lời agent.

## 5. Trade-off

HMAC gọn nhưng Inventory có secret nên cũng ký giả được khi lộ khóa. Ed25519 giúp verifier chỉ giữ public key và xoay trust set. Signature không mã hóa, production vẫn cần TLS. SQLite/single instance/loopback phù hợp lab. JWT offline giúp verify độc lập nhưng logout không vô hiệu JWT tức thì. Hai DB riêng chưa giải quyết transaction phân tán khi giữ hàng xong nhưng Order crash.

## Phân công giải thích khi vấn đáp

- Ai cũng giải thích được mỗi dòng canonical và raw bytes được hash ở đâu.
- Chỉ ra transaction nonce + reserve; transaction refresh + revoke-family commit trước401.
- Giải thích khác nhau giữa timestamp window60s, nonce retention180s, JWT TTL120s và family7ngày.
- Đối chiếu test fail có stock thay đổi hay không; không chỉ nhìn status401.
