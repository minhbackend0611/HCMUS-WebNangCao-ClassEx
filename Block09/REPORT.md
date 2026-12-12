# Block09 · Giao sự kiện tin cậy bằng outbox, inbox và webhook

## Thành viên nhóm

| STT | MSSV | Họ và tên |
|---|---|---|
| 1 | 23127422 | Nguyễn Văn Minh |
| 2 | 23127032 | Trần Khôn Chí |
| 3 | 23127526 | Giao Thái Bảo |
| 4 | 23127372 | Mai Xuân Hưng |
| 5 | 23127035 | Lee Kun Da |

Block09 kiểm chứng cách chuyển kết quả tóm tắt video giữa hai dịch vụ khi tiến trình bị dừng, mất phản hồi HTTP hoặc sự kiện đến trùng và sai thứ tự. Sender tạo sự kiện `summary.completed` khi hoàn tất job. Receiver lưu sự kiện rồi cập nhật bản tóm tắt qua worker. Bộ dữ liệu mẫu gồm J42/E42 phiên bản 1 và J43/E43 phiên bản 2, cùng thuộc video V7.

## Kiến trúc

| Thành phần | Vai trò | Dữ liệu sở hữu |
|---|---|---|
| Sender API | Complete job và tạo sự kiện trong cùng transaction. Cung cấp API xem outbox và replay. | PostgreSQL sender · `jobs`, `outbox`, `delivery_attempts`, `replays` |
| Relay | Đọc outbox đến hạn, ghi attempt, ký và gửi webhook. Ghi nhận phản hồi, đặt lịch retry hoặc chuyển DEAD. | Cùng DB sender |
| Receiver API | Kiểm tra thời gian, HMAC và schema. Lưu inbox trước khi trả 202. | PostgreSQL receiver · `inbox` |
| Receiver worker | Đọc inbox, khóa bản ghi, cập nhật projection theo version và đánh dấu PROCESSED. | Cùng DB receiver · `inbox`, `video_summaries` |
| Manager và dashboard | Quản lý vòng đời process qua IPC, điều khiển fault, đọc snapshot PostgreSQL và truyền trạng thái qua SSE. | Snapshot và nhật ký kiểm thử tại `evidence/` |

Hai database logic dùng cùng một PostgreSQL cục bộ. Bốn process nghiệp vụ có thể dừng và khởi động riêng. Manager chạy độc lập để vẫn quan sát được DB khi một process bị kill. [Mã nghiệp vụ](src/service.ts) · [Manager](src/manager.ts) · [Schema sender](migrations/001-sender.sql) · [Schema receiver](migrations/001-receiver.sql).

### Ranh giới transaction và phản hồi

1. **Sender complete.** Khóa dòng job bằng `FOR UPDATE`. Nếu job READY, chuyển DONE và chèn outbox PENDING trong cùng transaction. Nếu đã DONE, đọc event cũ. HTTP 200 được gửi sau commit.
2. **Relay.** Commit attempt STARTED trước khi gọi webhook. Sau khi HTTP kết thúc, một transaction khác cập nhật attempt cùng outbox và lịch gửi tiếp.
3. **Receiver API.** Kiểm tra chữ ký và timestamp trước khi phân tích JSON. Lưu inbox bền vững rồi trả HTTP 202. Request trùng ID và cùng body vẫn nhận 202. Request trùng ID nhưng khác body nhận 409.
4. **Receiver worker.** Trong một transaction, khóa inbox RECEIVED, upsert bản tóm tắt nếu version mới hơn rồi đổi inbox thành PROCESSED. Version cũ vẫn được ghi nhận đã xử lý, còn projection và `applied_count` giữ nguyên.

`DELIVERED` ghi nhận sender đã nhận 2xx. `RECEIVED` ghi nhận receiver đã lưu inbox. `PROCESSED` ghi nhận transaction của worker hoàn tất. Ba trạng thái có thể quan sát ở các thời điểm khác nhau.

## Quyết định kiến trúc và chiến lược

| Quyết định | Lý do và hệ quả |
|---|---|
| Transactional outbox, khóa job và một event mỗi job | Tránh trạng thái job DONE nhưng mất sự kiện. Gọi complete lại dùng cùng `event_id`, kể cả khi client mất phản hồi sau commit. |
| Một relay và lịch gửi lưu trong PostgreSQL | Giữ mô hình thực hành đơn giản và cho phép tiếp tục từ `next_attempt_at` sau restart. Giả định chỉ một relay hoạt động để tránh hai process cùng điều phối một lượt gửi. |
| HTTP nằm ngoài transaction của relay | Giải phóng khóa trong thời gian chờ mạng. Nếu relay chết sau khi gửi, kết quả có thể chưa biết. Khi restart, attempt STARTED chuyển UNKNOWN và tiếp tục lịch gửi. |
| Timeout 2 giây, backoff 1–3–9 giây, tối đa 4 lượt mỗi vòng | Giới hạn thời gian một lần chờ và tránh gọi dồn khi receiver lỗi. Lỗi mạng, timeout, 429 và 5xx được thử lại. Với 429, delay lấy giá trị lớn hơn giữa backoff và `Retry-After` hợp lệ. Redirect bị từ chối. 3xx và các 4xx khác kết thúc vòng gửi. |
| DEAD và replay có kiểm soát | Khi hết lượt hoặc gặp phản hồi bị từ chối, lưu trạng thái DEAD để người vận hành quyết định gửi lại. Replay tạo vòng mới nhưng giữ nguyên ID và raw body, nhờ vậy receiver tiếp tục áp dụng cùng quy tắc chống trùng. |
| HMAC-SHA256 với timestamp và raw bytes | Phát hiện body bị sửa và request sai secret. Cửa sổ ±300 giây giới hạn timestamp cũ hoặc tương lai. So sánh chữ ký bằng `timingSafeEqual`. Inbox xử lý payload trùng trong cửa sổ hợp lệ. |
| Inbox có khóa `(source, event_id)` và worker riêng | Ràng buộc DB xử lý cả bản sao đồng thời. ACK 202 ngay sau khi dữ liệu bền vững, còn worker có thể tiếp tục sau restart. |
| Transaction worker và upsert có điều kiện version | Nếu worker chết trước commit, projection và dấu xử lý cùng rollback. Điều kiện version ngăn sự kiện cũ ghi đè bản tóm tắt mới. `applied_count` đo số cập nhật thực tế. |
| Marker một lần, IPC và kill đúng PID | Đặt fault đúng ranh giới thực thi để kiểm chứng trạng thái đã commit. Case F2 dừng relay trước complete. Case F4 giữ worker dừng và relay tại mốc sau attempt lỗi để quan sát inbox RECEIVED, sau đó cho retry rồi khởi động worker. |

