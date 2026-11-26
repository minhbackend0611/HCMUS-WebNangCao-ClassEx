# Kết quả kiểm chứng ShopLite

Trang này ghi kết quả của demo ba remote và dashboard. Xem [bộ H0–F8 theo slide của thầy](slide/README.md) để đối chiếu các ca chấm bài.

Playwright chạy cửa hàng và dashboard trong hai tab cùng phiên. Mỗi ca có ảnh, log và các response Network trong result.json. Kết quả dưới đây ghi nhận từ local.

| Ca | Thao tác và mong đợi | Kết quả quan sát | Kết luận |
|---|---|---|---|
| H0 | Chọn sản phẩm, thêm và đổi số lượng, thử route và auth. Giá, tổng và badge đồng bộ. | Detail hiện Sổ tay Grid. Giỏ Đèn bàn Orbit cập nhật 450.000 → 900.000 → 450.000 ₫. Dashboard hiện route account và mock auth đã đăng nhập. | [PASS](H0/result.json) |
| F1 | Tải entry Cart lỗi. Retry khôi phục Cart. | Network ghi HTTP 404, chỉ Cart fallback. Retry khôi phục giỏ đã có một món. | [PASS](F1/result.json) |
| F2 | Detail mount vượt deadline. Kết quả muộn được dọn. | Dashboard ghi TIMEOUT rồi LATE_RESULT_CLEANED. Fallback giữ nguyên. | [PASS](F2/result.json) |
| F3 | Cart mount lỗi sau khi đăng ký listener. Retry không tạo listener trùng. | Cleanup gỡ listener của lượt lỗi. Sau Retry, một lần thêm chỉ tăng badge thêm một. | [PASS](F3/result.json) |
| F4 | Catalog lỗi render sau khi healthy. Hai slot còn lại tiếp tục chạy. | Shell ghi RUNTIME_FAILURE ở Catalog. Detail healthy và Cart vẫn tăng được số lượng. | [PASS](F4/result.json) |
| F5 | Detail có contract 99 và payload thêm giỏ có số lượng 0. | Detail bị chặn trước mount. Payload bị bỏ và giỏ giữ nguyên. | [PASS](F5/result.json) |
| F6 | Lượt A trả kết quả sau B. B quyết định UI. | Dashboard ghi cleanup A theo attemptId. UI cuối hiện Sổ tay Grid từ B. | [PASS](F6/result.json) |
| F7 | Gate từ chối dependency/token sai và CSS không scope. Candidate đã sửa qua gate. | Log ghi các mã từ chối, sau đó PASS. CSS thử nghiệm chỉ đổi Detail, màu của Cart và Shell giữ nguyên. | [PASS](F7/result.json) |
| F8 | Nạp Cart v2-bad và rollback v1. | Bản lỗi fallback riêng Cart. Sau reload, v1 healthy và giỏ giữ một món. | [PASS](F8/result.json) |
| Migration | Expand → Migrate → Contract. Giữ giỏ và chặn productId sau Contract. | Network ghi cart/v2, catalog/v2 và cart/v3. Cart v3 từ chối productId và nhận SKU. Số lượng giữ đúng qua các lần đổi. | [PASS](migration/result.json) |
| Release | Đổi manifest Cart v1 → v2 → v2-bad → v1 trong workspace riêng. | v2 healthy, v2-bad fallback, v1 phục hồi. Hash Shell, Dashboard, Catalog và Detail giữ nguyên ở cả bốn lần. | [PASS](release/release.json) |

[Báo cáo artifact và quality gate](build.json) chứa version, dung lượng, SHA-256, contract, dependency externalized và kết quả gate.
