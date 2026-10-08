# Kế Hoạch Triển Khai (Plan): Block 02 - API Composition

> **Ghi chú:** Đây là bản Kế hoạch (Plan) đã chốt trực tiếp với Agent trong phiên brainstorm (/grill-me) trước khi tiến hành viết mã nguồn (tuân thủ quy trình chuẩn: *Inspect -> Plan -> Implement -> Run -> Test -> Verify*).

---

## 1. Các Quyết Định Kiến Trúc Đã Thống Nhất

1. **Kiến trúc Microservices & CSDL:** 
   - 3 service Node.js/Express độc lập (Ports `3001`, `3002`, `3003`).
   - 3 file SQLite riêng biệt (`user.db`, `order.db`, `product.db`) đảm bảo chuẩn cô lập **Database-per-Service** tuyệt đối.
2. **Dữ liệu mẫu & Chiến lược lặp Product (Phục vụ tái hiện N+1 & DataLoader):**
   - Mỗi đơn chứa mảng `items: [{ productId, quantity, price }]`.
   - **Small Dataset:** 10 đơn hàng (sử dụng lặp lại 3 sản phẩm phân biệt).
   - **Large Dataset:** 50 đơn hàng (sử dụng lặp lại 8 sản phẩm phân biệt).
3. **Cơ chế đếm Metrics:**
   - Sử dụng **Request-scoped Tracing** thông qua HTTP header `x-trace-id`.
   - Mỗi service tích hợp hook đếm chính xác số câu query SQL thực thi tại DB và số lần route HTTP được kích hoạt, phản hồi qua header `X-Trace-Metrics` và API `/api/metrics/trace/:traceId`.
4. **Mốc Màn hình hoàn tất (Screen Completion Time):**
   - Xác định bằng **Network Duration** (tính từ thời điểm Client bắt đầu gửi HTTP request đầu tiên đến khi nhận xong byte cuối cùng của HTTP response cuối cùng).
5. **Chính sách Xử lý Lỗi (Product Service Fault Policy):**
   - Áp dụng **Partial Response with Error Indicators (Graceful Degradation)**:
     - User và Order vẫn hiển thị bình thường.
     - `product` nhận giá trị `null` kèm thuộc tính lỗi và mảng `errors`.
     - UI hiển thị badge cảnh báo lỗi `⚠️ Product Service Unavailable`.
     - **Tuyệt đối không dùng dữ liệu giả (fake name hoặc giá 0đ)**.
6. **Mô phỏng Mobile Client:**
   - Giả lập dưới dạng Web View (Mobile Slim View) với khung smartphone mockup.
   - Payload rút gọn nghiêm ngặt đúng 4 trường: `orderId`, `status`, `productName`, `thumbnailUrl`.

---

## 2. API Contracts & Endpoints

- **User Service (`:3001`):** `GET /api/users/:id`, `GET /health`
- **Order Service (`:3002`):** `GET /api/orders?userId=...`, `GET /health`
- **Product Service (`:3003`):** `GET /api/products/:id`, `POST /api/products/batch`, `POST /api/fault-config`
- **BFF Gateway (`:4001`):** `GET /api/bff/web/dashboard`, `GET /api/bff/mobile/orders`
- **GraphQL Gateway (`:4002`):** `POST /graphql` (hỗ trợ `webDashboard` và `mobileOrders` queries với 2 chế độ: Naive và DataLoader)
- **Web UI Client (`:5000`):** Interactive Dashboard, Live Waterfall Timeline, Automated 5-Cycles Benchmark Suite.
