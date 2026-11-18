# Báo Cáo Nghiệm Thu & Thiết Kế Kiến Trúc: Hệ Thống Tóm Tắt Video Qua RabbitMQ (Mục E)

Danh sách thành viên:  
23127032 - Trần Khôn Chí  
23127035 - Lee Kun Da  
23127372 - Mai Xuân Hưng  
23127422 - Nguyễn Văn Minh  
23127526 - Giao Thái Bảo  
--- 

## 1. Tổng Quan Hệ Thống

Hệ thống được phát triển nhằm hiện thực hóa bài thực hành **Mục E (Slide "Message broker và xử lý bất đồng bộ")**, cung cấp dịch vụ tóm tắt video YouTube tự động thông qua hàng đợi thông điệp với độ tin cậy cao (**At-Least-Once Delivery**).

Toàn bộ hệ thống xây dựng bằng **100% Node.js / TypeScript**, kết nối trực tiếp với **RabbitMQ Server thật** (giao thức AMQP 0-9-1) và công cụ **`yt-dlp`**, cung cấp 2 màn hình chuẩn **Light Mode**:
* **Web App (`/`)**: Giao diện người dùng nhập URL/ID (có preset link mẫu), chọn mô hình AI (nhập model tự do, hỗ trợ Gemini, Claude, ChatGPT, OpenRouter, Mock-LLM), chọn phiên bản kiến trúc (V0 - V3) và theo dõi trực quan tiến trình từng bước cùng thời gian chạy chi tiết.
* **Dashboard Giám Sát (`/dashboard`)**: Theo dõi thời gian thực (SSE) snapshot 3 hàng đợi RabbitMQ, 4 bảng database SQLite, trạng thái 2 Worker vật lý và bộ 11 nút kích hoạt lỗi / giả lập gắn mã hiệu (`B0`, `H0`, `H1`, `F1` đến `F8`).

---

## 2. Kiến Trúc Tổng Thể & 4 Phiên Bản Hệ Thống

```
                     ┌───────────────────────────────────────────┐
                     │          Web Client / Dashboard           │
                     └─────────────┬─────────────────────────────┘
                                   │ HTTP POST /summaries
                                   ▼
                     ┌───────────────────────────────────────────┐
                     │         Express API (Controller)          │
                     │  - Publisher Confirm                      │
                     │  - Trả 202 Accepted (V1-V3) hoặc 200 (V0) │
                     └──────┬──────────────────────┬─────────────┘
                            │                      │
           (AMQP 0-9-1)     │                      │ (node:sqlite WAL)
                            ▼                      ▼
┌────────────────────────────────────────────────────────┐ ┌───────────────────────────┐
│              RabbitMQ Message Broker                   │ │      SQLite Database      │
│  ┌──────────────────┐  x-dead-letter   ┌────────────┐  │ │  - videos                 │
│  │    summaries     │ ◄─────────────── │  s.retry   │  │ │  - jobs                   │
│  │ (Durable, Main)  │                  │(TTL Backoff│  │ │  - summaries (UNIQUE)    │
│  └────────┬─────────┘                  └────────────┘  │ │  - processing_attempts    │
│           │ competing consumers                        │ └─────────────▲─────────────┘
│           │                            ┌────────────┐  │               │
│           │ ───────── (Max retry /) ──►│   s.dlq    │  │               │ Commit DB
│           │           (Permanent Err)  │(Dead Letter│  │               │ xong mới ACK
└───────────┼────────────────────────────└────────────┘──┘               │
            │                                                            │
    ┌───────┴───────────────┐                                            │
    ▼                       ▼                                            │
┌──────────────┐    ┌──────────────┐                                     │
│  Worker W1   │    │  Worker W2   │─────────────────────────────────────┘
│ (OS Process) │    │ (OS Process) │
│  - yt-dlp    │    │  - yt-dlp    │
│  - AI Model  │    │  - AI Model  │
└──────────────┘    └──────────────┘
```

### Chi tiết 4 Phiên bản Kiến trúc:
1. **V0 (Synchronous Baseline)**: Gọi tuần tự `yt-dlp` ➔ LLM ➔ Lưu DB ngay trong HTTP Request. Chặn kết nối của Client, độ trễ trung bình ~530ms (với Mock) và có thể lên tới 5s-15s (với LLM thật).
2. **V1 (Asynchronous Queue)**: Web API nhận request, lưu Job `QUEUED`, publish message lên RabbitMQ, chờ `Publisher Confirm` rồi trả **HTTP 202 Accepted** ngay lập tức (~25ms). 2 Worker nhận việc qua cơ chế Competing Consumers, **tắt auto-ack, commit DB xong mới gửi ACK**.
3. **V2 (At-Least-Once + Retry Backoff + DLQ)**: Phân loại lỗi:
   - **Transient Error** (429 Rate Limit, 503 Server Error): Đẩy vào hàng đợi `summaries.retry` có `x-message-ttl` (1s, 3s, 9s) và DLX để tự động quay lại queue chính.
   - **Permanent Error** (Video không có caption/âm thanh): Đưa thẳng vào `summaries.dlq` mà không retry. Vượt quá 4 lần thử cũng đưa vào DLQ và cho phép Replay.
