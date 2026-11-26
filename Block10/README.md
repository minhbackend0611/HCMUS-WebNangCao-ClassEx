# ShopLite Block10

ShopLite ghép Catalog React, Cart Angular và Product Detail Vue trên một màn hình. Dashboard cùng origin nhận trạng thái theo phiên demo và điều khiển H0–F8, Retry, Rollback Cart và Expand–Migrate–Contract.

## Bài thực hành theo slide của thầy

Mở [ShopLite Lab local](http://127.0.0.1:4173/Block10/lab/products?category=tea&page=2) sau khi build và chạy server. Lab dùng Catalog React và Cart Angular, đổi route trong cùng document và đọc giỏ qua Cart API theo người dùng. Bảng dưới dùng đúng mã H0–F8 của [slide 28](Micro%20frontend%20v%C3%A0%20independent%20deployment.html). Bộ demo ba remote ở URL cửa hàng và dashboard có các ca mở rộng riêng.

| Phần | Cơ chế |
|---|---|
| Contract | Shell sở hữu URL, cookie phiên và loader. Remote export `version`, `contractMajor` và `mount(el, ctx) → { unmount() }`. `ctx` cấp router, thông tin phiên chỉ đọc, API theo phiên, `AbortSignal`, `onCleanup` và `reportError`. Cart API sở hữu giỏ. Event `cart:changed` báo có thay đổi và các bên đọc lại dữ liệu cần dùng. |
| R1–R9 | Shell đọc manifest `no-store` khi khởi động và khi Retry, chặn major lạ trước `import()`, đặt deadline 3 giây và bỏ lượt cũ theo route. Loader chờ `unmount()` trước lượt mới. Fallback trong slot có mã lỗi, Retry và bản ghi ở `POST /__log/client`. |
| G1–G6 | Gate đọc `shell-meta.json` và `remote-meta.json` để kiểm SHA-256, major, dải dependency, dependency đóng gói riêng, quyền sở hữu route và phạm vi CSS. `@shop/ds` cùng các runtime tương ứng được Shell pin trong Import Map. |
| Deploy và rollback | Catalog và Cart có thư mục version bất biến. Mỗi lệnh qua gate, ghi manifest bằng file tạm rồi rename và ghi một dòng `deploy-log.jsonl`. Tab giữ manifest đã tải cho đến khi reload hoặc chủ động Retry. |

```powershell
npm run build
npm run gate
npm run test:slide
```

`test:slide` dùng server loopback và gọi `POST /__reset` trước mỗi ca. Kết quả, ảnh và request log được ghi vào [evidence/slide](evidence/slide/README.md). API có tiền tố `/Block10/lab/`. Các route `__faults`, `__manifest`, `__log` và `__reset` chỉ phục vụ lab local. Báo cáo bằng chứng cho bộ demo mở rộng nằm ở [evidence/README.md](evidence/README.md).

Khi server đang chạy, có thể thao tác F8 thủ công:

```powershell
npm run lab:release -- deploy catalog 1.7.0
npm run lab:release -- rollback catalog 1.4.0
```

Trên Dashboard local, mục **Phiên bản lab theo slide** liệt kê 11 artifact theo Catalog và Cart. **Áp dụng qua gate** đổi manifest lab nếu gate chấp nhận. **Nạp thử** đưa artifact lên manifest lab để quan sát các tình huống lỗi của slide, Shell vẫn kiểm contract trước khi import. Bấm **Mở Catalog** hoặc **Mở Cart**, hoặc reload tab lab đang mở, để xem bản vừa chọn. **Làm mới phiên bản** đọc lại manifest sau khi đổi bằng CLI.

Build từ mã nguồn một artifact cụ thể bằng `node scripts/build.mjs lab catalog 1.6.1`. Thư mục version được giữ nguyên khi build lại cùng nội dung. Khi cần thử source đã sửa với các version dạy học cố định, đặt `SHOPLITE_DIST_DIR` thành một thư mục build mới cho cả build, gate và serve.

### Trường hợp nào deploy riêng được?

| Thay đổi | Deploy và thứ tự |
|---|---|
| Sửa giao diện hoặc thêm trang con trong route Catalog | Catalog deploy riêng nếu contract giữ tương thích. |
| Remote dùng field tùy chọn mới do Shell cấp | Shell mở rộng contract ở minor. Remote có thể deploy riêng nếu xử lý được lúc field còn thiếu. |
| Đổi tên hoặc bỏ field của Shell, ví dụ chuyển sang `ctx.router.push` | Tăng major. Shell mở rộng hỗ trợ cả hai major và deploy trước, sau đó chuyển remote. Chỉ bỏ major cũ khi các remote đã chuyển và hết cửa sổ rollback. |
| Nâng DS từ 3.2 lên 3.3 | Shell deploy bản cung cấp mới nếu vẫn thỏa dải các remote yêu cầu. |
| Remote cần DS major 4 | Shell phải cung cấp bản tương thích trước. Cần kế hoạch migrate các remote còn dùng major 3 vì trùng tên custom element. |
| Thêm event giữa các phần | Duyệt contract, deploy consumer hiểu event trước rồi mới deploy producer. |
| Đăng ký route cấp cao nhất mới như `/wishlist` | Shell deploy bảng route mới trước. |

Gate chạy lại khi rollback. Hỗ trợ major cũ và giữ artifact cũ là hai điều kiện để quay lui. [Slide 24](Micro%20frontend%20v%C3%A0%20independent%20deployment.html)

## Chạy local

Yêu cầu Node.js 24 và npm. Từ thư mục Block10:

~~~powershell
npm ci
npx playwright install chromium
npm run build
npm run gate
npm run serve
~~~

- [Cửa hàng local](http://127.0.0.1:4173/Block10/)
- [Dashboard local](http://127.0.0.1:4173/Block10/dashboard.html)

Mở dashboard từ cửa hàng hoặc dùng nút **Mở cửa hàng** trên dashboard. Hai tab dùng cùng tham số phiên. Bấm **Expand**, **Migrate**, xác nhận cửa sổ rollback mô phỏng đã kết thúc rồi bấm **Contract**. Bấm **Thử productId** để xem Cart v3 từ chối payload cũ, hoặc **Thử SKU** để xác nhận luồng mới.

Trong bảng remote, dùng **Tắt** và **Bật** để ngắt và mount lại từng phần. Trạng thái `disabled` khác với `fallback` do lỗi. Bấm **H0** để bật lại toàn bộ remote. Các ca F1–F8 cần cả ba remote được bật.

Mục **Quản lý sản phẩm** cho phép thêm, sửa hoặc xóa sản phẩm trong phiên demo. Thay đổi hiện ngay ở cửa hàng và được lưu qua reload trong trình duyệt với cùng URL phiên. Sửa SKU hoặc giá giữ số lượng đã có trong giỏ. Xóa sản phẩm sẽ xóa dòng giỏ tương ứng.

~~~powershell
npm run build -- cart v2
npm test
npm run release
~~~

Lệnh build có đối số chỉ build remote và version được chọn, rồi kiểm tra bất biến của entry đã có. Lệnh build toàn site tạo workspace preview trong dist. Script release tạo một workspace riêng, build baseline một lần, chỉ build Cart cho hai candidate rồi thay manifest nguyên tử. Smoke trước kích hoạt kiểm tra lần render đầu. Bản lỗi được dùng để minh họa lỗi xảy ra ở lần render sau và rollback.

Khi dùng Chromium có sẵn, đặt SHOPLITE_BROWSER_CHANNEL thành msedge hoặc chrome trước khi chạy npm test và npm run release.

## GitHub Pages

Workflow GitHub Pages build thư mục Block10 với quyền publish tối thiểu và phục vụ dưới đường dẫn dự án. Repo phải chọn **Settings → Pages → Build and deployment → Source → GitHub Actions**. Workflow chạy khi thay đổi mã Block10 được push lên main hoặc khi chạy thủ công trong Actions.

- [URL dự kiến của cửa hàng](https://minhbackend0611.github.io/HCMUS-WebNangCao-ClassEx/Block10/)
- [URL dự kiến của dashboard](https://minhbackend0611.github.io/HCMUS-WebNangCao-ClassEx/Block10/dashboard.html)

Để chạy bài smoke trên Pages, đặt SHOPLITE_PUBLIC_URL thành URL cửa hàng có dấu gạch chéo ở cuối, rồi chạy Playwright. Bộ kiểm thử công khai dùng cùng contract và preset với bản local.

## Kiến trúc

~~~mermaid
flowchart LR
  D[Dashboard] <-->|BroadcastChannel theo phiên| S[Shell]
  M[Manifest] --> S
  S -->|import và mount| C[Catalog React]
  S -->|import và mount| K[Cart Angular]
  S -->|import và mount| P[Product Detail Vue]
  C -->|product:selected:v1| E[Event bus của Shell]
  C -->|cart:add:v1| E
  E --> P
  E --> K
  K -->|cart:updated:v1| S
~~~

| Quyết định | Lựa chọn |
|---|---|
| 1. Khi dùng MFE | Hữu ích khi đội phát hành độc lập hoặc có công nghệ khác nhau. Modular monolith hợp với đội nhỏ, nhiều thay đổi đồng bộ và cần chi phí vận hành thấp. |
| 2. Sở hữu | Catalog quản lý danh sách/chọn/thêm. Cart quản lý dòng giỏ, số lượng và tổng. Detail quản lý phần chi tiết. Shell giữ auth, route, loader và event bus. |
| 3. Tích hợp | Runtime JavaScript qua manifest và import(), hỗ trợ thay entry tương thích theo từng slot. |
| 4. Contract | Remote export contractVersion, version và mount(el, ctx). ctx cấp API, event, signal, cleanup và báo lỗi. Dữ liệu qua sự kiện đã validate. |
| 5. Dependency | Import Map pin clsx 2.1.1 và externalize nó. React, Angular, Vue đóng gói riêng để cập nhật độc lập. |
| 6. Design System | Token màu, font, spacing và bo góc thừa kế từ Shell. CSS chiếu trong Shadow DOM. Gate kiểm tra export/contract, dependency, token, CSS và hash. |
| 7. Chịu lỗi | Deadline 3 giây, generation cho mỗi slot, fallback và Retry. Abort và cleanup cả khi tác vụ hoàn tất trễ. |
| 8. Release | Thư mục version bất biến trong demo release. Sau gate, đổi manifest. Rollback trỏ lại bản đã lưu. Migration theo Expand → Migrate → Contract. |

| Cách ghép | Trade-off |
|---|---|
| Route-based | Reverse proxy hoặc link đưa người dùng sang app tương ứng. Deploy riêng và cô lập theo document, đổi phần cần tải trang mới. |
| Build-time | Công cụ build xử lý dependency thuận tiện. Cần build lại host khi artifact ghép thay đổi. |
| iframe | Cách ly tài nguyên mạnh. Phải phối hợp chiều cao, điều hướng và giao tiếp giữa frame. |
| Runtime JS | Tải artifact theo manifest và cập nhật từng remote. Cần contract, timeout và cleanup. |
| Web Components | API component chuẩn trình duyệt và Shadow DOM. Cần chuẩn hóa cách gói app và truyền state qua thuộc tính/sự kiện. |

## Contract sự kiện

| Event | Luồng | Payload |
|---|---|---|
| product:selected:v1 | Catalog → Shell/Detail | { productId } |
| cart:add:v1 | Catalog → Cart | { productId, quantity } hoặc { sku, quantity } theo giai đoạn. |
| cart:updated:v1 | Cart → Shell | { count, total } |

Cart lưu số lượng theo ID sản phẩm ổn định trong phiên demo và đọc được dữ liệu giỏ cũ lưu theo SKU. Khi mount lại, Cart phát lại tổng cho Shell. Manifest mặc định trỏ H0, các nút chỉ đổi cấu hình phiên demo. Product Detail v1 được giữ xuyên suốt migration.

Xem kế hoạch trong [implementation_plan.md](implementation_plan.md), kết quả kiểm thử và đường dẫn ảnh/log trong [evidence/README.md](evidence/README.md).
