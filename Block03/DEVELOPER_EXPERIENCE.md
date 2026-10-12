# Developer experience — quan sát từ lần triển khai thực tế

## Codegen và build

- Ban đầu cài `grpc-tools` và gọi compiler qua `grpc_tools_node_protoc`. Codegen thất bại với `spawn Unknown system error -86`; kiểm tra binary bằng `file` cho thấy x86_64 trên máy darwin/arm64. Output thất bại được giữ trong `evidence/codegen/failed-grpc-tools-arm64.json`.
- Chuyển sang compiler ARM64 của [Protocol Buffers v36.2](https://github.com/protocolbuffers/protobuf/releases/tag/v36.2). `ts-proto` sinh TypeScript stubs và encode/decode thành công; output gồm command/version/exit code trong `evidence/codegen/v1.json` và `v2.json`.
- npm 11 trên máy yêu cầu approve install scripts cho esbuild/protobufjs. Package ghi allowScripts; dependency được khóa. grpc-tools đã bỏ sau khi thay compiler.
- Typecheck đầu tiên phát hiện `TS2322` ở `scripts/demo.ts`: server version lấy từ CLI là `string | undefined`, không khớp `'v1' | 'v2' | undefined`. Sau validation giá trị CLI, thu hẹp type truyền vào launcher; typecheck sau đó đạt. Không cần thay đổi/built lại artifact client cũ.
- `tsx` CLI gặp sandbox `listen EPERM` khi tạo IPC pipe; các npm scripts dùng `node --import tsx`, tránh IPC của CLI. Chạy tests/service vẫn cần quyền mở cổng loopback của môi trường.

## Debug và observability

REST dễ kiểm tra bằng curl, JSON body và HTTP status. Native gRPC có generated types, nhưng payload nhị phân không đọc trực tiếp như JSON; log ứng dụng ghi operation/status/bytes cùng request ID. `grpcurl` nếu dùng cần proto (server trong bài không bật reflection).

Log request ID từ Order xuất hiện ở Inventory qua HTTP header hoặc gRPC metadata. `clientVersion` và hash artifact quan trọng hơn chỉ nhìn URL: trường hợp client cũ dùng server mới vẫn là gRPC nhưng có schema client khác nhau.

Deadline 500ms đo được lỗi HTTP 504 khoảng 508–513ms; server slow ghi `cancelled`. Khi runner dừng Inventory, Order trả 503 khoảng 9–13ms, không treo. Cả lỗi nghiệp vụ và lỗi kết nối được ánh xạ ở Order, giữ contract ngoài.

## Schema và phát hành riêng

Generated v2 biểu diễn `available?: number | undefined`; encoder kiểm tra `!== undefined`. Các test wire và thực tế xác nhận 0 khác field vắng. v1 không biết field mới nhưng vẫn hoàn tất flow với server v2. Điều đó chứng minh compatibility cho business flow này, không bảo đảm mọi thay đổi schema đều an toàn.

Hai thư mục generated giữ cùng package/RPC wire. esbuild đóng gói client v1 với generated code/dependencies rồi lưu manifest SHA-256 trước khi tạo proto v2. Build script không ghi đè v1. Test chạy artifact một mình trong thư mục tạm không source/proto/node_modules; server v2 chạy process khác.

## Trade-off

Có thêm compiler/plugin, generated files và artifact/version tracking so với REST thuần. Cần quản lý lịch phát hành riêng và presence semantics. REST public phù hợp browser; gRPC nội bộ cung cấp contract sinh code và deadline rõ ràng. Các mẫu đo local không đại diện tải lớn; bytes message không bao gồm transport overhead. Chưa xử lý retry/idempotency, persistence hoặc reservation recovery khi Order chết.
