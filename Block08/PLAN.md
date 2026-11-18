# Kế Hoạch Triển Khai: Hệ Thống Tóm Tắt Video Qua RabbitMQ Thật (Mục E - Node.js / TypeScript)

## Goal Description
Xây dựng hệ thống bài thực hành **Mục E: Tóm tắt video qua Message Broker và xử lý bất đồng bộ**, sử dụng **100% Node.js / TypeScript** kết nối trực tiếp với **RabbitMQ Server thật** (giao thức AMQP 0-9-1 qua thư viện `amqplib`), đáp ứng chính xác 100% hợp đồng, cấu trúc, 4 phiên bản kiến trúc (V0 -> V3) và 11 ca kiểm thử trong slide bài giảng.

Hệ thống bao gồm:
1. **Web App (Màn hình 1 - Light Mode)**:
   - Nhập URL YouTube hoặc chọn nhanh các **Preset Link YouTube** (nhóm có caption và nhóm không có caption để test thuận tiện).
   - Chọn AI Model (`Gemini`, `Claude`, `OpenRouter`, `ChatGPT`, và `Mock-LLM` khi không có API key).
   - Nhập API Key cá nhân (lưu tại `localStorage` của trình duyệt).
   - Tùy chọn 4 phiên bản kiến trúc hệ thống (`V0`, `V1`, `V2`, `V3`).
   - Tự động bóc tách phụ đề bằng `yt-dlp`. Nếu video không có phụ đề (hoặc không âm thanh), phát hiện ngay lập tức và phân loại lỗi vĩnh viễn (`PERMANENT_ERROR`), đưa thẳng vào `summaries.dlq` của RabbitMQ mà không retry.
   - Hiển thị kết quả tóm tắt rõ ràng kèm các chỉ số kỹ thuật (mã HTTP, thời gian chạy, số lần attempt, worker xử lý, cờ redelivered).
2. **Dashboard (Màn hình 2 - Light Mode)**:
   - Theo dõi Snapshot thời gian thực (Realtime via SSE / RabbitMQ Management API):
     - Số message **Ready** và **Unacknowledged** trong 3 queue: `summaries`, `summaries.retry`, `summaries.dlq`.
   - Theo dõi 4 bảng cơ sở dữ liệu thời gian thực: `videos`, `jobs`, `summaries`, `processing_attempts`.
   - Giám sát trạng thái Worker W1, W2, RabbitMQ Server, và bộ đếm số lần gọi Mock-LLM.
   - Hiển thị kết quả lần tóm tắt rõ ràng ở cả 2 màn hình.
   - Nút **"Reset dữ liệu demo"** làm sạch dữ liệu trong DB và dọn sạch các queue RabbitMQ.
   - Bảng điều khiển giả lập sự cố (tắt, mở, sập server, worker) có gắn tag version kèm mã hiệu: `[V0] B0`, `[V1] H0`, `[V1] H1`, `[V3] F1`, `[V2] F2`, `[V2] F3`, `[V2] F4`, `[V3] F5`, `[V3] F6`, `[V1] F7`, `[V3] F8`.

---

## Trạng Thái Môi Trường Thực Tế Đã Kiểm Tra & Sẵn Sàng

- **Node.js:** Đã cài đặt phiên bản **`v22.22.1`** (kèm `npm 9.2.0`).
- **yt-dlp:** Đã cài đặt phiên bản **`2026.10.26`** tại `~/.local/bin/yt-dlp`.
- **RabbitMQ Server:** Đang hoạt động trên cổng **`5672`** (AMQP) và **`15672`** (Management HTTP API).

---

## Miêu Tả Chi Tiết 4 Phiên Bản Kiến Trúc (V0 -> V3)

Hệ thống cho phép người dùng lựa chọn trực tiếp phiên bản muốn chạy trên dropdown của Web App:

