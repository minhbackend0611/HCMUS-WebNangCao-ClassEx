# Bảng Thống Kê Response Tại /token Đối Chiếu RFC 6749 Mục 5.1

Tài liệu này ghi nhận kết quả phản hồi **thực tế** được thu thập trực tiếp từ Wallet AS endpoint `/token` của dự án cho từng Grant Type đã hiện thực, đối chiếu với tiêu chuẩn giao thức OAuth2 RFC 6749 mục 5.1.

| Trường phản hồi / Claim JWT | `authorization_code` (Taxi Web) | `refresh_token` (Taxi Server) | `client_credentials` (Taxi M2M) | Đối chiếu tiêu chuẩn RFC 6749 mục 5.1 |
|---|---|---|---|---|
| **HTTP Status Code** | `200 OK` | `200 OK` | `200 OK` | Bắt buộc `200 OK` khi thành công. |
| **token_type** | `Bearer` | `Bearer` | `Bearer` | Bắt buộc (RFC 6749 quy định kiểu Bearer, không phân biệt hoa thường). |
| **expires_in** | `120s` | `120s` | `120s` | Khuyến nghị (số giây JWT còn hiệu lực). |
| **refresh_token** | Có (`rt_wmn6KAg...`) | Có (`rt_XRoYhtn...`) | **Không có** (Không áp dụng) | Tùy chọn; chỉ phát khi có scope `offline_access`; tuyệt đối KHÔNG cấp cho client credentials. |
| **scope** | `wallet:read wallet:charge offline_access` | `wallet:read wallet:charge offline_access` | `rates:read` | Tùy chọn nếu trùng với yêu cầu; bắt buộc nếu khác scope yêu cầu ban đầu. |
| **JWT sub (Subject)** | `u_alice` (Alice) | `u_alice` (Alice) | `taxi-m2m` (taxi-m2m) | Định danh thực thể được cấp quyền (user ID hoặc client ID). |
| **JWT aud (Audience)** | `wallet-api` | `wallet-api` | `wallet-api` | Định danh Resource Server (`wallet-api`). |
| **JWT principal_type** | `user` | `user` | `client` | Phân biệt quyền người dùng (`user`) với máy móc (`client`) để chặn client trừ tiền ví. |
| **JWT alg (Thuật toán ký)** | `ES256` (ECDSA P-256) | `ES256` (ECDSA P-256) | `ES256` (ECDSA P-256) | Ký bằng elliptic curve an toàn cao, kích thước JWT nhỏ gọn. |

---

*Dữ liệu được trích xuất tự động từ hệ thống thật lúc: 2026-10-22T04:08:35.041Z*
