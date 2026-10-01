# Cart API - RESTful API Có Contract (Block 01 - Web Nâng Cao HCMUS)

Dự án cài đặt dịch vụ **RESTful Cart API** chuẩn công nghiệp theo mô hình **Contract-Driven Development**:
* **OpenAPI 3.1 & Code-First:** Dùng `Zod` kết hợp `@asteasolutions/zod-to-openapi` làm nguồn schema duy nhất (Single Source of Truth), tự động sinh OpenAPI spec và tài liệu tương tác tại `/docs`.
* **Boundary Validation:** Middleware validate tại cửa ngõ API (chặn đứng mọi request sai schema, cấm field lạ `additionalProperties: false`, đảm bảo request lỗi **không bao giờ chạm vào Database**).
* **Database & Migration:** PostgreSQL với `Drizzle ORM` + `drizzle-kit` (quản lý 3 bảng `products`, `carts`, `cart_items` với đúng ràng buộc CHECK constraints và lưu giá bằng integer cents).
* **Error Contract & Structured Logging:** Chuẩn hóa mọi response lỗi về cùng định dạng JSON `{ code, message, details, request_id }`, tích hợp `pino-http` ghi log truy vết bằng UUID `request_id`, vừa in terminal vừa lưu vào `logs/app.log`.
* **Evidence:** Bằng chứng kiểm thử tự động vượt qua 100% (9/9) kịch bản trong **Ma trận nghiệm thu (Acceptance Matrix)** của giảng viên.
* **Báo cáo Kỹ thuật:** Xem chi tiết tại [REPORT.md](REPORT.md) hoặc mở trực tiếp [REPORT.html](REPORT.html) trên trình duyệt.

---

## 🛠️ Yêu Cầu Môi Trường (Prerequisites)

* **Node.js**: Phiên bản `>= 18.x` (khuyên dùng Node 20 hoặc 22).
* **PostgreSQL**: Phiên bản `>= 14` (hoặc dùng **Docker / Docker Compose** đi kèm).

---

## 🚀 Hướng Dẫn Cài Đặt Trên Máy Sạch (Clean Setup)

Giảng viên / Người chấm có thể triển khai dự án từng bước theo các lệnh sau:

### Bước 1: Cài đặt Thư Viện
```bash
# Cài đặt các dependencies
npm install
```

### Bước 2: Thiết Lập Database (Chọn 1 trong 2 cách)

#### 👉 Cách A: Dùng Docker Compose (Khuyên dùng - Cực nhanh)
Chỉ cần 1 lệnh để khởi động PostgreSQL container:
```bash
docker compose up -d
```

#### 👉 Cách B: Dùng PostgreSQL cài sẵn trên máy
1. Tạo database `cart_db`:
   ```sql
   CREATE DATABASE cart_db;
   ```
2. Cập nhật chuỗi kết nối trong file `.env`:
   ```ini
   DATABASE_URL=postgres://<username>:<password>@localhost:5432/cart_db
   ```

---

### Bước 3: Chạy Migration & Nạp Seed Data Mẫu

```bash
# 1. Chạy Migration tạo 3 bảng products, carts, cart_items cùng các ràng buộc CHECK
npm run db:migrate

# 2. Nạp dữ liệu mẫu (5 products: 3 đang bán, 1 hết hàng, 1 ngừng bán; 1 cart checked_out)
npm run db:seed
```

*(Nếu muốn xóa sạch và nạp lại DB từ đầu bất kỳ lúc nào, chỉ cần chạy: `npm run db:reset`)*.

---

### Bước 4: Khởi Động Server

```bash
# Chế độ phát triển (Tự reload khi sửa code)
npm run dev

# Hoặc Build và Chạy bản Production:
npm run build
npm start
```
Server sẽ lắng nghe tại: `http://localhost:3000`

---

## 📖 Tài Liệu API & Swagger UI

