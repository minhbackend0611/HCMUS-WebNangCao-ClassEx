# Block 3 — REST và gRPC giữa các service

Dự án **Node.js + TypeScript**: browser gọi REST/JSON tới Order API; Order giữ hàng qua Inventory bằng REST baseline hoặc native unary gRPC. Hai service là hai process riêng. Plan được viết trước phần gRPC nằm trong [block03_implementation_plan.md](block03_implementation_plan.md).

## Chạy ngay

Yêu cầu Node **>=22.18** và npm. Từ thư mục `rest_rpc`:

```sh
npm ci
npm run demo -- --mode=rest
```

Mở **http://127.0.0.1:8080**. Chọn **Order API · client** và **Inventory · server**, rồi nhấn **Áp dụng chế độ** ngay trên UI; không cần đổi lệnh CLI. REST tự chọn cả hai service REST; gRPC cho phép bốn tổ hợp v1/v1, v1/v2, v2/v1, v2/v2. Mỗi lần áp dụng khởi động lại hai service: tồn kho A1 về 10, xóa order và log đang hiển thị của phiên trước. Log gốc từng phiên vẫn được lưu trong `evidence/demo-*`.

Launcher web giữ cổng 8080, proxy REST/JSON tới Order API ở cổng nội bộ 8081, Inventory ở 9090 (admin 9091). Đổi cổng UI qua `ORDER_PORT`, cổng Order nội bộ qua `ORDER_INTERNAL_PORT`, Inventory qua `INVENTORY_PORT`. Launcher đọc stdout của Order API để cung cấp log UI trong mọi chế độ, kể cả artifact v1 đóng băng. `Ctrl+C` dừng launcher và các process của nó. Có thể chọn chế độ ban đầu bằng CLI:

```sh
npm run demo -- --mode=grpc-v1
npm run demo -- --mode=grpc-v2
```

Các JavaScript artifact đã bundle đầy đủ dependency, không cần proto/source/codegen ở runtime. Demo còn cần thư mục `client/` và `openapi.json` để phục vụ UI/contract. Artifact v1 được giữ nguyên để kiểm chứng client cũ. Launcher báo lỗi khi cổng bị chiếm; không tự dừng process của ứng dụng khác.

| Process            | Cổng mặc định | Interface                                        |
| ------------------ | ------------: | ------------------------------------------------ |
| Order              |          8080 | `POST /orders`, UI `/`, contract `/openapi.json` |
| Inventory baseline |          9090 | `POST /inventory/reservations`                   |
| Inventory gRPC     |          9090 | `/inventory.Inventory/Reserve`                   |

Đổi cổng qua `ORDER_PORT`, `INVENTORY_PORT`. Hai chế độ Inventory REST/gRPC không chạy cùng cổng cùng lúc. API `/health`, `/config`, `/lab/orders`, `/lab/reset-stock` là diagnostics local, không thuộc contract public. Ở demo gRPC v2, nút **Reset tồn kho A1 về 10** gọi `POST /lab/reset-stock`; nó đặt lại stock về 10 nhưng không xóa order đã tạo. Nút được ẩn ở REST/gRPC v1 vì các artifact này được giữ đóng băng làm baseline và client cũ.

## Sinh code và build

```sh
npm run setup:protoc
npm run generate:v1
npm run build:v1
npm run generate:v2
npm run build:v2
```

`setup:protoc` tải **protoc 36.2** từ release chính thức vào `.tools/protoc`, hỗ trợ macOS/Linux ARM64/x64 và cần `unzip`. Có thể dùng compiler đã cài bằng `PROTOC=/absolute/path/to/protoc npm run generate:v1`. Windows cần cấu hình compiler và điều chỉnh đường dẫn plugin phù hợp; chưa được kiểm thử trong bài này.

Codegen dùng `ts-proto` với `outputServices=grpc-js,env=node,esModuleInterop=true`; TypeScript/generated dependencies được khóa trong `package-lock.json`. Output compiler được lưu trong `evidence/codegen/` và bản sao đi cùng manifest artifact. `generated/v1/` và `generated/v2/` tách riêng nhưng wire package/RPC giống nhau.

**`build:v1` tái sử dụng artifact đã đóng băng sau khi xác minh hash; không build lại.** Khi artifact hoặc input proto/generated v1 đổi, lệnh báo lỗi. Không xóa `artifacts/v1` khi kiểm chứng client cũ. Muốn tái hiện lịch sử build từ đầu trong một bản sao mới, chỉ dùng input proto v1, generate/build v1, giữ artifact đó rồi mới generate/build v2. Bản nộp đã giữ các manifest và timestamp của quá trình này.

## Contract và nghiệp vụ

```sh
curl -i http://127.0.0.1:8080/orders \
  -H 'Content-Type: application/json' \
  -d '{"sku":"A1","quantity":2}'
```

