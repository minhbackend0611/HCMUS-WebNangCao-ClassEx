# Báo cáo nghiệm thu và thiết kế kiến trúc — ShopLite

**Môn học** Web Nâng Cao · **Block 10** Micro frontend và independent deployment

## 1. Tổng quan hệ thống

ShopLite khảo sát cách chia giao diện theo nghiệp vụ để phát hành từng phần độc lập. Kết quả cần chứng minh là Shell có thể đổi một remote qua manifest, xử lý lỗi trong vùng của remote đó và quay lại artifact cũ. Báo cáo đối chiếu [slide bài giảng, mục thực hành 25–29](Micro%20frontend%20v%C3%A0%20independent%20deployment.html), [đề ShopLite mở rộng](De_thuc_hanh_ShopLite.md) và [kế hoạch triển khai](implementation_plan.md).

| Phần | Chức năng | Đường dẫn khi chạy local |
|---|---|---|
| **Lab theo slide** | Shell ghép Catalog React và Cart Angular theo route. Có Cart API, phiên đăng nhập thử với `u1`/`u2`, server tiêm lỗi, cổng kiểm tra artifact và lệnh deploy/rollback. | `/Block10/lab/products?category=tea&page=2` và `/Block10/lab/cart` |
| **Cửa hàng mở rộng** | Catalog React, Cart Angular và Product Detail Vue chạy đồng thời. Người dùng có thể chọn sản phẩm, xem chi tiết và thay đổi số lượng giỏ. | `/Block10/` |
| **Dashboard** | Điều khiển ca lỗi, migration và dữ liệu sản phẩm của phiên demo, đồng thời hiển thị trạng thái và nhật ký Shell. Khi chạy local, Dashboard có thêm mục chọn phiên bản Catalog và Cart cho lab theo slide. | `/Block10/dashboard.html` |

**Hai bộ ca cùng dùng mã H0–F8.** Phần nghiệm thu chính dưới đây dùng định nghĩa trong slide. Các nút cùng tên trên Dashboard thuộc bộ demo mở rộng và có bảng đối chiếu riêng.

## 2. Kiến trúc tổng thể

```mermaid
flowchart LR
    subgraph Demo["Demo ba remote trong trình duyệt"]
        D["Dashboard"] <-->|"BroadcastChannel theo phiên"| S["Shell và event bus"]
        M["Manifest demo"] --> S
        S -->|"import và mount"| C["Catalog · React"]
        S -->|"import và mount"| K["Cart · Angular"]
        S -->|"import và mount"| P["Product Detail · Vue"]
    end
    subgraph Lab["Lab theo slide trên server loopback"]
        LM["Manifest đang phục vụ"] --> LS["Shell · router, phiên và loader"]
        LS -->|"mount theo route"| LC["Catalog hoặc Cart"]
        LC -->|"qua ctx.api"| API["Cart API · giỏ theo người dùng"]
        LS -->|"lỗi và mã lượt"| LOG["Client log và request log"]
        STORE["Artifact theo version"] -->|"G1–G6"| LM
    end
```

**Vòng đời remote.** Shell đọc manifest, chọn URL entry, kiểm version contract, rồi tải ES module bằng `import()`. Remote cung cấp `mount(el, ctx) → { unmount() }`. `ctx` dùng chung giữa các framework và mang các khả năng mà Shell cấp như API, router hoặc event, `AbortSignal`, hàm đăng ký cleanup và hàm báo lỗi. Shell chỉ đưa DOM tạm vào slot khi lượt hiện hành mount thành công. Khi gỡ remote, loader hủy tín hiệu, gỡ listener/timer do lượt đó đăng ký và gọi `unmount()`. [Loader của lab](src/lab/loader.js) · [Loader của demo](src/shell.js)

