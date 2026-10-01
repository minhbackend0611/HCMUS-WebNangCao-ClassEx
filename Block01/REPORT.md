# BÁO CÁO QUYẾT ĐỊNH KỸ THUẬT
## Dự án: Cart API (Contract-Driven RESTful Service)

---

## 1. Quyết định 1: Backend Stack (Node.js + TypeScript + Express.js)

### Lựa chọn:
`Node.js 22` + `TypeScript 5` + `Express.js 4`.

### Biện luận kỹ thuật & Đối sánh giải pháp:
* **So với Spring Boot (Java):** Node.js và Express có tốc độ khởi động tức thì (< 1s so với 15–30s) cùng mức chiếm dụng tài nguyên rất thấp (~40MB RAM so với 500MB+), giúp quá trình phát triển, thực thi kiểm thử tự động và khởi chạy dịch vụ diễn ra nhanh chóng, loại bỏ hoàn toàn độ trễ lớn của JVM.
* **So với JavaScript thuần:** TypeScript thiết lập cơ chế kiểm tra kiểu tĩnh (Static Type Checking) kết hợp chặt chẽ với schema Zod (`z.infer`), bảo đảm an toàn kiểu dữ liệu (Type Safety) từ tầng Route, Controller đến Database, loại trừ triệt để lỗi runtime do sai lệch kiểu dữ liệu.
* **So với FastAPI (Python):** Express cung cấp cơ chế Middleware tối giản và linh hoạt, cho phép can thiệp trực tiếp vào vòng đời HTTP request để thiết lập Boundary Validation và gắn `request_id` cho hệ thống logging một cách chuẩn xác.

---

## 2. Quyết định 2: Hướng tiếp cận OpenAPI (Code-First với Zod)

### Lựa chọn:
Hướng tiếp cận **Code-First** sử dụng thư viện `zod` kết hợp `@asteasolutions/zod-to-openapi` (OpenAPI 3.1.0).

### Biện luận kỹ thuật & Đối sánh giải pháp:
* **So với Contract-First (viết tay YAML/JSON thủ công):** Việc duy trì độc lập một file YAML tạo ra 2 nguồn sự thật song song (mã DTO và file spec). Khi cập nhật logic nghiệp vụ trong code nhưng quên sửa YAML, hiện tượng **Lệch spec (Spec Drift)** chắc chắn xảy ra. Code-First với Zod thiết lập **Nguồn chân lý duy nhất (Single Source of Truth)**: một schema Zod vừa dùng để validate request tại runtime ở tầng boundary, vừa tự động biên dịch ra OpenAPI spec (`/docs/openapi.json`).
* **So với JSDoc / Swagger Annotations:** Các chú thích comment không thể kiểm tra cú pháp tự động và không tham gia validate dữ liệu lúc runtime. Với Zod Code-First, mọi thay đổi kiểu dữ liệu sẽ được trình biên dịch TypeScript kiểm tra ngay lập tức, tự động phát hiện và ngăn chặn sai lệch spec trước khi triển khai.

---

## 3. Quyết định 3: Giao diện Tài liệu Hóa API (Swagger UI)

### Lựa chọn:
Tích hợp **Swagger UI** tại endpoint `/docs` qua `swagger-ui-express`.

### Biện luận kỹ thuật & Đối sánh giải pháp:
* **So với Redoc:** Redoc chỉ là tài liệu đọc tĩnh, **không hỗ trợ tính năng "Try it out"**. Swagger UI cho phép gửi request thực tế trực tiếp trên trình duyệt, đáp ứng yêu cầu nghiệm thu tương tác và thử nghiệm các mã lỗi (`400`, `404`, `409`, `422`, `500`).
* **So với Scalar / RapiDoc:** Swagger UI là chuẩn mực công nghiệp phổ biến, tương thích ổn định với OpenAPI 3.1 và không phụ thuộc vào CDN bên ngoài.
* **Lưu ý kỹ thuật:** Swagger UI phía client tự động chặn path parameter không khớp định dạng regex UUID trước khi gửi request. Do đó, để kiểm chứng việc server backend bắt lỗi `cartId` không phải UUID và trả về `400 VALIDATION_ERROR`, nhóm cung cấp thêm script kiểm thử tự động `npm run test:evidence` và file `evidence/requests.http`.