### 1. Phiên bản V0: Bản Đồng Bộ Đo Độ Trễ (Baseline Synchronous)
- **Mục tiêu:** Mô hình kiến trúc nguyên thủy trước khi có Message Broker, dùng làm mốc so sánh độ trễ (`B0`).
- **Cơ chế hoạt động:**
  - Client gửi `POST /summaries` (kèm video URL).
  - API xử lý tuần tự toàn bộ 4 bước ngay trong request HTTP: Lấy caption bằng `yt-dlp` ➔ Gọi LLM / Mock-LLM ➔ Ghi kết quả vào database.
  - Client phải giữ kết nối HTTP chờ đợi trong suốt thời gian xử lý (khoảng 2s - 5s).
  - Trả về mã **`200 OK`** kèm nội dung bản tóm tắt và tổng thời gian phản hồi.
- **Ca kiểm thử B0:** Dashboard cung cấp chức năng chạy 5 request liên tiếp ở V0 để đo và so sánh thời gian phản hồi HTTP so với bản bất đồng bộ V1.

---

### 2. Phiên bản V1: Queue và 2 Worker (Async 202, Publisher Confirm, Ack Sau Commit)
- **Mục tiêu:** Tách rời tiếp nhận request và xử lý nặng qua hàng đợi; đảm bảo tin cậy với xác nhận từ broker và cam kết xử lý hoàn tất trước khi ack.
- **Cơ chế hoạt động:**
  - **Publisher Confirm & Mã 202:** API ghi nhận job ở trạng thái `QUEUED`, publish message `SummarizeVideo` lên queue `summaries` của RabbitMQ. API sử dụng `confirmChannel` chờ RabbitMQ xác nhận đã ghi bền vững (persistent) rồi mới trả mã **`202 Accepted`** kèm `job_id`, `message_id`, `status_url`. Nếu RabbitMQ lỗi hoặc timeout thì trả **`503 Service Unavailable`**.
  - **Tắt Auto-Ack & Ack Sau Commit:** 2 Worker `W1` và `W2` chạy song song tiêu thụ message với cờ `noAck: false`. Worker chỉ gửi tín hiệu `channel.ack(msg)` **sau khi đã commit thành công** bản tóm tắt vào bảng `summaries` và cập nhật job sang `DONE` trong cơ sở dữ liệu.
  - **Ghi nhận xử lý:** Mỗi lượt xử lý đều được ghi vào bảng `processing_attempts` (mã worker, lần thử, kết quả).
  - **Giữ thứ tự version theo video (`F7`):** Khi người dùng gửi nhiều yêu cầu tóm tắt lại cho cùng 1 video, worker chỉ cập nhật bản tóm tắt hiện tại (`current_summary_version`) của video nếu version của job mới hơn version hiện có, tránh việc job cũ xong sau ghi đè kết quả mới.

---

### 3. Phiên bản V2: Retry Queue, Exponential Backoff, DLQ & Replay
- **Mục tiêu:** Xử lý lỗi thông minh; tự động thử lại có giãn cách thời gian đối với lỗi tạm thời; cô lập lỗi vĩnh viễn vào Dead-Letter Queue (DLQ) và cho phép quản trị viên Replay.
- **Cơ chế hoạt động:**
  - **Phân loại lỗi chuẩn:**
    - *Lỗi tạm thời (Transient Error):* HTTP 429 (LLM Rate limit), HTTP 503 (LLM Server quá tải), Timeout kết nối mạng.
    - *Lỗi vĩnh viễn (Permanent Error):* Video không có phụ đề/âm thanh (`yt-dlp` báo lỗi).
  - **Exponential Backoff Retry (Chờ 1s, 3s, 9s):**
    - Khi gặp lỗi tạm thời, worker không dùng `nack` ngay lập tức (tránh bắn dồn dập vào LLM đang bị 429).
    - Message được gửi vào hàng đợi `summaries.retry` với TTL tương ứng (lần 1 chờ 1s, lần 2 chờ 3s, lần 3 chờ 9s). Hết TTL, cơ chế Dead Letter Exchange (DLX) của RabbitMQ **tự động chuyển message về queue chính `summaries`**.
    - Tối đa 4 lần thử. Số lần xử lý được **đếm trực tiếp từ bảng `processing_attempts`** trong DB (không lưu trong RAM để tránh mất khi worker sập).
  - **Dead-Letter Queue (`summaries.dlq`):**
    - Nếu gặp lỗi vĩnh viễn (không có caption) hoặc đã hết 4 lần retry: Job chuyển sang `DEAD_LETTERED`, message được đưa vào `summaries.dlq` lưu kèm `message_id`, loại lỗi, số lần xử lý, `correlation_id`.
  - **Replay Message:**
    - Cung cấp API và nút bấm Replay: Lấy message ra khỏi DLQ, **giữ nguyên `message_id`**, đưa lại vào queue chính `summaries`, chuyển trạng thái job về `QUEUED` và tiếp tục xử lý.

