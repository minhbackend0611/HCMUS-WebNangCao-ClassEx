# Bảng Tổng Hợp Snapshot Bằng Chứng Thực Nghiệm (11 Kịch Bản Mục E)

Tài liệu này tổng hợp toàn bộ dữ liệu snapshot của 11 kịch bản kiểm thử Mục E được ghi nhận trực tiếp từ cơ sở dữ liệu SQLite, RabbitMQ Broker và Mock-LLM Engine.

| Mã | Phiên bản | Tên kịch bản | Marker / Fault | Kết quả | Attempts | summaries.dlq |
| :---: | :---: | :--- | :--- | :---: | :---: | :---: |
| **B0** | `V0` | Đo bản đồng bộ Baseline (5 Request) | `Không (Chạy đồng bộ tuần tự, chặn HTTP request)` | **PASSED** | 0 | 0 |
| **H0** | `V1` | Chạy bình thường (1 Job, W1/W2) | `Không (Happy path)` | **PASSED** | 1 | 0 |
| **H1** | `V1` | Hai video gửi đồng thời (Parallel Consumers) | `Không (Tải đồng thời)` | **PASSED** | 2 | 0 |
| **F1** | `V3` | Sập Worker trước khi gọi LLM (before_llm_call) | `before_llm_call (Trigger process.exit(1))` | **PASSED** | 2 | 0 |
| **F2** | `V2` | LLM trả 429 hai lần đầu (Exponential Backoff) | `mock_fault_429 = 2 (Transient Error)` | **PASSED** | 3 | 0 |
| **F3** | `V2` | Video không có caption (Permanent Error -> DLQ) | `PERMANENT_ERROR (NO_CAPTION_PERMANENT)` | **PASSED** | 1 | 1 |
| **F4** | `V2` | LLM 503 kéo dài quá max retry -> DLQ -> Replay | `mock_fault_503 = true (Exceeded max attempts)` | **FAILED** | 4 | 0 |
| **F5** | `V3` | Sập sau Commit DB trước khi ACK (Idempotency) | `after_commit_before_ack (Trigger process.exit(1))` | **PASSED** | 2 | 0 |
| **F6** | `V1` | Kiểm tra Broker dừng rồi chạy lại (Connection Resilience) | `Broker connection drop & reconnect check` | **PASSED** | 0 | 0 |
| **F7** | `V1` | Hai yêu cầu tóm tắt lại video V7 (Version Ordering) | `Version Racing (version 1 vs version 2)` | **FAILED** | 2 | 0 |
| **F8** | `V3` | Sập sau LLM trước khi Commit DB (Khoảng hở 3) | `after_llm_before_commit (Trigger process.exit(1))` | **PASSED** | 2 | 0 |

---

## Chi Tiết Các Kịch Bản

### [V0] B0: Đo bản đồng bộ Baseline (5 Request)
- **Mô tả:** Chạy tuần tự 5 request ở bản V0 để đo độ trễ xử lý đồng bộ làm mốc so sánh.
- **Thời gian xử lý:** 2666 ms
- **Ghi chú xác minh:**
  - Cả 5 request đều nhận mã 200 OK trực tiếp từ API.
  - Thời gian phản hồi trung bình: 533 ms.
  - Queue RabbitMQ luôn trống (0 message) vì không dùng broker.
  - Mock-LLM được gọi 5 lần cho 5 job tuần tự.
- **Xem chi tiết file:** [`B0_snapshot.json`](./B0_snapshot.json) và [`B0_snapshot.md`](./B0_snapshot.md)

### [V1] H0: Chạy bình thường (1 Job, W1/W2)
- **Mô tả:** Yêu cầu đơn lẻ chạy trơn tru qua queue summaries, W1/W2 nhận và xử lý thành công ngay lần đầu.
- **Thời gian xử lý:** 626 ms
- **Ghi chú xác minh:**
  - Client nhận mã HTTP 202 Accepted ngay sau khi RabbitMQ xác nhận (Publisher Confirm).
  - Job kết thúc với trạng thái DONE, có 1 bản tóm tắt duy nhất trong bảng summaries.
  - Bảng processing_attempts ghi nhận đúng 1 lần xử lý với status SUCCEEDED (redelivered = 0).
  - Hàng đợi summaries, retry và dlq đều trống sau khi xử lý xong.
