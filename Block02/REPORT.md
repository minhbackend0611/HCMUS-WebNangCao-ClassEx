# BÁO CÁO THỰC HÀNH BLOCK 02: API COMPOSITION

**Môn học:** Web Nâng Cao  
**Đề tài:** API Composition Pattern, Backend-For-Frontend (BFF), GraphQL Gateway và Giải pháp Triệt Tiêu N+1 Query bằng DataLoader  
**Ngày thực hiện:** 08/10/2026  

---

## 1. PROBLEM (BỐI CẢNH & BÀI TOÁN)

Trong kiến trúc Microservices với nguyên lý **Database-per-Service**, dữ liệu người dùng (`User Service`), đơn hàng (`Order Service`) và sản phẩm (`Product Service`) nằm ở 3 cơ sở dữ liệu vật lý riêng biệt. Để hiển thị màn hình Dashboard (thông tin người dùng + danh sách đơn hàng kèm chi tiết từng sản phẩm), hệ thống bắt buộc phải ghép dữ liệu ở tầng ứng dụng (Application-level Join).

### Các thách thức kỹ thuật:
1. **Network Waterfall & Round-trips:** Trong phương án Baseline (Browser Composition), trình duyệt phải gọi tuần tự: gọi User $\rightarrow$ chờ có kết quả $\rightarrow$ gọi Orders $\rightarrow$ duyệt từng đơn hàng để gọi tiếp Product Service. Điều này gây tích lũy độ trễ mạng nghiêm trọng.
2. **N+1 Problem (Cả ở Service calls & Database queries):** Khi chuyển sang GraphQL hoặc Server Aggregator, các resolver ngây thơ (naive) sẽ kích hoạt một cuộc gọi HTTP riêng biệt cho từng sản phẩm của mỗi đơn hàng. Với 50 đơn hàng có tổng cộng gần 100 sản phẩm, số lượng network request nội bộ và DB queries bùng nổ tuyến tính ($N+1$).
3. **Phục vụ đa loại Client (Over-fetching vs Under-fetching):** Web Dashboard cần toàn bộ trường chi tiết; trong khi Mobile App chỉ cần 4 trường rút gọn (`orderId`, `status`, `productName`, `thumbnailUrl`). Một API dùng chung sẽ gây lãng phí băng thông mạng di động.
4. **Availability & Partial Failure:** Khi Product Service bị chậm hoặc gặp sự cố (HTTP 503), nếu không có chính sách xử lý phù hợp, toàn bộ màn hình sẽ sập.

---

## 2. SOLUTION (GIẢI PHÁP KIẾN TRÚC)

Chúng tôi đã thiết kế và triển khai 3 biến thể kiến trúc hoàn chỉnh để đối chiếu:

```
[Biến thể 1: Baseline]
Browser Client ---> (1) GET /users/:id ---> User Service (user.db)
               ---> (2) GET /orders?userId=... ---> Order Service (order.db)
               ---> (3..N+2) GET /products/:id ---> Product Service (product.db)
               (Browser tự ghép nối dữ liệu bằng JavaScript)

[Biến thể 2: BFF (Backend-For-Frontend)]
Web Client    ---> GET /api/bff/web/dashboard   ---> [ BFF Gateway ] ---> Gọi song song User & Order,
                                                                     sau đó gọi 1 Batch Product duy nhất
Mobile Client ---> GET /api/bff/mobile/orders   ---> [ BFF Gateway ] ---> Chỉ gọi Order & Batch Product,
                                                                     gọt giũa đúng 4 trường cho Mobile

[Biến thể 3: GraphQL Gateway]
Web Client    ---> POST /graphql (WebDashboard Query)  ---> [ GraphQL Gateway ]
Mobile Client ---> POST /graphql (MobileOrders Query)  ---> [ GraphQL Gateway ]
                    ├── Naive Mode: Gọi lặp từng Product (Tái hiện N+1: 99 calls)
                    └── DataLoader Mode: Gom nhóm (Batching) & Khử trùng (Deduplication) -> Còn 1 call duy nhất
```

### Điểm đột phá kỹ thuật:
1. **Request-scoped DataLoader:** Trong phạm vi một request GraphQL, DataLoader bắt các khóa `productId` phát sinh từ tất cả resolver trong cùng một tick của Node.js Event Loop, loại bỏ các ID trùng lặp (Deduplication với `Set`), và phát đúng **1 request batch duy nhất** sang Product Service.
2. **Database Batch Query:** Tại Product Service, truy vấn được thực thi bằng câu lệnh SQL chuẩn: `SELECT * FROM products WHERE id IN (?, ?, ...)` $\rightarrow$ Chỉ tốn đúng **1 DB query**.
3. **Chính sách Graceful Degradation (Không dùng dữ liệu giả):** Khi Product Service gặp sự cố 503 hoặc timeout:
   - User và Order vẫn hiển thị bình thường.
   - Trường `product` mang giá trị `null` kèm thuộc tính lỗi và mảng `errors`.
   - Giao diện hiển thị badge `⚠️ Product Service Unavailable`, cam kết 100% không dùng giá trị giả (fake name hoặc giá 0đ).

