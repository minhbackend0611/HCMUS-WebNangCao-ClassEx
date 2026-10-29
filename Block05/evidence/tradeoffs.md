# Ghi Chú Trade-Offs, Giới Hạn Của AS Lab Và Policy Thu Hồi Token

Tài liệu này tổng kết các quyết định thiết kế, chính sách thu hồi ủy quyền và so sánh giữa Authorization Server dùng trong môi trường Lab với hệ thống Production (như Keycloak, Auth0, Okta).

---

## 1. Policy Thu Hồi Quyền & Hành Vi Của Access Token Còn Hạn

### Kịch bản
Khi Alice thực hiện gỡ quyền của Taxi trên trang quản lý tài khoản của Wallet AS (đặt `revoked_at` cho bản ghi trong bảng `consents` và đánh dấu `revoked_at` cho toàn bộ refresh token family):

1. **Đối với Refresh Token**:
   - Bị thu hồi **ngay lập tức** tại Wallet AS.
   - Refresh token bị thu hồi nhận `400 invalid_grant`; AS có thể mô tả là `Refresh token expired or revoked`.
   - Khi job tiếp theo nhận `invalid_grant` từ refresh, Taxi Server xóa token khỏi kho; lần xem trạng thái tiếp theo báo *"Chưa liên kết ví"*.
2. **Đối với Access Token (JWT) còn hạn**:
   - **Chính sách Lab**: Vì Wallet API thẩm định JWT **offline** (chỉ dựa vào chữ ký số `ES256` qua JWKS công khai mà không gọi ngược lại AS để kiểm tra trạng thái từng token), nên access token đã cấp **vẫn có hiệu lực cho đến khi chạm mốc `exp` (tối đa 120 giây)**.
   - **Lý do thiết kế**: Đảm bảo hiệu năng cao cho Resource Server (không tạo nút thắt cổ chai nghẽn mạng lên AS). Với TTL ngắn (120s), cửa sổ rủi ro được giới hạn ở mức chấp nhận được.

---

## 2. So Sánh AS Lab Với Production Authorization Server

| Tiêu chí | Wallet AS (Lab Block 5) | Production AS (Keycloak / Auth0 / Hydra) |
|---|---|---|
| **Cơ sở dữ liệu** | SQLite nhúng với WAL mode và transaction đồng bộ. Phù hợp cho kiểm thử đơn tiến trình. | CSDL phân tán có tính sẵn sàng cao (PostgreSQL Clustered, CockroachDB, DynamoDB). |
| **Cơ chế PKCE** | Bắt buộc `code_challenge_method=S256`, cấm `plain`. | Hỗ trợ `S256`, có cấu hình linh hoạt cho legacy clients nhưng khuyến nghị RFC 9700. |
| **Thu hồi Access Token tức thì** | Phụ thuộc vào `exp` sống ngắn (120s). | Có thể dùng Token Introspection (RFC 7662) hoặc danh sách thu hồi phù hợp với kiến trúc. |
| **Bảo mật Khóa (Key Management)** | Sinh khóa ECDSA P-256 lưu trong thư mục `keys/` và nạp qua biến môi trường. | Quản lý qua phần cứng chuyên dụng HSM (Hardware Security Module) hoặc KMS (AWS KMS, Google Cloud KMS, Vault) với chính sách xoay khóa định kỳ (Key Rotation Schedule). |
| **Giám sát & Chống Brute Force** | Kiểm tra thông lượng đơn giản, hỗ trợ reset dữ liệu nhanh. | Tích hợp Rate Limiting (Redis token bucket), Web Application Firewall (WAF), Captcha động và cảnh báo rủi ro MFA/Risk-based Authentication. |