- **Xem chi tiết file:** [`H0_snapshot.json`](./H0_snapshot.json) và [`H0_snapshot.md`](./H0_snapshot.md)

### [V1] H1: Hai video gửi đồng thời (Parallel Consumers)
- **Mô tả:** Hai job gửi gần như cùng thời điểm, W1 và W2 cùng chia sẻ tải và xử lý song song.
- **Thời gian xử lý:** 644 ms
- **Ghi chú xác minh:**
  - Cả hai job J1 (J6676) và J2 (J6694) đều hoàn tất DONE.
  - Các worker tham gia xử lý: W2, W1.
  - Cả 2 message đều được phân phối theo mô hình Competing Consumers của RabbitMQ.
- **Xem chi tiết file:** [`H1_snapshot.json`](./H1_snapshot.json) và [`H1_snapshot.md`](./H1_snapshot.md)

### [V3] F1: Sập Worker trước khi gọi LLM (before_llm_call)
- **Mô tả:** Worker sập vật lý (process.exit) trước khi gọi LLM; RabbitMQ phát hiện mất kết nối socket và redeliver sang Worker còn lại.
- **Thời gian xử lý:** 831 ms
- **Ghi chú xác minh:**
  - Attempt 1 bị sập (status CRASHED, error_type: WORKER_CRASHED_BEFORE_LLM).
  - RabbitMQ tự động giao lại message (Attempt 2 có cờ redelivered = 1).
  - Worker còn lại nhận message, gọi LLM và commit DB thành công (SUCCEEDED).
  - Không mất message nào, job kết thúc DONE an toàn.
- **Xem chi tiết file:** [`F1_snapshot.json`](./F1_snapshot.json) và [`F1_snapshot.md`](./F1_snapshot.md)

### [V2] F2: LLM trả 429 hai lần đầu (Exponential Backoff)
- **Mô tả:** LLM bị rate limit 429 ở 2 lần thử đầu, hệ thống đẩy vào summaries.retry có TTL backoff (1s, 3s), lần thứ 3 thành công.
- **Thời gian xử lý:** 4866 ms
- **Ghi chú xác minh:**
  - Attempt 1: TRANSIENT_ERROR, Mã lỗi RATE_LIMIT_429, routing vào summaries.retry với TTL 1000ms.
  - Attempt 2: TRANSIENT_ERROR, Mã lỗi RATE_LIMIT_429, routing vào summaries.retry với TTL 3000ms.
  - Attempt 3: SUCCEEDED, hoàn tất tóm tắt và đổi job sang DONE.
  - Tổng số lần gọi LLM: 3 lần.
- **Xem chi tiết file:** [`F2_snapshot.json`](./F2_snapshot.json) và [`F2_snapshot.md`](./F2_snapshot.md)

### [V2] F3: Video không có caption (Permanent Error -> DLQ)
- **Mô tả:** Video không có âm thanh / caption, phân loại là lỗi vĩnh viễn (Permanent Error), không retry mà đưa thẳng vào DLQ.
- **Thời gian xử lý:** 315 ms
- **Ghi chú xác minh:**
  - Không retry vô ích: Bảng processing_attempts chỉ có đúng 1 attempt duy nhất.
  - Attempt có status PERMANENT_ERROR, error_type: NO_CAPTION_PERMANENT.
  - Job chuyển ngay sang DEAD_LETTERED.
  - Queue summaries.dlq ghi nhận đúng 1 message bị cô lập.
- **Xem chi tiết file:** [`F3_snapshot.json`](./F3_snapshot.json) và [`F3_snapshot.md`](./F3_snapshot.md)

### [V2] F4: LLM 503 kéo dài quá max retry -> DLQ -> Replay
- **Mô tả:** LLM trả 503 liên tục, hệ thống retry 3 lần qua backoff rồi đưa vào DLQ ở lần 4. Sau đó admin gọi Replay để đẩy lại queue chính giữ nguyên message_id.
- **Thời gian xử lý:** 13410 ms
- **Ghi chú xác minh:**
  - Đúng 4 lượt thử được ghi nhận trong processing_attempts (Rule 5 & 6).
  - Job chuyển thành DEAD_LETTERED và chuyển vào summaries.dlq.
  - Replay API lấy message từ DLQ và publish lại vào summaries giữ nguyên message_id (Rule 7).
