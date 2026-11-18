# Video Summarizer with RabbitMQ & Asynchronous Processing (Mục E)

Hệ thống tóm tắt video YouTube áp dụng mô hình Message Broker (RabbitMQ), hỗ trợ đầy đủ 4 phiên bản kiến trúc từ **V0 đến V3**, chạy trên **100% Node.js / TypeScript**, giao diện Light Mode hiện đại, tích hợp trích xuất phụ đề tự động bằng `yt-dlp` và hỗ trợ chạy hoàn hảo trên cả **Windows, Linux và Docker**.

---

## 🌟 Tính Năng Nổi Bật

1. **2 Màn hình Light Mode trực quan**:
   - **Web App (`/`)**: Nhập link YouTube (kèm các chip link mẫu có sẵn caption & không có caption), chọn LLM Model (Gemini, Claude, OpenRouter, ChatGPT, Mock-LLM), nhập API key (lưu an toàn tại `localStorage`), chọn Version kiến trúc (V0 - V3) và theo dõi kết quả tóm tắt kèm tiến trình thời gian thực.
   - **Dashboard Giám Sát (`/dashboard`)**: Theo dõi snapshot hàng đợi RabbitMQ (`summaries`, `summaries.retry`, `summaries.dlq`), realtime SSE cập nhật trạng thái 2 Worker (W1, W2), thông số Mock-LLM, toàn bộ 4 bảng Database SQLite (`videos`, `jobs`, `summaries`, `processing_attempts`), nút Reset Demo Data và 11 nút kích hoạt kịch bản lỗi / giả lập.

2. **Đầy đủ 4 Phiên Bản Kiến Trúc (V0 – V3)**:
   - **V0 (Synchronous)**: API gọi trực tiếp lấy caption + gọi LLM và trả kết quả đồng bộ (chặn HTTP request).
   - **V1 (Asynchronous Queue)**: Web API nhận request, lưu Job `PENDING`, đẩy message vào RabbitMQ và phản hồi HTTP 202 Accepted ngay lập tức. Worker xử lý bất đồng bộ.
   - **V2 (At-Least-Once + Retry Backoff + DLQ)**: Worker xác nhận thông điệp thủ công (`basic.ack`), phân loại lỗi Transient (mạng, 429, 503) để retry qua hàng đợi `summaries.retry` với Dead Letter Exchange & TTL backoff (1s, 3s, 5s), chuyển lỗi vĩnh viễn (Permanent - video không có phụ đề) thẳng sang `summaries.dlq`.
   - **V3 (Idempotent Worker + Version Ordering)**: Xử lý trùng lặp an toàn khi message bị redelivery (`redelivered: true`), kiểm tra trạng thái Job/Summary trước khi gọi lại LLM (tránh tốn chi phí API), và kiểm soát thứ tự version video tránh việc phiên bản cũ ghi đè phiên bản mới hơn.

3. **11 Kịch Bản Giả Lập & Kiểm Thử Có Nút Bấm Trên Dashboard**:
   - `[V1] H0`: Happy path – xử lý tuần tự/song song trên 2 worker.
   - `[V0] B0`: Benchmark latency của bản V0 đồng bộ (5 request liên tiếp).
   - `[V3] F1`: Worker sập trước khi gọi LLM (kill process W1 bằng `process.exit(1)`).
   - `[V2] F2`: LLM trả lỗi 429 hai lần liên tiếp -> Exponential backoff và thành công lần 3.
   - `[V3] F3`: Video không có phụ đề -> Phân loại lỗi vĩnh viễn, chuyển ngay vào DLQ.
   - `[V2] F4`: Video bị lỗi kéo dài quá max retry (3 lần) -> Đưa vào DLQ, có nút Replay.
   - `[V3] F5`: Worker sập ngay sau khi gọi LLM nhưng trước khi commit DB -> Worker 2 nhận lại message, phát hiện trùng và bảo đảm Idempotency.
   - `[V3] F6`: Worker sập sau khi commit DB nhưng trước khi ACK broker.
   - `[V1] F7`: Đua version giữa 2 job cùng video -> Version mới luôn là bản hiển thị hiện tại.
   - `[V3] F8`: Giả lập sập RabbitMQ Broker (Stop & Start Connection).

---

## 🚀 Hướng Dẫn Cài Đặt & Chạy Dự Án

Dự án hỗ trợ 2 cách chạy: **Docker (Khuyến nghị)** và **Chạy trực tiếp (Native)** trên Windows / Linux.

### Cách 1: Chạy bằng Docker (Khuyến nghị - 1 lệnh duy nhất)

