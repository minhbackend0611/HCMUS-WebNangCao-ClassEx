# Báo cáo nghiệm thu và thiết kế kiến trúc — Sân Nhà

**Block 11 · Lab MCP và WebMCP**

## 1. Tổng quan hệ thống

Sân Nhà hỗ trợ xem giờ trống và đổi lịch đặt sân. Người đặt đăng nhập bằng tài khoản và mật khẩu, chọn một đơn rồi xác nhận bản nháp trên trang. Agent có thể tra lịch công khai qua MCP, xem đơn bằng bearer token hoặc đổi lịch bằng token có quyền ghi. Trong tab đặt sân, WebMCP dùng phiên đang đăng nhập để xem đơn và điền bản nháp. [Đề lab và yêu cầu trình bày, slide 15–16](<Agent gọi tool_ MCP và WebMCP.html#15>)

| Thành phần | Vai trò | Đường dẫn |
| --- | --- | --- |
| Trang đặt sân | Hiện lịch 21 ngày và đơn của Minh, Lan hoặc Khoa. Giữ bản nháp trong tab, xác nhận qua API và cấp token MCP cho phiên hiện tại. | `/` |
| Dashboard quản trị | Hiện lịch đã lưu. Sửa bản ghi demo để tạo xung đột và reset bộ dữ liệu. | `/dashboard` |
| MCP server | Cung cấp ba tool qua Streamable HTTP. Client gọi được khi tab đặt sân đã đóng. | `/mcp` |

## 2. Kiến trúc và luồng ghi

```mermaid
flowchart LR
  agent["Codex / Inspector"] -->|Streamable HTTP| mcp["MCP server · /mcp"]
  mcp -->|Tra lịch và xem đơn| read["Đọc lịch và đơn"]
  mcp -->|doi_lich · token có quyền ghi| write["updateBooking"]
  browser["Trang đặt sân"] -->|Cookie phiên| read
  webmcp["WebMCP trong tab"] -->|Đọc theo phiên tab| read
  webmcp -->|soan_doi_lich| draft["Bản nháp trong tab"]
  browser -->|Chọn slot| draft
  draft -->|Người dùng xác nhận · PATCH /api/booking/:id| write
  admin["Dashboard quản trị"] -->|Đọc lịch đã lưu| read
  admin -->|Sửa lịch demo| write
  read --> db[("PostgreSQL")]
  write --> db
  admin -->|Reset lịch demo| db
```

Express phục vụ hai màn hình, các route API và endpoint MCP. PostgreSQL sở hữu lịch đã lưu. Trang đặt sân giữ bản nháp gồm mã đơn, `version` của đơn, `generation` của bộ dữ liệu và slot đích. Chuyển đơn hoặc tài khoản sẽ xóa nháp. WebMCP kiểm tra lại phiên và đơn đang mở trước khi điền nháp. [Trang đặt sân](public/booking.ts#L31) · [Kiểm tra phiên WebMCP](public/booking.ts#L217)

Khi xác nhận trên web hoặc gọi MCP `doi_lich`, backend dùng chung `updateBooking`. Trong transaction, hàm đối chiếu `generation`, khóa bản ghi đơn rồi kiểm chủ đơn, `version`, trạng thái và điều kiện thời gian. Người đặt được đổi đơn đã xác nhận khi còn ít nhất 3 giờ trước giờ chơi. Slot đích phải nằm trong lịch demo và còn ở tương lai. Unique index của PostgreSQL chỉ cho một đơn đã xác nhận chiếm mỗi sân, ngày và giờ. Ghi thành công tăng `version` lên 1. [Luồng ghi](src/data.ts#L113) · [Ràng buộc PostgreSQL](src/schema.sql#L23)

## 3. Hợp đồng của năm tool

| Kênh | Tool | Đầu vào | Quyền và kết quả |
| --- | --- | --- | --- |
| MCP | `tra_gio_trong` | `day` dạng `YYYY-MM-DD`, `court` tùy chọn từ 1 đến 3 | Công khai. Trả slot còn trống theo giờ Việt Nam. |
| MCP | `xem_don_cua_toi` | `{}` | Cần bearer token của phiên người đặt. Trả tài khoản, các đơn của tài khoản và `generation`. |
| MCP | `doi_lich` | `bookingId`, `day`, `court`, `hour`, `version`, `generation` | Cần bearer token có quyền ghi. Chỉ ghi được đơn của chủ token. Trả `saved: true` và bản ghi mới sau khi lưu. |
| WebMCP | `xem_don_cua_toi` | `{}` | Dùng cookie của tab. Trả tài khoản và các đơn của tài khoản đang đăng nhập. |
| WebMCP | `soan_doi_lich` | `bookingId`, `day`, `court`, `hour` | Dùng cookie của tab. Mã đơn phải khớp đơn đang mở. Điền nháp và trả `saved: false`. |

Token MCP gắn với phiên của người đã đăng nhập. Ô **Cho phép token đổi lịch** được đọc tại thời điểm bấm **Tạo token MCP**. Khi đổi quyền, người dùng tạo token mới và token trước của phiên bị thu hồi. Đăng xuất, hết phiên hoặc khởi động lại app cũng làm token mất hiệu lực. [Ba tool MCP](src/server.ts#L83) · [Hai tool WebMCP](public/booking.ts#L228) · [Cấp token](src/server.ts#L182)

## 4. Các quyết định thiết kế

| Lựa chọn | Phương án đã cân nhắc | Hệ quả quan sát được |
| --- | --- | --- |
| PostgreSQL giữ lịch đã lưu. Bản nháp trong tab gắn với mã đơn, `version` và `generation`. | Dùng mục đang chọn tại thời điểm bấm lưu để xác định đơn. | Chuyển sang đơn khác xóa nháp. Sau reset, nháp cũ bị từ chối dù mã đơn được tạo lại. |
| WebMCP điền nháp và người dùng xác nhận trên trang. MCP có tool ghi riêng với token được cấp quyền. | Tự lưu ngay từ tool WebMCP. | Có thể xem lại nháp trước khi ghi. Tool MCP có quyền ghi trả `saved: true` và lịch mới xuất hiện khi đọc lại. |
| Cookie phiên cho web, quyền quản trị riêng, bearer token cho dữ liệu riêng qua MCP. Giờ trống được công bố công khai trong lab local. | Lấy tài khoản từ tham số do client gửi hoặc dùng chung một token cho mọi lối vào. | Token đọc chỉ mở đơn của chủ token. API web kiểm chủ đơn, vai trò và CSRF khi ghi. |
| Công bố MCP qua Streamable HTTP trên dịch vụ Express. | Chạy MCP bằng stdio hoặc triển khai OAuth ngay cho truy vấn công khai. | SDK gọi được `/mcp` mà không mở trình duyệt. Bản local dùng bearer token gắn với phiên cho các tool riêng. |
| Web và MCP ghi qua cùng hàm. Transaction kiểm dữ liệu mới nhất, database chặn xung đột slot. | Dựa vào kết quả tra trước đó hoặc chỉ kiểm ở giao diện. | Slot đã bị người khác chiếm trả `409 SLOT_TAKEN`, lịch cũ giữ nguyên. Giao diện giữ nháp bị lỗi để người dùng đối chiếu, làm mới lịch và khóa xác nhận cho đến khi chọn slot khác. |
| Dashboard sửa qua API quản trị. Reset trong transaction và tăng `generation`. | Sửa bằng SQL tự do hoặc khởi động lại container để reset. | Có thể lặp ca xung đột. Reset tái tạo lịch demo và làm mất hiệu lực phiên bản bộ dữ liệu của nháp cũ. |

Nhóm chọn ranh giới quyền, bước xác nhận và kịch bản demo. Coding agent triển khai schema, API và giao diện. Khi rà soát, nhóm bổ sung `generation` cho bản nháp để ngăn ghi từ nháp cũ vào đơn có cùng mã sau reset. [Quyết định và phân công trong README](README.md#quyết-định-thiết-kế)

## 5. Nghiệm thu và bằng chứng

Build TypeScript và smoke test qua HTTP/SDK đã chạy thành công trên Windows với Node.js, PostgreSQL 18 và cổng `3111`. Bản build tạm dùng `fileURLToPath()` để phục vụ tệp tĩnh trên Windows. Kiểm tra WebMCP gốc thực hiện trên Edge 158. Docker Compose là cấu hình chạy được cung cấp trong repo, còn các kết quả dưới đây đến từ lần chạy Windows. [Cấu hình Compose](compose.yaml) · [Đường dẫn tệp tĩnh trong mã nguồn](src/server.ts#L217)

| Ca kiểm | Kỳ vọng | Kết quả quan sát và cách kiểm lại |
| --- | --- | --- |
| MCP, tra giờ công khai | Client có thể gọi khi tab đã đóng và thấy slot cập nhật sau khi có đơn chiếm chỗ. | **Đạt qua SDK.** Slot mục tiêu có trong lần tra đầu và biến mất sau khi quản trị viên chuyển `DS-1044` vào slot đó. [Assertion](scripts/smoke.mjs#L114) |
| MCP, xem đơn | Lời gọi thiếu token bị từ chối. Token của Minh trả về đúng đơn của Minh. | **Đạt qua SDK.** Test kiểm tài khoản và chủ sở hữu mọi đơn trong kết quả. Token cũ trả HTTP `401` sau khi cấp token mới. [Assertion](scripts/smoke.mjs#L75) |
| MCP, đổi lịch trực tiếp | Token chỉ đọc bị chặn. Token ghi đổi được đơn của mình và không sửa được đơn người khác. | **Đạt qua SDK.** Tool trả `saved: true` khi đổi `DS-1043` sang 21:00. API đọc lại thấy lịch đã lưu. Thử sửa đơn của Lan và gửi lại phiên bản cũ đều bị từ chối. [Assertion](scripts/smoke.mjs#L93) |
| WebMCP, xem đơn theo tab | Gọi `xem_don_cua_toi` trong tab của Minh trả đơn của Minh. | **Đã kiểm đăng ký tool.** Tool hiện trong danh sách WebMCP. Dùng Console ở mục 6 để kiểm tài khoản và các đơn trả về. [Handler](public/booking.ts#L228) |
| WebMCP, điền nháp và chuyển đơn | Gọi tool cho `DS-1042` chỉ điền nháp. Chuyển sang `DS-1043` xóa nháp và khóa xác nhận. | **Đạt trên Edge 158.** Lời gọi WebMCP thật trả `saved: false`, lịch đã lưu giữ nguyên. Sau khi chuyển đơn, nháp biến mất và nút xác nhận bị khóa. [Luồng điền nháp](public/booking.ts#L237) · [Xử lý chuyển đơn](public/booking.ts#L150) |
| Web, slot bị chiếm trước lúc xác nhận | Sau khi đặt chỗ cho Lan từ Dashboard, xác nhận nháp cũ của Minh phải bị từ chối và giữ lịch cũ. | **Đạt qua smoke test và trên Edge 158.** API trả `409 SLOT_TAKEN`. Khi chọn slot khác rồi xác nhận lại, lịch được lưu và `version` tăng 1. [Assertion](scripts/smoke.mjs#L120) · [Xử lý trên web](public/booking.ts#L198) |
| Quyền web và reset | Phiên người đặt không sửa được đơn người khác hay dùng chức năng quản trị. Reset loại nháp thuộc bộ dữ liệu cũ. | **Đạt qua smoke test.** Kiểm tra quyền theo tài khoản, Origin và CSRF. Reset tăng `generation`, trả `409 RESET` với nháp cũ và khôi phục lịch 21 ngày. [Quyền web](scripts/smoke.mjs#L52) · [Reset](scripts/smoke.mjs#L135) |

## 6. Tái lập demo

Từ thư mục `block11`, chọn một cổng loopback rồi khởi động bằng Docker Compose. Ví dụ dưới dùng cổng `3111`.

```powershell
$env:LAB_PORT = '3111'
docker compose up --build -d --wait
Invoke-RestMethod http://127.0.0.1:3111/api/health
```

Chạy smoke test trên bộ dữ liệu demo có thể reset. Test đặt lại lịch để tái lập các ca kiểm.

```powershell
npm.cmd ci
npm.cmd run build
$env:LAB_URL = 'http://127.0.0.1:3111'
$env:LAB_TEST_RESET = '1'
npm.cmd test
```

Với Codex CLI, dùng cùng một tên kết nối `san-nha` xuyên suốt demo. Bắt đầu bằng cấu hình công khai. Gọi `tra_gio_trong` để thấy lịch trống và gọi `xem_don_cua_toi` để thấy server yêu cầu token.

```powershell
codex mcp add san-nha --url http://127.0.0.1:3111/mcp
codex
```

Thoát Codex về PowerShell. Trên trang đặt sân, đăng nhập và cấp token khi ô **Cho phép token đổi lịch** còn trống. Copy token rồi chạy các lệnh dưới đây trong cùng cửa sổ. Lệnh `mcp add` thay cấu hình của `san-nha` theo cùng tên. Với Codex CLI 0.172.0, cấu hình bearer yêu cầu biến môi trường có giá trị khi mở phiên. [Mã cấu hình Codex](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/cli/src/mcp_cmd.rs#L418-L428) · [Cách đọc token theo phiên bản CLI](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/codex-mcp/src/rmcp_client.rs#L1049-L1078)

```powershell
$env:SAN_NHA_MCP_TOKEN = (Get-Clipboard).Trim()
codex mcp add san-nha --url http://127.0.0.1:3111/mcp --bearer-token-env-var SAN_NHA_MCP_TOKEN
codex
```

Token chỉ đọc cho phép `xem_don_cua_toi` và bị từ chối khi gọi `doi_lich`. Để thử ghi thành công, bật ô quyền ghi và cấp token mới. Sau khi copy token, thoát Codex, đặt lại `SAN_NHA_MCP_TOKEN` rồi chạy `codex` trong cùng PowerShell. Lấy `version` và `generation` mới nhất trước khi gọi `doi_lich`.

Để chạy WebMCP trên Edge, bật `edge://flags/#enable-webmcp-testing` và khởi động lại trình duyệt. Đăng nhập Minh, chọn `DS-1042` và dùng DevTools Console. Thay ngày mẫu bằng ngày ISO của một slot còn trống trong lịch đang hiển thị.

```js
const context = document.modelContext
const tools = await context.getTools()
await context.executeTool(tools.find(tool => tool.name === 'xem_don_cua_toi'), {})
await context.executeTool(tools.find(tool => tool.name === 'soan_doi_lich'), {
  bookingId: 'DS-1042', day: 'YYYY-MM-DD', court: 1, hour: 18
})
```

Trình diễn nháp trên trang và làm mới Dashboard để đối chiếu lịch đã lưu. Sau đó thực hiện lần lượt ca chuyển đơn và ca quản trị viên chuyển `DS-1044` của Lan vào slot đang soạn. [Kịch bản demo trong README](README.md#trình-diễn)