**Sở hữu dữ liệu.** Trong lab, Shell quản lý URL và thông tin phiên. Cart API đọc giỏ theo danh tính gắn với cookie phiên. Tín hiệu `cart:changed` báo có thay đổi để Cart và badge đọc lại dữ liệu từ API. Trong demo ba remote, Cart giữ số lượng theo ID sản phẩm ổn định và lưu theo phiên demo trong trình duyệt. Khi mount lại, Cart đọc số lượng đã lưu và phát tổng mới cho Shell. Nút đăng nhập ở mục Tài khoản của demo chỉ mô phỏng trạng thái hiển thị. Phân tách giỏ giữa `u1` và `u2` được kiểm ở lab theo slide. [Cart API](scripts/lab-server.mjs) · [Cart của demo](src/remotes/cart.js)

| Event của demo | Luồng | Payload |
|---|---|---|
| `product:selected:v1` | Catalog → Shell/Detail | `{ productId }` |
| `cart:add:v1` | Catalog → Shell → Cart | `{ productId, quantity }` hoặc `{ sku, quantity }` theo giai đoạn migration |
| `cart:updated:v1` | Cart → Shell | `{ count, total }` |

Shell kiểm tra cấu trúc và giá trị payload trước khi chuyển event. Catalog có thể phát event chọn từ cả thẻ sản phẩm. Nút **Thêm vào giỏ** phát event riêng và giữ nguyên sản phẩm đang xem. Dashboard nhận snapshot qua `BroadcastChannel` cùng origin và cùng mã phiên. Bản ghi có remote, version, `attemptId`, phase, mã lỗi và thời gian tính từ khi lượt bắt đầu. Do đó số ms ở dòng dọn một remote đã chạy lâu biểu thị tuổi của lượt tại thời điểm ghi log. [Contract của demo](src/contract.js) · [Phiên dashboard](src/session.js) · [Catalog](src/remotes/catalog.js)

## 3. Các quyết định thiết kế

| Quyết định | Lựa chọn và lý do |
|---|---|
| **1. Khi nào tách** | Tách khi ranh giới nghiệp vụ đủ ổn định, các đội cần phát hành riêng và có người duy trì contract, Shell cùng pipeline. Một nhóm nhỏ thường đổi nhiều chức năng cùng lúc có thể chọn modular monolith để giảm chi phí tích hợp và vận hành. |
| **2. Ranh giới sở hữu** | Catalog sở hữu danh sách và thao tác chọn/thêm, Detail sở hữu phần trình bày chi tiết, Cart sở hữu hành vi giỏ, Shell sở hữu route, phiên, manifest và loader. Các remote dùng API/event đã công bố để tương tác. |
| **3. Cách ghép** | Dùng runtime JavaScript và manifest. Shell chọn phiên bản khi chạy, nên đổi URL của một remote là đủ nếu contract và dependency vẫn tương thích. Các remote cùng chia sẻ bố cục và điều hướng của Shell. |
| **4. Contract giữa Shell và remote** | Chuẩn hóa interface mount/unmount, version và dữ liệu giao tiếp. Lab kiểm `contractMajor` trước import và kiểm lại export sau import. Demo kiểm `contractVersion` và payload event. |
| **5. Shared dependency** | Lab pin `@shop/ds` 3.2.0, runtime React 19.2.0 và Angular 21.0.0 qua Import Map. Demo pin `clsx` 2.1.1 và bundle riêng framework của mỗi remote. Chia sẻ thư viện giảm trùng lặp nhưng đưa việc nâng version vào contract giữa các bên. |
| **6. Design System và gate** | Lab cấp một bản Design System từ Shell, kiểm CSS theo vùng `[data-remote]`. Demo dùng token chung và Shadow DOM. Gate kiểm metadata được sinh khi build, còn test trình duyệt đo computed style để kiểm tra tác động thật. |
| **7. Cô lập lỗi** | Mỗi lần tải có mã lượt và deadline 3 giây. Shell hiện fallback trong slot, kiểm tra lại lượt sau khi tác vụ bất đồng bộ hoàn tất và dọn lượt cũ. Runtime error của remote được báo về Shell qua handler tương ứng. |
| **8. Phát hành độc lập** | Đưa bản build vào thư mục version riêng, kiểm qua gate rồi cập nhật manifest. Giữ bản cũ để rollback. Khi đổi dữ liệu giao tiếp, triển khai theo Expand → Migrate → Contract để phiên bản cũ và mới có thời gian chạy song song. |

