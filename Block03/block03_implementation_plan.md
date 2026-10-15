# Block 3 — Kế hoạch triển khai REST và gRPC

> Các quyết định được chốt trước khi hiện thực gRPC. Tài liệu này được sắp xếp lại để dễ đọc; các quyết định kỹ thuật giữ nguyên.

## 1. Mục tiêu và công nghệ

Giữ nguyên API mà browser sử dụng khi chuyển giao tiếp Order → Inventory từ REST sang gRPC. Chứng minh client cũ vẫn làm việc được với server mới bằng kết quả chạy thực tế.

| Thành phần         | Công nghệ / cấu hình                                        |
| ------------------ | ----------------------------------------------------------- |
| Backend            | Node.js + TypeScript                                        |
| REST và validation | Express + Zod                                               |
| gRPC               | `@grpc/grpc-js`, unary RPC                                  |
| Codegen            | `protoc` + `ts-proto`, `outputServices=grpc-js`, `env=node` |
| Browser            | HTML/CSS/JavaScript, gọi `POST /orders`                     |
| Order API          | Process riêng, loopback, cổng 8080                          |
| Inventory          | Process riêng, loopback, cổng 9090                          |
| Fixture            | Trong bộ nhớ, `A1 = 10`; restart để reset                   |

Không dùng Go, database, streaming, gRPC-Web, cloud deployment hoặc tự động retry thao tác giữ hàng.

## 2. Contract của API ngoài

### Request

```http
POST /orders
Content-Type: application/json
```

```json
{
  "sku": "A1",
  "quantity": 2
}
```

- `sku` không rỗng; SKU không có trong fixture có tồn kho bằng 0.
- `quantity` là số nguyên dương, tối đa `2147483647`.
- Chỉ tạo order khi Inventory giữ hàng thành công.

### Response

Đủ hàng trả HTTP **201**:

```json
{
  "orderId": "…",
  "sku": "A1",
  "quantity": 2,
  "status": "created"
}
```

Lỗi có dạng `{ "error": { "code": "…", "message": "…" } }`:

| HTTP | Code                    | Message                 |
| ---- | ----------------------- | ----------------------- |
| 409  | `INSUFFICIENT_STOCK`    | Insufficient stock      |
| 400  | `INVALID_ARGUMENT`      | Invalid sku or quantity |
| 504  | `INVENTORY_TIMEOUT`     | Inventory timed out     |
| 503  | `INVENTORY_UNAVAILABLE` | Inventory unavailable   |
| 500  | `INTERNAL_ERROR`        | Internal error          |

Snapshot giữ response gốc; bản đối chiếu chỉ chuẩn hóa `orderId`. Không đưa field nội bộ mới vào response browser.

## 3. Giao tiếp nội bộ và schema

Baseline dùng `POST /inventory/reservations`. Sau chuyển đổi, dùng RPC `inventory.Inventory/Reserve`.

### Proto v1

```proto
syntax = "proto3";
package inventory;

service Inventory {
  rpc Reserve(ReserveRequest) returns (ReserveReply);
}

message ReserveRequest {
  string sku = 1;
  int32 quantity = 2;
}

message ReserveReply {
  bool reserved = 1;
  string reservation_id = 2;
}
```

Thiếu hàng là RPC thành công với `reserved = false` và reservation ID rỗng. Order ánh xạ kết quả này thành HTTP 409.

### Field thêm ở v2

Chỉ thêm field sau vào `ReserveReply`:

```proto
optional int32 available = 3;
```

- Thành công: số hàng còn lại sau khi giữ hàng.
- Thiếu hàng: tồn kho hiện tại.
- Server v2 đặt field kể cả khi bằng 0.
- Client mới kiểm tra presence: `undefined` nghĩa là chưa biết, không phải 0.
- Giữ nguyên wire package, RPC, tag, kiểu và nghĩa của các field cũ.

### Deadline và ánh xạ lỗi

| Chính sách                   | Quyết định                |
| ---------------------------- | ------------------------- |
| REST timeout / gRPC deadline | 500 ms                    |
| Inventory chậm               | Chờ 1.500 ms trước commit |
| Retry                        | Không retry Reserve       |
| `INVALID_ARGUMENT`           | HTTP 400                  |
| `DEADLINE_EXCEEDED`          | HTTP 504                  |
| `UNAVAILABLE`                | HTTP 503                  |
| Lỗi ngoài dự kiến            | HTTP 500                  |

Kiểm tra cancellation trước khi cập nhật tồn kho. Phần kiểm tra/trừ tồn kho chạy đồng bộ, không có `await` giữa hai bước.

## 4. Trình tự triển khai và chứng minh tương thích

