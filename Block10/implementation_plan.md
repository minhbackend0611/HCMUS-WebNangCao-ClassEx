# Kế hoạch triển khai ShopLite Block10

## Kết quả cần bàn giao

- ShopLite gồm Shell JavaScript, Catalog React, Cart Angular và Product Detail Vue trên cùng màn hình.
- Dashboard cùng origin điều khiển phiên demo, hiển thị Shell và trạng thái mỗi remote theo thời gian thực. Điều khiển gồm H0–F8, Retry, Rollback Cart và Expand–Migrate–Contract.
- Hai màn hình dùng static assets và artifact ESM version riêng. GitHub Pages phục vụ bản mặc định H0 và các artifact cho demo. Script local kiểm chứng độc lập việc phát hành và rollback Cart qua manifest.
- Playwright xác nhận H0, F1–F8 và migration, kèm bằng chứng Network, ảnh, log và hash.

## Ma trận migration

| Giai đoạn | Catalog | Cart | Chi tiết | Điều cần thấy |
|---|---|---|---|---|
| H0 | v1 | v1 | v1 | Producer và consumer dùng productId. |
| Expand | v1 | v2 | v1 | Cart hiểu productId lẫn sku. |
| Migrate | v2 | v2 | v1 | Catalog phát sku, Cart hiểu cả hai. |
| Contract | v2 | v3 | v1 | Cart chỉ nhận sku sau xác nhận đóng cửa sổ rollback mô phỏng. |

Chỉ remount slot có entry thay đổi. Cart giữ số lượng theo SKU xuyên suốt. F8 dùng artifact Cart v2-bad riêng, sau đó rollback về v1 và reload để chứng minh phục hồi. Tách demo ở trình duyệt khỏi manifest công khai.

## Contract và kiểm chứng

Shell nạp entry bằng import() từ manifest và validate contract, event và payload. Mỗi slot có deadline 3 giây, generation ID, vùng mount riêng, abort, cleanup và fallback có Retry. Import Map pin clsx. Mỗi remote đóng gói framework riêng và mount trong Shadow DOM dùng token chung.

Chạy quality gate từ artifact metadata và hash, sau đó chạy Playwright hai tab. H0 kiểm tra nghiệp vụ, route và auth. F1–F8 kiểm tra tải lỗi, timeout và cleanup muộn, mount lỗi, render lỗi, contract sai, race condition, gate dependency/CSS, và rollback Cart. Migration kiểm tra entry/version, giao tiếp productId/sku và tính liên tục của giỏ. Release local đối chiếu SHA-256 của Shell, Catalog, Detail trong chuỗi Cart v1 → v2 → v2-bad → v1.

## Khung 60 phút

| Phút | Việc cần xong |
|---|---|
| 00–05 | Khóa contract và kiểm tra GitHub Pages, npm và Chromium. |
| 05–22 | Hoàn thành Shell và ba remote, chạy H0. |
| 22–42 | Build version, hoàn thành loader, dashboard, gate và script release. Đưa bản healthy lên Pages. |
| 42–56 | Test local và xuất bằng chứng. |
| 56–60 | Smoke test URL công khai, ghi kết quả thực tế. |

Giả định có quyền push và cấu hình Pages. Báo riêng trạng thái kiểm thử local và trạng thái publish.
