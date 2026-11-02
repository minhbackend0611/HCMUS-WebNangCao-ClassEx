# Task Management API — Authorization & Access Control Interactive Demo

Ứng dụng web mô phỏng trực quan cơ chế **Ủy quyền & Kiểm soát truy cập (Authorization & Access Control)** cho hệ thống **Task Management API**, thuộc bài tập thực hành môn **Web Nâng Cao - HCMUS (Block 06: Phần D)**.

Dự án cung cấp giao diện tương tác sinh động với:
1. **Màn hình mô phỏng Web App thật (TaskFlow Client App)**: Cho phép chuyển đổi tài khoản, gọi đọc dữ liệu, chỉnh sửa task theo thuộc tính ABAC, xóa dự án để kiểm tra quyền quản trị.
2. **Sơ đồ tuần tự tương tác (Sequence Diagram)**: Hiển thị đầy đủ tất cả các bước tương tác cùng lúc giữa **Client**, **Router (PEP)**, **Policy Engine (PDP/ACL/RBAC/ABAC)**, và **Database (PIP)**, kèm chi tiết bảng đối chiếu toán hạng và vết kiểm tra (audit trail).
3. **Bộ 8 phiên bản triển khai (V0 đến V4)** và **17 test case chuẩn Oracle**: Phân tích tường tận từng lỗ hổng bảo mật (IDOR/BOLA, vi phạm Trust Boundary) và cách vá lỗi.

---

## 🚀 Hướng dẫn chạy chương trình

Dự án được xây dựng dưới dạng **Vanilla Web thuần túy (HTML, CSS, JavaScript ES6)** và **đã được đóng gói sẵn thành file `bundle.js`**, hoàn toàn **không cần cài đặt thư viện ngoài hay chạy lệnh build phức tạp**.

Bạn có thể chạy dự án bằng một trong các cách sau:

### Cách 1: Mở trực tiếp trên trình duyệt (Đơn giản nhất, Offline 100%)
1. Mở thư mục dự án `Block06`.
2. Nhấp đúp chuột trực tiếp vào file [`index.html`](index.html) để mở bằng bất kỳ trình duyệt hiện đại nào (Google Chrome, Microsoft Edge, Mozilla Firefox, Brave,...).
3. Toàn bộ tính năng tương tác, sơ đồ SVG và mô phỏng sẽ hoạt động đầy đủ ngay lập tức theo giao thức `file:///`.

---

### Cách 2: Sử dụng Live Server trong VS Code
1. Cài đặt extension **Live Server** (của tác giả *Ritwick Dey*) trong Visual Studio Code.
2. Mở thư mục `Block06` trong VS Code.
3. Nhấp chuột phải vào file [`index.html`](index.html) -> chọn **Open with Live Server** (hoặc bấm `Go Live` ở góc dưới thanh trạng thái).
4. Trình duyệt sẽ tự động mở trang web tại địa chỉ `http://127.0.0.1:5500/index.html`.

---