1. Hiện thực REST và thu baseline cho đường đủ hàng/thiếu hàng.
2. Generate và build v1.
3. Đóng băng artifact Order v1 cùng SHA-256, proto, generated code, lockfile và build metadata **trước khi tạo v2**. Artifact chứa stub v1 và không đọc proto/source khi chạy.
4. Thêm field tag 3, generate và build v2 trong thư mục riêng. Không ghi đè hoặc build lại artifact v1.
5. Chạy artifact v1 giữ nguyên với server v2 qua `POST /orders`.
6. Chạy v2 → v2: đọc `available = 8` và `available = 0`.
7. Chạy v2 → v1: xác nhận field vắng được xử lý là `unknown`.
8. Lưu output codegen, proto diff và hash trước/sau.

## 5. Kiểm thử và đo lường

### Bốn tổ hợp phiên bản để demo và kiểm thử

`--mode=grpc-v1|grpc-v2` chọn phiên bản **Order API (gRPC client)**; `--server=v1|v2` chọn phiên bản **Inventory (gRPC server)**. Browser vẫn dùng REST/JSON trong tất cả trường hợp. Nếu bỏ `--server`, Inventory mặc định cùng phiên bản với Order API.

| Order API | Inventory | Lệnh                                         | Điều cần quan sát                                                |
| --------- | --------- | -------------------------------------------- | ---------------------------------------------------------------- |
| v1        | v1        | `npm run demo -- --mode=grpc-v1 --server=v1` | Baseline gRPC; đủ hàng 201, thiếu hàng 409                       |
| v1        | v2        | `npm run demo -- --mode=grpc-v1 --server=v2` | Client cũ giữ nguyên artifact/hash vẫn đặt hàng được             |
| v2        | v2        | `npm run demo -- --mode=grpc-v2 --server=v2` | Log đọc được available=8 hoặc available=0                        |
| v2        | v1        | `npm run demo -- --mode=grpc-v2 --server=v1` | Log availablePresent=false, available=unknown; vẫn đặt hàng được |

Chạy từng tổ hợp riêng, nhấn **Ctrl+C** trước khi đổi. Restart reset tồn kho `A1=10`; đặt 2 để kiểm tra thành công, đặt 20 để kiểm tra thiếu hàng. Muốn quan sát `available=0`, restart rồi đặt 10 ngay từ đầu. `npm test` và `npm run evidence` kiểm tra cả bốn tổ hợp; field mới chỉ xuất hiện trong log nội bộ, không thêm vào response browser.

### Các tình huống nghiệm thu

| Tình huống               | Kết quả cần kiểm tra                 |
| ------------------------ | ------------------------------------ |
| Đủ hàng, quantity 2      | HTTP 201; contract giống baseline    |
| Thiếu hàng, quantity 20  | HTTP 409; không tạo order            |
| Input sai                | HTTP 400                             |
| SKU không tồn tại        | Thiếu hàng                           |
| Giữ hàng đồng thời       | Không bán vượt tồn                   |
| Inventory chậm           | HTTP 504 trong dưới 2 giây           |
| Inventory dừng           | HTTP 503 trong dưới 2 giây           |
| Client v1 → server v2    | Hoàn tất flow, hash client không đổi |
| Client v2 → server v2/v1 | Phân biệt giá trị 8, 0 và field vắng |

Reset process cho từng case. Kiểm tra fault ở cả REST và gRPC.

### Log và phép đo

- Log có timestamp, request ID, transport, operation, version, status và duration; request ID nối được hai service.
- Đo **serialized request/reply message bytes**: JSON UTF-8 và bytes từ generated Protobuf serializer.
- Không tính HTTP headers/framing hoặc tiền tố gRPC.
- So REST với v1; báo v2 riêng vì thêm field.
- Một warm-up và 5 mẫu đo cho mỗi mode/case bình thường; lưu raw results, median, min và max.
- Giữ lại các kết quả không đạt; không tạo evidence thành công từ số kỳ vọng.

## 6. Lệnh chạy và sản phẩm

```sh
npm ci
npm run generate:v1
npm run build:v1
npm run generate:v2
npm run build:v2
npm run typecheck
npm test
npm run evidence
```

Chọn một chế độ demo; dừng chế độ hiện tại trước khi đổi:

```sh
npm run demo -- --mode=rest
npm run demo -- --mode=grpc-v1
npm run demo -- --mode=grpc-v2
```

Launcher chỉ dừng process do nó tạo và báo lỗi khi cổng bị chiếm. UI có form đặt hàng, hiển thị mode, status, body và duration; mode được chọn khi khởi động.

Sản phẩm gồm README, OpenAPI, plan, codegen output, snapshots, logs, compatibility/hash proof, fault results, bảng payload/latency và developer experience quan sát thực tế. Evidence có timestamp. Trình bày theo **Problem → Solution → Demo → Evidence → Trade-off**.

## 7. Giới hạn và mặc định

- Plaintext chỉ trên localhost; dùng dữ liệu giả.
- Timeout không chứng minh thao tác từ xa chưa commit trong hệ thống thật.
- Idempotency nằm ngoài phạm vi lab.
- Ưu tiên hành vi và evidence bắt buộc trước việc hoàn thiện giao diện trong thời lượng thực hành đề xuất 65 phút.