Mở trình duyệt truy cập:
👉 **[http://localhost:3000/docs](http://localhost:3000/docs)**

* Giao diện Swagger UI tương tác trực tiếp sinh từ chuẩn **OpenAPI 3.1**.
* Tải file OpenAPI spec định dạng JSON tại: `http://localhost:3000/docs/openapi.json`.
* Khai báo đầy đủ mô tả, schema và example cho tất cả các HTTP status code (`200`, `201`, `204`, `400`, `404`, `409`, `422`, `500`).

---

## 🧪 Chạy Bằng Chứng Nghiệm Thu (Evidence)

Dự án cung cấp 2 phương thức để kiểm chứng 100% Ma trận nghiệm thu theo Slide 19 & 20:

### 1. Chạy Script Kiểm Thử Tự Động:
Mở một terminal mới (trong khi server đang chạy) và thực thi:
```bash
npm run test:evidence
```
Script sẽ gửi các request thực tế đến server và in bảng kết quả:
```text
📊 KẾT QUẢ MA TRẬN NGHIỆM THU:
┌─────────┬────────────────────────────────────────────┬─────────────────────────────┬───────────┐
│ Kịch bản│ Kỳ vọng                                    │ Thực tế                     │ Trạng thái│
├─────────┼────────────────────────────────────────────┼─────────────────────────────┼───────────┤
│ 1       │ 400 VALIDATION_ERROR, details chỉ quantity │ 400 VALIDATION_ERROR        │ ✅ PASS   │
│ 2       │ 400 VALIDATION_ERROR; DB không đổi         │ 400 VALIDATION_ERROR        │ ✅ PASS   │
│ 3       │ 400 VALIDATION_ERROR (cartId sai uuid)     │ 400 VALIDATION_ERROR        │ ✅ PASS   │
│ 4       │ 404 CART_NOT_FOUND                         │ 404 CART_NOT_FOUND          │ ✅ PASS   │
│ 5       │ subtotal_cents = 12500                     │ subtotal_cents = 12500      │ ✅ PASS   │
│ 6       │ 422 PRODUCT_UNAVAILABLE; 409 STOCK         │ 422 & 409                   │ ✅ PASS   │
│ 7       │ 409 CART_CLOSED                            │ 409 CART_CLOSED             │ ✅ PASS   │
│ 8       │ 500 INTERNAL_ERROR (không lộ stack trace)  │ 500 INTERNAL_ERROR          │ ✅ PASS   │
│ 9       │ OpenAPI 3.1 schema hợp lệ, đủ endpoints    │ OpenAPI 3.1.0               │ ✅ PASS   │
└─────────┴────────────────────────────────────────────┴─────────────────────────────┴───────────┘
```

### 2. Kiểm Thử Thủ Công qua VS Code REST Client:
Mở file `evidence/requests.http` trong VS Code (cài extension `REST Client`), nhấn nút **Send Request** trên từng kịch bản để quan sát Header `X-Request-Id` và Error Body.

---

## 🛡️ Thiết Kế Kỹ Thuật Nổi Bật

### 1. Error Contract Đồng Nhất
Tất cả các lỗi nghiệp vụ và lỗi hệ thống đều tuân thủ cấu trúc:
```json
{
  "code": "VALIDATION_ERROR",
  "message": "Invalid request body",
  "details": [
    { "field": "quantity", "issue": "quantity must be at least 1" }
  ],
  "request_id": "7f3c2a9e-1b4d-4c8a-9e21-5d6f0a3b8c10"
}
```

### 2. Logging & Truy Vết Lỗi (Observability)
* Mỗi request gửi đến đều được sinh một `request_id` (UUID), trả về trong header `X-Request-Id` và error body.
* Dual stream: Vừa log ra terminal với màu sắc trực quan (`pino-pretty`), vừa lưu log có cấu trúc vào file `logs/app.log`.
* Tự động che giấu các thông tin nhạy cảm (Authorization header, cookie, password, token).

### 3. An Toàn Bảo Mật (Safe 500 Internal Error)
Khi hệ thống gặp sự cố mất kết nối Database hoặc lỗi crash ngoại lệ:
* Middleware Error Handler chặn lại, ghi log nội bộ chi tiết cho developer.
* Trả về client mã `500 INTERNAL_ERROR` an toàn, **tuyệt đối không lộ stack trace hay câu lệnh SQL**.
