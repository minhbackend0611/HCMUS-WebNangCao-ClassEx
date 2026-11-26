# Đề thực hành: Ghép ShopLite — Micro Frontend & Independent Deployment

## 1. Mục tiêu

Xây dựng ShopLite gồm ba Micro Frontend chạy đồng thời trên **một màn hình**, giao tiếp qua contract, chịu lỗi cục bộ và triển khai độc lập.

| Thành phần | Công nghệ đề xuất | Nhiệm vụ |
|---|---|---|
| Shell | HTML/CSS/JavaScript | Layout, loader, router, auth, event bus |
| Catalog | React | Danh sách, chọn sản phẩm, thêm vào giỏ |
| Cart | Angular | Giỏ hàng, số lượng, tổng tiền |
| Product Detail | Vue.js | Hiển thị ảnh, mô tả, giá và thông tin chi tiết sản phẩm |

Mỗi remote có cấu hình build và artifact riêng. Cho phép dùng mock API và mock auth.

## 2. Yêu cầu kiến trúc — 8 quyết định

| QĐ | Yêu cầu |
|---|---|
| 1 | Giải thích khi nào nên/không nên tách MFE; so sánh với modular monolith. |
| 2 | Chia theo nghiệp vụ, xác định đội sở hữu UI/state/logic của từng remote; không truy cập nội bộ remote khác. |
| 3 | So sánh 5 cách ghép: server-side, build-time, iframe, runtime JS, Web Components. Chọn runtime JS (`import()`) qua manifest và giải thích lý do. |
| 4 | Chuẩn hóa `mount(el, ctx) → { unmount() }`, `contractVersion`; Shell sở hữu router/auth; `ctx` cung cấp API, events, `AbortSignal`; CSS cách ly; dọn tài nguyên khi unmount. |
| 5 | Dùng Import Map cho ít nhất một dependency dùng chung; externalize khỏi bundle, pin phiên bản; giải thích dependency nào nên giữ riêng. |
| 6 | Một phiên bản Design System chung (tokens, font, màu, spacing); quality gate kiểm tra contract, dependency, CSS, test và tương thích trước release. |
| 7 | Mỗi slot có timeout tải/mount, fallback, retry, mã lượt (generation ID), cleanup và log lỗi; remote khác vẫn hoạt động. |
| 8 | Manifest trỏ tới artifact bất biến theo version/hash; deploy từng remote, rollback bằng manifest; minh họa Expand–Migrate–Contract. |

### Contract giao tiếp tối thiểu

| Event | Luồng | Payload minh họa |
|---|---|---|
| `product:selected:v1` | Catalog → Product Detail | `{ productId }` |
| `cart:add:v1` | Catalog → Cart | `{ productId, quantity }` |
| `cart:updated:v1` | Cart → Shell | `{ count, total }` |

Shell truyền `ctx` trung lập framework. Cart sở hữu state giỏ hàng; có cơ chế đọc lại state cần thiết khi mount/retry. Kiểm tra payload, hủy listener/timer/request khi unmount. Shell ghi log gồm `remote`, `version`, `attemptId`, `phase`, `errorCode`, `durationMs`.

## 3. Các ca kiểm thử bắt buộc: H0, F1–F8

H0 là ca hoạt động bình thường; F1–F8 là các ca tiêm lỗi chủ động để kiểm chứng kiến trúc.

