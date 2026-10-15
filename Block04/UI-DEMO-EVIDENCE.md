# Demo tương tác — bằng chứng thực theo đề Block04

## Hai tab và database

- **Demo tương tác** dùng cặp services đang chạy và database hiện hành. Mỗi nút soạn input rồi gửi ngay; một request hợp lệ có thể thực sự trừ kho. Chuyển mốc tạo database mới.
- **Kiểm chứng cách ly** giữ 35 scenarios tự động với database riêng; không làm thay đổi dữ liệu của tab Demo.
- Dòng run ID trong Database giúp phân biệt mỗi lần khởi chạy. Dữ liệu được đọc qua IPC từ chính SQLite của Order và Inventory, không phải state giả lập ở browser.

## Cần nhìn gì để chứng minh từng yêu cầu?

| Yêu cầu đề bài                                    | Bằng chứng nhìn trên UI                                                                                              | Nguồn dữ liệu                                                    |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Baseline đủ hàng / thiếu hàng                     | Nút gửi2 →201, gửi20 →409; request body, reservation/order và tồn kho trước/sau                                      | HTTP response + SELECT SQLite                                    |
| Gọi thẳng Inventory bỏ qua Order                  | Nút Không chữ ký ở Baseline; Inventory có log, Order không có log; reservation tăng nhưng order không tăng           | HTTP trực tiếp Inventory + snapshot hai services                 |
| Có bảo vệ thì unsigned bị từ chối                 | Chuyển HMAC, bấm Không chữ ký;401, reason missing_signature, dữ liệu không đổi                                       | Log verifier + HTTP401 + SQLite                                  |
| Method/path/body được ký                          | Log inventory-send, header metadata, canonical string; Inventory tự tính body hash                                   | Event phát tại signer và verifier                                |
| Sửa body bị phát hiện                             | Nút Sửa body sau ký: body lúc ký2, body gửi3; hash ký khác hash Inventory tự tính;401                                | Metadata ký của thao tác lab + raw-body hash verifier            |
| Timestamp ±60giây                                 | Nút timestamp cũ/tương lai; log đồng hồ verifier, timestamp gửi, độ lệch, window60 và kết quả                        | Event signature-checked từ Inventory                             |
| Chống replay                                      | Gửi rồi replay: lịch sử có200 rồi401, nonce giống nhau; log stored rồi already_seen; chỉ1reservation                 | Event nonce-checked + SQLite                                     |
| Nonce giữ ít nhất120giây                          | Log retention180 và expiresAt; bảng nonce hiển thị thời điểm giữ đến                                                 | Bảng nonces thật + verifier event                                |
| Password băm qua library                          | User store chỉ hiện bcrypt/cost lấy từ hash đã lưu; log password-checked, dùng dummy hash khi user không có          | User store thật + bcrypt compare                                 |
| Login sai/user không tồn tại cùng401              | Hai nút login tương ứng; đối chiếu response công khai; log chi tiết nằm riêng                                        | HTTP + log Order                                                 |
| JWT kiểm signature/alg/iss/aud/exp trước dùng sub | Gửi order hợp lệ: event jwt-accepted có validation đầy đủ; nút JWT sai/none/thiếu bị401 trước khi Inventory được gọi | Kết quả jose.jwtVerify, không dùng decode browser làm chứng minh |
| JWT hết hạn thật                                  | TTL5giây → login → chờ0s → Gửi JWT đã hết hạn; HTTP401 và ERR_JWT_EXPIRED; không tự refresh ở nút này                | Hook env của Order + clock thật + jose                           |
| Refresh rotation                                  | Login → Refresh; hash label A revoked, replacedBy trỏB; B active cùng family                                         | Transaction DB refresh_tokens + event refresh                    |
| Refresh reuse thu hồi family                      | Sau Refresh, bấm Dùng lại refresh A cũ;401, A/B revoked; bấm Refresh tiếp thì B cũng401                              | HTTP thật bằng A giữ tại server lab + DB                         |
| Logout và policy offline JWT                      | Login → logout204 → JWT cũ sau logout vẫn201 nếu còn hạn; refresh đã bị thu hồi                                      | JWT giữ trong memory browser + HTTP + DB                         |
| Verifier bất đối xứng chỉ giữ public key          | Mốc Ed25519: Inventory keyType public keys only, hasPrivateKeyEnv=false; signer K1/K2 riêng                          | Env của process Inventory, không lộ giá trị khóa                 |
| Xoay khóa đúng trình tự                           | Thêm K2 → Order kýK2 → gỡ trustK1; gửi order giữa các bước; request K1 mới401, K2 vẫn201                             | IPC có ACK, event trust/signer-updated và HTTP/SQLite            |