---

## 3. DEMO (HỆ THỐNG TRỰC QUAN HÓA)

Hệ thống được trang bị giao diện phòng lab trực quan (chạy tại `http://localhost:5000`):
- **Khung nhìn Web vs Mobile:** Web Dashboard hiển thị dạng bảng và thẻ đầy đủ; Mobile hiển thị bên trong khung điện thoại mô phỏng (Phone Mockup Frame) với 4 trường cô đọng.
- **Biểu đồ Waterfall thời gian thực:** Thể hiện rõ sự khác biệt giữa chuỗi waterfall chằng chịt của Baseline và 1 request duy nhất của BFF/GraphQL.
- **Bộ điều khiển Fault Injection:** Cho phép mô phỏng tức thời độ trễ 2s hoặc lỗi 503 của Product Service để quan sát phản ứng của giao diện.

---

## 4. EVIDENCE (SỐ LIỆU ĐO LƯỜNG THỰC TẾ)

Tất cả số liệu dưới đây được đo đạc tự động qua 5 chu kỳ thực tế (1 Cold Run + 4 Warm Runs), tính Median và khoảng Min-Max.

### 4.1. Bảng Đo Thô - Small Dataset (10 Đơn Hàng, 3 Sản Phẩm Lặp)
*(User ID: `usr_1`)*

| Biến Thể | Cold Run (ms) | Median (ms) | Khoảng Min-Max (ms) | Client Reqs | Product Calls | Total DB Queries | Payload Size |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Baseline (Client-side)** | 61.3 | **7.3** | 5.9 - 61.3 | 5 | 3 | 5 | 2.96 KB |
| **BFF Gateway** | 9.7 | **6.4** | 5.7 - 9.7 | 1 | 1 | 3 | 6.19 KB |
| **GraphQL (Naive N+1)** | 22.8 | **16.7** | 15.1 - 22.8 | 1 | 13 | 15 | 2.25 KB |
| **GraphQL (DataLoader)** | 8.8 | **8.3** | 5.6 - 9.3 | 1 | **1** | **3** | 2.25 KB |

---

### 4.2. Bảng Đo Thô - Large Dataset (50 Đơn Hàng, 8 Sản Phẩm Lặp)
*(User ID: `usr_2`)*

| Biến Thể | Cold Run (ms) | Median (ms) | Khoảng Min-Max (ms) | Client Reqs | Product Calls | Total DB Queries | Payload Size |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Baseline (Client-side)** | 9.8 | **11.1** | 8.8 - 12.4 | 10 | 8 | 10 | 13.84 KB |
| **BFF Gateway** | 5.1 | **5.5** | 4.6 - 8.2 | 1 | 1 | 3 | 43.05 KB |
| **GraphQL (Naive N+1)** | 90.5 | **90.5** | 74.1 - 123.0 | 1 | **99** *(N+1)* | **101** | 14.81 KB |
| **GraphQL (DataLoader)** | 5.7 | **7.5** | 5.7 - 8.7 | 1 | **1** *(O(1))* | **3** | 14.81 KB |

---

### 4.3. Minh Chứng Triệt Tiêu N+1 (Trace Comparison)

- **Trước khi sửa (GraphQL Naive trên 50 đơn hàng):**
  - Số cuộc gọi tới Product Service: **99 calls**.
  - Số truy vấn vào `product.db`: **99 SQL queries**.
  - Thời gian xử lý: **~90.5 - 123.0 ms**.
- **Sau khi sửa (GraphQL với DataLoader):**
  - DataLoader bắt được 99 yêu cầu $\rightarrow$ Lọc ra đúng 8 sản phẩm unique $\rightarrow$ Phát **1 cuộc gọi duy nhất** tới `POST /api/products/batch`.
  - Số truy vấn vào `product.db`: **1 SQL query** (`WHERE id IN (...)`).
  - Thời gian xử lý: **~7.5 ms** (Nhanh hơn **12 lần**!).

---

### 4.4. Đối Chiếu Payload Giữa 2 Loại Client

| Loại Client | Baseline Payload | BFF Payload | GraphQL Payload | Mức Tiết Kiệm Băng Thông |
| :--- | :---: | :---: | :---: | :---: |
| **Web Dashboard (Full Fields)** | 13.84 KB | 43.05 KB | 14.81 KB | Đầy đủ thông tin chi tiết |
| **Mobile App (Lean 4 Fields)** | 2.81 KB | 2.81 KB | 2.50 KB | **Giảm > 80% dung lượng** so với Web |

