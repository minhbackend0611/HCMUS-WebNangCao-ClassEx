# KẾ HOẠCH KIẾN TRÚC & PHÂN TÍCH QUYẾT ĐỊNH BẢO MẬT (PLAN.MD)
**Môn học:** Web Nâng Cao (HCMUS) — Block 06: Authentication & Authorization  
**Dự án:** Task Management API — Quá trình tiến hóa kiến trúc Kiểm soát truy cập (Access Control)  
**Tài liệu tham chiếu:** [Authorization và access control.html](file:///d:/Documents/ddh/Year4/hk1/Web/assignment/HCMUS-WebNangCao-ClassEx/Block06/Authorization%20v%C3%A0%20access%20control.html) (Slide 01 - 28)

---

## 1. TỔNG QUAN VỀ SỰ TIẾN HÓA CỦA ACCESS CONTROL

Một lỗi phổ biến trong thiết kế hệ thống là áp dụng một mô hình kiểm soát truy cập duy nhất hoặc hiểu nhầm rằng hệ thống nào cũng có sẵn kiến trúc tách bạch **PEP (Policy Enforcement Point)** và **PDP (Policy Decision Point)**. Trong thực tế phát triển phần mềm, cơ chế bảo mật phát triển tuần tự từ đơn giản, giải quyết các lỗ hổng cấp bách, đến xây dựng kiến trúc hoàn chỉnh đáp ứng tiêu chuẩn bảo mật doanh nghiệp:

```
[V0: Starter]          -->  Không có Authorization (IDOR / BOLA)
       ↓
[V1: Sửa IDOR]         -->  Object-Level Access Control (Inline Membership Check trên GET)
       ↓
[V2: RBAC Chuẩn]       -->  Role-Based Access Control (Ma trận phân quyền theo vai trò)
       ↓
[V3: ReBAC + ABAC]     -->  Relationship-Based + Attribute-Based Access Control (assignee + status)
       ↓
[V4: Tenant Boundary]  -->  Multi-Tenant Isolation (Cô lập ranh giới đa người thuê từ DB)
```

---

## 2. QUYẾT ĐỊNH CHỌN MÔ HÌNH BẢO MẬT CHO TỪNG PHIÊN BẢN VÀ LÝ DO

### 2.1. Version 0: Starter (Bản xuất phát) — Chưa có Authorization
* **Mô hình bảo mật:** **No Access Control (Chỉ có Authentication)**.
* **Quyết định thiết kế:**
  - Hệ thống chỉ dừng lại ở bước xác thực danh tính (Authentication) qua JWT Bearer Token để lấy `subject` (`sub = req.as`).
  - Sau khi xác thực xong, Controller thực hiện truy vấn trực tiếp cơ sở dữ liệu `SELECT * FROM tasks WHERE id = :id` mà không có bất kỳ bước kiểm tra quyền hạn nào trên đối tượng.
* **Lý do & Bối cảnh phát sinh:**
  - Đây là sai lầm kinh điển của các ứng dụng giai đoạn MVP (Minimum Viable Product): Lập trình viên lầm tưởng *"chỉ cần người dùng đăng nhập là an toàn"*.
* **Lỗ hổng cốt lõi:**
  - **BOLA / IDOR (Broken Object Level Authorization):** Bất kỳ người dùng hợp lệ nào (ví dụ: Alice thuộc Alpha) chỉ cần đổi ID trên URL/request thành `B1` là đọc, sửa, xóa được tài nguyên của Beta.
* **Kết quả Test Oracle:** **7 / 17 test đạt** (chỉ đạt các test đọc hợp lệ hoặc test 401 thiếu token).

---

### 2.2. Version 1: Sửa IDOR — Object-Level Access Control (Kiểm tra quan hệ thành viên Project)
* **Mô hình bảo mật được chọn:** **Inline Object-Level Access Control** (Kiểm tra quan hệ đối tượng: người gọi có phải thành viên của dự án chứa tài nguyên hay không).
* **Tại sao chọn mô hình này?**
  - **Khắc phục ngay lỗ hổng khẩn cấp nhất:** BOLA/IDOR đang cho phép người ngoài đọc trộm tài nguyên dự án khác. Việc kiểm tra `isMember = projects[pid].members[callerId]` ngay tại business logic (`TaskService`) là cách nhanh nhất, trực diện nhất để chặn người dùng truy cập trái phép đối tượng ngoài phạm vi.
  - **Đơn giản, chưa cần trừu tượng hóa:** Ở mức độ sửa lỗi ban đầu, ứng dụng chưa cần hệ thống phân quyền phức tạp, chỉ cần xác định nguyên tắc nhị phân: *"Thuộc dự án thì cho đọc, không thuộc dự án thì chặn 403"*.
* **Lỗ hổng & Hạn chế kiến trúc của V1:**
  - **Bỏ quên thao tác GHI/XÓA (Asymmetric Protection):** Lập trình viên chỉ thêm kiểm tra thành viên trên endpoint đọc `GET /tasks/:id` mà quên mất các endpoint `PATCH /tasks/:id` và `DELETE /projects/:id`.
  - **Thiếu kiến trúc tập trung (No Centralized PDP):** Code kiểm tra viết rải rác trong Controller/Service dẫn đến việc bỏ sót các đường dẫn (entry points) khác.
* **Kết quả Test Oracle:** **9 / 17 test đạt** (chặn được đọc trái phép xuyên dự án, nhưng để lọt toàn bộ các hành vi sửa/xóa trái phép).

---

### 2.3. Version 2: V2 Chuẩn — Role-Based Access Control (RBAC) theo Ma trận quyền
* **Mô hình bảo mật được chọn:** **RBAC (Role-Based Access Control)** kết hợp Ma trận quyền tập trung (`MATRIX[role][action]`).
* **Tại sao chọn mô hình này?**
  - **Khắc phục nhược điểm của V1:** V1 chỉ kiểm tra "có là thành viên hay không", không phân biệt được quyền hạn giữa các thành viên. Ví dụ: Thành viên thường (`Member`) không được phép xóa cả dự án hay quản lý thành viên khác, chỉ có `Owner` mới được làm.
  - **Gom nhóm quyền theo vai trò (Role Abstraction):** Thay vì gán từng quyền riêng lẻ cho từng người, hệ thống định nghĩa 3 vai trò chuẩn: `Viewer`, `Member`, `Owner`. Ma trận quyền được cấu hình tập trung:
    * `Viewer`: Chỉ có quyền `read`.
    * `Member`: Có quyền `read`, `edit`.
    * `Owner`: Toàn quyền (`read`, `edit`, `delete`, `members`).
  - **Tách biệt PEP và PDP:** Controller (PEP) chặn request $\to$ chuyển tới Policy Engine (PDP) tra cứu role của user trong bảng `projects.members` $\to$ đối chiếu ma trận $\to$ ra quyết định `ALLOW` hoặc `DENY`.
* **Biến thể lỗi (V2 lỗi - Claim Role):**
  - Lập trình viên lấy `role` từ request body client gửi lên (`req.body.role = 'Admin'`) thay vì tra cứu từ database $\to$ Vi phạm **Trust Boundary**, cho phép kẻ tấn công tự nâng quyền.
* **Hạn chế của V2 chuẩn (Coarse-Grained):**
  - RBAC phân quyền dạng "thô" (tĩnh theo vai trò). Bất kỳ ai có vai trò `Member` đều sửa được TẤT CẢ task trong dự án, kể cả task chưa được giao, task của người khác, hoặc task đã ở trạng thái đóng (`Closed`).
* **Kết quả Test Oracle:** **13 / 17 test đạt** (12/17 ở V2bug).

---

### 2.4. Version 3: ReBAC + ABAC — Phân quyền theo Ngữ cảnh & Thuộc tính động
* **Mô hình bảo mật được chọn:** **ReBAC (Relationship-Based)** kết hợp **ABAC (Attribute-Based Access Control)**.
* **Tại sao chọn mô hình này?**
  - **Giải quyết bài toán phân quyền hạt mịn (Fine-Grained Authorization):** Một Developer (Member) trong dự án chỉ được phép chỉnh sửa task mà chính mình chịu trách nhiệm (`assignee == caller`), và task đó phải đang được xử lý (`status == 'Open'`).
  - **Đánh giá theo thời gian thực (Dynamic Contextual Evaluation):** Quyền truy cập không chỉ là một giá trị tĩnh trong bảng thành viên, mà phụ thuộc vào trạng thái hiện tại của tài nguyên:
    $$\text{ALLOW} \iff \text{isMember} \land \text{role.canEdit} \land (\text{task.assignee} = \text{caller}) \land (\text{task.status} = \text{'Open'})$$
* **Hạn chế còn lại của V3:**
  - **Chưa có ranh giới Đa người thuê (Multi-Tenancy):** Khi hệ thống mở rộng phục vụ nhiều công ty (Tenants), tài khoản `Admin` của công ty Alpha được coi là Admin toàn cục (`Owner` trên mọi dự án), dẫn đến việc đọc lọt dữ liệu của công ty Beta.
* **Kết quả Test Oracle:** **15 / 17 test đạt**.

---

### 2.5. Version 4: Tenant Isolation Boundary — Cô lập ranh giới Đa người thuê
* **Mô hình bảo mật được chọn:** **Multi-Tenant Isolation Boundary** dựa trên nguồn dữ liệu xác thực phía Server.
* **Tại sao chọn mô hình này?**
  - **Bảo vệ toàn vẹn kiến trúc SaaS:** Trong môi trường đám mây chia sẻ chung cơ sở dữ liệu, ranh giới giữa các tổ chức/doanh nghiệp phải là bất khả xâm phạm. Admin của Tenant này tuyệt đối không được phép xem hoặc can thiệp dữ liệu của Tenant khác.
  - **Kiến trúc Phòng thủ theo chiều sâu (Defense-in-Depth):**
    * **Lớp 1 (Tenant Boundary):** Người gọi và tài nguyên phải cùng thuộc một Tenant (`user.tenant === project.tenant`).
    * **Lớp 2 (RBAC / ReBAC / ABAC):** Người gọi phải có vai trò và thỏa mãn điều kiện thuộc tính trong dự án.
* **Biến thể lỗi (V4 lỗi - Tin X-Tenant-Id):**
  - Server lấy Tenant ID từ header `X-Tenant-Id` của request $\to$ Admin Dana của Alpha gửi `X-Tenant-Id: beta` lừa server vượt qua Lớp 1, đọc lọt dữ liệu Beta.
* **V4 Chuẩn (Hoàn thiện 100%):**
  - Server chỉ lấy Tenant ID từ tài khoản lưu trong cơ sở dữ liệu (`users` table). Header do client tự gửi bị bỏ qua hoàn toàn.
* **Kết quả Test Oracle:** **17 / 17 test đạt (100% PASS)**.

---

## 3. BẢNG TỔNG HỢP SO SÁNH CÁC QUYẾT ĐỊNH BẢO MẬT

| Phiên bản | Mô hình bảo mật | Cơ chế cốt lõi | Điểm đạt Oracle | Ưu điểm chính | Điểm yếu / Lỗ hổng còn tồn tại |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **V0: Starter** | No Authorization | Chỉ xác thực token JWT | 7 / 17 | Đơn giản, triển khai nhanh | IDOR/BOLA nghiêm trọng, rò rỉ toàn bộ hệ thống |
| **Deny-all** | Blind Rejection | Trả 403 cho mọi request | 11 / 17 | Triệt tiêu mọi rò rỉ | Phá vỡ tính khả dụng, người hợp lệ cũng bị chặn |
| **V1: Sửa IDOR** | Object-Level ACL | Kiểm tra thành viên trên GET | 9 / 17 | Ngăn chặn đọc trái phép ngoài dự án | Bỏ quên kiểm tra trên PATCH/DELETE |
| **V2: RBAC lỗi** | RBAC (Trust Client) | Lấy role từ request body | 12 / 17 | Bắt đầu có khái niệm vai trò | Leo thang đặc quyền do tin dữ liệu client |
| **V2: RBAC chuẩn** | RBAC (Server DB) | Ma trận quyền tập trung theo Role | 13 / 17 | Phân quyền rõ ràng Owner/Member/Viewer | Phân quyền thô, Member sửa được task của nhau |
| **V3: ReBAC+ABAC**| ReBAC + ABAC | `assignee == caller` && `status == 'Open'` | 15 / 17 | Phân quyền hạt mịn theo ngữ cảnh nghiệp vụ | Chưa cô lập ranh giới đa người thuê (Multi-tenant) |
| **V4: Tenant lỗi** | Multi-tenant lỗi | Tin header `X-Tenant-Id` | 16 / 17 | Có khái niệm ranh giới tenant | Kẻ tấn công giả mạo header để vượt ranh giới |
| **V4: Tenant chuẩn**| Multi-tenant chuẩn | Tenant lấy từ Database server | **17 / 17** | Bảo vệ toàn diện, chuẩn phòng thủ nhiều lớp | Đòi hỏi mô hình dữ liệu và kiểm tra chặt chẽ |