### So sánh năm cách ghép trong slide

| Cách ghép | Điểm mạnh | Chi phí trong ShopLite |
|---|---|---|
| **Route-based** | Mỗi route có thể phục vụ từ app riêng, dễ phát hành riêng và cô lập theo document. | Chuyển app thường tải document mới, làm việc giữ header, badge và trạng thái liền mạch phức tạp hơn. |
| **Build-time package** | Tích hợp và giải dependency lúc build, có thể bắt nhiều lỗi sớm. | Để người dùng nhận bản remote mới phải build và phát hành lại Shell. |
| **Runtime composition bằng JavaScript** | Ghép trong một document, hỗ trợ đổi từng entry qua manifest và lười tải theo route. | Shell phải xử lý hợp đồng, tải lỗi, lỗi render, cleanup và CSS trong cùng trang. |
| **Web Components** | Dùng custom element làm interface ghép chuẩn, có thể giới hạn CSS bằng Shadow DOM. | Vẫn cần thống nhất vòng đời và cách truyền dữ liệu. Custom elements dùng registry của trang nên cùng tên có thể xung đột. |
| **iframe** | Document riêng cho từng app, dễ cô lập CSS và nhúng app có sẵn. | Phải phối hợp chiều cao, focus, URL và trao đổi dữ liệu giữa các document. |

Đề mở rộng còn nêu **server-side composition**. Cách này ghép các mảnh HTML ở phía server trước khi trả trang, thuận lợi cho việc hiện HTML sớm và cần một lớp phối hợp render ở server. Trong bài, các lỗi cần quan sát xảy ra ngay khi Shell tải và gắn remote trên trình duyệt. Runtime JavaScript cho phép dùng cùng cơ chế đó để đổi version, thử lỗi và phục hồi từng vùng.

### Loader và quality gate của lab

| Mã | Cách hiện thực và bằng chứng |
|---|---|
| **R1** | Đọc manifest với `cache: 'no-store'` khi khởi động và khi Retry. F1 ghi nhận request manifest thứ hai và request entry mới. |
| **R2** | Chặn major ngoài danh sách hỗ trợ trước `import()`. F4 ghi `INCOMPATIBLE` và không có request đến entry Cart major 2. |
| **R3** | Timer 3 giây bao phủ lượt tải và mount. Khi callback chạy và lượt còn hiện hành, Shell chuyển sang fallback `TIMEOUT`. |
| **R4** | Mỗi lượt giữ một mã và route tại thời điểm bắt đầu. Khi lượt bị thay/hủy, kết quả về muộn bị bỏ với `LATE_IGNORED`. |
| **R5–R6** | Phân loại lỗi tải `LOAD_FAILED`, module sai interface `INVALID_MODULE` và lỗi khi mount `MOUNT_ERROR`. DOM tạm không được gắn khi mount thất bại. |
| **R7** | Chờ `unmount()` của remote cũ trước khi mount remote mới. Test bổ sung ghi đủ thứ tự bắt đầu và hoàn tất unmount. |
| **R8–R9** | Fallback có mã và nút Retry trong slot. Lỗi được gửi về `POST /__log/client` để đối chiếu với request log. |

Gate đọc `shell-meta.json` và `remote-meta.json`. **G1** kiểm artifact và SHA-256, **G2** kiểm major, **G3** kiểm dải dependency, **G4** kiểm thư viện nào bị bundle riêng, **G5** kiểm quyền sở hữu route, **G6** kiểm CSS nằm trong vùng remote. Gate xử lý cả deploy lẫn rollback. Khi từ chối, manifest được giữ nguyên và lý do được ghi vào deploy log. [Loader](src/lab/loader.js) · [Build, gate và cập nhật manifest](scripts/lab-artifacts.mjs)

## 4. Nghiệm thu theo slide 25–29