Cách này hoạt động đồng nhất 100% trên cả **Windows (Docker Desktop)**, **macOS** và **Linux** mà không cần phải tự cài RabbitMQ hay Python/yt-dlp trên máy host:

```bash
docker compose up --build
```

Sau khi chạy xong, truy cập:
- **Web App**: [http://localhost:3000](http://localhost:3000)
- **Dashboard**: [http://localhost:3000/dashboard](http://localhost:3000/dashboard)
- **RabbitMQ Management**: [http://localhost:15672](http://localhost:15672) (User/Pass: `guest` / `guest`)

---

### Cách 2: Chạy trực tiếp (Native)

#### Yêu cầu hệ thống:
1. **Node.js**: Phiên bản 22.x LTS (hỗ trợ native `node:sqlite`).
2. **RabbitMQ Server**: Đang chạy trên cổng mặc định `5672` (hoặc cài qua Docker: `docker run -d -p 5672:5672 -p 15672:15672 rabbitmq:4-management-alpine`).
3. **yt-dlp**:
   - **Linux / macOS**:
     ```bash
     curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o ~/.local/bin/yt-dlp
     chmod a+rx ~/.local/bin/yt-dlp
     ```
   - **Windows**:
     Cài đặt qua winget hoặc pip:
     ```powershell
     winget install yt-dlp.yt-dlp
     # hoặc
     pip install yt-dlp
     ```
     *(Hệ thống tự động tìm `yt-dlp.exe` trong LocalAppData, Scoop, WinGet hoặc biến môi trường `PATH`)*.

#### Cài đặt và khởi chạy:
```bash
# 1. Cài đặt các gói phụ thuộc
npm install

# 2. Khởi động Web Server & Worker Manager
npm start

# 3. (Tùy chọn) Chạy bộ test tự động kiểm thử các kịch bản
npm test
```

---

## 🔍 Giải Thích Về Tính Tương Thích Cross-Platform

Nhiều lập trình viên lo ngại `child_process.fork()` và `yt-dlp` chỉ chạy được trên Linux, tuy nhiên trong dự án này:
1. **`child_process.fork()`**: Là API trừu tượng hóa tiêu chuẩn của Node.js. Trên Linux nó dùng cơ chế POSIX fork/exec, còn trên Windows nó dùng API Windows native (`CreateProcessW`). Chúng tôi đã cấu hình truyền đầy đủ cờ nạp `process.execArgv` của `tsx`, đảm bảo worker con khởi tạo mượt mà trên cả Windows CMD/PowerShell và Linux bash.
2. **`yt-dlp`**: Trình dịch phụ đề được tích hợp tự động dò tìm đuôi thực thi `.exe` trên Windows, chạy lệnh qua `{ shell: true }` trên Windows để giải quyết PATH shims, và hỗ trợ cấu hình tùy biến đường dẫn qua biến `YT_DLP_PATH`.

---

## 📁 Cấu Trúc Dự Án

```
├── Dockerfile                  # Cấu hình container đóng gói Node 22 + yt-dlp
├── docker-compose.yml          # Điều phối RabbitMQ 4 + Web App
├── package.json                # Cấu hình npm & dependencies
├── tsconfig.json               # Cấu hình TypeScript module NodeNext
├── public/                     # Giao diện Light Mode
│   ├── index.html              # Màn hình Web App người dùng
│   ├── dashboard.html          # Màn hình Realtime Dashboard
│   ├── css/style.css           # Styling giao diện tùy biến
│   └── js/
│       ├── app.js              # Logic Web App (chọn model, gọi API, hiển thị kết quả)
│       └── dashboard.js        # Logic Dashboard (SSE listener, bảng dữ liệu, nút giả lập)
├── src/                        # Mã nguồn TypeScript Backend
│   ├── types.ts                # Định nghĩa kiểu dữ liệu (Job, Summary, Message, Status)
│   ├── database.ts             # SQLite (node:sqlite) với WAL mode & 4 bảng dữ liệu
│   ├── rabbitmq.ts             # Khởi tạo Durable Queues, DLX, TTL Retry & Replay API
│   ├── caption-service.ts      # Tích hợp yt-dlp đa nền tảng & bóc tách caption VTT
│   ├── llm-service.ts          # Adapter Gemini, Claude, OpenRouter, ChatGPT, Mock-LLM
│   ├── worker.ts               # Worker daemon xử lý message, manual ack, crash markers
│   ├── server.ts               # Express API, SSE stream, Worker Manager & Simulation API
│   └── test-runner.ts          # Bộ kiểm thử tự động H0, F2, F3, F7, B0
└── data/                       # Dữ liệu cục bộ (SQLite DB & cache file phụ đề)
```
