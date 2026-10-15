# Block04 — kết quả chạy thật

## Kết quả xác minh

- Runtime: **Node v22.21.0 / Windows x64**. node:sqlite DatabaseSync hoạt động; Node22 vẫn hiện cảnh báo experimental.
- TypeScript: PASS (tsc --noEmit).
- Acceptance runner: **35/35 tests PASS**, không skip/cancel, tổng lần chạy khoảng69.6s.
- Evidence cuối: **35/35 scenarios PASS**, gồm baseline/checkpoint, HMAC, JWT, refresh, Ed25519, hot key rotation, persistence, mất kết nối và timeout.
- UI Edge headless: **11 checks PASS**, không browser page error; đã xem bitmap desktop/mobile và không có horizontal overflow390px.
- Secret scan source/evidence: PASS; git check-ignore xác nhận khóa local, DB và node_modules không được nộp.

[Report HTML đầy đủ](evidence/2026-10-15T04-17-46.310Z/report.html) · [Results JSON](evidence/2026-10-15T04-17-46.310Z/results.json) · [Events NDJSON](evidence/2026-10-15T04-17-46.310Z/events.ndjson) · [Môi trường và versions](evidence/2026-10-15T04-17-46.310Z/environment.json).

[UI checks](evidence/ui-2026-10-15T04-13-11.793Z/checks.json) · [Desktop](evidence/ui-2026-10-15T04-13-11.793Z/desktop.png) · [Mobile](evidence/ui-2026-10-15T04-13-11.793Z/mobile.png) · [Asymmetric](evidence/ui-2026-10-15T04-13-11.793Z/asymmetric.png).

Các lần FAIL trước vẫn được giữ: lượt API đầu (31/32, scenario Inventory-unavailable chọn nhầm mode); UI lần đầu chờ visibility của details đang đóng. Hai lỗi test harness đã sửa, kiểm chứng sau đó PASS. Không dùng các file cũ làm bằng chứng final.

## Những quan sát chính

| Tình huống                               | Trước                           | Sau                                        | Kết luận                                              |
| ---------------------------------------- | ------------------------------- | ------------------------------------------ | ----------------------------------------------------- |
| Baseline direct-call không ký, quantity2 | stock10, reservations0, orders0 | stock8, reservations1, orders0             | Bỏ qua Order vẫn trừ kho                              |
| Sau HMAC, direct-call thiếu chữ ký       | stock10, reservations0, orders0 | giữ nguyên                                 | HTTP401, log missing_signature                        |
| Replay request đã chấp nhận              | stock10, reservations0          | stock8, reservations1                      | HTTP200 rồi401; chỉ một reservation                   |
| JWT hết hạn                              | exp=1792037833                  | POST /orders401, không gọi Inventory       | Gọi trực tiếp token cũ, TTL test1s                    |
| Refresh reuse                            | A đã đổi B                      | dùng lại A401, dùng B cũng401              | Thu hồi toàn family, tồn tại qua restart              |
| Logout                                   | family còn sống                 | refresh401 nhưng access JWT còn hạn vẫn201 | Đúng policy kiểm JWT offline                          |
| Xoay K1→K2                               | Inventory chỉ publicK1          | thêm publicK2→signerK2→gỡ trustK1          | Traffic nghiệp vụ409 liên tục; K1 mới401; K2 order201 |
| Timeout2s                                | không reservation/order         | không reservation/order                    | Order504, Inventory hủy trước commit trong ca lab     |

Snapshot của baseline có **checkpoints.directBefore/directAfter** cho lời gọi bỏ qua Order. Trường after cuối scenario còn tính thêm một Order thành công và một Order thiếu hàng: stock6, reservations2, orders1. Không nhầm snapshot direct-call với snapshot cuối toàn scenario.

Khi xoay khóa, events ghi đúng thứ tự trust-updated(K1,K2), signer-updated(K2), trust-updated(K2). Inventory không nhận private key. PublicK1 còn cache sau khi gỡ trust nhưng mọi request K1 bị từ chối.

## Ma trận kết quả

HTTP là status từ các request thực trong kịch bản; 200/201 trong các ca rejection có thể là bước setup/login hoặc lần gọi hợp lệ đầu tiên. Log reason, exp, canonical và snapshot chi tiết nằm trong JSON/HTML.