Hệ thống có thể giao lại cùng sự kiện. Tác động lên projection được kiểm soát bằng khóa inbox, transaction và điều kiện phiên bản. Retry hữu hạn đưa lỗi kéo dài về DEAD để xử lý qua replay. Các bảng snapshot được đọc lần lượt từ hai DB, nên snapshot là dữ liệu quan sát tại mốc kiểm thử, không phải một transaction phân tán.

## Kết quả H0–F10

Bộ kiểm thử trên PostgreSQL ghi nhận **H0 và F1–F10 đều PASS**. Audit trang 26 đối chiếu **30 mốc**, gồm một lượt đối chứng F2 khi relay vẫn chạy. Các mốc được lấy từ API, database và sự kiện vòng đời process. Ảnh trong slide là ảnh chụp bản hiển thị của những snapshot đã lưu.

| Ca | Thao tác và quan sát chính | Kết quả |
|---|---|---|
| **H0** | Complete J42. J42 DONE, E42 DELIVERED, attempt ACKNOWLEDGED/202, inbox PROCESSED. V7 version 1, count 1. | PASS |
| **F1** | Kill sender sau UPDATE nhưng trước outbox. Sau kill, J42 READY và outbox rỗng. Khởi động lại rồi complete đạt H0. | PASS |
| **F2** | Dừng relay rồi kill sender sau commit, trước HTTP response. J42 DONE, E42 PENDING, attempts và inbox rỗng. Complete lại giữ E42, bật relay kết thúc tại H0. | PASS |
| **F3** | Kill relay sau HTTP 2xx, trước khi ghi DELIVERED. E42 PENDING, attempt STARTED, receiver đã có inbox. Restart chuyển attempt cũ UNKNOWN, lượt mới ACKNOWLEDGED/202. Một inbox và count 1. | PASS |
| **F4** | Mất response sau commit inbox. Lượt đầu RETRYABLE, outbox PENDING, inbox RECEIVED và projection rỗng. Retry trả 202 và outbox DELIVERED. Bật worker để inbox PROCESSED, count 1. | PASS |
| **F5** | Gửi body sửa, chữ ký sai, timestamp cũ và timestamp tương lai. Cả bốn nhận 401, inbox và projection rỗng. | PASS |
| **F6** | Năm bản sao đồng thời nhận 202. Cùng ID nhưng body khác và ký đúng nhận 409. Chỉ một inbox và một lần cập nhật projection. | PASS |
| **F7** | Kill worker sau ghi projection nhưng trước commit. Inbox RECEIVED, projection rỗng. Restart xử lý lại, đạt PROCESSED và count 1. | PASS |
| **F8** | Bốn attempt nhận 503, E42 DEAD, inbox rỗng. Khoảng chờ đo được 1.006 / 3.048 / 9.067 giây. Replay vòng 2 giữ E42 và raw body. Lượt mới nhận 202, projection count 1. | PASS |
| **F9** | Hoàn tất J43 rồi J42. Hai inbox đều PROCESSED, V7 tiếp tục ở version 2, count 1. | PASS |
| **F10** | Dừng worker khi gửi E42. Outbox DELIVERED, inbox RECEIVED, API tóm tắt 404. Bật worker, inbox PROCESSED và projection xuất hiện. | PASS |

Ở lượt đối chứng F2, relay còn chạy nên E42 đã được giao dù sender đứng tại marker. Bước chuẩn bị F2 dừng relay để giữ đúng mốc PENDING. F4 kiểm tra thêm mốc sau retry nhưng trước khi bật worker, nhằm quan sát DELIVERED và RECEIVED cùng tồn tại.

Nguồn kiểm chứng gồm [kết quả H0–F10](evidence/test-results.json), [đối chiếu từng mốc](evidence/slide26-summary.md), [snapshot đầy đủ và kỳ vọng](evidence/slide26-audit.json) và [ánh xạ ảnh theo mốc kiểm thử](report-assets/manifest.json).

Mở [slide tóm tắt](REPORT.html) để trình bày và phóng to ảnh của từng ca. Cách chạy ứng dụng và demo nằm trong [README](README.md).