### Cách 3: Sử dụng Python HTTP Server (Nếu máy đã có Python)
Mở cửa sổ dòng lệnh (Terminal/PowerShell) tại thư mục `Block06` và chạy:
```bash
python -m http.server 8000
```
Sau đó truy cập: [http://localhost:8000](http://localhost:8000)

---

### Cách 4: Sử dụng `npx serve` hoặc `http-server` (Nếu có Node.js)
```bash
npx serve .
# Hoặc
npx http-server -p 8080
```
Sau đó truy cập địa chỉ được hiển thị trên terminal.

---

## 🛠️ Cấu trúc thư mục dự án

```text
Block06/
├── index.html                           # Giao diện chính của ứng dụng demo tương tác
├── style.css                            # Toàn bộ CSS styling, hiệu ứng và layout
├── bundle.js                            # Script chạy trực tiếp (logic, sequence SVG, Web App simulator, Oracle matrix)
├── PRESENTATION.html                    # Slide thuyết trình Web trực quan, phóng to ảnh bằng chứng cục bộ
├── REPORT.md                            # Báo cáo kỹ thuật chi tiết implementation & chuỗi test case đối chiếu
├── PLAN.md                              # Kế hoạch & phân tích quyết định mô hình bảo mật từng version
├── evidence/                            # Thư mục lưu trữ 9 ảnh bằng chứng thực nghiệm cục bộ (offline 100%)
│   ├── v0_test2_ok.png
│   ├── v0_test3_leak.png
│   ├── v1_test3_fixed.png
│   ├── v1_test6_leak.png
│   ├── v2_test6_fixed.png
│   ├── v2_test12_leak.png
│   ├── v3_test12_fixed.png
│   ├── v3_test16_leak.png
│   └── v4_test16_fixed.png
├── data.js                              # Dữ liệu nguồn (Users, Projects, Tasks, Ma trận RBAC, 17 Test cases)
├── sequence.js                          # Lớp SequenceRenderer vẽ sơ đồ tuần tự SVG
├── app.js                               # Logic điều khiển ứng dụng chính
├── .gitignore                           # Bỏ qua các file tạm/không cần thiết của git
└── README.md                            # Hướng dẫn sử dụng và tài liệu tổng quan
```

> **Lưu ý:** 
> - File [`bundle.js`](bundle.js) là bundle chính thức được nạp trong [`index.html`](index.html), đảm bảo tương thích 100% khi người dùng nhấp đúp mở file `index.html` cục bộ mà không bị trình duyệt chặn module CORS.
> - File [`PRESENTATION.html`](PRESENTATION.html) sử dụng đường dẫn tương đối `./evidence/` nên có thể mở trực tiếp và hiển thị đầy đủ hình ảnh trên bất kỳ máy tính nào mà không cần server hay phụ thuộc đường dẫn tuyệt đối.

---

## 📖 Hướng dẫn sử dụng các chức năng

### 1. Thanh chọn phiên bản (Version Bar) & Điểm số chuẩn Oracle (Slide 25/28)
Ở góc trên cùng, bạn có thể chọn 1 trong 8 phiên bản để đối chiếu cách hệ thống xử lý quyền theo đúng bài giảng Slide 25/28:

| Phiên bản | Tên triển khai | Số test đạt (Slide 25/28) | Cơ chế phân quyền & Đặc điểm |
| :--- | :--- | :---: | :--- |
| **V0** | Starter (V0) | **7 / 17** (41%) | Chỉ kiểm token; người dùng đăng nhập đọc, sửa, xóa mọi tài nguyên (lỗ hổng IDOR/BOLA nghiêm trọng). |
| **Deny-all** | Từ chối hết | **11 / 17** (65%) | Bản sửa sai "chặn mù": Trả 403 cho mọi request đã xác thực. Đạt các test từ chối nhưng trượt tất cả test cho phép. |
| **V1** | V1: Sửa IDOR | **9 / 17** (53%) | **Chỉ kiểm thành viên khi đọc (GET)**. Thao tác ghi/xóa (`PATCH`, `DELETE`) bị bỏ quên không kiểm quyền. |
| **V2 lỗi** | V2 lỗi: Tin Claim Role | **12 / 17** (71%) | Áp dụng RBAC nhưng lấy role từ request body -> Kẻ tấn công tự khai `role="Admin"` để leo thang đặc quyền. |
| **V2** | V2 chuẩn: RBAC | **13 / 17** (76%) | Tra cứu ma trận quyền RBAC dựa trên vai trò thành viên lưu trong database. |
| **V3** | V3: ReBAC + ABAC | **15 / 17** (88%) | RBAC kết hợp điều kiện ABAC: Member chỉ được sửa task nếu là `assignee` và task còn ở trạng thái `Open`. |
| **V4 lỗi** | V4 lỗi: Tin X-Tenant-Id | **16 / 17** (94%) | Kiểm tra tenant nhưng tin header `X-Tenant-Id` của client -> Kẻ tấn công giả mạo header để vượt ranh giới. |
| **V4** | V4 chuẩn: Tenant Boundary | **17 / 17** (100%) | Ranh giới đa người thuê (Multi-tenant) đọc từ database server. Đạt tuyệt đối 17/17 test chuẩn Oracle. |

---

### 2. Màn hình mô phỏng Web App (TaskFlow Client App - Cột trái)
- **Chọn tài khoản**: Chuyển đổi giữa Alice (Alpha Owner), Bob (Alpha Member), Carol (Alpha Member), David (Alpha Viewer), Charlie (Beta Owner), Eve (Beta Attacker), Dana (Tenant Alpha Admin), Root (Global Super Admin), hoặc Khách (Anonymous).
- **Gọi đọc dữ liệu**: Khi đổi tài khoản, thông tin dự án và task ban đầu ở trạng thái khóa `🔒`. Bạn cần bấm **"👁️ Gọi đọc thông tin Project & Thành viên"** hoặc **"👁️ Đọc Task"** để client gửi request thật lên server.
- **Thao tác dữ liệu**:
  - `[🗑️ Xóa Dự Án]`: Gửi `DELETE /projects/:id`.
    - Ở **V1**: Bob gọi xóa project trả về **200 OK** (kèm cảnh báo minh họa rõ lỗ hổng bỏ sót kiểm quyền thao tác ghi/xóa của V1 theo Slide 20 & 25).
    - Ở **V2 chuẩn**: Bob bị chặn **403 Forbidden** vì vai trò `Member` không có quyền xóa trong ma trận RBAC.
  - `[✏️ Sửa Task]`: Gửi `PATCH /tasks/:id`. Minh họa rõ cơ chế ABAC ở V3 (task Closed hoặc không phải assignee sẽ bị từ chối).
- **Thử nghiệm tấn công**:
  - Checkbox `😈 Giả mạo req.body.role = 'Admin'`: Dành cho Bob (Member) ở **V2 lỗi** để leo thang đặc quyền xóa project.
  - Checkbox `😈 Gửi Header giả mạo X-Tenant-Id: beta`: Dành cho **Dana (Tenant Alpha Admin)** ở **V4 lỗi** để leo thang sang Tenant Beta đọc Project Beta / Task B1 (Test #17 chuẩn Slide 24-25/28). *(Lưu ý: Nếu dùng Alice gửi header này thì server V4 lỗi vẫn chặn 403 ở lớp RBAC do Alice không phải thành viên Project Beta và không có quyền Admin - thể hiện đúng nguyên lý Defense-in-Depth)*.

---

### 3. Sơ đồ tuần tự (Sequence Diagram - Cột giữa)
- Hiển thị **đầy đủ tất cả các bước** tương tác cùng một lúc giữa các thực thể: **Client**, **Router (PEP)**, **Policy Engine (PDP/ACL/RBAC/ABAC)**, và **Database (PIP)**.
- **Bấm vào bất kỳ bước nào** trên sơ đồ: Thẻ chi tiết cố định bên phải sẽ lập tức hiển thị bảng đối chiếu toán hạng chi tiết, câu truy vấn dữ liệu, và vết kiểm tra chính sách (audit trail).

---

### 4. Bảng điều khiển phía dưới (Workbench Tabs)
Bao gồm 2 tab tiện ích:
1. **🗄️ Dữ liệu Database Hệ Thống & Ma trận Quyền RBAC**:
   - Trực quan hóa dữ liệu các Project (`alpha`, `beta`), danh sách Task (`A1`, `A2`, `B1`, `B2`) và các tài khoản.
   - Bảng ma trận quyền RBAC tương tác: Cho phép bật/tắt trực tiếp quyền của các Role (Viewer, Member, Owner) để kiểm chứng và có nút khôi phục mặc định.
2. **📊 Bảng Ma Trận 17 Test Oracle (Slide 25/28)**:
   - Trực quan hóa ma trận 17 hàng x 8 cột đối chiếu trực tiếp kết quả chạy thực tế với kỳ vọng Slide 25/28.
   - Hiển thị rõ biểu tượng `✓` (Đạt) kèm mã HTTP hoặc `✗` (Trượt) kèm mã HTTP.
   - Nhấp chuột vào bất kỳ phiên bản nào trên tiêu đề cột để chuyển nhanh sang phiên bản đó.
   - Nhấp chuột vào bất kỳ test case nào để chọn và xem trước request cURL trong dispatcher.

---

### 5. Nút Chạy tất cả 17 test (`[Chạy tất cả 17 test]`) & Reset demo (`[🔄 Reset dữ liệu demo]`)
- **[Chạy tất cả 17 test]**: Gửi toàn bộ 17 test case qua phiên bản hiện tại, cập nhật bảng điểm số, danh sách test và thông báo tổng kết.
- **[🔄 Reset dữ liệu demo]**: Khôi phục cơ sở dữ liệu mẫu, ma trận quyền và trạng thái client mô phỏng về mặc định.


## Live SpiceDB lab (V1–V5)

Bản lab bổ sung chạy SpiceDB thật qua gRPC và PostgreSQL, có giao diện React, bảng quyền của tất cả thành viên, trace request/response và 4 tình huống demo mỗi phiên bản. Bản demo tĩnh và báo cáo phía trên được giữ nguyên.

```sh
cd Block06
npm ci
npm run lab
```

Mở http://localhost:3100. Hướng dẫn chạy, kiểm thử và cấu hình: [LIVE_LAB.md](LIVE_LAB.md). Kế hoạch: [LIVE_LAB_PLAN.md](LIVE_LAB_PLAN.md).