---

### 4.5. Kết Quả Kiểm Thử Tự Động (Automated Verification)
Chạy script `npm run test:verify`:
```
═══════════════════════════════════════════════════════════════
  BLOCK 02 AUTOMATED VERIFICATION SUITE: API COMPOSITION       
═══════════════════════════════════════════════════════════════
  ✓ PASS: User Service healthy (Port 3001)
  ✓ PASS: Order Service healthy (Port 3002)
  ✓ PASS: Product Service healthy (Port 3003)
  ✓ PASS: BFF Gateway operational (Port 4001)
  ✓ PASS: GraphQL Gateway operational (Port 4002)
  ✓ PASS: BFF returns correct user
  ✓ PASS: GraphQL returns correct user
  ✓ PASS: User name matches between BFF and GraphQL
  ✓ PASS: Order count matches (10 orders)
  ✓ PASS: First order ID matches
  ✓ PASS: First order totalAmount matches
  ✓ PASS: Product details match
  ✓ PASS: BFF mobile has orderId
  ✓ PASS: BFF mobile has status
  ✓ PASS: BFF mobile has productName
  ✓ PASS: BFF mobile has thumbnailUrl
  ✓ PASS: BFF mobile strips full order fields
  ✓ PASS: GraphQL mobile strictly requested 4 fields
  ✓ PASS: Mobile orderId matches across BFF and GraphQL
  ✓ PASS: Mobile productName matches across BFF and GraphQL
  ✓ PASS: N+1 Reproduced: Naive made 99 calls to Product Service
  ✓ PASS: N+1 Solved: DataLoader made EXACTLY 1 batch call to Product Service
  ✓ PASS: BFF: User is still intact during product failure
  ✓ PASS: BFF: Orders are still intact during product failure
  ✓ PASS: BFF: Product is null (not fake data)
  ✓ PASS: BFF: Error flag is clearly returned
  ✓ PASS: GraphQL: User is intact during product failure
  ✓ PASS: GraphQL: Product is null (graceful degradation)
  ✓ PASS: Fault configuration reset back to normal
═══════════════════════════════════════════════════════════════
  VERIFICATION RESULT: 29 PASSED, 0 FAILED
═══════════════════════════════════════════════════════════════
```

---

## 5. TRADE-OFFS & GIỚI HẠN PHÉP ĐO (TRADE-OFFS & LIMITATIONS)

### 5.1. Phân Tích Đánh Đổi (Trade-offs)

| Tiêu Chí | Baseline (Client Composition) | BFF Gateway | GraphQL Gateway (DataLoader) |
| :--- | :--- | :--- | :--- |
| **Độ phức tạp Backend** | Thấp nhất (không cần tầng trung gian). | Trung bình (phải viết code endpoint cho từng client). | Cao nhất (cần Schema, Resolvers, DataLoader). |
| **Hiệu năng Mạng Client** | Kém nhất (chịu ảnh hưởng nặng bởi độ trễ nhiều round-trips). | Rất tốt (1 request duy nhất, tối ưu sẵn). | Tốt nhất (1 request, client tự chọn trường, không over-fetching). |
| **Linh hoạt cho Frontend** | Thấp (phải tự gọi nhiều API và join). | Trung bình (phụ thuộc vào endpoint BFF đã định nghĩa). | Cao nhất (Frontend tự do query thêm/bớt trường mà không cần sửa backend). |
| **Bộ nhớ & CPU Server** | Thấp nhất (server chỉ phục vụ REST thô). | Thấp (chỉ tổng hợp dữ liệu in-memory). | Trung bình (chi phí parse query AST và thực thi resolver tree). |

### 5.2. Giới Hạn Của Phép Đo Trong Bài Thực Hành:
1. **Độ trễ Localhost (Loopback Network):** Các service chạy trên cùng máy cục bộ nên độ trễ mỗi hop mạng chỉ khoảng ~0.1 - 0.5 ms. Trong môi trường thực tế (Cloud/VPC phân tán qua nhiều datacenter), tác hại của N+1 calls sẽ nhân lên gấp hàng trăm lần (ví dụ 99 calls $\times$ 15ms $\approx$ 1.5 giây độ trễ!).
2. **Kích thước Dữ liệu:** Dataset lớn trong bài là 50 đơn hàng. Với các hệ thống thực tế có hàng chục nghìn đơn hàng, DataLoader cần bổ sung cơ chế phân trang (Pagination) và giới hạn Batch Size (`maxBatchSize`).
3. **Mô phỏng Mobile qua Web:** Client Mobile được mô phỏng dưới dạng giao diện Web responsive và fetch API rút gọn. Trên thiết bị di động thật với sóng 3G/4G chập chờn, hiệu quả giảm tải payload của BFF/GraphQL sẽ mang lại trải nghiệm người dùng vượt trội hơn nữa.
