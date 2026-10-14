# Báo cáo bài tập Block 3: REST và gRPC

**Giải thích các quyết định thiết kế và kết quả nghiệm thu**

- **Môn học:** Web Nâng Cao
- **Đơn vị:** Đại học Khoa học Tự nhiên - ĐHQG TP.HCM (HCMUS)
- **Thời gian:** Tháng 10/2026

---

## 1. Snapshot status và body của API ngoài trước và sau

Contract của API ngoài (`POST /orders`) được bảo đảm giữ nguyên hoàn toàn cả về HTTP status lẫn response body ở cả hai kịch bản nghiệp vụ: **đủ hàng** và **thiếu hàng**.

### 1.1. Đường đủ hàng (`sku: "A1", quantity: 2`)
- **Trước (REST Baseline):** Trả về HTTP `201 Created`.
- **Sau (gRPC v2):** Trả về HTTP `201 Created`.
- **Response Body chuẩn hóa:**
```json
{
  "orderId": "<dynamic-uuid>",
  "sku": "A1",
  "quantity": 2,
  "status": "created"
}
```

| Trước (REST Baseline) | Sau (gRPC v2) |
| :---: | :---: |
| ![REST Đủ hàng](report_images/Truoc_Du.png) | ![gRPC Đủ hàng](report_images/Sau_Du.png) |

### 1.2. Đường thiếu hàng (`sku: "A1", quantity: 20`)
- **Trước (REST Baseline):** Trả về HTTP `409 Conflict`.
- **Sau (gRPC v2):** Trả về HTTP `409 Conflict`.
- **Response Body:**
```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Insufficient stock"
  }
}
```

| Trước (REST Baseline) | Sau (gRPC v2) |
| :---: | :---: |
| ![REST Thiếu hàng](report_images/Truoc_Thieu.png) | ![gRPC Thiếu hàng](report_images/Sau_Thieu.png) |

> **Nhận xét:** Browser và bên thứ ba không nhận thấy bất kỳ sự thay đổi nào về URL (`/orders`), method (`POST`), mã trạng thái (201 / 409) hay cấu trúc JSON trả về. Mọi trường nội bộ mới (`available`) hoàn toàn không rò rỉ ra public contract.

---

## 2. Log của Order API và Inventory cho thấy lời gọi nội bộ

Giao tiếp nội bộ giữa Order API và Inventory Service được ghi nhận chi tiết qua log hai đầu, minh chứng sự thay đổi từ giao thức văn bản REST/JSON sang giao thức nhị phân gRPC/Protobuf:

### 2.1. Lời gọi nội bộ REST (Baseline)
- **Order API:** Gửi `POST /inventory/reservations` với body JSON 25 bytes `{"sku":"A1","quantity":2}`.
- **Inventory Service:** Nhận JSON 25 bytes, xử lý giữ hàng và trả về JSON 200 (72 bytes: `{"reserved":true,"reservationId":"..."}`).
- **Order API:** Nhận và giải mã JSON 72 bytes.

![Log nội bộ REST](report_images/Internal_Log_REST.png)

### 2.2. Lời gọi nội bộ gRPC (Sau chuyển đổi)
- **Order API:** Tạo stub và gọi RPC `Reserve` qua gRPC unary. Message serialized nhị phân chỉ **6 bytes** (hex: `0a0241311014` cho SKU A1, qty 20).
- **Inventory Service:** Nhận payload nhị phân 6 bytes, thực thi service và trả về `ReserveReply` với status `OK`. Khi thiếu hàng và có trường mới `available = 8`, payload phản hồi chỉ mất **2 bytes** (hex: `1808`, varint tag 3; các trường tag 1 và tag 2 mang giá trị default nên Protobuf tối ưu không ghi byte nào).
- **Order API:** Client gRPC v2 giải mã response, đọc được `available: 8` qua cơ chế field presence.

![Log nội bộ gRPC](report_images/Internal_Log_gRPC.png)

> **Nhận xét:** Bằng chứng log trực tiếp chứng minh giao tiếp chặng trong đã chuyển đổi thành công sang gRPC, giảm mạnh kích thước serialized message (6 bytes so với 25 bytes cho request).

---

## 3. Diff proto trước và sau khi thêm field, cùng output sinh code

### 3.1. So sánh schema Protobuf (v1 vs v2)

| Proto v1 ban đầu (`proto/v1/inventory.proto`) | Proto v2 tiến hóa (`proto/v2/inventory.proto`) |
| :---: | :---: |
| ![Proto v1](report_images/Proto_1.png) | ![Proto v2](report_images/Proto_2.png) |

