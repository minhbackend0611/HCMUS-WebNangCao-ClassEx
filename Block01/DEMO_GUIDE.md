# Hướng Dẫn Báo Cáo & Live Demo (Block 01 - Slide 22)

Tài liệu này được biên soạn bám sát 100% nội dung Slide 22 và Speaker Notes của giảng viên, giúp nhóm tự tin trình bày trong 25 phút cuối buổi học.

---

## 🎤 1. CẤU TRÚC BÀI THUYẾT TRÌNH (Theo Slide 22)

### Phần 1: Problem (Vấn Đề Đặt Ra)
> *"Cart API cần gì để nhóm khác (ví dụ: nhóm Frontend hoặc Microservices khác) dùng được mà không cần đọc source code backend?"*
* **Trả lời:**
  * Cần một **Contract (Hợp đồng API) chuẩn hóa, rõ ràng và sống**: Định nghĩa chính xác endpoints, kiểu dữ liệu, các ràng buộc (required, types, format uuid, limits 1-10) và mọi mã lỗi có thể xảy ra.
  * Cần một giao diện tài liệu tương tác trực quan (`/docs` với Swagger UI) để các nhóm thử nghiệm trực tiếp mà không cần đoán mò.
  * Cần **Error Contract đồng nhất** và **request_id** để khi có lỗi, phía Client và Backend có thể tra cứu và gỡ lỗi nhanh chóng.

### Phần 2: Solution (Giải Pháp Kiến Trúc)
> *"Nhóm chọn Contract-First hay Code-First? Thư viện đã chọn và lý do?"*
* **Lựa chọn:** Nhóm chọn hướng tiếp cận **Code-First với TypeScript + Zod + `@asteasolutions/zod-to-openapi`**.
* **Lý do lựa chọn:**
  1. **Đảm bảo Single Source of Truth 100%:** Schema định nghĩa bằng Zod vừa làm nhiệm vụ validate request tại Runtime boundary, vừa tự động sinh ra OpenAPI 3.1 spec.
  2. **Type-Safety tuyệt đối:** TypeScript tự động suy luận kiểu (`z.infer`), từ controller đến database queries đều chặt chẽ, không bao giờ bị lệch kiểu.
  3. **Drizzle ORM:** Quản lý migration bằng SQL thuần sạch sẽ, ánh xạ trực tiếp các CHECK constraints của đề bài mà không sinh ra magic code.
  4. **Pino & Pino-HTTP:** Thư viện logging hiệu năng cao, gắn kết chặt chẽ qua UUID `request_id`.

### Phần 3: Live Demo Thực Tế
Thao tác trực tiếp trên máy chiếu:
1. **Bước 1:** Mở trình duyệt tại `http://localhost:3000/docs`.
2. **Bước 2:** Chọn endpoint `POST /carts/{cartId}/items`, bấm **Try it out**.
3. **Bước 3:** Nhập một request cố tình sai:
   * `quantity: 0` (hoặc `quantity: "2"`, hoặc thêm trường lạ `"extra": "hack"`).
4. **Bước 4:** Bấm **Execute**:
   * Chỉ cho giảng viên thấy response trả về đúng mã **`400 Bad Request`** theo chuẩn Error Contract:
     ```json
     {
       "code": "VALIDATION_ERROR",
       "message": "Request body không hợp lệ",
       "details": [
         { "field": "quantity", "issue": "quantity must be at least 1" }
       ],
       "request_id": "b1a2c3d4-..."
     }
     ```
5. **Bước 5:** Mở màn hình Terminal của Server lên:
   * Chỉ ngay dòng log do `pino-http` ghi ra có chứa chính xác UUID **`request_id`** trùng khớp với response trên trình duyệt!

### Phần 4: Evidence & Trade-off
* **Evidence:** Mở terminal chạy lệnh:
  ```bash
  npm run test:evidence
  ```
  Cho thấy bảng kết quả 9 kịch bản đều **`PASS`** màu xanh lá.
* **Trade-off (Đánh đổi & Kịch bản tương lai):**
  * *Tuần này:* Chưa xử lý race-condition / khóa phân tán khi nhiều người cùng đặt hàng đồng thời lúc chỉ còn 1 sản phẩm tồn kho (sẽ giải quyết ở Block 6).
  * *Tuần này:* Chưa trừ tồn kho ngay khi thêm vào giỏ, chỉ kiểm tra tồn kho tại thời điểm thao tác.

---

## 🎯 2. CÂU HỎI VẤN ĐÁP "TỦ" CỦA GIẢNG VIÊN (Speaker Note Slide 21 & 22)

> **Giảng viên hỏi:**  
> *"Nếu backend đổi kiểu một field trong code (ví dụ: đổi `quantity` từ number sang string, hoặc đổi tên field), cơ chế nào của nhóm phát hiện spec OpenAPI đã bị lệch?"*

> **Nhóm trả lời:**  
> *"Thưa thầy/cô, nhóm em sử dụng cơ chế **Code-First với Zod làm Single Source of Truth**:  
> 1. Khi chúng em đổi kiểu của field trong Zod schema, **TypeScript Compiler** sẽ lập tức báo lỗi đỏ ở tầng compile-time tại tất cả các controller/service đang sử dụng kiểu dữ liệu cũ (`type AddItemInput = z.infer<typeof AddItemSchema>`).  
> 2. Đồng thời, tài liệu OpenAPI 3.1 và Swagger UI `/docs` được **sinh tự động trực tiếp từ chính Zod schema đó** thông qua `@asteasolutions/zod-to-openapi`.  
> 3. Do đó, code và tài liệu spec luôn luôn đồng bộ 100%, không bao giờ xảy ra tình trạng spec một kiểu mà code chạy một kiểu như khi viết file YAML tách rời!"*