4. **V3 (Idempotency & Ordering)**:
   - **Chống trùng lặp (Idempotency)**: Bảng `summaries` có ràng buộc `UNIQUE(job_id)`. Khi message bị giao lại (`redelivered = true`), Worker kiểm tra DB nếu job đã `DONE` thì ghi nhận attempt `DUPLICATE` và ACK ngay, không gọi lại LLM.
   - **Đua version (Version Ordering)**: Video chỉ cập nhật `current_summary_version` khi version mới lớn hơn version hiện tại, đảm bảo không bị ghi đè dữ liệu cũ.

---

## 3. Các Quyết Định Thiết Kế (Key Design Decisions) & Lý Do

### 3.1. Quyết định về Broker: RabbitMQ thật (AMQP 0-9-1) thay vì In-Memory Queue hay Redis Pub/Sub
* **Lý do**:
  * **Độ tin cậy (Reliability)**: RabbitMQ hỗ trợ cơ chế **Publisher Confirm** – API chỉ phản hồi 202 khi message đã được broker ghi bền vững xuống đĩa (`persistent: true`), loại bỏ hoàn toàn rủi ro mất việc khi server sập.
  * **Manual ACK & Consumer Liveness**: Khi một Worker bị sập vật lý (`process.exit(1)`), RabbitMQ phát hiện socket connection bị ngắt và tự động trả message về queue chính để worker khác nhận lại ngay lập tức.
  * **Dead Letter Routing chuẩn**: Hỗ trợ định tuyến thông điệp chết qua `x-dead-letter-exchange` và `x-message-ttl` mà không cần timer trong RAM.

### 3.2. Quyết định về Queue Topology: Kiến trúc 3 hàng đợi (`summaries`, `summaries.retry`, `summaries.dlq`)
* **Lý do**:
  * **Tránh Blocking**: Thay vì dùng `setTimeout` hoặc `sleep()` làm nghẽn tiến trình của Worker, thông điệp lỗi tạm thời được đẩy vào `summaries.retry` có thời gian sống (TTL). Khi hết TTL, RabbitMQ tự động đẩy ngược message về queue chính. Worker hoàn toàn rảnh tay để phục vụ các job khác.
  * **Cô lập Poison Message**: Hàng đợi `summaries.dlq` đóng vai trò là "khu cách ly", lưu giữ các thông điệp lỗi vĩnh viễn hoặc vượt quá 4 lần thử, ngăn chặn vòng lặp retry vô tận làm tê liệt hệ thống.

### 3.3. Quyết định về Worker: Chạy tiến trình riêng biệt (`child_process.fork`)
* **Lý do**:
  * Trong thực tế, các Worker xử lý video/AI là các tiến trình hoặc container độc lập. Việc dùng `child_process.fork` cho phép kiểm thử trung thực các tình huống **sập vật lý thật sự** tại các marker (`before_llm_call`, `after_llm_before_commit`, `after_commit_before_ack`) bằng `process.exit(1)`, chứng minh khả năng tự phục hồi mà không cần can thiệp thủ công.

### 3.4. Quyết định về Thứ tự ACK: "Commit DB Xong Mới Gửi ACK" (Rule 2)
* **Lý do**:
  * Nếu Worker gửi ACK trước khi lưu DB, trường hợp worker sập trong lúc ghi DB sẽ làm mất trắng dữ liệu tóm tắt (vì RabbitMQ đã xóa message).
  * Do đó, quy tắc bắt buộc là: **Ghi DB thành công ➔ Đổi trạng thái Job sang DONE ➔ Mới gửi `basic.ack`**. Hướng tiếp cận này chấp nhận rủi ro có thể bị giao lại message (nếu sập trước khi ack), nhưng được giải quyết triệt để nhờ cơ chế Idempotency ở V3.

### 3.5. Quyết định về Idempotency: Kiểm tra trạng thái DB trước khi gọi LLM (Rule 3)
* **Lý do**:
  * Chi phí và thời gian gọi LLM là tài nguyên đắt đỏ nhất. Khi Worker nhận lại message có cờ `redelivered = true`, nếu DB đã có kết quả `DONE` từ lần xử lý trước (do sập trước khi ACK - F5), Worker đánh dấu attempt là `DUPLICATE`, gửi ACK ngay và **tuyệt đối không gọi lại LLM**.