**Unified Diff giữa hai phiên bản proto:**
```protobuf
--- proto/v1/inventory.proto
+++ proto/v2/inventory.proto
@@ -10,4 +10,5 @@
 message ReserveReply {
   bool reserved = 1;
   string reservation_id = 2;
+  optional int32 available = 3;
 }
```

- **Quy tắc tuân thủ:**
  1. Giữ nguyên wire package (`inventory`), service (`Inventory`), RPC (`Reserve`) và message request.
  2. Các field cũ `reserved` (tag 1, bool) và `reservation_id` (tag 2, string) giữ nguyên tag số, kiểu dữ liệu và ngữ nghĩa.
  3. Field mới `available` sử dụng tag số mới (`3`) chưa từng được sử dụng.
  4. Sử dụng từ khóa `optional` để kích hoạt **field presence** trong proto3 (tránh nhầm lẫn giữa giá trị mặc định 0 và việc field không được gửi).

### 3.2. Output của bước sinh code (Codegen Output)

Nhóm sử dụng script `scripts/generate.ts` thực thi compiler chính thức:
- **Lệnh sinh code v1:**
  ```sh
  npm run generate:v1
  # Thực thi: protoc --plugin=protoc-gen-ts_proto ... --ts_proto_out=generated/v1 --proto_path=proto/v1 inventory.proto
  ```
- **Lệnh sinh code v2:**
  ```sh
  npm run generate:v2
  # Thực thi: protoc --plugin=protoc-gen-ts_proto ... --ts_proto_out=generated/v2 --proto_path=proto/v2 inventory.proto
  ```

**Metadata ghi nhận từ `evidence/codegen/`:**
```json
{
  "compiler": "libprotoc 36.2",
  "plugin": "ts-proto",
  "options": "outputServices=grpc-js,env=node,esModuleInterop=true",
  "exitCode": 0,
  "stdout": "",
  "stderr": ""
}
```
Code TypeScript sinh ra trong `generated/v1/inventory.ts` và `generated/v2/inventory.ts` hoàn toàn không có lỗi, hỗ trợ đầy đủ type-checking và stubs gRPC unary.

## 4. Chứng minh client cũ tương thích với server mới (Old-client proof)

### 4.1. Kết quả chạy thực tế trên giao diện UI
![Old Client gọi New Server](report_images/Old_Client_New_Server.png)

- Khi khởi chạy hệ thống ở chế độ **Order API (gRPC v1 - client cũ)** kết nối sang **Inventory Service (gRPC v2 - server mới có `available`)**:
  ```sh
  npm run demo -- --mode=grpc-v1 --server=v2
  ```
- Thao tác gửi đặt 2 sản phẩm SKU `A1`. Kết quả nhận về HTTP `201 Created` hoàn toàn thành công (`orderId: 3353e5e1-137a-4a7b-81eb-ebc497355280`, thời gian 220.8 ms). Hệ thống tạo đơn bình thường, giao tiếp gRPC không hề bị gián đoạn hay phát sinh lỗi tương thích schema.

### 4.2. Cơ chế Protocol Buffers (Bỏ qua Unknown Fields)
- Wire format của Protobuf mã hóa dữ liệu thành chuỗi các cặp nhị phân `(tag, wire type, value)`.
- Server v2 mã hóa trường mới `available = 8` thành tag số 3, wire type 0 (varint), giá trị 8 (tức 2 byte hex `18 08`).
- Client v1 chỉ biết tag 1 (`reserved`) và tag 2 (`reservation_id`), nên coi tag 3 là **unknown field**.
- Parser của Protobuf tự động bỏ qua unknown field mà không ném ngoại lệ hay dừng luồng xử lý. Trên đường truyền mạng, Client v1 thực sự nhận toàn bộ gói tin **42 bytes** từ Server v2; parser giải mã đầy đủ `reserved = true` và `reservation_id`. Con số **40 bytes** ghi nhận trong log client là kích thước sau khi re-encode lại các trường mà client v1 nhận biết được (`encodeReply(protoV1, reply)`), xác nhận 2 bytes của tag 3 đã được bỏ qua an toàn và tạo đơn thành công.

### 4.3. Mã băm SHA-256 đóng băng Client v1
Để bảo đảm tính khách quan và chứng minh client v1 không bị chỉnh sửa hay build lại để thích ứng với server v2:
- Artifact Client v1 được `esbuild` đóng gói thành file CommonJS độc lập: [`artifacts/v1/order.cjs`](artifacts/v1/order.cjs).
- Mã băm SHA-256 cố định được niêm phong trong [`artifacts/v1/manifest.json`](artifacts/v1/manifest.json) từ ngày **08/10/2026** (trước khi proto v2 được tạo ngày 12/10/2026):
  ```text
  8591f10e4554a116e1bf8eb36826c566dc30ef5a05e6c1a59905a0a77a5196fd
  ```