Các kết quả dưới đây chạy bằng Playwright Chromium trên server loopback. Test gọi `POST /__reset` trước mỗi ca. Ảnh chứng minh trạng thái nhìn thấy trên trình duyệt. Assertion, console và request log trong JSON chứng minh điều kiện đã được kiểm tự động.

| Ca | Thao tác và kỳ vọng | Kết quả quan sát | Kết luận và bằng chứng |
|---|---|---|---|
| **H0** | Đăng nhập `u1`, thêm T-01 ở trang 2 đã lọc, sang Cart rồi Back. Giỏ giữ món, URL và bộ lọc được phục hồi. | Badge là 1, URL trở về `/products?category=tea&page=2`. Mỗi entry Catalog/Cart có đúng một request và console sạch. | **PASS** · [Log](evidence/slide/H0/result.json) · [Ảnh](evidence/slide/H0/final.png) |
| **F1** | Cho entry Catalog trả 404 rồi bỏ fault. Kỳ vọng fallback riêng Catalog và Retry phục hồi được. | Catalog hiện `LOAD_FAILED`, Cart vẫn truy cập được. Khi Retry, Shell đọc lại manifest và entry Catalog trả HTTP 200 qua request mới. | **PASS** · [Request và client log](evidence/slide/F1/result.json) · [Ảnh fallback](evidence/slide/F1/load-failed.png) |
| **F2** | Trì hoãn entry Catalog 10 giây, chuyển Cart ở giây 4. Kỳ vọng timeout quanh giây 3 và bỏ kết quả muộn. | Client ghi `TIMEOUT` ở 3007 ms. Sau khi server trả entry Catalog, client ghi `LATE_IGNORED` và Cart vẫn hiện. | **PASS** · [Timeline](evidence/slide/F2/timeline.json) · [Log](evidence/slide/F2/result.json) |
| **F3** | Catalog 1.5.0 lỗi sau khi tạo một phần DOM. Kỳ vọng slot chỉ còn fallback và Retry. | Slot chỉ chứa `MOUNT_ERROR` và nút Retry. Cart vẫn mount được. | **PASS** · [DOM fallback](evidence/slide/F3/fallback-dom.json) · [Log](evidence/slide/F3/result.json) |
| **F4** | Thử deploy Cart 2.0.0 major 2, rồi chạy với manifest được ép trong lab. Gate và Shell đều phải chặn. | G2 giữ nguyên manifest. Khi ép manifest, Shell hiện `INCOMPATIBLE`, log ghi **0 request** tới entry Cart đó. Catalog vẫn dùng được. | **PASS** · [Manifest và deploy log](evidence/slide/F4/gate.json) · [Request log](evidence/slide/F4/result.json) |
| **F5** | So sánh Cart 1.4.0 đóng riêng DS và Cart 1.4.1 dùng DS của Shell. | G4 từ chối bản lỗi. Khi ép chạy, console ghi `NotSupportedError` do đăng ký trùng `ds-button`. Bản 1.4.1 qua gate, lượt kiểm bản sửa ghi đúng một request tới DS. | **PASS** · [Metadata và gate](evidence/slide/F5/gate.json) · [Console](evidence/slide/F5/result.json) |
| **F6** | So sánh CSS Catalog 1.6.0 và 1.6.1 trước, trong và sau mount. Bản sửa phải giữ style Shell và dọn thẻ style. | G6 từ chối bản lỗi. Khi ép chạy bản lỗi, nút Shell đổi từ 16 px sang 32 px và nền chuyển đỏ. Bản 1.6.1 giữ màu, cỡ chữ và token ở cả ba mốc. Sau unmount còn 0 thẻ style của Catalog. | **PASS** · [Computed style](evidence/slide/F6/computed-style.json) · [Log](evidence/slide/F6/result.json) |
| **F7** | Chạy năm vòng đổi route với Cart 1.5.0 và 1.5.1. Bản sửa phải xử lý event đúng một lần và giữ giỏ riêng theo tài khoản. | Handler chạy **6 lần** ở bản lỗi và **1 lần** ở bản sửa. Back/Forward đúng route. Sau đăng xuất DOM không còn giỏ `u1`, `u2` thấy giỏ riêng có T-02. | **PASS** · [Lifecycle](evidence/slide/F7/lifecycle.json) · [Log](evidence/slide/F7/result.json) |
| **F8** | Deploy Catalog 1.7.0 rồi rollback 1.4.0. So sánh ba tab theo thời điểm mở và kiểm Shell, Cart giữ nguyên. | Ba tab thấy `1.4.0 → 1.7.0 → 1.4.0`. Hash Shell chung, Cart giữ 1.3.0 và deploy log có hai dòng thành công. | **PASS** · [Manifest, hash, lệnh và log](evidence/slide/F8/release.json) · [Request log](evidence/slide/F8/result.json) |