---

## 4. Quyết định 4: Cơ Sở Dữ Liệu & ORM (PostgreSQL 16 + Drizzle ORM)

### Lựa chọn:
**PostgreSQL 16** (triển khai qua Docker Compose) kết hợp **Drizzle ORM & Drizzle Kit**.

### Biện luận kỹ thuật & Đối sánh giải pháp:
* **So với SQLite:** SQLite là cơ sở dữ liệu dạng file nhúng, không có tiến trình server độc lập nên không thể thực hiện kịch bản nghiệm thu *"Tắt Database rồi gọi API để kiểm tra phản hồi 500 an toàn"*. PostgreSQL chạy container độc lập cho phép dừng dịch vụ (`docker compose stop db`) để mô phỏng sự cố mất kết nối mạng. Đồng thời, PostgreSQL hỗ trợ kiểu native `UUID` và đầy đủ các ràng buộc `CHECK` theo yêu cầu bài toán.
* **So với Prisma ORM:** Prisma sử dụng binary query engine cồng kềnh và khó can thiệp các ràng buộc `CHECK` thuần túy trên database. Drizzle ORM siêu nhẹ, sinh mã SQL migration thuần túy khớp 100% với DDL yêu cầu, duy trì tính Type-Safe hai chiều mà không làm giảm hiệu năng.
* **Xử lý số liệu tiền tệ:** Lưu trữ giá bằng đơn vị integer cents (`price_cents`) thay vì số thực để triệt tiêu hoàn toàn sai số làm tròn số học (floating-point rounding errors).

---

## 5. Quyết định 5: Chiến Lược Boundary Validation & Error Contract

### Lựa chọn:
**Zod Boundary Middleware** với thuộc tính `.strict()` kết hợp **Central Error Handler**.

### Biện luận kỹ thuật & Đối sánh giải pháp:
* **So với Validation rải rác trong Controller / Service:** Việc kiểm tra phân tán gây trùng lặp logic và vi phạm nguyên tắc tách biệt mối quan tâm (Separation of Concerns). Middleware tại cửa ngõ chặn đứng toàn bộ request sai kiểu dữ liệu, sai định dạng UUID, thiếu trường hoặc vi phạm giới hạn số lượng (1–10) **trước khi chạm vào tầng Service hay Database**, giúp tiết kiệm kết nối và loại bỏ nguy cơ xử lý dữ liệu rác.
* **So với việc dựa vào DB constraints để bắt lỗi:** Nếu để vi phạm `CHECK constraint` ném ra từ database, hệ thống sẽ rơi vào lỗi 500 không đúng bản chất. Nhóm chủ động bắt lỗi nghiệp vụ tại tầng ứng dụng để phân định chính xác mã HTTP: `400` (sai dữ liệu đầu vào), `409` (hết hàng, giỏ đã thanh toán), `422` (sản phẩm ngừng bán).
* **Chống Mass Assignment:** Thuộc tính `.strict()` (`additionalProperties: false`) từ chối ngay lập tức nếu body gửi kèm trường lạ.
* **Bảo vệ hệ thống ở mã 500:** Central Error Handler chuẩn hóa mọi phản hồi lỗi về cùng một cấu trúc JSON thống nhất (`code`, `message`, `details`, `request_id`). Riêng với lỗi hệ thống 500, handler che giấu toàn bộ stack trace và câu lệnh SQL nhằm bảo đảm an toàn thông tin.

---

## 6. Quyết định 6: Thư Viện & Chiến Lược Logging (Structured Logging với Pino)

