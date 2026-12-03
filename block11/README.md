# Sân Nhà · Lab MCP và WebMCP

Ứng dụng đặt sân và dashboard quản trị demo, chạy local bằng Express, TypeScript, PostgreSQL và Docker Compose. [Đề bài](<Agent gọi tool_ MCP và WebMCP.html>) · [Kế hoạch](PLAN.md)

## Chạy local

```sh
docker compose up --build -d --wait
```

| Điểm vào | Địa chỉ mặc định |
| --- | --- |
| Trang đặt sân | http://127.0.0.1:3000/ |
| Dashboard | http://127.0.0.1:3000/dashboard |
| MCP Streamable HTTP | http://127.0.0.1:3000/mcp |

Trang đặt sân có form đăng nhập với ba tài khoản demo: `minh` / `minh-san-nha`, `lan` / `lan-san-nha` và `khoa` / `khoa-san-nha`. Có thể đặt mật khẩu riêng bằng `BOOKING_PASSWORD_MINH`, `BOOKING_PASSWORD_LAN` và `BOOKING_PASSWORD_KHOA` trước khi chạy Compose. Mật khẩu quản trị mặc định cho demo là `quantri-demo`. Đổi qua biến `ADMIN_PASSWORD` nếu cần. Đặt `LAB_PORT` nếu cổng 3000 đã được dùng. Dữ liệu PostgreSQL nằm trong volume và được seed khi DB trống. `docker compose down` dừng app và giữ volume.

## Trình diễn