- Kiểm tra bằng lệnh hệ thống `Get-FileHash artifacts/v1/order.cjs` (PowerShell) hay `sha256sum` (Linux) đều cho ra kết quả trùng khớp 100%, xác nhận artifact được giữ nguyên vẹn tuyệt đối.

### 4.4. Kiểm thử độc lập trong môi trường cách ly (Isolated Execution)
Trong test tự động cô lập (`tests/acceptance.test.ts`), file `order.cjs` được copy sang một thư mục tạm độc lập (`isolated-v1`), hoàn toàn **không có mã nguồn TypeScript**, **không có file `.proto`**, **không có thư mục `node_modules`**.

Bằng chứng ghi nhận tại `evidence/tests-2026-10-14T10-49-00.139Z/isolated-client-proof.json`:
```json
{
  "timestamp": "2026-10-14T10:49:18.927Z",
  "isolatedDirectoryContents": ["order.cjs"],
  "sha256": "8591f10e4554a116e1bf8eb36826c566dc30ef5a05e6c1a59905a0a77a5196fd",
  "sourceAvailable": false,
  "protoAvailable": false,
  "nodeModulesAvailable": false,
  "serverVersion": "v2",
  "reply": {
    "status": 201,
    "body": {
      "orderId": "96964241-2af2-4929-9199-8c5a54029b4d",
      "sku": "A1",
      "quantity": 2,
      "status": "created"
    }
  }
}
```

### 4.5. Đối chiếu Log nội bộ hai đầu (Log Correlation)
Trích xuất log correlated qua cùng một `requestId` giữa Client v1 và Server v2 (`evidence/tests-2026-10-14T10-49-00.139Z/isolated-v1/`):
```json
// Order API (Client v1) log
{"timestamp":"2026-10-14T10:49:18.918Z","service":"order","requestId":"3d42a5ea-6381-4ba2-8044-85ce91448a11","event":"inventory-call","operation":"Reserve","transport":"grpc","clientVersion":"v1","clientArtifactSha256":"8591f10e4554a116e1bf8eb36826c566dc30ef5a05e6c1a59905a0a77a5196fd","status":"OK","reserved":true,"availablePresent":false,"available":"unknown","response":{"bytes":40},"durationMs":51.9}

// Inventory Service (Server v2) log
{"timestamp":"2026-10-14T10:49:18.911Z","service":"inventory","requestId":"3d42a5ea-6381-4ba2-8044-85ce91448a11","transport":"grpc","operation":"Reserve","serverVersion":"v2","clientVersion":"v1","clientArtifactSha256":"8591f10e4554a116e1bf8eb36826c566dc30ef5a05e6c1a59905a0a77a5196fd","status":"OK","result":"reserved","available":8,"response":{"bytes":42},"durationMs":13.9}
```
- Phía Client v1: Nhận toàn bộ thông điệp 42 bytes qua mạng, parser bỏ qua trường lạ tag 3 (`available = 8`). Log client ghi nhận `"response": {"bytes": 40}` vì hàm đo lường `src/order.ts` re-encode lại đối tượng đã giải mã theo schema v1 (chỉ gồm `reserved` và `reservation_id`), xác thực client v1 xử lý đúng đắn và đặt hàng HTTP 201 thành công.
- Phía Server v2: Ghi nhận `serverVersion: "v2"`, nhận diện đúng client kết nối là `clientVersion: "v1"`, gửi payload 42 bytes (gồm cả tag 3 mang `available: 8`).

---

## 5. Xử lý trường không đọc được khi client v2 gọi server v1 (Field presence)

### 5.1. Cách nhóm đã triển khai

Nhóm dùng **field presence** của Protobuf (từ khóa `optional` trong proto3, hỗ trợ chính thức từ protoc 3.15) và kiểm tra `undefined` trong TypeScript.

```protobuf
// proto/v2/inventory.proto
syntax = "proto3";
package inventory;

message ReserveReply {
  bool reserved = 1;
  string reservation_id = 2;
  optional int32 available = 3; // optional bật field presence
}
```

```typescript
// src/order.ts (Client v2)
const reply = await inventoryClient.reserve({ sku, quantity });
const availablePresent = reply.available !== undefined;
const available = availablePresent ? reply.available : 'unknown';

log({
  event: 'inventory-call',
  availablePresent,
  available, // số nguyên (kể cả 0) hoặc chuỗi "unknown"
});
```

#### Cơ chế hoạt động: Client v2 ↔ Server v1 (server cũ không gửi tag 3)