### Lựa chọn:
**Pino** + **pino-http** theo cơ chế **Dual Stream (`pino.multistream`)** gắn kèm UUID **`request_id`**.

### Biện luận kỹ thuật & Đối sánh giải pháp:
* **So với `console.log`:** `console.log` là hàm đồng bộ gây chặn (blocking) event loop của Node.js, chỉ in text không có cấu trúc và không thể phân tích tự động. Pino là thư viện logging bất đồng bộ có hiệu năng cao nhất hệ sinh thái Node.js (nhanh hơn Winston từ 5–10 lần), xuất định dạng JSON có cấu trúc chứa metadata chuẩn (`level`, `time`, `req`, `res`, `responseTime`).
* **So với Winston / Morgan:** Morgan chỉ ghi nhận chuỗi HTTP request đơn giản, thiếu ngữ cảnh lỗi; Winston có cấu hình nặng nề hơn. Pino kết hợp `pino-http` tự động sinh hoặc kế thừa UUID `request_id`, đồng thời thiết lập cơ chế Dual Stream: vừa in màu ra console (`pino-pretty`) phục vụ quan sát trực tiếp, vừa ghi file `logs/app.log` để lưu vết lâu dài.
* **Bảo mật dữ liệu:** Tự động che giấu (Data Redaction) các header và thông tin nhạy cảm (`authorization`, `cookie`, `password`, `token`) thành `"[Redacted]"`.

---

## 7. Quyết định 7: Chiến Lược Kiểm Thử Nghiệm Thu (Evidence Suite)

### Lựa chọn:
Bộ kiểm thử tự động bằng script **`evidence/test_matrix.ts`** (`npm run test:evidence`) song song với file request thủ công **`evidence/requests.http`**.

### Biện luận kỹ thuật & Đối sánh giải pháp:
* **So với kiểm thử thủ công thuần túy:** Thao tác từng request trên giao diện tốn thời gian và dễ bỏ sót. Script kiểm thử tự động gửi request thực tế, đối soát mã trạng thái HTTP cùng cấu trúc body trả về của toàn bộ 9 kịch bản trong ma trận nghiệm thu, in bảng kết quả hoàn tất trong vòng 3 giây.
* **File `evidence/requests.http`:** Cung cấp đầy đủ các kịch bản mẫu để thực thi nhanh từng trường hợp trực tiếp trong VS Code khi cần trình diễn cụ thể.

---

## 8. Trả Lời Trực Diện Câu Hỏi Vấn Đáp & Bẫy Lỗi (Slide 21 & 22)

### Q1: Nếu backend đổi kiểu một field, cơ chế nào phát hiện spec đã lệch?
* **Trả lời:** Nhờ kiến trúc Code-First với Zod, schema Zod là nguồn chân lý duy nhất. Khi thay đổi kiểu dữ liệu trong Zod schema, trình biên dịch TypeScript sẽ báo lỗi compile-time ngay lập tức tại các tầng Controller/Service chưa đồng bộ, đồng thời file OpenAPI spec (`/docs/openapi.json`) tự động cập nhật ngay khi server khởi động.

### Q2: Tại sao cần `request_id` và Structured Logging thay vì `console.log`?
* **Trả lời:** Structured logging (Pino) xuất dữ liệu JSON có metadata chuẩn để các hệ thống thu thập log tự động lập chỉ mục và phân tích. `request_id` (UUID) liên kết đồng nhất giữa Header `X-Request-Id` của client, Error response body và bản ghi log trên server, cho phép truy vết chính xác nguyên nhân lỗi của một request cụ thể trong tích tắc.