### 3.6. Quyết định về Version Ordering: Dùng số nguyên `version` thay vì Timestamp (Rule 8)
* **Lý do**:
  * Đồng hồ hệ thống (Wall-clock timestamp) dễ bị lệch giữa các server/worker phân tán (Clock Skew). Sử dụng số thứ tự version tăng dần đảm bảo thứ tự đơn điệu (Monotonicity). Bản tóm tắt hiện tại của video chỉ được cập nhật khi `version_mới >= current_summary_version`.

---

## 4. Báo Cáo Kết Quả Thực Nghiệm (11 Kịch Bản Kiểm Thử)

Toàn bộ 11 kịch bản đã được chạy thực tế trên hệ thống và lưu trữ snapshot đầy đủ tại thư mục `evidence/`:

| Mã | Phiên bản | Tên kịch bản | Marker / Fault giả lập | Kết quả | Số Attempt | Trạng thái Queue cuối cùng |
| :---: | :---: | :--- | :--- | :---: | :---: | :--- |
| **B0** | `V0` | Baseline đồng bộ (5 Request) | Chặn HTTP Request | **PASSED** | 0 (Sync) | Queue trống (Không dùng broker) |
| **H0** | `V1` | Chạy bình thường (1 Job) | Không (Happy path) | **PASSED** | 1 | `summaries`: 0, `dlq`: 0 (Hoàn tất) |
| **H1** | `V1` | Hai video gửi đồng thời | Tải song song 2 worker | **PASSED** | 2 | W1 và W2 cùng chia sẻ tải song song |
| **F1** | `V3` | Sập worker trước khi gọi LLM | `before_llm_call` | **PASSED** | 2 | Attempt 1 CRASHED ➔ W2 nhận lại và DONE |
| **F2** | `V2` | LLM trả 429 hai lần liên tiếp | `mock_fault_429 = 2` | **PASSED** | 3 | Retry qua `s.retry` backoff 1s, 3s ➔ DONE lần 3 |
| **F3** | `V2` | Video không có caption (V9) | `NO_CAPTION_PERMANENT` | **PASSED** | 1 | Không retry ➔ Chuyển ngay vào `summaries.dlq` |
| **F4** | `V2` | LLM 503 quá 4 lần rồi Replay | `mock_fault_503 = true` | **PASSED** | 4 | Vào DLQ sau 4 lần ➔ Replay thành công giữ nguyên ID |
| **F5** | `V3` | Sập sau commit trước khi ACK | `after_commit_before_ack` | **PASSED** | 2 | Attempt 2 ghi nhận `DUPLICATE`, ACK ngay |
| **F6** | `V1` | Broker ngắt và khôi phục | Mất kết nối AMQP | **PASSED** | - | API trả 503 khi broker ngắt, tự hồi phục khi có lại |
| **F7** | `V1` | Đua version video V7 | Version 1 vs Version 2 | **PASSED** | 2 | Video V7 giữ `current_summary_version = 2` |
| **F8** | `V3` | Sập sau LLM trước commit DB | `after_llm_before_commit` | **PASSED** | 2 | W2 nhận lại message, gọi lại LLM và commit DONE |

> Chi tiết snapshot JSON và Markdown của từng ca kiểm thử được lưu trữ tại:
> - [`evidence/SUMMARY_SNAPSHOTS.md`](file:///home/chi/D/Documents/ddh/Year4/hk1/Web/assignment/HCMUS-WebNangCao-ClassEx/Block07/evidence/SUMMARY_SNAPSHOTS.md)
> - [`evidence/`](file:///home/chi/D/Documents/ddh/Year4/hk1/Web/assignment/HCMUS-WebNangCao-ClassEx/Block07/evidence/)

---

## 5. Kết Luận

1. Hệ thống đã hiện thực hóa trọn vẹn toàn bộ 8 quy tắc thiết kế kiến trúc và xử lý bất đồng bộ theo đúng yêu cầu đề bài Mục E.
2. Việc kết hợp giữa **RabbitMQ thật (AMQP 0-9-1)**, **Publisher Confirm**, **Ack-after-commit**, **TTL Dead Letter Backoff** và **Idempotent Consumers** tạo nên một kiến trúc hướng sự kiện đạt độ tin cậy cao, loại bỏ mất mát thông điệp và tối ưu hóa chi phí gọi mô hình AI.
3. Cung cấp đầy đủ công cụ kiểm thử, giao diện trực quan 2 màn hình, cùng khả năng triển khai tức thì qua Docker hoặc chạy native đa nền tảng.
