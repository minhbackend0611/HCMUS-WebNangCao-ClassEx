# Báo cáo lab Sân Nhà

Lab triển khai luồng đổi lịch đặt sân qua MCP và WebMCP. Ứng dụng gồm trang đặt sân với ba nút đăng nhập nhanh cho Minh, Lan và Khoa, cùng dashboard quản trị để sửa trực tiếp bản ghi đặt sân và khôi phục lịch demo 21 ngày.

## Quyết định thiết kế

| Quyết định | Lý do và hệ quả quan sát được |
| --- | --- |
| Dùng TypeScript, Express và PostgreSQL trong Docker Compose. | Một ứng dụng phục vụ hai màn hình, API và endpoint MCP. PostgreSQL giữ dữ liệu trong volume để các chỉnh sửa tồn tại sau khi khởi động lại. |
| Dùng phiên phía server và cookie `HttpOnly`, `SameSite=Strict` cho web. Tách quyền người đặt và quản trị. | Backend xác định tài khoản từ phiên và kiểm tra quyền trên mỗi lần ghi. Người đặt chỉ sửa đơn của mình. Thao tác ghi còn được kiểm tra Origin và CSRF. |
| Dùng MCP Streamable HTTP qua `/mcp`. | Inspector hoặc SDK có thể gọi tool khi trang đặt sân đã đóng. Endpoint chỉ phục vụ local, kiểm tra Host và Origin, và tra lịch trống công khai nên không cần token người dùng. |
| WebMCP chỉ điền bản nháp. Người dùng xem lịch cũ, lịch mới rồi bấm **Xác nhận đổi lịch**. | So với cho tool tự lưu, bước xác nhận cho phép người dùng kiểm tra thay đổi trước khi ghi. Nháp gắn với mã đơn, phiên bản đơn và phiên bản bộ dữ liệu. Chuyển đơn hoặc tài khoản sẽ xóa nháp. |
| Backend kiểm tra lại dữ liệu khi ghi và PostgreSQL bảo đảm mỗi sân chỉ có một đơn đã xác nhận trong mỗi khung giờ. | Kết quả tra giờ có thể cũ lúc người dùng xác nhận. Backend kiểm tra khung giờ, trạng thái và phiên bản của đơn. Người đặt phải đổi lịch trước giờ chơi ít nhất 3 giờ. Nếu slot vừa bị chiếm, hệ thống trả `409` và giữ lịch cũ. |
| Dashboard sửa các trường cho phép qua API quản trị. Reset dữ liệu trong một transaction. | Quản trị viên có thể dựng lại ca xung đột và khôi phục lịch mẫu cho cả ba tài khoản. Reset yêu cầu xác nhận và tăng phiên bản bộ dữ liệu để vô hiệu hóa nháp cũ, kể cả khi mã đơn được tạo lại. |

## Công cụ MCP và WebMCP

| Điểm công bố | Tool | Đầu vào và hành vi |
| --- | --- | --- |
| MCP server `/mcp` | `tra_gio_trong` | Nhận `day` dạng `YYYY-MM-DD` và `court` tùy chọn từ 1 đến 3. Chỉ đọc, trả các khung giờ còn trống theo giờ Việt Nam. |
| WebMCP trên trang đặt sân | `soan_doi_lich` | Nhận `bookingId`, `day`, `court` và `hour`. Mã đơn phải khớp với đơn đang mở. Tool điền bản nháp trên trang và trả `saved: false`. |

## Kết quả lab

- Build TypeScript thành công. Hai container ứng dụng và PostgreSQL đạt trạng thái **healthy** khi chạy thử trên cổng local `3111`.
- Smoke test qua SDK MCP đã liệt kê và gọi `tra_gio_trong` qua Streamable HTTP. Kết quả tra cứu cập nhật sau khi quản trị viên đổi đơn của người khác sang khung giờ đang được chọn.
- Khi khung giờ bị chiếm, API trả `409 SLOT_TAKEN` và giữ nguyên đơn cũ. Smoke test cũng xác nhận quyền tài khoản, CSRF, cập nhật thành công và từ chối phiên bản đơn đã cũ.
- Reset khôi phục lịch mẫu 21 ngày cho cả ba tài khoản và từ chối bản nháp có phiên bản bộ dữ liệu cũ.
- Thử trên trình duyệt cho thấy WebMCP điền nháp mà lịch đã lưu vẫn giữ nguyên. Khi chuyển sang đơn khác, nháp biến mất và nút xác nhận bị vô hiệu hóa.

Cách chạy và trình diễn lại có trong [README](README.md).