- Server v1 chỉ gửi tag 1 và tag 2.
- Nhờ `optional`, trường `available` có kiểu `number | undefined` trong code sinh ra, và parser để nó là `undefined`.
- Client v2 phân biệt được 3 trạng thái:
  1. `available = 8`: còn 8 sản phẩm trong kho.
  2. `available = 0`: kho thực sự hết hàng.
  3. `available = "unknown"` (`availablePresent: false`): server v1 không có tính năng báo tồn kho.

### 5.2. Các phương án thay thế

| Phương án | Cách thực hiện | Ưu điểm | Nhược điểm / rủi ro |
| :--- | :--- | :--- | :--- |
| **Của nhóm: `optional int32`** | Dùng từ khóa `optional` của proto3. | Chuẩn từ protoc 3.15, không cần message phụ, phân biệt rõ `0` và vắng mặt. Giá trị `0` vẫn được ghi (2 bytes). | Cần `protoc >= 3.15`. |
| **Alt 1: Wrapper type (`Int32Value`)** | `google.protobuf.Int32Value available = 3;` | Có presence trên protoc cũ hơn 3.15. | Thêm sub-message nên payload lớn hơn (4 bytes so với 2 bytes khi giá trị khác 0) và phải import thêm. Một số generator (như `ts-proto`) tự unwrap thành `number \| undefined`, nên phần truy cập code không phải lúc nào cũng phức tạp hơn. |
| **Alt 2: Sentinel value** | `int32 available = 3;` và quy ước `-1` là "vắng". | Đơn giản, không cần cấu hình thêm. | Anti-pattern: dễ sinh bug nếu tầng nghiệp vụ quên kiểm tra, không áp dụng được với kiểu không dấu như `uint32`. |
| **Alt 3: Không dùng `optional`** | `int32 available = 3;` thông thường. | Không cần từ khóa phụ. | Sai ngữ nghĩa: khi server v1 không gửi, client đọc ra `0` và hiểu nhầm là "hết hàng". |
| **Alt 4: Tách RPC mới (`ReserveV2`)** | Thêm `rpc ReserveV2(...) returns (ReserveReplyV2);` | Tách hẳn contract cũ và mới. | Trùng lặp code ở cả client và server, tăng chi phí bảo trì, đi ngược nguyên tắc tiến hóa schema tương thích. |

### 5.3. Lý do chọn

`optional int32 available = 3` giải quyết đúng vấn đề lẫn lộn giữa "vắng mặt" và "giá trị mặc định", không cần message phụ, giữ code gọn và type-safe, và là cách chuẩn trong hệ sinh thái gRPC hiện nay.

---

## 6. Chiến thuật triển khai gRPC giữa các service

### 6.1. Chiến thuật nhóm chọn: hai ranh giới tách biệt (Order API là edge service)

- **Ranh giới công khai:** giữ REST/JSON (`POST /orders`, cổng 8080).
- **Ranh giới nội bộ:** đổi từ REST (`POST /inventory/reservations`, cổng 9090) sang unary gRPC (`Inventory/Reserve`, cổng 9090).

### 6.2. Các chiến thuật thay thế

| Chiến thuật | Mô tả | Ưu điểm | Nhược điểm / rào cản |
| :--- | :--- | :--- | :--- |
| **Của nhóm: REST ngoài, gRPC trong** | Browser gọi REST vào Order API, Order API gọi gRPC sang Inventory. | Giữ contract ngoài ổn định, kiểm soát lỗi và deadline tại một chỗ, không cần proxy bổ sung. | Order API phải tự ánh xạ lỗi giữa HTTP status và gRPC status. |
| **Alt 1: gRPC-Web / ConnectRPC cho browser** | Browser gọi thẳng backend bằng gRPC-Web hoặc Connect. | Một công nghệ xuyên suốt từ frontend đến backend. | gRPC-Web thường cần proxy (như Envoy) và chỉ hỗ trợ unary và server-streaming. ConnectRPC không bắt buộc Envoy nhưng vẫn cần thư viện client riêng, và đối tác khó thử nhanh bằng `curl` hơn REST thuần. |
| **Alt 2: Transcoding (grpc-gateway / Envoy gRPC-JSON transcoder)** | Chỉ viết service gRPC, proxy tự dịch REST sang RPC. | Không phải viết controller REST thủ công. | Thêm hạ tầng proxy; khó chèn logic tổng hợp hoặc xử lý lỗi nghiệp vụ ở tầng giữa. |
| **Alt 3: Service mesh (Istio / Linkerd)** | Sidecar proxy quản lý lưu lượng giữa các service. | Có sẵn mTLS, retry, metrics, tracing mà không sửa code. | Nặng, cần Kubernetes. Mesh **không** tự chuyển REST/JSON sang gRPC/Protobuf, nên không thay được việc đổi giao thức. |
| **Alt 4: Server hai giao thức** | Inventory mở cả cổng REST (9090) và cổng gRPC (9091). | Tương thích ngược khi chuyển dần. | Hai bộ router/controller cần duy trì và kiểm thử, bề mặt tấn công lớn hơn. |