Hai kiểm tra bổ sung xác nhận [R5 chặn module thiếu interface và R7 đợi unmount](evidence/slide/Loader/result.json) cùng [G1/G3/G5 từ chối hash, dependency và route sai](evidence/slide/Gate/checks.json). Xem [mục lục evidence theo slide](evidence/slide/README.md) để mở ảnh theo từng ca.

## 5. Kiểm chứng dashboard và migration

### 5.1. Bộ ca của demo ba remote

| Ca | Kết quả quan sát | Evidence Playwright đã lưu |
|---|---|---|
| **H0** | Chọn sản phẩm cập nhật Detail, thêm và đổi số lượng cập nhật giỏ, giá và badge. Shell phản ánh route Tài khoản và mock auth trên Dashboard. | [PASS](evidence/H0/result.json) |
| **F1** | Entry Cart lỗi HTTP 404. Slot Cart fallback và Retry cho phép hoạt động lại, giỏ đã có được giữ. | [PASS](evidence/F1/result.json) |
| **F2** | Detail quá hạn, log `TIMEOUT` rồi `LATE_RESULT_CLEANED`. Kết quả muộn không thay fallback. | [PASS](evidence/F2/result.json) |
| **F3** | Cart lỗi trong mount sau khi đăng ký `cart:add:v1`. Cleanup được ghi với một callback. Sau Retry, một lần thêm làm badge tăng một. | [PASS](evidence/F3/result.json) |
| **F4** | Catalog đang chạy bị lỗi render và chuyển fallback. Cart còn hoạt động và Detail giữ trạng thái healthy. | [PASS](evidence/F4/result.json) |
| **F5** | Detail bị chặn bởi contract sai, payload thêm giỏ với số lượng 0 bị từ chối và giỏ giữ nguyên. | [PASS, snapshot lần chạy trước](evidence/F5/result.json) |
| **F6** | Lượt mới của Detail `READY` trước khi lượt cũ về muộn. Lượt cũ được cleanup và UI cuối giữ sản phẩm của lượt mới. | [PASS](evidence/F6/result.json) |
| **F7** | Gate chạy trên metadata demo, ghi `GATE_REJECTED` rồi `GATE_PASSED`. Test đo màu xác nhận CSS đưa vào Shadow DOM của Detail giữ nguyên màu Shell và Cart. | [PASS](evidence/F7/result.json) |
| **F8** | Cart `v2-bad` mount rồi lỗi runtime. Sau khi bấm Rollback Cart, tab tải lại, log có `ROLLBACK_RELOADED` và Cart `v1` hoạt động lại. | [PASS](evidence/F8/result.json) |