---

### 4. Phiên bản V3: Sập Tiến Trình Thật Tại Marker & Idempotent Consumer
- **Mục tiêu:** Kiểm chứng tính toàn vẹn dữ liệu khi hệ thống gặp sự cố vật lý đột ngột (worker sập, broker khởi động lại); xử lý chống trùng lặp (Idempotency) và chỉ ra các khoảng hở phân tán.
- **Cơ chế hoạt động:**
  - **Sập tiến trình thật tại 3 Marker:** Worker W1 và W2 chạy dưới dạng tiến trình con độc lập (`child_process.fork`). Khi được cài đặt marker, worker sẽ gọi **`process.exit(1)`** để ngắt kết nối socket AMQP đột ngột:
    1. `before_llm_call` (`F1`): Worker sập trước khi gọi LLM. RabbitMQ phát hiện đóng kênh, chuyển unacked message thành `redelivered=true` để giao lại; job vẫn là `QUEUED`, LLM chưa bị gọi.
    2. `after_llm_before_commit` (`F8`): Worker sập sau khi LLM đã sinh xong tóm tắt, trước khi commit DB. Khi worker bật lại, message được giao lại và LLM bị gọi lần 2 ➔ Minh chứng **Khoảng hở 3** (lời gọi ra ngoài DB bị lặp khi sập trước commit).
    3. `after_commit_before_ack` (`F5`): Worker sập sau khi DB transaction đã commit xong bản tóm tắt, trước khi gửi `ack`. Khi worker bật lại, message được giao lại.
  - **Idempotent Consumer:**
    - Khi nhận message có cờ `redelivered=true`, worker kiểm tra DB trước: Nếu job đã `DONE`, worker ghi nhận `DUPLICATE` vào `processing_attempts`, gửi `ack` cho RabbitMQ và **không gọi LLM lần hai**.
    - Ràng buộc **`UNIQUE(job_id)`** trên bảng `summaries` chặn triệt để bản tóm tắt thứ hai được tạo ra.
  - **Sập Broker (`F6`):**
    - Giả lập dừng RabbitMQ: API không thể publish message nên trả mã `503`. Job kẹt ở `QUEUED` không có message (minh chứng **Khoảng hở 1**).
    - Khởi động lại RabbitMQ: Các message trong queue durable không bị mất; các worker kết nối lại và hoàn tất toàn bộ job.

---

## Bảng Đối Chiếu 11 Kịch Bản Kiểm Thử Kèm Tag Version