| Ca | Thao tác | Kết quả mong đợi | Bằng chứng |
|---|---|---|---|
| H0 — Healthy | Mở Shell; chọn sản phẩm, xem chi tiết, thêm giỏ, tăng/giảm số lượng; thử điều hướng và mock auth. | Ba remote cùng chạy; event đúng payload; tổng tiền và badge đồng bộ; giao diện thống nhất. | Ảnh/video toàn màn hình, event log, Network. |
| F1 — Load failure | Chặn request entry/chunk của Cart hoặc trả 404. | Chỉ Cart fallback; Catalog/Product Detail vẫn dùng được; retry sau khi khôi phục (nếu cần, tải lại trang). | Network lỗi, ảnh fallback, log và kết quả khôi phục. |
| F2 — Timeout | Làm Product Detail tải hoặc mount chậm hơn ngưỡng cấu hình (ví dụ 3 giây). | Hết hạn thì hiện thông báo không tải được chi tiết sản phẩm; không loading vô hạn; kết quả đến muộn không ghi đè fallback, được cleanup nếu đã mount. | Timeline, log timeout, ảnh trước/sau khi tác vụ muộn hoàn tất. |
| F3 — Mount failure | Cho Cart ném lỗi hoặc reject khi mount, kể cả sau khi cấp phát tài nguyên. | Shell bắt lỗi cục bộ, cleanup tài nguyên đã cấp phát; retry không tạo listener trùng. | Stack/log lỗi, fallback, số listener hoặc log cleanup. |
| F4 — Runtime failure | Gây lỗi render trong Catalog hoặc lỗi render trong Product Detail sau khi mount. | Remote xử lý lỗi và báo Shell; fallback đúng slot, remote còn lại vẫn tương tác được. | Log lỗi runtime, ảnh/video chức năng còn hoạt động. |
| F5 — Contract mismatch | Trỏ manifest tới remote có `contractVersion` không được hỗ trợ hoặc payload không hợp lệ. | Chặn contract không tương thích trước mount; từ chối payload sai; không làm hỏng state remote khác. | Manifest, contract test/log từ chối, ảnh giao diện. |
| F6 — Race condition | Tải A chậm, chuyển sang B hoặc retry nhanh; cho A hoàn thành sau B. | Chỉ lượt mới nhất được cập nhật UI; abort khi có thể, bỏ qua/cleanup lượt cũ; không còn tài nguyên chạy ngầm. | Timeline A/B, generation ID, log bỏ qua/cleanup, UI cuối là B. |
| F7 — Dependency/CSS conflict | Tạo remote lệch phiên bản shared dependency/Design System hoặc vi phạm CSS scope. | Quality gate chặn kích hoạt bản lỗi; bản ổn định giữ nguyên; kiểm thử chứng minh CSS không ảnh hưởng slot khác. | Import Map, bundle report, test CSS, CI/gate FAIL rồi PASS sau sửa. |
| F8 — Bad release/rollback | Phát hành Cart v2 tương thích contract nhưng có lỗi runtime; rollback về v1 qua manifest. | v2 chỉ ảnh hưởng Cart; sau rollback và tải trang mới, Cart v1 chạy lại; Shell/Catalog/Product Detail không build/deploy lại. | Manifest trước–sau, URL/hash artifact, log release/rollback, ảnh phiên bản và kết quả kiểm thử. |

## 4. Bài kiểm chứng Independent Deployment

- Build và lưu `cart/v1/entry.js`, `cart/v2/entry.js` (cùng toàn bộ chunk/assets); không ghi đè artifact đã phát hành.
- Upload đầy đủ artifact, chạy quality gate, rồi cập nhật manifest; giữ bản cũ để rollback. Có thể mô phỏng release bằng script local.
- Chứng minh phát hành **Cart v2 hoạt động bình thường** không cần build lại Shell/Catalog/Product Detail; dùng một bản lỗi riêng cho F8 nếu cần. So sánh hash/version trước và sau.
- Minh họa Expand–Migrate–Contract: Cart hỗ trợ cả `productId` và `sku` → Catalog chuyển sang `sku` → chỉ bỏ hỗ trợ cũ sau khi các consumer/producer đã tương thích và hết cửa sổ rollback. Kiểm thử các tổ hợp phiên bản trong từng giai đoạn.

## 5. Sản phẩm và bằng chứng nộp

- [ ] Source code Shell + 3 remote; hướng dẫn cài đặt/chạy/build độc lập trong `README.md`.
- [ ] Sơ đồ kiến trúc, bảng 8 quyết định và bảng so sánh 5 cách ghép.
- [ ] Contract, event schema, manifest, Import Map, Design System và quality gate.
- [ ] Bảng kết quả H0, F1–F8: thao tác, mong đợi, thực tế, PASS/FAIL, đường dẫn bằng chứng.
- [ ] Artifact/version/hash, log deploy–rollback, bằng chứng Expand–Migrate–Contract.
- [ ] Video demo hoặc ảnh chụp + log/Network cho từng ca; lưu trong `evidence/H0/` và `evidence/F1/` đến `evidence/F8/`.

**Tiêu chí đạt:** H0 và F1–F8 đều PASS; ba công nghệ cùng một màn hình; giao tiếp đúng contract; lỗi cục bộ có thể phục hồi; release và rollback độc lập được chứng minh bằng artifact/manifest, không chỉ bằng giao diện.
