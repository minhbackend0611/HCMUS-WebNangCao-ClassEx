# Bằng chứng ShopLite theo slide 25–29

Các file JSON và ảnh do `npm run test:slide` sinh trên trình duyệt Chromium với server loopback. Mỗi `result.json` lưu kết quả assertion, console và các request thực. Cột kiểm chứng ghi điều kiện test kiểm tra.

| Ca | Điều kiện kiểm chứng | Bằng chứng |
|---|---|---|
| H0 | u1 thêm T-01, giỏ và badge đúng, Back giữ danh mục/trang, mỗi entry tải một lần, console sạch | [Kết quả](H0/result.json), [ảnh](H0/final.png) |
| F1 | Catalog 404, fallback `LOAD_FAILED`, Cart dùng được, Retry đọc lại manifest và gửi request mới | [Request log](F1/result.json), [fallback](F1/load-failed.png) |
| F2 | Timeout sau 3 giây, chuyển Cart ở giây 4, entry đến sau 10 giây bị bỏ | [Kết quả](F2/result.json), [mốc thời gian](F2/timeline.json) |
| F3 | Bản Catalog 1.5.0 lỗi khi mount, slot chỉ chứa fallback và Retry | [Kết quả](F3/result.json), [DOM](F3/fallback-dom.json) |
| F4 | G2 từ chối Cart major 2 và giữ manifest. Ép manifest vẫn có 0 request entry major 2 | [Request log](F4/result.json), [manifest và deploy log](F4/gate.json) |
| F5 | G4 từ chối DS trùng, `NotSupportedError` ở bản lỗi, bản sửa chỉ có một request DS | [Console](F5/result.json), [metadata và deploy log](F5/gate.json) |
| F6 | Đo style Shell trước, trong, sau Catalog. Bản lỗi đổi style, bản sửa giữ nguyên và unmount dọn `<style>` | [Kết quả](F6/result.json), [computed style](F6/computed-style.json) |
| F7 | So sánh số lần handler ở hai bản sau 5 vòng, Back/Forward đúng, đăng xuất dọn giỏ u1 và u2 chỉ thấy giỏ của mình | [Kết quả](F7/result.json), [lifecycle](F7/lifecycle.json) |
| F8 | Hai lệnh deploy/rollback thành công, ba tab thấy đúng version theo lúc tải, Cart và hash Shell giữ nguyên | [Kết quả](F8/result.json), [manifest, hash, lệnh và deploy log](F8/release.json) |

Các ca bổ sung lưu [thứ tự unmount/mount](Loader/order.json) và [kiểm tra G1, G3, G5](Gate/checks.json). Bộ test của demo ba remote có [bảng kết quả riêng](../README.md).