| Mã hiệu | Version | Tên kịch bản | Thao tác kích hoạt & Kết quả kiểm chứng trên RabbitMQ |
| :---: | :---: | :--- | :--- |
| **B0** | `V0` | **Đo bản đồng bộ** | Gửi 5 request V0 liên tiếp; đo độ trễ HTTP và so sánh với thời gian phản hồi của bản Queue V1. |
| **H0** | `V1` | **Chạy bình thường** | 1 video có caption chuẩn. Nhận 202 ngay sau publisher confirm. Job `DONE`, 1 summary, 1 attempt `SUCCEEDED`, RabbitMQ queues trống. |
| **H1** | `V1` | **Tải cao (20 jobs, 2 workers)** | Gửi đồng thời 20 job. RabbitMQ phân phối đều cho W1 và W2 (Round-robin / Prefetch). 20 job `DONE`, LLM gọi 20 lần, không duplicate. |
| **F1** | `V3` | **Tắt worker tại `before_llm_call`** | Cài marker cho W1. W1 nhận job và `process.exit(1)` trước LLM. Kênh đóng, RabbitMQ chuyển unacked message thành `redelivered=true`. Bật lại W1: xử lý xong, LLM gọi 1 lần. |
| **F2** | `V2` | **LLM trả 429 2 lần đầu** | Mock-LLM trả 429 2 lần đầu. Worker phân loại `TRANSIENT_ERROR`, gửi vào `summaries.retry` với TTL 1s, rồi 3s. Lần 3 thành công. DB ghi 3 attempts. |
| **F3** | `V2` | **Video không có caption** | Chọn link preset không caption. `yt-dlp` báo không caption -> Phân loại `PERMANENT_ERROR`, đẩy thẳng vào `summaries.dlq`, job `DEAD_LETTERED`, không retry. |
| **F4** | `V2` | **LLM trả 503 kéo dài -> Replay** | Mock-LLM trả 503 đủ 4 lần (chờ 1s, 3s, 9s) -> Job `DEAD_LETTERED`, vào DLQ. Bấm "Replay": giữ nguyên `message_id`, job về `QUEUED` và chạy thành công. |
| **F5** | `V3` | **Tắt worker tại `after_commit_before_ack`** | Cài marker: W1 commit DB xong thì sập trước khi ack. Bật lại W1: RabbitMQ giao lại message, worker thấy job đã `DONE` -> ghi `DUPLICATE`, gửi `channel.ack(msg)`, không gọi LLM lần 2. |
| **F6** | `V3` | **RabbitMQ dừng rồi chạy lại** | Tắt RabbitMQ Server (`rabbitmqctl stop_app` / dừng service): gọi API nhận `503`. Job kẹt ở `QUEUED` không có message (khoảng hở 1). Bật lại RabbitMQ: các job đã nhận trước đó được xử lý hoàn tất `DONE`. |
| **F7** | `V1` | **Đua version video** | Gửi Version 1 (chậm) và Version 2 (nhanh) cho cùng 1 video. Version 2 commit trước, Version 1 commit sau. Summary hiển thị vẫn là bản của Version 2. |
| **F8** | `V3` | **Tắt worker tại `after_llm_before_commit`** | Cài marker: W1 gọi LLM xong sập trước commit. Bật lại: gọi LLM lần 2 rồi commit. Kết quả: job `DONE`, 1 bản tóm tắt, nhưng Mock-LLM đếm 2 lần gọi (Khoảng hở 3). |

---

## Tech Stack & Design Decisions

| Thành phần | Lựa chọn | Lý do ngắn gọn |
| :--- | :--- | :--- |
| **Nền tảng & Ngôn ngữ** | **Node.js (v22.22.1) + TypeScript / ESM** | Chuẩn công nghệ Web, non-blocking I/O tối ưu cho SSE và quản lý kết nối RabbitMQ AMQP. |
| **Web Server Framework** | **Express.js** | Thư viện chuẩn mực, dễ cấu hình RESTful routing đúng hợp đồng của bài thực hành, tích hợp Server-Sent Events (SSE) cho Dashboard. |
| **Message Broker** | **RabbitMQ Server Thật (AMQP 0-9-1 qua `amqplib`)** | Đúng 100% theo yêu cầu của slide. Hỗ trợ đầy đủ `confirmChannel`, `assertQueue` durable, Dead Letter Exchange (DLX) và Message TTL. |
| **Database Engine** | **SQLite (WAL Mode via `better-sqlite3` hoặc `node:sqlite`)** | Nhúng trực tiếp, cực kỳ tin cậy với ACID transaction, hỗ trợ ràng buộc `UNIQUE(job_id)` chống duplicate tóm tắt, reset dữ liệu tức thì. |
| **Worker Subprocesses** | **`child_process.fork()`** | Chạy W1, W2 thành 2 process riêng biệt kết nối AMQP vào RabbitMQ. Hỗ trợ sập thật bằng `process.exit(1)` đúng tại các marker F1, F5, F8. |
| **Caption Extractor** | **`yt-dlp` CLI (qua `child_process`)** | Sử dụng trực tiếp `yt-dlp` tại `~/.local/bin/yt-dlp`. Nếu video không có phụ đề, phát hiện ngay lập tức và phân loại `PERMANENT_ERROR`. |
| **Frontend UI** | **HTML5 + Tailwind CSS (Light Mode) + Vanilla JS** | Giao diện Light Mode hiện đại, sáng sủa, không dùng build tool phức tạp, cập nhật dữ liệu realtime qua SSE. |