Snapshot F5 trong `evidence/F5` được lưu ở bản loader kiểm contract sau khi tải module, nên còn response HTTP 200 của entry incompatible. Loader hiện tại kiểm version cấu hình trước `import()`. Lần chạy local sau sửa xác nhận không phát sinh request đó. [Nhánh kiểm tra hiện tại](src/shell.js#L189)

### 5.2. Expand–Migrate–Contract

Mục tiêu là chuyển dữ liệu của `cart:add:v1` từ `productId` sang `sku` mà vẫn có thể nâng từng remote theo thứ tự. `p1` và `DESK-01` cùng chỉ sản phẩm Đèn bàn Orbit.

| Bước | Catalog | Cart | Kết quả kiểm thử tay trên Dashboard |
|---|---|---|---|
| **H0** | `v1` phát `productId` | `v1` hiểu `productId` | Giỏ xuất phát từ 0 món trong phiên test. |
| **Expand** | `v1` giữ cách gửi cũ | `v2` hiểu cả hai dạng | Nút **Thử productId** và **Thử SKU** đều thêm được, giỏ từ 0 lên 2 món, tổng 900.000 đ. |
| **Migrate** | `v2` chuyển sang phát `sku` | `v2` tiếp tục hiểu cả hai | Chỉ Catalog đổi version. Hai nút thử từ Shell tiếp tục hoạt động, giỏ từ 2 lên 4 món, tổng 1.800.000 đ. Test tự động cũng bấm **Thêm vào giỏ** trên Catalog v2 và kiểm event có `sku`. |
| **Contract** | `v2` phát `sku` | `v3` chỉ nhận `sku` | Cart remount vẫn giữ 4 món. Probe `productId` báo `CART_PAYLOAD_UNSUPPORTED` và giỏ giữ nguyên. Probe SKU tăng lên 5 món. Bấm **Thêm vào giỏ** trên Cửa hàng phát event từ Catalog v2 mang `sku: "DESK-01"`, Cart v3 tăng lên **6 món · 2.700.000 đ**. |

Product Detail giữ `v1` xuyên suốt. Nút tick ở bước Contract mô phỏng việc đã đóng cửa sổ rollback về Catalog `v1`. Trước mốc đó, cần giữ Cart `v2` để Catalog cũ vẫn thêm món được nếu quay lại. Dấu hiệu chứng minh producer đã đổi là log có nguồn **Catalog**, ngoài phép thử payload do Shell phát. [Ảnh và log migration tự động](evidence/migration/result.json) · [Assertion](tests/shoplite.spec.js#L250)

### 5.3. Đổi phiên bản lab từ Dashboard local

Mục **Phiên bản lab theo slide** liệt kê 5 phiên bản Catalog và 6 phiên bản Cart. Cột **Manifest lab** cho biết phiên bản server đang phục vụ. Sau khi đổi, bấm **Mở Catalog** hoặc **Mở Cart**, hoặc tải lại tab lab đang mở để Shell đọc manifest mới. [Mã Dashboard](src/dashboard-lab.js)

- **Áp dụng qua gate** kiểm artifact trước khi đổi manifest. Bản bị từ chối để lại mã lỗi trên Dashboard và giữ manifest cũ. Có thể kiểm ngay khi chưa thêm sản phẩm vào giỏ: Catalog `1.6.0` bị `G6`, Cart `1.4.0` bị `G4` và Cart `2.0.0` bị `G2`. [Ảnh Dashboard báo G2 và giữ Cart 1.3.0](evidence/slide/Dashboard/gate-rejected.png) · [F4–F6](#4-nghiệm-thu-theo-slide-2529)
- **Nạp thử** đưa phiên bản đã chọn vào manifest thử nghiệm để quan sát Shell khi chạy. Với Cart `2.0.0`, mở lại trang Cart sẽ thấy `INCOMPATIBLE`. Log ghi nhận **0 request** tới entry của bản `2.0.0`. [Request log F4](evidence/slide/F4/result.json)

Test Playwright bổ sung xác nhận Dashboard liệt kê đủ 11 phiên bản, Catalog `1.7.0` được áp dụng và chạy ở tab lab mới, còn Cart `2.0.0` bị chặn ở cả bước deploy lẫn bước nạp của Shell. [Test Dashboard](tests/lab.spec.js#L322)

## 6. Phát hành độc lập và rollback

### 6.1. Bằng chứng hai luồng phát hành local

- **Lab theo slide.** F8 chạy CLI qua gate, thay manifest bằng file tạm rồi rename và ghi `deploy-log.jsonl`. Tab A mở trước deploy giữ Catalog 1.4.0, tab B mở sau deploy thấy 1.7.0, tab C mở sau rollback thấy 1.4.0. Reload tab A lấy phiên bản đang phục vụ tại thời điểm đó. Cả ba tab dùng cùng SHA-256 của Shell và Cart luôn là 1.3.0. [Kết quả F8 của lab](evidence/slide/F8/release.json)
- **Demo mở rộng.** Nút trên Dashboard chọn cấu hình của phiên đang mở. Script `npm run release` là bài kiểm riêng, build baseline một lần trong workspace local rồi chỉ build Cart mới. Script chạy `v1 → v2 → v2-bad → v1`, kiểm lỗi runtime và đối chiếu hash của `index.html`, `shell.js`, `dashboard.js` cùng entry Catalog và Detail. Các hash được theo dõi giữ nguyên trong lần chạy. [Script release](scripts/release.mjs) · [Bằng chứng release](evidence/release/release.json)

### 6.2. Khi nào một remote có thể phát hành riêng?

| Thay đổi | Thứ tự phát hành phù hợp |
|---|---|
| Sửa UI hoặc thêm trang con trong route Catalog | Phát hành riêng Catalog nếu các contract hiện hành vẫn tương thích. |
| Dùng field tùy chọn mới do Shell cấp | Shell có thể mở rộng contract ở minor. Remote có thể chạy với Shell cũ nếu xử lý được khi field chưa có. |
| Đổi tên hoặc bỏ field bắt buộc trong contract Shell–remote | Shell phát hành trước để hỗ trợ cả major cũ và mới, rồi chuyển remote. Chỉ bỏ major cũ sau khi các bên đã chuyển và hết cửa sổ rollback. |
| Nâng Design System trong dải mà remote đã khai | Shell cập nhật bản cung cấp. Remote giữ nguyên nếu vẫn tương thích. |
| Remote cần Design System ngoài dải Shell cung cấp | Mở rộng hoặc migrate bản cung cấp trước. Cần xử lý các custom element có cùng tên khi chuyển giữa major. |
| Thêm event giữa các thành phần | Thống nhất contract, phát hành bên nhận trước rồi mới chuyển bên phát. |
| Thêm route cấp cao nhất | Cập nhật bảng route của Shell trước khi đưa route mới vào sử dụng. |

## 7. Tái lập và kết luận

Từ thư mục `Block10`, dùng Node.js 24 theo [README](README.md) và chạy:

```powershell
npm ci
npx playwright install chromium
npm run build
npm run gate
npm run test:slide
npm test -- shoplite.spec.js
npm run release
```

Để xem giao diện thủ công, chạy `npm run serve` và mở đường dẫn ở mục 1 trên `http://127.0.0.1:4173`. Có thể kiểm lại deploy/rollback Catalog khi server đang chạy bằng:

```powershell
npm run lab:release -- deploy catalog 1.7.0
npm run lab:release -- rollback catalog 1.4.0
```

Lần kiểm tra local gần nhất có **24 test Playwright PASS** gồm 9 ca theo slide, 3 ca bổ sung cho loader, gate và đổi phiên bản từ Dashboard, cùng 12 ca của demo mở rộng. Build và quality gate cũng thành công. Script release có [kết quả riêng](evidence/release/release.json). Bằng chứng gồm assertion trình duyệt, request/console, snapshot manifest, SHA-256 và log triển khai. Các trang GitHub Pages thuộc phạm vi workflow đóng gói demo tĩnh. Kết quả nghiệm thu trong báo cáo được xác minh trên loopback.

Qua các ca kiểm, ShopLite chứng minh được việc nạp remote theo hợp đồng, dọn lượt lỗi hoặc lượt về muộn và đổi phiên bản qua manifest. Phần demo bổ sung minh họa được cả thời điểm producer chuyển sang dữ liệu mới và thời điểm consumer bỏ hỗ trợ dữ liệu cũ. Khả năng phát hành độc lập trong bài phụ thuộc vào việc duy trì tương thích và giữ artifact cũ trong suốt cửa sổ rollback.