### Q3: Phân biệt khi nào dùng HTTP 400, 422, 409 trong bài toán Cart?
* **`400 Bad Request / VALIDATION_ERROR`**: Dữ liệu đầu vào sai cú pháp, sai kiểu dữ liệu, thiếu trường bắt buộc hoặc nằm ngoài khoảng cho phép (vd: `quantity: "2"`, `quantity = 0`, thiếu `product_id`).
* **`422 Unprocessable Content / PRODUCT_UNAVAILABLE`**: Dữ liệu đúng cú pháp nhưng vi phạm ngữ nghĩa nghiệp vụ không thể xử lý (vd: `product_id` hợp lệ nhưng sản phẩm đã ngừng bán `active = false`).
* **`409 Conflict / INSUFFICIENT_STOCK | CART_CLOSED`**: Xung đột với trạng thái tài nguyên tại thời điểm thực hiện (vd: số lượng thêm vượt quá tồn kho hiện tại; hoặc cố tình thêm/sửa hàng vào giỏ đã thanh toán `status = 'checked_out'`).

### Q4: Tại sao request sai không được phép chạm vào Database?
* **Trả lời:** Tiết kiệm tài nguyên kết nối cơ sở dữ liệu (Connection Pool), tránh lãng phí I/O query cho dữ liệu không hợp lệ, triệt tiêu nguy cơ Mass Assignment và bảo vệ hệ thống trước nguy cơ quá tải cơ sở dữ liệu (nguyên tắc Fail Fast).

### Q5: Cách kiểm chứng kịch bản tắt PostgreSQL mà server vẫn trả lỗi 500 an toàn?
* **Trả lời:**
  1. Chạy lệnh: `docker compose stop db`.
  2. Gửi request: `GET http://localhost:3000/products`.
  3. Server bắt ngoại lệ mất kết nối, ghi log chi tiết nội bộ kèm `request_id`, và trả về mã `500 INTERNAL_ERROR` an toàn với JSON `{ code, message, request_id }`, **tuyệt đối không để lộ stack trace hay câu lệnh SQL**.
  4. Bật lại DB bằng: `docker compose start db`.

---

## 9. Tổng Kết Ma Trận Nghiệm Thu (9/9 Kịch Bản Đạt Chuẩn)

| # | Kịch bản kiểm thử (Slide 19 & 20) | Kỳ vọng | Thực tế đạt được | Trạng thái |
| :-: | :--- | :--- | :--- | :-: |
| **1** | `quantity` bằng 0, 11 hoặc "2" | `400 VALIDATION_ERROR`, details chỉ `quantity` | `400 VALIDATION_ERROR`, details: `[quantity]` | **✅ PASS** |
| **2** | Thiếu `product_id`; body có field lạ | `400 VALIDATION_ERROR`; DB không đổi | `400 VALIDATION_ERROR`; Items count = 0 | **✅ PASS** |
| **3** | `cartId` không phải uuid | `400 VALIDATION_ERROR` | `400 VALIDATION_ERROR` | **✅ PASS** |
| **4** | `cartId` hợp lệ nhưng không tồn tại | `404 CART_NOT_FOUND` | `404 CART_NOT_FOUND` | **✅ PASS** |
| **5** | Thêm 2 product rồi GET cart | `subtotal_cents = 12500` đúng tổng tính tay | `subtotal_cents = 12500`, items: 2 | **✅ PASS** |
| **6** | Product ngừng bán; vượt stock | `422 PRODUCT_UNAVAILABLE`; `409 INSUFFICIENT_STOCK` | `422 PRODUCT_UNAVAILABLE`; `409 INSUFFICIENT_STOCK` | **✅ PASS** |
| **7** | Ghi vào cart đã checkout | `409 CART_CLOSED` | `409 CART_CLOSED` | **✅ PASS** |
| **8** | Tắt PostgreSQL rồi gọi API | `500` đúng error contract, không có stack trace | `500 INTERNAL_ERROR` an toàn, giấu stack trace | **✅ PASS** |
| **9** | So response thật với spec | OpenAPI 3.1 schema hợp lệ, đủ endpoints | OpenAPI 3.1.0, 5 paths, 100% khớp schema | **✅ PASS** |