Các kiểm tra restart, nonce qua restart, refresh qua restart, server dừng/timeout và traffic liên tục xuyên xoay khóa vẫn có trong tab Kiểm chứng cách ly.

## Cách đọc màn hình Demo

1. **Lịch sử request** chọn lời gọi cần giải thích. Các nút replay tạo2request nên có2hàng lịch sử; chọn từng hàng để so sánh.
2. **Đã gửi gì / nhận lại gì** lấy từ proxy thực, không dựng response theo tên nút. Headers giữ cấu trúc thực nhưng che credential. Status HTTP thể hiện response thực của service.
3. **SQLite trước/sau** gắn với request đang chọn. Dữ liệu được đọc ngay trước khi gửi và sau khi nhận response; không nhầm với các bảng trạng thái hiện tại phía dưới.
4. **Services đã xử lý thế nào** là event từ process Order/Inventory, liên kết bằng request ID. Nếu không có event của Inventory thì UI ghi không quan sát được lời gọi, không tự vẽ bước thành công.
5. **Database & cấu hình** là lần đọc hiện tại: orders, reservations, refresh_tokens dạng nhãn hash, nonces, users và key trust set. Bảng gần nhất giới hạn6–8bản ghi; số đếm tổng vẫn đọc từ DB.
6. Canonical string và log JSON chỉ mở khi cần kiểm tra raw format. Nội dung request/response, trạng thái token, thời gian và thay đổi dữ liệu được format thành bảng/nhãn trước.

## Phân biệt quan sát và kết luận

- Claims decode ở browser chỉ để nhìn token đang giữ; log jwt-accepted/validation của server mới chứng minh xác minh thành công.
- Log signature-checked phân biệt valid/invalid/not_checked. Timestamp hoặc kid bị từ chối sớm thì không nói chữ ký đã được kiểm xong.
- Nếu request chạy đồng thời, snapshot có thể chứa tác động của request khác. Đối chiếu đầu/cuối nhóm và số reservation; không quy mọi thay đổi cho một request riêng lẻ.
- IPC cập nhật TTL/keys là ACK của process, không phải lời gọi nghiệp vụ HTTP. Timeline và lịch sử phân biệt IPC với HTTP; thời gian ACK được đo thật.
- Các thao tác giả lập sửa JWT/body/khóa sai vẫn đi qua verifier thật, không sửa kết quả trả về hay bỏ qua auth middleware.
- Token A cũ phục vụ demo reuse giữ trong bộ nhớ server lab theo cookie session HttpOnly; không nằm trong JS/localStorage/DB dạng plaintext. Access JWT cũ sau logout chỉ giữ trong memory trang để kiểm tra policy.
- Secret/private key/token/password đầy đủ không hiện trong log, state API, ảnh evidence hay file nộp. Public response401 vẫn chung; reason chi tiết chỉ xuất hiện trong phần log lab.

## Lượt demo ngắn trên database hiện hành

1. Baseline: gửi2, gửi20, gọi Inventory không ký; nhìn order/reservation khác nhau.
2. HMAC: unsigned401, sửa body401, replay200→401; đối chiếu nonce/body hash/SQLite.
3. JWT: login sai/đúng, order thiếu/sai/none, TTL5hết hạn401.
4. Refresh: A→B, reuseA thu hồi family; login mới →logout →JWTcũ còn hạn201.
5. Ed25519: thêmK2 →gửiorder →signerK2 →gửiorder →gỡK1 →thửK1 →gửiorderK2.

Điều kiện thiếu (chưa login, chưa refresh, chưa thêmK2) sẽ được báo rõ; không tự login/ngụy tạo bước chuẩn bị để biến một thao tác thành PASS.

## Reset để demo lại

Bấm **Reset database demo** cạnh mốc thực hành. Hệ thống giữ mốc hiện tại, khởi tạo database demo mới (A1=10; orders/reservations/nonces/refresh_tokens trống), giữ tài khoản student và khóa lab. Cookie refresh, JWT trong UI và lịch sử request được xóa khỏi phiên đang dùng. Token cũ và TTL/key trust runtime không mang sang lượt mới.

Mục **Đối chiếu database trước / sau reset** lấy snapshot thật và ghi run ID cũ/mới. File database cũ vẫn nằm trong .local/runs để bảo toàn lịch sử; reset không xóa evidence hoặc dữ liệu của các scenario cách ly.
