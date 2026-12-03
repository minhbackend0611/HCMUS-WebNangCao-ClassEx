# Lab đổi lịch đặt sân qua MCP và WebMCP

Lab xây dựng luồng đổi lịch đặt sân qua MCP và WebMCP, có dashboard theo dõi và chỉnh sửa dữ liệu đã lưu. Hai màn hình chạy local bằng Docker Compose. Đề gốc là [Agent gọi tool – MCP và WebMCP](https://pub.nndkhoa9.win/webadv/w10/mcp-webmcp-interactive.html).

## Phạm vi

- **Trang đặt sân** có ba nút đăng nhập nhanh, mỗi nút tương ứng với một tài khoản đặt sân demo. Người dùng xem lịch sân, xem đơn của tài khoản đang đăng nhập, sửa bản nháp và bấm **Xác nhận** để lưu. WebMCP `soan_doi_lich` chỉ điền form của đơn đang mở.

- **Dashboard** hiển thị bản ghi hiện hành trong PostgreSQL, cho quản trị viên sửa trực tiếp bản ghi demo và bấm **Reset dữ liệu demo** để khôi phục bộ dữ liệu mẫu. Dùng phiên trình duyệt riêng để thay đổi dữ liệu trong lúc người đặt sân đang mở bản nháp.

- **MCP server** dùng **Streamable HTTP** qua endpoint `/mcp`, với tool chỉ đọc `tra_gio_trong` chạy được khi trang đặt sân đóng. Dùng MCP Inspector hoặc mã kiểm thử, không cần LLM.

- **Bàn giao** repo và README. Với mỗi quyết định, ghi phương án chọn, phương án loại và hệ quả quan sát được. Demo bắt buộc gồm chuyển sang đơn khác và khung giờ bị người khác đặt.

## Thiết kế đề xuất

- **Stack** TypeScript, Node.js, Express, HTML/CSS và TypeScript phía trình duyệt, SDK MCP, PostgreSQL. Docker Compose chạy app và DB, bind app vào loopback, lưu DB bằng named volume. Kiểm tra Chrome có hỗ trợ WebMCP ngay đầu lab.

- **Xác thực và quyền trên web** đề xuất để mỗi nút đăng nhập nhanh gửi `POST` đến backend, nơi chỉ chấp nhận ba tài khoản đặt sân đã seed và cấp cookie phiên `HttpOnly`, `SameSite`, hết hạn phía server. Khi chuyển tài khoản, thay phiên, xóa bản nháp và tải lại danh sách đơn. Người đặt chỉ sửa đơn của mình. Dashboard dùng quyền quản trị riêng và backend kiểm tra quyền trên mọi lần đọc, sửa hoặc reset. Kiểm tra CSRF cho thao tác đổi phiên và ghi dữ liệu. WebMCP dùng phiên web hiện có.

- **Triển khai MCP local** đề xuất dùng chung Express với web/API. Docker Compose chỉ publish cổng app trên `127.0.0.1` của máy host. Dùng SDK để xử lý JSON-RPC qua `POST /mcp` và trả JSON cho truy vấn đơn giản. Xác thực `Origin` của các yêu cầu, trả `403` nếu có `Origin` ngoài danh sách cho phép. [Đặc tả Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)

- **Token cho MCP** đề xuất để endpoint local không yêu cầu token người dùng vì `tra_gio_trong` chỉ trả lịch trống công khai, gồm sân và giờ. Nếu sau này mở dữ liệu riêng, dùng OAuth 2.1, xác minh token được cấp cho MCP server, hạn dùng và scope, đồng thời ngăn chuyển tiếp nguyên token sang API khác. [Đặc tả cấp quyền MCP](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)

- **Bản nháp và xác nhận** form giữ `bookingId`, `expectedVersion`, phiên bản bộ dữ liệu demo và slot mới. Hiển thị đơn, giờ cũ và giờ mới trước khi người dùng bấm **Xác nhận**. Xóa nháp khi chuyển đơn, chuyển tài khoản hoặc phát hiện reset. Khi mất slot, giữ lựa chọn để người dùng sửa và nạp lại lịch. Khi phiên hết hạn, yêu cầu đăng nhập lại và xem lại dữ liệu trước khi xác nhận.

- **Validate và quy tắc** backend kiểm tra schema, ngày giờ, sân, quyền, chủ đơn, trạng thái và phiên bản khi người dùng đổi lịch. Đề xuất slot cố định một giờ và ngưỡng 3 giờ trước giờ bắt đầu đơn cũ theo ví dụ trong bài. Khi ghi, đọc lại trong transaction và dùng cập nhật có điều kiện theo phiên bản. Cả trang đặt sân và dashboard chịu ràng buộc toàn vẹn của DB, gồm khóa ngoại và mỗi sân chỉ có một đơn đang chiếm mỗi slot.

- **Sửa trực tiếp dữ liệu từ dashboard** đề xuất hiển thị bảng `bookings` với mã đơn, chủ đơn, sân, khung giờ, trạng thái và phiên bản. Quản trị viên sửa trường cho phép qua API cập nhật ngay hàng tương ứng trong PostgreSQL. Đường ghi này có thể bỏ qua ngưỡng 3 giờ để tạo tình huống demo, nhưng vẫn kiểm tra kiểu dữ liệu, giá trị hợp lệ, khóa ngoại, trùng slot và phiên bản. Mỗi lần lưu thành công tăng phiên bản của đơn và tải lại dữ liệu.

- **Dữ liệu mẫu ba tuần** đề xuất dùng 21 ngày liên tiếp kể từ ngày seed hoặc reset theo giờ Việt Nam. Cả ba tài khoản đều có đơn mẫu trong mỗi tuần. Hai đơn của cùng một người và một đơn của người khác được bố trí để tái hiện ca chuyển đơn và ca chiếm slot. Lần khởi tạo DB trống seed tự động. Khởi động lại container tiếp tục dùng dữ liệu đang lưu trong volume.

- **Reset dữ liệu demo** quản trị viên xác nhận hộp thoại nêu rõ phần chỉnh sửa demo sẽ bị mất. Backend thay dữ liệu demo bằng bộ mẫu trong một transaction và tuần tự hóa reset với các thao tác ghi lịch. Đề xuất giữ phiên đăng nhập và tăng phiên bản bộ dữ liệu để từ chối bản nháp cũ dù reset tạo lại cùng mã đơn. Nếu reset lỗi, rollback và hiển thị kết quả cho quản trị viên.

- **Rủi ro** lỗi ghi nhầm đơn hoặc dữ liệu cũ được chặn bằng mã đơn và phiên bản. Xung đột slot trả `409` và giữ nguyên lịch cũ. Tool chỉ trả dữ liệu có cấu trúc cần thiết để giảm nguy cơ prompt injection từ ghi chú. Quyền ghi được thực thi ở API, độc lập với mô tả và annotation của tool.

## Khung thực hiện trong 120 phút

1. **15 phút** kiểm tra Docker, Chrome/WebMCP và MCP Inspector. Chốt dữ liệu seed và kiểm tra SDK và Inspector hỗ trợ cùng phiên bản giao thức Streamable HTTP.

2. **35 phút** dựng schema, seed lịch ba tuần cho ba tài khoản, cấp phiên đăng nhập nhanh và quyền quản trị. Làm dịch vụ đổi lịch, endpoint sửa bản ghi và reset. Kiểm tra quyền, phiên bản và xung đột slot trước khi nối UI.

3. **35 phút** dựng hai màn hình, gắn `/mcp` vào Express và nối WebMCP điền nháp. Trang đặt sân có ba nút đăng nhập nhanh. Dashboard có bảng dữ liệu hiện hành, form sửa bản ghi, nút làm mới và hộp thoại xác nhận reset.

4. **25 phút** dùng Inspector qua Streamable HTTP gọi `tra_gio_trong` khi trang đặt sân đóng và kiểm tra `Origin` ngoài danh sách nhận `403`. Demo đổi lịch thành công, chuyển đơn, chuyển tài khoản và dùng dashboard chuyển đơn người khác vào slot đang chọn để lần xác nhận trả `409`. Reset sau khi đã sửa dữ liệu, kiểm tra lịch ba tuần của cả ba tài khoản được khôi phục và bản nháp trước reset bị từ chối.

5. **10 phút** hoàn tất README với lệnh Docker Compose, URL `/mcp`, phiên bản SDK và Inspector đã kiểm thử, chính sách token, cách đăng nhập nhanh và vào dashboard, phạm vi reset, cách tái lập demo và phần việc coding agent sinh mã mà nhóm đã rà soát.

## Câu hỏi mở

- Nếu bản Chrome trên máy demo chưa hỗ trợ WebMCP, cần chốt môi trường thử nghiệm có hỗ trợ trước khi triển khai.
