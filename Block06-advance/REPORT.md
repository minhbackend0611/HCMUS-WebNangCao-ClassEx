# Báo cáo Block 06 · MiniDrive và SpiceDB

**Môn học** · Web Nâng Cao (HCMUS)

## 1. Zanzibar và SpiceDB là gì?

Zanzibar là hệ thống phân quyền phân tán do Google phát triển. Dữ liệu quyền được biểu diễn bằng các bộ ba quan hệ (_relation tuples_) có dạng `(đối tượng, quan hệ, chủ thể)`. Có thể hình dung dữ liệu này như một **đồ thị có hướng**. Các nút biểu diễn người dùng, nhóm hoặc tài nguyên. Mỗi cạnh đi từ đối tượng đến chủ thể và mang nhãn quan hệ như `parent`, `member` hoặc `viewer`.

Khi kiểm quyền, Zanzibar lần theo các quan hệ và áp dụng quy tắc đã cấu hình. Ví dụ, từ một file có thể đi theo cạnh `parent` đến thư mục cha, rồi xét quyền được cấp qua nhóm của thư mục đó. Các quy tắc còn có thể lấy hợp, giao hoặc hiệu của các tập người dùng. [Bài báo Zanzibar, mục 2.1 và 2.3.1](https://www.usenix.org/system/files/atc19-pang.pdf)

SpiceDB là hệ thống mã nguồn mở lấy cảm hứng từ Zanzibar. Schema của SpiceDB khai báo kiểu đối tượng, quan hệ và cách suy ra quyền. API `CheckPermission` dùng schema cùng các quan hệ đã lưu để trả lời một chủ thể có quyền cụ thể trên tài nguyên hay không. [SpiceDB và Zanzibar](https://authzed.com/docs/spicedb/concepts/zanzibar/)

### Ví dụ · Jill có thể đọc somedocument không?

Sơ đồ minh họa một phép kiểm quyền của Zanzibar. Tài nguyên là `document:somedocument`, chủ thể là `user:jill` và quyền cần kiểm tra là `view`.

![Sơ đồ có hướng tô xanh đường từ somedocument qua nhánh owner đến Jill](assets/zanzibar-jill-check.png)

Schema định nghĩa `view = reader + owner + org->can_admin`. Dấu `+` là phép hợp, nên một nhánh thỏa điều kiện là đủ. Nhánh `reader` chứa Fred và Sean. Nhánh `owner` dẫn tới Jill qua quan hệ `document:somedocument#owner@user:jill`. Vì vậy, **Jill có quyền đọc `somedocument`**. Đường màu xanh trong ảnh làm nổi bật nhánh dẫn đến quyết định này.

[Nguồn sơ đồ · AuthZed](https://authzed.com/blog/check-it-out#what-about-jill)

## 2. Điểm mạnh và đánh đổi của Zanzibar theo bài báo Google

Các kết quả dưới đây được Google ghi nhận trên Zanzibar trong môi trường vận hành thực tế.

| Khía cạnh | Điểm mạnh | Đánh đổi |
| --- | --- | --- |
| Kế thừa quyền | Mỗi liên kết cha–con chỉ cần một bộ ba quan hệ. Có thể đổi quy tắc kế thừa mà không phải cập nhật quyền trên hàng loạt tài nguyên (§2.3.1, §4.5). | Kiểm quyền phải duyệt đệ quy qua các quan hệ gián tiếp. Nhóm lồng sâu hoặc có nhiều nhóm con làm tăng chi phí kiểm tra (§3.2.3–3.2.4). |
| Thông lượng và độ trễ | Lưu lượng `Check` đạt đỉnh khoảng 4,2 triệu yêu cầu/giây. Cache phân tán tái sử dụng kết quả trung gian của các phép kiểm (§3.2.5, §4). | Nhiều phép kiểm cùng tham chiếu một nhóm phổ biến có thể dồn tải lên cơ sở dữ liệu. Google dùng cache và nạp trước dữ liệu cho các nhóm có tải đặc biệt cao (§3.2.5, §4.5). |
| Nhất quán sau khi đổi quyền | `zookie` đặt mốc độ mới tối thiểu cho lần kiểm tra, giúp ngăn người vừa bị thu hồi quyền đọc nội dung được cập nhật sau đó (§2.2, §3.2.1). | Khi bản sao trong vùng chưa đủ mới, hệ thống phải đọc qua vùng khác. Trong Bảng 2, p95 trung bình của `Check` là 9,46 ms với nhóm `Safe` và 60 ms với nhóm `Recent` (§4.1–4.2). |
| Khả dụng và cách ly tải | Google báo cáo độ khả dụng trên 99,999% trong ba năm vận hành, đo trên các yêu cầu đủ điều kiện (§4.3). | Tải bất ngờ từ một ứng dụng vẫn có thể gây quá tải hạ tầng chung. Google phải tính chi phí theo yêu cầu, áp hạn ngạch và giới hạn lưu lượng để cách ly tải (§3.2.6, §4.5). |

[Pang và cộng sự, Zanzibar: Google’s Consistent, Global Authorization System, USENIX ATC 2019](https://www.usenix.org/system/files/atc19-pang.pdf)

## 3. MiniDrive dùng SpiceDB để làm gì?

MiniDrive dùng SpiceDB để quyết định ai được xem hoặc sửa file. Backend lấy danh tính từ phiên demo, đọc thông tin định danh của file trong PostgreSQL rồi gọi `CheckPermission` qua gRPC với người dùng, file và quyền `view` hoặc `edit`. Sau khi được phép, backend mới đọc nội dung file hoặc lưu thay đổi vào PostgreSQL.

[Lệnh gọi SpiceDB](./src/engine.ts#L221) · [API đọc và sửa file](./src/server.ts#L184)

## 4. Ví dụ dùng MiniDrive · Bob đọc `budget.txt`

Chọn **Act as → bob**, nhập `budget` vào **Resource ID** rồi bấm **Read**. Lặp lại ở V1 và V2. Cả hai lần đều gửi `GET /api/files/budget` và backend gọi SpiceDB để kiểm quyền `view` cho Bob.

| Phiên bản | Vì sao SpiceDB ra quyết định này? | Phản hồi của API |
| --- | --- | --- |
| **V1** | Ở cấp tổ chức, `view = owner + member`. Bob là thành viên Acme, nên quyền đọc truyền qua `Acme Root` và `Finance` xuống `budget.txt` nhờ `parent->view`. | **200 · ALLOWED.** Backend đọc và trả nội dung file. |
| **V2** | Ở cấp tổ chức, `view = owner`. Thư mục Finance cấp `editor` cho nhóm `acme-finance`, và `editor` cũng có quyền đọc. Bob thuộc `acme-engineering`, nên không có đường cấp quyền đọc `budget.txt`. | **403 · DENIED.** Backend dừng trước truy vấn nội dung. |

Cùng người dùng, file và thao tác. Schema và quan hệ cấp quyền thay đổi giữa hai phiên bản, nên kết quả `view` khác nhau. Ảnh ghi lại nhãn `ALLOWED` và `DENIED`. Mã HTTP được đối chiếu từ backend. [Schema và dữ liệu mẫu](./src/model.ts#L61) · [Route đọc file](./src/server.ts#L184)

**Hình 1. V1 · Bob yêu cầu đọc budget.txt**

![V1 · Bob yêu cầu đọc budget.txt](evidence/v1_spiceDB_1.png)

Trình duyệt gửi `GET /api/files/budget` và backend gọi SpiceDB qua gRPC.

**Hình 2. V1 · Cho phép đọc**

![V1 · Cho phép đọc](evidence/v1_spiceDB_2.png)

Sau quyết định cho phép, backend đọc nội dung từ PostgreSQL. Trình duyệt nhận `ALLOWED` và hiển thị nội dung file.

**Hình 3. V2 · Bob yêu cầu đọc lại cùng file**

![V2 · Bob yêu cầu đọc lại cùng file](evidence/v2_spiceDB_1.png)

`budget.txt` biến mất khỏi danh sách file truy cập được. Bob vẫn có thể nhập ID `budget` để gửi cùng request, và backend kiểm quyền lại với SpiceDB.

**Hình 4. V2 · Từ chối đọc**

![V2 · Từ chối đọc](evidence/v2_spiceDB_2.png)

Sau quyết định từ chối, trace kết thúc ở `DENIED`. Backend dừng trước truy vấn nội dung file.