| Kết quả                        | HTTP | Code hoặc body                               |
| ------------------------------ | ---: | -------------------------------------------- |
| Đủ hàng                        |  201 | `{orderId, sku, quantity, status:"created"}` |
| Thiếu hàng / SKU không tồn tại |  409 | `INSUFFICIENT_STOCK`                         |
| Input không hợp lệ             |  400 | `INVALID_ARGUMENT`                           |
| Inventory chậm                 |  504 | `INVENTORY_TIMEOUT`                          |
| Inventory không kết nối được   |  503 | `INVENTORY_UNAVAILABLE`                      |
| Lỗi ngoài dự kiến              |  500 | `INTERNAL_ERROR`                             |

Error body là `{error:{code,message}}`, message cố định theo [openapi.json](openapi.json). SKU được trim, phải không rỗng; quantity là số nguyên 1–2147483647; không nhận field thừa. Fixture A1 có 10 sản phẩm khi Inventory khởi động. Mỗi đơn thành công trừ tồn kho; không giữ hàng được thì không tạo order. Restart demo để reset.

Kiểm tra/trừ tồn kho không có `await` ở giữa, nên request trong **một process Node** không bán vượt tồn. Thiết kế này không thay thế transaction/locking khi triển khai nhiều replica.

Thiếu hàng ở gRPC là **OK RPC + `reserved=false`**, được Order ánh xạ thành HTTP 409. `INVALID_ARGUMENT →400`, `DEADLINE_EXCEEDED →504`, `UNAVAILABLE →503`, lỗi khác →500. Browser không nhận field `available` hoặc gRPC status trực tiếp.

## Field mới và client cũ

### Bốn tổ hợp phiên bản để demo và kiểm thử

`--mode=grpc-v1|grpc-v2` chọn phiên bản **Order API (gRPC client)**; `--server=v1|v2` chọn phiên bản **Inventory (gRPC server)**. Browser vẫn dùng REST/JSON trong tất cả trường hợp. Nếu bỏ `--server`, Inventory mặc định cùng phiên bản với Order API.

| Order API | Inventory | Lệnh                                         | Điều cần quan sát                                                |
| --------- | --------- | -------------------------------------------- | ---------------------------------------------------------------- |
| v1        | v1        | `npm run demo -- --mode=grpc-v1 --server=v1` | Baseline gRPC; đủ hàng 201, thiếu hàng 409                       |
| v1        | v2        | `npm run demo -- --mode=grpc-v1 --server=v2` | Client cũ giữ nguyên artifact/hash vẫn đặt hàng được             |
| v2        | v2        | `npm run demo -- --mode=grpc-v2 --server=v2` | Log đọc được available=8 hoặc available=0                        |
| v2        | v1        | `npm run demo -- --mode=grpc-v2 --server=v1` | Log availablePresent=false, available=unknown; vẫn đặt hàng được |

Chạy từng tổ hợp riêng, nhấn **Ctrl+C** trước khi đổi. Restart reset tồn kho `A1=10`; đặt 2 để kiểm tra thành công, đặt 20 để kiểm tra thiếu hàng. Muốn quan sát `available=0`, restart rồi đặt 10 ngay từ đầu. `npm test` và `npm run evidence` kiểm tra cả bốn tổ hợp; field mới chỉ xuất hiện trong log nội bộ, không thêm vào response browser.

v2 chỉ thêm `optional int32 available = 3` vào `ReserveReply`; request, package `inventory`, RPC và các field cũ giữ nguyên. Field là số sản phẩm còn sau giữ hàng, hoặc tồn hiện tại nếu thiếu hàng. Server v2 đặt field ngay cả khi bằng 0. Client v2 kiểm tra `available !== undefined`; vắng được ghi `unknown`, không coi là 0.

Chạy client cũ với server mới:

```sh
npm run demo -- --mode=grpc-v1 --server=v2
```

Gửi cùng `POST /orders`. Log của Order ghi `clientVersion:v1` và `clientArtifactSha256`; Inventory ghi `serverVersion:v2` cùng version/hash client từ metadata. Hash trước/sau phải bằng manifest v1. Đây là artifact JavaScript được build trước codegen v2, không load proto ở runtime.

Chiều ngược lại:

```sh
npm run demo -- --mode=grpc-v2 --server=v1
```

Order vẫn tạo được đơn, log `availablePresent:false, available:"unknown"`. `npm test` còn chạy artifact v1 trong thư mục tạm chỉ có `order.cjs`, không có source/proto/generated/node_modules, với Inventory v2 để chứng minh artifact tự chạy.

## Deadline và fault demo

REST timeout và gRPC deadline **500ms**, không retry Reserve. Chế độ chậm đợi **1500ms trước commit**, theo dõi cancellation và kiểm tra trước cập nhật tồn kho.