1. Đăng nhập **Minh** trên trang đặt sân. Mở đơn **DS-1042**. Chọn một ngày còn trống và một khung giờ, nhìn lịch cũ và bản nháp rồi bấm **Xác nhận đổi lịch** để lưu.
2. Thử WebMCP với Chrome có WebMCP. Bật `chrome://flags/#enable-webmcp-testing`, khởi động lại Chrome, mở trang và chọn đơn. Trong DevTools, chọn **Application → WebMCP → Available Tools → soan_doi_lich**. Nhập tham số như dưới đây, dùng ngày thứ ba trong lịch demo. Trước khi xác nhận, kiểm tra dashboard vẫn hiển thị lịch cũ. [Hướng dẫn DevTools](https://developer.chrome.com/docs/devtools/application/webmcp#test-tools-manually)
   ```json
   {"bookingId":"DS-1042","day":"YYYY-MM-DD","court":1,"hour":18}
   ```
3. **Chuyển đơn trước khi ghi.** Sau khi có bản nháp DS-1042, chọn DS-1043. Bản nháp biến mất, nút xác nhận bị vô hiệu hóa. Gọi lại tool với mã DS-1042 bị từ chối. Chuyển tài khoản cũng xóa bản nháp.
4. **Mất khung giờ trước khi ghi.** Có thể reset trước để dùng lại dữ liệu gốc. Minh mở DS-1042, chọn **Sân 1 lúc 18:00 ngày thứ ba**. Trên dashboard, sửa đơn **DS-1044** của Lan sang đúng slot này và lưu. Minh bấm xác nhận, API trả `409 SLOT_TAKEN`, đơn DS-1042 vẫn giữ lịch cũ. Chọn giờ mới và xác nhận lại.
5. **Reset.** Quản trị viên bấm **Reset dữ liệu demo**, kiểm tra nội dung rồi xác nhận. Dashboard tải lại lịch 21 ngày của cả ba tài khoản. Bản nháp tạo trước khi reset sẽ bị từ chối nếu người dùng chưa làm mới trang.
6. **MCP khi trang đóng.** Mở [MCP Inspector](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector) với `npx @modelcontextprotocol/inspector@2.17.0`. Chọn **Streamable HTTP**, kết nối URL `/mcp`, dùng `tools/list` trong giao diện và gọi `tra_gio_trong` với `{"day":"YYYY-MM-DD","court":1}`. `court` có thể bỏ qua. Dùng ngày trong khoảng hiển thị trên web.

## Kiểm tra danh tính của agent

- **WebMCP** dùng phiên của tab. Đăng nhập Minh, mở DevTools → Application → WebMCP và gọi `xem_don_cua_toi` với `{}`. Kết quả chỉ có đơn của Minh. Đăng xuất rồi đăng nhập Lan để kiểm tra lại. Tool `soan_doi_lich` vẫn chỉ tạo nháp, người dùng xác nhận để lưu.
- **MCP server** dùng bearer token được tạo bằng nút **Tạo token MCP** sau khi đăng nhập. Trong Inspector, gửi header `Authorization: Bearer <token>` khi kết nối `/mcp`, rồi gọi `xem_don_cua_toi` với `{}`. Danh tính lấy từ token, không truyền tên tài khoản cho tool. Kết nối không có token vẫn tra được lịch công khai.
- **Codex** có thể đọc token từ biến môi trường qua `codex mcp add san-nha --url http://127.0.0.1:3000/mcp --bearer-token-env-var SAN_NHA_MCP_TOKEN`. Cấp biến trong môi trường khởi chạy Codex, dùng cổng đang chạy thực tế và mở phiên mới. Mỗi phiên web có một token MCP. Đăng xuất, cấp token mới, hết phiên hoặc khởi động lại app sẽ làm token cũ mất hiệu lực. Đây là bearer token của lab local, chưa triển khai OAuth.

### Đổi lịch trực tiếp qua MCP

1. Trên trang đặt sân, đăng nhập tài khoản cần đổi, chọn **Cho phép token đổi lịch** rồi bấm **Tạo token MCP**. Token tạo khi chưa chọn quyền này chỉ đọc được đơn.
2. Kết nối Inspector hoặc Codex tới `/mcp` bằng token mới. Gọi `xem_don_cua_toi` để lấy `version` của đơn và `generation` của bộ dữ liệu. Dùng `tra_gio_trong` để tìm sân và giờ còn trống.
3. Gọi `doi_lich` với `bookingId`, `day` (YYYY-MM-DD), `court`, `hour`, `version` và `generation`. Khi nhận `saved: true`, lịch đã được lưu. Tool chỉ ghi đơn của tài khoản cấp token và áp dụng quy tắc đổi lịch như trên web. Nếu lịch cũ hoặc bị chiếm slot, tải lại dữ liệu trước khi thử phương án mới.

MCP có quyền ghi theo token đã cấp. WebMCP trong tab vẫn tạo bản nháp để người dùng xác nhận trên trang.

## Quyết định thiết kế

| Chọn | Phương án đã cân nhắc | Hệ quả trong lab |
| --- | --- | --- |
| PostgreSQL sở hữu lịch và phiên bản. Form giữ bản nháp gắn với mã đơn, phiên bản đơn và bộ dữ liệu. | Gắn nháp với mục đang chọn khi bấm lưu. | Chuyển đơn hoặc tài khoản xóa nháp, reset làm phiên bản bộ dữ liệu cũ mất hiệu lực. |
| WebMCP điền form. Người dùng xem thay đổi và xác nhận trên trang. MCP tra lịch, xem đơn theo token và đổi lịch với token có quyền ghi. | Công bố tool tự lưu hoặc xác nhận trong client AI. | Gọi tool WebMCP chưa làm dashboard đổi dữ liệu; Quyền ghi qua MCP được bật khi cấp token, và MCP kiểm tra quyền trước khi ghi. |
| Phiên web lưu phía server, cookie HttpOnly/SameSite Strict, hết hạn sau 2 giờ. Ghi yêu cầu kiểm tra Origin và CSRF. Vai trò quản trị dùng cookie riêng. | Truyền mã người dùng từ form để cấp quyền hoặc dùng token chung cho ba lối vào. | Người đặt không thể sửa đơn tài khoản khác. Dashboard từ chối phiên người đặt. Các tài khoản và mật khẩu mặc định chỉ dùng cho lab chạy local. |
| MCP Streamable HTTP với SDK server/client 2.4.0 và Node adapter 2.1.2. Endpoint loopback, kiểm tra Host và Origin. Tool tra sân/giờ không yêu cầu token. Tool xem đơn dùng bearer token gắn với phiên đăng nhập. Tool đổi lịch yêu cầu quyền ghi của token. | stdio hoặc OAuth ngay cho truy vấn giờ trống. | Inspector hoặc SDK client kết nối khi trang đóng. Dữ liệu riêng trong phiên bản mở rộng cần OAuth và token đúng tài nguyên MCP, scope và hạn dùng. |
| Backend đọc lại trạng thái, phiên bản và giờ trước khi ghi. PostgreSQL khóa hàng và áp dụng unique index cho slot đã đặt. | Tin vào kết quả tra giờ hoặc dùng kiểm tra UI là đủ. | Bị chiếm slot trả 409, không mất lịch cũ. Bản nháp trùng phiên bản tự động mất hiệu lực khi bản ghi đã thay đổi. |
| Dashboard sửa trực tiếp hàng `bookings` qua API quản trị với các trường cho phép. Reset trong transaction, tăng phiên bản bộ dữ liệu. | Console SQL tự do hoặc reset bằng khởi động lại container. | Có thể tạo ca xung đột và lặp demo trên cùng DB. Dashboard được bỏ qua ngưỡng 3 giờ, vẫn chịu kiểm tra dữ liệu và ràng buộc DB. |

Luồng người đặt cho phép đổi đơn đã xác nhận trước giờ bắt đầu ít nhất 3 giờ. Mỗi khung dài một giờ, bắt đầu từ 06:00 đến 21:00 theo giờ Việt Nam. Nhóm chịu trách nhiệm chọn quyền, bước xác nhận và kịch bản demo. Coding agent triển khai schema, API và UI. Trong quá trình rà soát, bổ sung việc ràng buộc bản nháp với phiên bản bộ dữ liệu để tránh ghi vào đơn cùng mã được tạo lại sau reset.

## Kiểm thử

```sh
npm ci
npm run build
LAB_TEST_RESET=1 npm test
```

Smoke test gọi ứng dụng thật và **reset dữ liệu demo**. Dùng trên bộ dữ liệu có thể reset. Test kiểm tra hai route, đăng nhập, phạm vi quyền, CSRF, lịch ba tuần, xung đột slot, phiên bản, reset và gọi tool MCP bằng SDK qua Streamable HTTP. Dùng quy trình DevTools ở trên để thử WebMCP gốc trong Chrome.