| Scenario                    | HTTP theo thứ tự request                                   | Kết quả |
| --------------------------- | ---------------------------------------------------------- | ------- |
| baseline-direct             | 200, 201, 409                                              | PASS    |
| business-success            | 200, 201                                                   | PASS    |
| business-insufficient       | 200, 409                                                   | PASS    |
| inventory-missing           | 401                                                        | PASS    |
| inventory-bad-signature     | 401                                                        | PASS    |
| inventory-tamper            | 401                                                        | PASS    |
| inventory-replay            | 200, 401                                                   | PASS    |
| inventory-concurrent-replay | 200, 401                                                   | PASS    |
| inventory-stale             | 401                                                        | PASS    |
| inventory-future            | 401                                                        | PASS    |
| inventory-unknown-kid       | 401                                                        | PASS    |
| inventory-wrong-key         | 401                                                        | PASS    |
| inventory-wrong-method      | 401                                                        | PASS    |
| inventory-wrong-path        | 401                                                        | PASS    |
| inventory-ed25519           | 200                                                        | PASS    |
| inventory-ed25519-wrong-key | 401                                                        | PASS    |
| inventory-persistence       | 200, 401                                                   | PASS    |
| login-invalid               | 401, 401                                                   | PASS    |
| jwt-missing                 | 401                                                        | PASS    |
| jwt-bad-signature           | 200, 401                                                   | PASS    |
| jwt-none                    | 200, 401                                                   | PASS    |
| jwt-expired                 | 200, 401                                                   | PASS    |
| jwt-issuer                  | 200, 401                                                   | PASS    |
| jwt-audience                | 200, 401                                                   | PASS    |
| refresh-rotation            | 200, 200, 201                                              | PASS    |
| refresh-reuse               | 200, 200, 401, 401                                         | PASS    |
| refresh-logout              | 200, 204, 401                                              | PASS    |
| refresh-expired             | 200, 401                                                   | PASS    |
| refresh-concurrent          | 200, 401, 200, 401                                         | PASS    |
| refresh-persistence         | 200, 200, 401, 401                                         | PASS    |
| logout-access-valid         | 200, 204, 401, 201                                         | PASS    |
| key-rotation                | 200, 409, 409, 409, 409, 409, 409, 409, 409, 409, 401, 201 | PASS    |
| inventory-unavailable       | 200, 503                                                   | PASS    |
| inventory-timeout           | 200, 504                                                   | PASS    |
| origin-rejected             | 403                                                        | PASS    |

## Phiên bản dùng thực tế

| Library        | Version  |
| -------------- | -------- |
| @types/express | 5.0.3    |
| @types/node    | 22.18.10 |
| bcryptjs       | 3.0.2    |
| express        | 5.1.0    |
| jose           | 6.1.0    |
| playwright     | 1.56.0   |
| prettier       | 3.6.2    |
| tsx            | 4.20.6   |
| typescript     | 5.9.3    |
| zod            | 4.1.12   |

Phiên bản transitive đầy đủ trong package-lock.json và environment.json. Lệnh tái tạo ở README.

## Ranh giới bằng chứng

Đã chạy services HTTP thật, SQLite thật, browser thật và assertions. Đây là lab localhost/single instance, không phải đánh giá production, security audit toàn diện hoặc benchmark. Chưa giải quyết distributed transaction giữa Inventory và Order; JWT offline vẫn có hiệu lực sau logout tới exp. Không nộp keys/token thật; report chỉ giữ nhãn, mốc thời gian và dữ liệu giả.

## Cập nhật UI demo tương tác theo đề

- Hai tab: Demo tương tác dùng database hiện hành; Kiểm chứng cách ly dùng database riêng.
- Một nút tự soạn và gửi input; ledger quan sát HTTP thật, log services theo request ID và SQLite trước/sau từng lời gọi.
- Có log bcrypt, JWT validation, signature/timestamp/kid, nonce, refresh family và ACK xoay khóa. Token/keys/password được che.
- Regression API: 35/35 PASS sau khi bổ sung telemetry và database inspection. UI cuối: 17 kiểm tra PASS, gồm TTL5 hết hạn thật, alg=none quan sát tại proxy, family revocation, replay và xoay khóa trên database hiện hành. Typecheck và secret scan PASS.
- [UI checks](evidence/ui-2026-10-15T07-51-08.577Z/checks.json), [HTTP/log/SQLite đã quan sát](evidence/ui-2026-10-15T07-51-08.577Z/observed-actions.json), [ảnh luồng xử lý](evidence/ui-2026-10-15T07-51-08.577Z/evidence-desktop.png), [database thật](evidence/ui-2026-10-15T07-51-08.577Z/database.png), [mobile](evidence/ui-2026-10-15T07-51-08.577Z/mobile.png).
- [Ma trận bằng chứng theo từng yêu cầu đề](UI-DEMO-EVIDENCE.md).

Bản UI mới đã sửa lỗi ghép JavaScript trong quá trình phát triển; kết quả trên là lượt chạy sau sửa, không dùng lượt lỗi làm evidence đạt.