```sh
INVENTORY_DELAY_MS=1500 npm run demo -- --mode=grpc-v2
```

UI phải trả HTTP 504 khoảng 500ms. Dừng demo và chạy lại không có biến delay để trở về bình thường. `npm run evidence` tự dừng Inventory thật để kiểm chứng 503; không giả lập response lỗi. Fault tests kiểm tra request dưới 2s, không tạo order và Inventory slow ghi cancellation.

Launcher dừng cả hai process nếu một process của demo thoát. Vì vậy dùng evidence/acceptance runner để kiểm tra Inventory tắt nhưng Order vẫn chạy. Deadline trong hệ thống thật không chứng minh thao tác từ xa chưa commit; cần idempotency nếu muốn retry an toàn.

## Kiểm thử và bằng chứng

```sh
npm run typecheck
npm test
npm run evidence
npm run verify:ui
```

Tests/evidence dùng cổng 18080/19090; UI verification dùng 28080/29090, độc lập với cổng demo. Mỗi case restart Inventory để reset fixture. Chrome được dùng headless với profile tạm; không dùng profile cá nhân. Nếu Chrome không ở đường dẫn mặc định macOS, đặt `PLAYWRIGHT_EXECUTABLE_PATH` trỏ tới Chrome/Chromium.

`evidence/latest.json` trỏ tới lần chạy evidence hoàn tất gần nhất, kể cả FAIL; `evidence/ui-latest.json` trỏ tới lần UI thành công. Mỗi lần có thư mục timestamp riêng:

- `report.html`: báo cáo standalone đọc bằng browser.
- `raw.json`, `raw.csv`, `summary.json`: số liệu thực tế, median/min–max, 5 mẫu mỗi mode/case bình thường.
- `snapshots.json`: response gốc và bản chuẩn hóa chỉ thay `orderId`.
- `checks.json`: kết quả đối chiếu contract, transport, compatibility và faults.
- `frozen-client-proof.json`: hash trước/sau, manifest v1 và thứ tự build.
- `proto.diff`, `codegen/`: thay đổi schema và output codegen.
- Mỗi case có `snapshot.json`, log `order.ndjson`, `inventory.ndjson`; request ID nối hai boundary.

Ghi nhớ phép đo:

- Đại lượng là **serialized-message bytes**, tách request/reply. REST lấy Buffer UTF-8 thực sự gửi/nhận; gRPC dùng cùng generated encoder mà stub dùng, lưu bytes/hex/base64 tại boundary. Đây không phải packet capture.
- Không tính HTTP headers, HTTP/2 frames, gRPC prefix 5 byte hoặc compression. JSON body không được đem so với tổng wire gRPC.
- Đối chiếu REST và v1 trước; v2 có field mới nên báo riêng. Proto v1 thiếu hàng có reply **0 byte** vì `false` và chuỗi rỗng là default; gRPC trên wire vẫn có prefix/header/status.
- Mỗi mẫu normal có một warm-up bằng SKU không tồn tại trên cùng process để mở kết nối mà không đổi tồn A1. Sau đó đo một request business. Không đo startup; duration là browser HTTP API end-to-end từ Node client local. UI duration là fetch của browser, tách khỏi benchmark.
- Năm mẫu local không đủ kết luận throughput hoặc hiệu năng production. Payload nhỏ hơn không tự chứng minh latency tốt hơn.
- Nếu case không đạt, vẫn lưu response/log/checks và exit code khác 0; không điền số kỳ vọng thành evidence.

## Kết quả đã chạy và developer experience

Lần `run-2026-10-08T12-32-50.938Z` đạt **101/101 checks**, 30 mẫu normal và 10 case compatibility/fault. Số liệu chi tiết trong report, không thay bằng kết luận của agent.

| Mode / đủ hàng | Request bytes | Reply bytes | Median ms / min–max |
| -------------- | ------------: | ----------: | ------------------- |
| REST           |            25 |          72 | 6.63 / 6.04–12.70   |
| gRPC v1        |             6 |          40 | 4.51 / 4.47–4.84    |
| gRPC v2        |             6 |          42 | 4.65 / 3.25–4.84    |

Quan sát thực tế được ghi trong [DEVELOPER_EXPERIENCE.md](DEVELOPER_EXPERIENCE.md). Hướng dẫn trình bày và demo ở [PRESENTATION.md](PRESENTATION.md).

Các service dùng plaintext trên loopback và dữ liệu giả; chưa có TLS/auth, database, persistence, multi-replica, idempotency hoặc compensating transaction. Nếu giữ hàng xong nhưng Order chết trước tạo đơn, bài này chưa thu hồi reservation. Đây là giới hạn của lab, cần bổ sung trước triển khai thực tế.
