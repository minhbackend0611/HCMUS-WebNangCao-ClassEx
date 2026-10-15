# Block 02: API Composition & N+1 Query Mitigation Lab

> **Môn học:** Web Nâng Cao (Advanced Web Development)  
> **Chủ đề:** API Composition Pattern, Backend-For-Frontend (BFF), GraphQL Composition Gateway, Xử lý bài toán N+1 bằng DataLoader (Batching & Deduplication), Tracing Metrics & Fault Policy.

---

## 🌟 Điểm Nổi Bật Của Hệ Thống

1. **3 Microservices Chuẩn Database-per-Service:**
   - `User Service` (Port `3001`): Quản trị `user.db` riêng biệt.
   - `Order Service` (Port `3002`): Quản trị `order.db` riêng biệt.
   - `Product Service` (Port `3003`): Quản trị `product.db` riêng biệt, hỗ trợ Batch endpoint và Runtime Fault Injection.
2. **2 Composition Gateways Tối Tân:**
   - `BFF Gateway` (Port `4001`): Endpoint chuyên biệt cho Web Dashboard (`/api/bff/web/dashboard`) và Mobile App (`/api/bff/mobile/orders`) với Lean Payload 4 trường.
   - `GraphQL Gateway` (Port `4002`): Phục vụ 2 loại client qua 1 GraphQL endpoint (`POST /graphql`). Tích hợp công tắc chuyển đổi giữa **Naive Resolver** (tái hiện N+1) và **DataLoader** (giải quyết N+1 bằng Batching & In-memory Deduplication).
3. **Interactive Web Dashboard & Benchmark Lab (Port `5000`):**
   - Chuyển đổi linh hoạt giữa Web View và Mobile Simulated View (khung điện thoại thông minh).
   - Biểu đồ mạng **Waterfall Timeline** thời gian thực.
   - Runner chạy tự động **5 chu kỳ Benchmark** (1 Cold Run + 4 Warm Runs), tính Median, Min-Max, DB queries và Payload Transfer.
   - Trình điều khiển Fault Injection (giả lập delay 2s và lỗi HTTP 503) thể hiện chính sách **Graceful Degradation (Không dùng dữ liệu giả)**.

---

## 🚀 Hướng Dẫn Cài Đặt & Khởi Chạy Nhanh (Quick Start)

### 1. Cài đặt Dependencies:
```bash
cd Block02
npm install
```

### 2. Khởi tạo Cơ sở Dữ liệu & Nạp Seed Data:
```bash
npm run seed
```
*Tự động khởi tạo 3 file CSDL SQLite (`user.db`, `order.db`, `product.db`) trong thư mục `data/` với 2 bộ dữ liệu: Small (10 đơn, 3 sản phẩm lặp) và Large (50 đơn, 8 sản phẩm lặp).*

### 3. Khởi động Toàn Bộ Cụm Microservices & Gateways (1 Lệnh Duy Nhất):
```bash
npm run start:all
```
Toàn bộ 6 thành phần sẽ sẵn sàng:
- **Web Client UI:** [http://localhost:5000](http://localhost:5000)
- **User Service:** [http://localhost:3001](http://localhost:3001)
- **Order Service:** [http://localhost:3002](http://localhost:3002)
- **Product Service:** [http://localhost:3003](http://localhost:3003)
- **BFF Gateway:** [http://localhost:4001](http://localhost:4001)
- **GraphQL Gateway:** [http://localhost:4002](http://localhost:4002)

### 4. Chạy Bộ Kiểm Thử Tự Động (Automated Verification):
```bash
npm run test:verify
```
*Kiểm tra 29 tiêu chí nghiệm thu: Tính đúng đắn của dữ liệu, payload rút gọn cho mobile, tái hiện N+1 và giảm thiểu còn 1 call với DataLoader, và chính sách partial failure.*

### 5. Chạy Benchmark CLI 5 Chu Kỳ (Cold & Warm):
```bash
npm run benchmark
```

---

## 📊 Tóm Tắt Kết Quả Đo Lường (Large Dataset: 50 Đơn Hàng)

| Biến Thể (Architecture Variant) | Client Reqs | Product Calls (N+1) | Total DB Queries | Cold Run | Median Latency | Range (Min - Max) | Payload (KB) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Baseline (Client-side)** | 10 | 8 | 10 | 9.8 ms | **11.1 ms** | 8.8 - 12.4 ms | 13.84 KB |
| **BFF Gateway (Server Batch)** | 1 | 1 | 3 | 5.1 ms | **5.5 ms** | 4.6 - 8.2 ms | 43.05 KB |
| **GraphQL (Naive Resolver)** | 1 | **99** *(N+1)* | **101** | 90.5 ms | **90.5 ms** | 74.1 - 123.0 ms | 14.81 KB |
| **GraphQL (DataLoader Optimized)** | 1 | **1** *(O(1))* | **3** | 5.7 ms | **7.5 ms** | 5.7 - 8.7 ms | 14.81 KB |

> **Phân tích:** 
> - GraphQL Naive gây ra **99 service calls** và **101 DB queries** khi duyệt qua danh sách các order items.
> - Khi kích hoạt **DataLoader**, số cuộc gọi sang Product Service giảm **từ 99 xuống đúng 1 lần duy nhất**, tốc độ thực thi nhanh hơn **hơn 12 lần**!

---

## 🛡️ Chính Sách Xử Lý Lỗi (Fault Policy)

Khi Product Service bị chậm hoặc gặp sự cố (HTTP 503):
- **BFF:** Vẫn trả về thông tin User và Orders, trường `product` nhận giá trị `null` kèm thuộc tính lỗi và mảng `errors`.
- **GraphQL:** Tận dụng tính năng Nullability của GraphQL, `product` trả về `null` trong từng item mà không làm hỏng toàn bộ truy vấn.
- **Cam kết:** Tuyệt đối **không dùng tên giả hoặc giá giả (0đ, "N/A")**. UI hiển thị badge cảnh báo lỗi `⚠️ Product Service Unavailable` một cách minh bạch.

---

## 📁 Cấu Trúc Mã Nguồn

```
Block02/
├── data/                    # Thư mục chứa 3 SQLite databases riêng biệt
│   ├── user.db
│   ├── order.db
│   └── product.db
├── src/
│   ├── shared/              # Types, DatabaseSync wrapper, TraceTracker, Mock data
│   ├── services/            # 3 Microservices độc lập
│   │   ├── user-service/    # Port 3001
│   │   ├── order-service/   # Port 3002
│   │   └── product-service/ # Port 3003 (kèm fault injection)
│   ├── gateways/            # 2 Composition Gateways
│   │   ├── bff-service/     # Port 4001 (Web & Mobile endpoints)
│   │   └── graphql-gateway/ # Port 4002 (Naive & DataLoader resolvers)
│   ├── client/              # Dashboard giao diện & server tĩnh (Port 5000)
│   └── scripts/             # seed.ts, start-all.ts, verify-all.ts, benchmark.ts
├── REPORT.md                # Báo cáo kỹ thuật chi tiết nộp bài
└── package.json
```