### 6.3. Lý do chọn

1. **Tách trách nhiệm:** consumer bên ngoài cần REST/JSON phổ biến, dễ gọi. Giao tiếp nội bộ nhóm tự kiểm soát nên dùng gRPC để có serialization gọn và deadline rõ ràng.
2. **Che giấu hạ tầng:** đổi giao thức nội bộ không làm thay đổi contract với bên ngoài (browser không bị breaking change).

---

## 7. Triển khai gRPC bằng sinh code

### 7.1. Cách nhóm chọn: sinh code tĩnh

- Dùng `libprotoc 36.2` kết hợp plugin `ts-proto`.
- Code TypeScript được sinh ra trong `generated/v1/` và `generated/v2/`.
- `esbuild` đóng gói code, stubs và dependencies thành một artifact CommonJS ([`artifacts/v1/order.cjs`](artifacts/v1/order.cjs)), kèm mã băm SHA-256 cố định trước khi triển khai v2:
  `8591f10e4554a116e1bf8eb36826c566dc30ef5a05e6c1a59905a0a77a5196fd` (lưu tại `artifacts/v1/manifest.json`). Mã băm này được bảo đảm giữ nguyên 100% trước và sau khi sinh code hay xây dựng v2.

```sh
npm run generate:v1   # Sinh code TypeScript từ proto/v1
npm run build:v1      # Đóng gói và đóng băng artifact v1 bằng esbuild
npm run generate:v2   # Sinh code TypeScript từ proto/v2
npm run build:v2      # Đóng gói artifact v2
```

### 7.2. Các phương án thay thế

