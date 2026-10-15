# Trình bày Block 3 — Problem / Solution / Demo / Evidence / Trade-off

## 1. Problem

Browser và bên thứ ba tự quyết lịch cập nhật; không thể yêu cầu họ đổi API vì Inventory đổi transport. Order/Inventory do nhóm quản lý nhưng phát hành riêng, nên client cũ phải chạy với server mới. Business flow: giữ hàng thành công mới tạo đơn, thiếu hàng trả 409.

## 2. Solution

Browser → Order giữ POST /orders, REST/JSON. Order → Inventory chuyển POST /inventory/reservations sang unary Inventory.Reserve. Dùng Node/TypeScript, grpc-js, schema/code sinh từ proto. Thiếu hàng dùng reply reserved=false; deadline và unavailable được Order ánh xạ 504/503. v2 thêm optional available tag3, không đổi tag/type/nghĩa cũ.

## 3. Demo thật

Dừng chế độ trước khi chạy chế độ tiếp theo. Mỗi lần khởi động fixture reset A1=10.

1. `npm run demo -- --mode=rest`: browser đặt 2 →201; sau đó đặt 20 →409. Đọc log REST hai service.
2. `npm run demo -- --mode=grpc-v2`: lặp lại 2/20, status/body vẫn giữ nguyên. Đọc log transport=grpc; available=8 chỉ ở log nội bộ.
3. `npm run demo -- --mode=grpc-v1 --server=v2`: đặt 2 →201. Chỉ rõ clientVersion=v1, serverVersion=v2 và hash khớp manifest cũ; không build lại client.
4. `npm run demo -- --mode=grpc-v2 --server=v1`: đặt 2 →201; log availablePresent=false / unknown.
5. Restart grpc-v2, đặt 10 ngay khi fixture mới →201; log availablePresent=true / available=0. Phân biệt 0 với vắng.
6. `INVENTORY_DELAY_MS=1500 npm run demo -- --mode=grpc-v2`: đặt hàng →504 trong khoảng 500ms. Dừng demo; `npm run evidence` chạy cả bài kiểm chứng Inventory tắt →503 bằng cách dừng process thật.

Không thay live demo bằng ảnh code. UI screenshots là evidence bổ sung.

## 4. Evidence

Mở report được trỏ bởi evidence/latest.json. Đối chiếu snapshots sau khi chỉ chuẩn hóa orderId; nối log bằng requestId. Kiểm tra proto.diff chỉ thêm optional tag3; codegen exit0, manifest v1 có timestamp trước v2. frozen-client-proof.json lưu hash v1 trước/sau. tests còn chạy v1 không có source/proto/node_modules.

Lần chạy ban đầu: 101/101 checks; success request REST25 vs protobuf6 byte; reply REST72 vs v1 protobuf40 byte. v2 reply42 byte vì thêm field. Fault slow504 khoảng508–513ms; stopped503 khoảng9–13ms. Xem raw.json để bảo vệ số liệu, không dùng giá trị minh họa làm evidence.

## 5. Trade-off và câu hỏi phản biện

- Wire-compatible không tự bảo đảm business-compatible: đổi nghĩa quantity hoặc bắt buộc field request mới có thể phá flow dù parse được.
- Deadline quá hạn không chứng minh Reserve chưa commit; không tự retry thao tác ghi khi chưa có idempotency.
- Proto thiếu hàng v1 có message0 byte vì các field default, không phải gRPC wire0 byte.
- gRPC có thêm codegen/version tracking và cần công cụ/log để debug binary. REST browser giữ ổn định và dễ dùng curl/DevTools.
- 5 mẫu local và serialized payload không đủ suy ra throughput, production latency hoặc tổng network bytes.
- In-memory/single-process fixture không thay transaction/persistence; chưa thu hồi reservation khi Order chết sau giữ hàng.