---

## Chi Tiết Giao Diện 2 Màn Hình (Light Mode)

### Màn hình 1: Web App (`http://localhost:3000/`)
- Giao diện Light Mode: Nền trắng xám (`bg-slate-50`), thẻ trắng nổi bật (`bg-white`), viền sáng (`border-slate-200`).
- **Form điều khiển:**
  - Ô nhập link YouTube + Dãy nút **Preset Links** (Steve Jobs, 3Blue1Brown, Lofi Instrumental, Relaxing Jazz).
  - Dropdown chọn Version (`V0` -> `V3`).
  - Dropdown chọn AI Model (`Mock-LLM`, `Gemini`, `Claude`, `ChatGPT`, `OpenRouter`).
  - Ô nhập API Key (lưu `localStorage`).
  - Nút **"Bắt đầu tóm tắt"**.
- **Khu vực hiển thị kết quả:**
  - Badge mã HTTP (`200 OK` cho V0, `202 Accepted` cho V1-V3 kèm `job_id`, `message_id`, `status_url`).
  - Thanh trạng thái trực quan: `QUEUED` ➔ `PROCESSING` ➔ `COMMITTING` ➔ `DONE` (hoặc `DEAD_LETTERED`).
  - Khung nội dung tóm tắt hiển thị rõ ràng, chuyên nghiệp.
  - Thống kê lần chạy: Worker xử lý, tổng attempts, cờ redelivered, thời gian tóm tắt.
  - Alert thông báo lỗi chi tiết khi video không có caption.

### Màn hình 2: Dashboard (`http://localhost:3000/dashboard`)
- **Top Bar:** Trạng thái API (`ONLINE`), W1 (`RUNNING` / `CRASHED`), W2 (`RUNNING` / `CRASHED`), RabbitMQ (`CONNECTED` / `DISCONNECTED`), Mock-LLM Counter, Nút **"Reset dữ liệu demo"**.
- **Snapshot Hàng Đợi RabbitMQ Realtime:**
  - `summaries`: Số message Ready, số message Unacknowledged.
  - `summaries.retry`: Số message đang chờ TTL trong RabbitMQ.
  - `summaries.dlq`: Danh sách message chết, lý do lỗi, nút bấm **"Replay"** giữ nguyên `message_id`.
- **Realtime Database Tables (Live Update qua SSE):**
  - Bảng `jobs`, `summaries`, `processing_attempts`, `videos`.
- **Simulation Control Panel:**
  - 11 nút kịch bản kiểm thử có tag version: `[V0] B0`, `[V1] H0`, `[V1] H1`, `[V3] F1`, `[V2] F2`, `[V2] F3`, `[V2] F4`, `[V3] F5`, `[V3] F6`, `[V1] F7`, `[V3] F8`.
  - Bộ điều khiển tiến trình: Bật/Tắt W1, Bật/Tắt W2, Tắt/Bật RabbitMQ Server.

---

## Cấu Trúc Mã Nguồn Dự Kiến