| Phương pháp | Cơ chế | Ưu điểm | Nhược điểm / hạn chế |
| :--- | :--- | :--- | :--- |
| **Của nhóm: static codegen (`protoc` + `ts-proto`)** | Sinh `.ts` trước khi build. | Type-safe, bắt lỗi lúc compile. Chi phí khởi động không đáng kể. Artifact chạy độc lập, không cần file `.proto`. | Cần cài `protoc` và plugin trong chuỗi build. |
| **Alt 1: Dynamic loading (`@grpc/proto-loader`)** | Parse `.proto` lúc chạy: `protoLoader.loadSync(...)`. | Không cần bước build `protoc`, sửa proto là có hiệu lực ngay. | Mặc định kết quả là object tổng quát (kiểu `any`), dễ sai tên trường. Có thể sinh type bằng `proto-loader-gen-types`, nhưng vẫn thêm một bước build. Tốn thời gian parse lúc khởi động. Muốn đóng băng artifact phải nhúng `.proto` hoặc descriptor JSON vào bundle, phức tạp hơn nhiều so với codegen. |
| **Alt 2: Server reflection** | Client lấy service descriptor từ server qua mạng. | Client không cần giữ `.proto` trong repo. | Phụ thuộc mạng và server bật reflection (lộ cấu trúc API nếu bật ở production), khởi động chậm hơn, không có type-safety lúc compile. |
| **Alt 3: Code-first (decorator)** | Định nghĩa class bằng decorator, framework sinh metadata. | Không phải học cú pháp `.proto` trong một số framework. | Phụ thuộc framework. Lưu ý: NestJS gRPC vẫn dùng file `.proto` làm nguồn schema, nên đây không phải ví dụ code-first thực sự. Cách tiếp cận code-first khó chia sẻ schema với ngôn ngữ khác (Go, Java, C#), mất lợi thế lớn của gRPC. |

### 7.3. Lý do chọn sinh code tĩnh

1. **Đáp ứng yêu cầu 'client cũ không build lại'**: Đề bài yêu cầu chứng minh client v1 build từ proto cũ (chưa build lại) vẫn hoàn tất flow với server v2. Để chứng minh điều này một cách tuyệt đối, nhóm đã đóng gói client v1 thành artifact độc lập (chạy được trong môi trường không cần .proto, mã nguồn hay node_modules). Sinh code tĩnh kết hợp bundler là cách tự nhiên và sạch nhất để đóng gói toàn bộ schema/stub vào artifact."
2. **Type-safety lúc compile:** `ts-proto` sinh interface TypeScript, nên sai kiểu hoặc thiếu trường bị `npm run typecheck` chặn ngay.
3. **Hiệu năng:** không phải đọc và parse `.proto` mỗi lần khởi động service.

---

## 8. Số liệu và bằng chứng nghiệm thu

### 8.1. Kích thước payload và độ trễ

**Đại lượng đo kích thước:** số byte payload ứng dụng trước khi đóng gói tầng truyền vận (**application payload bytes before transport framing**), tính cho cả hai bên. Cụ thể: REST là số byte UTF-8 của JSON body, gRPC là số byte buffer nhị phân do `encode()` của Protobuf trả về. Các thành phần như HTTP headers, framing HTTP/2 (frame headers, flags, stream identifier) và TCP/IP overhead đều không được tính vào con số này.

| Giao thức / tình huống | Request | Response | Latency median | Latency min–max | Số mẫu | Nhận xét |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **REST, đủ hàng** | 25 bytes | 72 bytes | 29.58 ms | 8.2 – 89.5 ms | 5 | JSON text trong HTTP body |
| **gRPC v1, đủ hàng** | 6 bytes | 40 bytes | 30.32 ms | 8.6 – 91.6 ms | 5 | Request nhỏ hơn 76% so với REST |
| **gRPC v2, đủ hàng** | 6 bytes | 42 bytes | 33.4 ms | 15.5 – 87.5 ms | 5 | Thêm 2 bytes cho tag 3 (`available = 8`) |

#### Ảnh chụp bằng chứng thực nghiệm các mẫu đo (5 mẫu/chế độ)

**1. Chế độ REST (Request: 25 bytes, Response: 72 bytes):**

![REST Mẫu 1 và 2](report_images/REST_1.png)

![REST Mẫu 3 và 4](report_images/REST_2.png)

![REST Mẫu 4 và 5](report_images/REST_3.png)

**2. Chế độ gRPC v1 (Request: 6 bytes, Response: 40 bytes, available vắng):**

![gRPC v1 Mẫu 1 và 2](report_images/V1_1.png)

![gRPC v1 Mẫu 3 và 4](report_images/V1_2.png)

![gRPC v1 Mẫu 4 và 5](report_images/V1_3.png)

**3. Chế độ gRPC v2 (Request: 6 bytes, Response: 42 bytes, available có mặt):**

![gRPC v2 Mẫu 1 và 2](report_images/V2_1.png)

![gRPC v2 Mẫu 3 và 4](report_images/V2_2.png)

![gRPC v2 Mẫu 4 và 5](report_images/V2_3.png)

**Kích thước:**

- Request gRPC nhỏ hơn 76% (6 so với 25 bytes) chủ yếu vì Protobuf dùng tag số thay tên trường và không có ký tự cú pháp JSON (`{}":,`). Mã hóa varint chỉ góp phần nhỏ.
- Response đủ hàng chỉ nhỏ hơn khoảng 44% (40 so với 72 bytes), vì `reservation_id` là chuỗi UUID 36 ký tự và chiếm phần lớn payload ở cả hai giao thức.

**Độ trễ:** các khoảng giá trị của ba nhóm chồng lấn nhau gần như hoàn toàn, và mỗi nhóm có một giá trị lớn bất thường (89.5, 87.5 và 91.6 ms). Median gRPC v1 và median gRPC v2 cao hơn REST khoảng 1 ms và 4ms. Vì vậy với số mẫu này **không thể kết luận giao thức nào nhanh hơn**; chênh lệch nằm trong độ nhiễu của phép đo.

### 8.2. Kiểm thử tương thích (4 tổ hợp)

| Order API (client) | Inventory (server) | Lệnh | Kết quả quan sát |
| :---: | :---: | :--- | :--- |
| **v1** | **v1** | `npm run demo -- --mode=grpc-v1 --server=v1` | Baseline chạy đúng: đủ hàng trả 201, thiếu hàng trả 409. |
| **v1** (cũ) | **v2** (mới) | `npm run demo -- --mode=grpc-v1 --server=v2` | Client giữ nguyên hash SHA-256 vẫn đặt hàng thành công (HTTP 201). Client nhận 42 bytes qua mạng; parser bỏ qua tag 3 và re-encode các trường đã biết thành 40 bytes (đọc đủ tag 1 & 2). *(Xem chi tiết tại [Mục 4](#4-chứng-minh-client-cũ-tương-thích-với-server-mới-old-client-proof))*. |
| **v2** (mới) | **v2** (mới) | `npm run demo -- --mode=grpc-v2 --server=v2` | Client đọc được `available: 8` hoặc `available: 0` (`availablePresent: true`). |
| **v2** (mới) | **v1** (cũ) | `npm run demo -- --mode=grpc-v2 --server=v1` | Client ghi `availablePresent: false`, `available: "unknown"` và vẫn tạo đơn bình thường (HTTP 201). |

---

### 8.3. Xử lý sự cố

| Tình huống | Tham số | HTTP status | Response Body (từ `errorBody` trong mã nguồn) | Thời lượng | Log nội bộ & Cơ chế xử lý |
| :--- | :--- | :---: | :--- | :---: | :--- |
| **Thiếu hàng** | Đặt 20, tồn kho 10 | **409 Conflict** | `{"error":{"code":"INSUFFICIENT_STOCK","message":"Insufficient stock"}}` | ~54.1 ms | Order API: `reserved: false`. Tồn kho giữ nguyên 10, không tạo đơn. |
| **Inventory chậm** | Delay 1500 ms, deadline 500 ms | **504 Gateway Timeout** | `{"error":{"code":"INVENTORY_TIMEOUT","message":"Inventory timed out"}}` | ~513.2 ms | Order ngắt sau 507.4 ms (`DEADLINE_EXCEEDED`). Inventory nhận abort và hủy commit sau 466.8 ms (`CANCELLED`). |
| **Inventory tắt** | Kill tiến trình Inventory | **503 Service Unavailable** | `{"error":{"code":"INVENTORY_UNAVAILABLE","message":"Inventory unavailable"}}` | ~20.1 ms | Order bắt lỗi `UNAVAILABLE` sau 15.3 ms, phản hồi HTTP 503 ngay lập tức, không treo socket. |

#### Chi tiết External Response Body và Correlated Log thực nghiệm

**1. Thiếu hàng (HTTP 409 Conflict):**
- **External Response Body trả về client:**
  ```json
  {
    "error": {
      "code": "INSUFFICIENT_STOCK",
      "message": "Insufficient stock"
    }
  }
  ```
- **Correlated Log thực nghiệm (`evidence/tests-2026-10-14T10-49-00.139Z/6-grpc-v2`):**
  ```json
  // Order API log
  {"sequence":2,"timestamp":"2026-10-14T10:49:04.637Z","service":"order","requestId":"9f140a77-444e-4052-ac06-0d0c73258a95","event":"inventory-call","operation":"Reserve","transport":"grpc","clientVersion":"v2","status":"OK","reserved":false,"available":10,"durationMs":49.34}
  {"sequence":3,"timestamp":"2026-10-14T10:49:04.639Z","service":"order","requestId":"9f140a77-444e-4052-ac06-0d0c73258a95","operation":"CreateOrder","event":"http-response","status":409,"code":"INSUFFICIENT_STOCK","durationMs":54.06}

  // Inventory Service log
  {"sequence":3,"timestamp":"2026-10-14T10:49:04.629Z","service":"inventory","requestId":"9f140a77-444e-4052-ac06-0d0c73258a95","transport":"grpc","operation":"Reserve","serverVersion":"v2","status":"OK","result":"insufficient","available":10,"durationMs":7.31}
  ```

**2. Inventory chậm (HTTP 504 Gateway Timeout):**
- **External Response Body trả về client:**
  ```json
  {
    "error": {
      "code": "INVENTORY_TIMEOUT",
      "message": "Inventory timed out"
    }
  }
  ```
- **Correlated Log thực nghiệm (`evidence/tests-2026-10-14T10-49-00.139Z/21-grpc-v2`):**
  ```json
  // Order API log
  {"sequence":2,"timestamp":"2026-10-14T10:49:16.185Z","service":"order","requestId":"a16004f0-b5c8-426a-bb57-4eedab7a7868","event":"inventory-call","operation":"Reserve","transport":"grpc","clientVersion":"v2","deadlineMs":500,"status":"DEADLINE_EXCEEDED","durationMs":507.37}
  {"sequence":3,"timestamp":"2026-10-14T10:49:16.186Z","service":"order","requestId":"a16004f0-b5c8-426a-bb57-4eedab7a7868","operation":"CreateOrder","event":"http-response","status":504,"code":"INVENTORY_TIMEOUT","durationMs":513.20}

  // Inventory Service log
  {"sequence":3,"timestamp":"2026-10-14T10:49:16.194Z","service":"inventory","requestId":"a16004f0-b5c8-426a-bb57-4eedab7a7868","transport":"grpc","operation":"Reserve","serverVersion":"v2","status":"CANCELLED","result":"cancelled","durationMs":466.78}
  ```

**3. Inventory tắt (HTTP 503 Service Unavailable):**
- **External Response Body trả về client:**
  ```json
  {
    "error": {
      "code": "INVENTORY_UNAVAILABLE",
      "message": "Inventory unavailable"
    }
  }
  ```
- **Correlated Log thực nghiệm (`evidence/tests-2026-10-14T10-49-00.139Z/22-grpc-v2`):**
  ```json
  // Order API log
  {"sequence":2,"timestamp":"2026-10-14T10:49:16.880Z","service":"order","requestId":"6b104058-3362-42d6-8011-6f73146b27c7","event":"inventory-call","operation":"Reserve","transport":"grpc","clientVersion":"v2","deadlineMs":500,"status":"UNAVAILABLE","durationMs":15.28}
  {"sequence":3,"timestamp":"2026-10-14T10:49:16.881Z","service":"order","requestId":"6b104058-3362-42d6-8011-6f73146b27c7","operation":"CreateOrder","event":"http-response","status":503,"code":"INVENTORY_UNAVAILABLE","durationMs":20.08}
  ```

## 9. Developer experience — quan sát từ lần triển khai thực tế

### 9.1. Codegen và build

- Ban đầu cài `grpc-tools` và gọi compiler qua `grpc_tools_node_protoc`. Codegen thất bại với `spawn Unknown system error -86`; kiểm tra binary bằng `file` cho thấy x86_64 trên máy darwin/arm64. Output thất bại được giữ trong `evidence/codegen/failed-grpc-tools-arm64.json`.
- Chuyển sang compiler ARM64 của [Protocol Buffers v36.2](https://github.com/protocolbuffers/protobuf/releases/tag/v36.2). `ts-proto` sinh TypeScript stubs và encode/decode thành công; output gồm command/version/exit code trong `evidence/codegen/v1.json` và `v2.json`.
- npm 11 trên máy yêu cầu approve install scripts cho esbuild/protobufjs. Package ghi allowScripts; dependency được khóa. grpc-tools đã bỏ sau khi thay compiler.
- Typecheck đầu tiên phát hiện `TS2322` ở `scripts/demo.ts`: server version lấy từ CLI là `string | undefined`, không khớp `'v1' | 'v2' | undefined`. Sau validation giá trị CLI, thu hẹp type truyền vào launcher; typecheck sau đó đạt. Không cần thay đổi/built lại artifact client cũ.
- `tsx` CLI gặp sandbox `listen EPERM` khi tạo IPC pipe; các npm scripts dùng `node --import tsx`, tránh IPC của CLI. Chạy tests/service vẫn cần quyền mở cổng loopback của môi trường.

### 9.2. Debug và observability

REST dễ kiểm tra bằng curl, JSON body và HTTP status. Native gRPC có generated types, nhưng payload nhị phân không đọc trực tiếp như JSON; log ứng dụng ghi operation/status/bytes cùng request ID. `grpcurl` nếu dùng cần proto (server trong bài không bật reflection).

Log request ID từ Order xuất hiện ở Inventory qua HTTP header hoặc gRPC metadata. `clientVersion` và hash artifact quan trọng hơn chỉ nhìn URL: trường hợp client cũ dùng server mới vẫn là gRPC nhưng có schema client khác nhau.

Deadline 500ms đo được lỗi HTTP 504 khoảng 508–513ms; server slow ghi `cancelled`. Khi runner dừng Inventory, Order trả 503 khoảng 9–13ms, không treo. Cả lỗi nghiệp vụ và lỗi kết nối được ánh xạ ở Order, giữ contract ngoài.

### 9.3. Schema và phát hành riêng

Generated v2 biểu diễn `available?: number | undefined`; encoder kiểm tra `!== undefined`. Các test wire và thực tế xác nhận 0 khác field vắng. v1 không biết field mới nhưng vẫn hoàn tất flow với server v2. Điều đó chứng minh compatibility cho business flow này, không bảo đảm mọi thay đổi schema đều an toàn.

Hai thư mục generated giữ cùng package/RPC wire. esbuild đóng gói client v1 với generated code/dependencies rồi lưu manifest SHA-256 trước khi tạo proto v2. Build script không ghi đè v1. Test chạy artifact một mình trong thư mục tạm không source/proto/node_modules; server v2 chạy process khác.

### 9.4. Trade-off

Có thêm compiler/plugin, generated files và artifact/version tracking so với REST thuần. Cần quản lý lịch phát hành riêng và presence semantics. REST public phù hợp browser; gRPC nội bộ cung cấp contract sinh code và deadline rõ ràng. Các mẫu đo local không đại diện tải lớn; bytes message không bao gồm transport overhead. Chưa xử lý retry/idempotency, persistence hoặc reservation recovery khi Order chết.