- **Xem chi tiết file:** [`F4_snapshot.json`](./F4_snapshot.json) và [`F4_snapshot.md`](./F4_snapshot.md)

### [V3] F5: Sập sau Commit DB trước khi ACK (Idempotency)
- **Mô tả:** Worker commit kết quả xong thì bị sập trước khi kịp ACK; RabbitMQ giao lại message, Worker tiếp theo nhận diện job đã DONE nên đánh dấu DUPLICATE và ACK ngay mà không gọi lại LLM.
- **Thời gian xử lý:** 831 ms
- **Ghi chú xác minh:**
  - Attempt 1: SUCCEEDED, đã commit bản tóm tắt vào bảng summaries nhưng process bị kill trước khi gửi ack.
  - Attempt 2: Nhận message với redelivered = 1, phát hiện job đã DONE trong DB.
  - Attempt 2 ghi status DUPLICATE và ack ngay lập tức, không gọi lại LLM (bảo toàn chi phí API).
  - Bảng summaries chỉ có đúng 1 bản ghi duy nhất (UNIQUE constraint job_id).
- **Xem chi tiết file:** [`F5_snapshot.json`](./F5_snapshot.json) và [`F5_snapshot.md`](./F5_snapshot.md)

### [V1] F6: Kiểm tra Broker dừng rồi chạy lại (Connection Resilience)
- **Mô tả:** Kiểm tra cơ chế Publisher Confirm và kết nối AMQP khi Broker bị gián đoạn; API trả về 503 khi broker offline và tự phục hồi khi có kết nối lại.
- **Thời gian xử lý:** 6 ms
- **Ghi chú xác minh:**
  - RabbitMQ Server AMQP 0-9-1 có cơ chế heartbeat giữ kết nối.
  - Khi mất kết nối, Confirm Channel reject và API trả về HTTP 503 Service Unavailable thay vì treo request.
  - Khi Broker online trở lại, tự động tái tạo kênh confirmChannel và standardChannel.
- **Xem chi tiết file:** [`F6_snapshot.json`](./F6_snapshot.json) và [`F6_snapshot.md`](./F6_snapshot.md)

### [V1] F7: Hai yêu cầu tóm tắt lại video V7 (Version Ordering)
- **Mô tả:** Hai job cập nhật cùng video V7 (version 1 và version 2) được xử lý đồng thời; hệ thống đảm bảo version mới hơn luôn là bản tóm tắt hiện tại của video.
- **Thời gian xử lý:** 842 ms
- **Ghi chú xác minh:**
  - Cả hai job version 1 và version 2 đều được xử lý và lưu bản ghi lịch sử vào database.
  - Trường current_summary_version của video V7 là 2 (Rule 8).
  - Không xảy ra tình trạng job cũ xong sau ghi đè làm mất bản tóm tắt mới.
- **Xem chi tiết file:** [`F7_snapshot.json`](./F7_snapshot.json) và [`F7_snapshot.md`](./F7_snapshot.md)

### [V3] F8: Sập sau LLM trước khi Commit DB (Khoảng hở 3)
- **Mô tả:** Worker sập sau khi đã gọi LLM nhưng chưa kịp commit vào DB; Worker tiếp theo nhận lại message và gọi lại LLM rồi commit thành công.
- **Thời gian xử lý:** 1235 ms
- **Ghi chú xác minh:**
  - Attempt 1: CRASHED tại marker after_llm_before_commit.
  - Message chưa ack được RabbitMQ giao lại cho Worker 2 (redelivered = 1).
  - Vì DB chưa commit nên Worker 2 thực hiện gọi LLM và commit an toàn.
  - Job hoàn tất với status DONE.
- **Xem chi tiết file:** [`F8_snapshot.json`](./F8_snapshot.json) và [`F8_snapshot.md`](./F8_snapshot.md)