```
HCMUS-WebNangCao-ClassEx/Block07/
├── package.json              # amqplib, express, better-sqlite3, cors, tsx
├── tsconfig.json
├── src/
│   ├── server.ts             # Express REST API & SSE /api/events
│   ├── rabbitmq.ts           # RabbitMQ connection, confirmChannel, queues, DLX/TTL setup
│   ├── worker.ts             # Worker process (W1, W2) với crash markers (process.exit)
│   ├── database.ts           # SQLite connection, DDL, schema, reset function
│   ├── caption-service.ts    # Bóc tách subtitle bằng yt-dlp qua child_process
│   ├── llm-service.ts        # Adapter Gemini, Claude, ChatGPT, OpenRouter và Mock-LLM
│   ├── test-runner.ts        # Runner tự động hóa các ca kiểm thử
│   └── types.ts              # Type definitions
├── public/
│   ├── index.html            # Web App (Màn hình 1 - Light Mode)
│   ├── dashboard.html        # Dashboard (Màn hình 2 - Light Mode)
│   ├── css/
│   │   └── style.css
│   └── js/
│       ├── app.js            # Logic Web App
│       └── dashboard.js      # Logic Dashboard
└── README.md
```

---

## Kế Hoạch Triển Khai Theo Từng Bước (Implementation Steps)

1. **Bước 1: Khởi tạo Project & Cài đặt Dependencies:**
   - Tạo `package.json`, cài `amqplib`, `express`, `cors`, `better-sqlite3`, `tsx`, `typescript`, `@types/node`, `@types/express`, `@types/amqplib`.
2. **Bước 2: Triển khai Database Layer (`src/database.ts`):**
   - Tạo 4 bảng `videos`, `jobs`, `summaries`, `processing_attempts`.
   - Hàm Reset dữ liệu demo và các hàm truy vấn realtime.
3. **Bước 3: Triển khai RabbitMQ Module (`src/rabbitmq.ts`):**
   - Kết nối RabbitMQ, thiết lập 3 queue durable (`summaries`, `summaries.retry`, `summaries.dlq`), cấu hình DLX/TTL.
   - Hàm publish với publisher confirm và hàm lấy metrics/snapshot realtime.
4. **Bước 4: Triển khai Caption Service & LLM Service (`src/caption-service.ts`, `src/llm-service.ts`):**
   - Tích hợp gọi `yt-dlp` lấy caption; bắt lỗi không caption ngay lập tức.
   - Tích hợp 5 AI Provider (Gemini, Claude, ChatGPT, OpenRouter, Mock-LLM) kèm fault injection (429, 503) và bộ đếm calls.
5. **Bước 5: Triển khai Worker Process (`src/worker.ts`):**
   - Worker W1, W2 chạy độc lập qua `child_process.fork()`.
   - Cơ chế manual ack sau commit, nhận diện duplicate khi redelivered, kiểm tra version ordering.
   - Hỗ trợ 3 crash markers: `before_llm_call`, `after_llm_before_commit`, `after_commit_before_ack` bằng `process.exit(1)`.
6. **Bước 6: Triển khai API Server & SSE Streamer (`src/server.ts`):**
   - Cung cấp toàn bộ các endpoints theo hợp đồng của bài thực hành (`POST /summaries`, `GET /summaries/:id`, `GET /videos/:id/summary`, `POST /summaries/replay/:msg_id`, `GET /api/events`, các endpoints trigger kịch bản mô phỏng).
7. **Bước 7: Xây dựng Giao Diện Light Mode (2 Màn Hình):**
   - Màn hình 1: Web App (`public/index.html`, `public/js/app.js`) - Nhập link/Preset link, chọn model, version, hiển thị kết quả.
   - Màn hình 2: Dashboard (`public/dashboard.html`, `public/js/dashboard.js`) - Realtime snapshot 3 queues, 4 bảng DB, counters, nút Reset, nút 11 kịch bản kiểm thử và quản lý workers.
8. **Bước 8: Kiểm Thử Toàn Diện & Tự Động Hóa:**
   - Viết test runner chạy xác nhận tự động các ca H0, F2, F3, F4, F7, B0.
   - Kiểm thử thủ công các ca F1, F5, F6, F8 và tạo Walkthrough báo cáo kết quả.
