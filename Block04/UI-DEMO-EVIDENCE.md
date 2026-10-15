# Demo Block04 theo bài giảng

UI tập trung vào: **Thử điều gì → Gửi gì → Server kiểm gì → Kết quả gì → Dữ liệu thay đổi ra sao**. Nội dung dựa trên đề bài Block 4 và bài giảng “Bảo mật API: server-to-server, JWT và OAuth2”, phần A/B. OAuth2 và các mô phỏng hạ tầng không thuộc phạm vi demo này.

## Điều hướng và database

- Tab **Demo tương tác** dùng Order/Inventory và SQLite hiện hành. Nút tình huống soạn input rồi gửi thật; thao tác được nhận có thể trừ kho.
- Chọn một trong năm mục chỉ thay đổi giao diện, không đổi services, database, token hay chế độ bảo vệ. Mở trang lần đầu chọn mục phù hợp với chế độ đang chạy.
- **Chuyển chế độ** tạo database mới và xóa phiên demo. Nếu chế độ không phù hợp với mục đang xem, các nút thao tác bị khóa và có nút chuyển chế độ rõ ràng.
- **Reset database demo** tạo lượt mới cùng chế độ, A1=10; xóa orders/reservations/nonces/refresh tokens, lịch sử và token UI; khôi phục TTL120 và K1. Giữ mục đang chọn. Database cũ còn trong .local/runs, evidence không bị xóa.
- Tab **Kiểm chứng cách ly** chạy 36 scenarios với cặp services và DB riêng, không thay đổi dữ liệu demo.

## Năm mục cần trình bày

| Mục              | Thao tác tiêu biểu                                               | Bằng chứng chính                                                                                                     |
| ---------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Baseline         | Đặt2, đặt20, gọi thẳng Inventory không ký                        | HTTP201/409; đường gọi; tồn kho, reservation và order trước/sau. Gọi thẳng Inventory chỉ tạo reservation.            |
| Chữ ký           | Hợp lệ, unsigned, sửa body, replay, timestamp cũ, khóa sai       | Canonical thật luôn hiện; body lúc ký/nhận đặt cạnh nhau; các bước verifier; HTTP401 và DB không bị trừ thêm.        |
| JWT              | Login đúng/sai/user lạ; JWT hợp lệ/thiếu/sai/none/hết hạn        | Claims decode chưa xác minh; kết quả jose ở Order; request bị từ chối không đến Inventory.                           |
| Refresh / Logout | A→B; reuse A; thử B; logout; thử refresh trước logout; access cũ | Bảng family trước/sau; A thay bằng B; family thu hồi; refresh bị từ chối nhưng JWT offline còn hạn vẫn dùng tới exp. |
| Xoay khóa        | Thêm public K2 → kýK2 → gỡK1; gửi order giữa các bước            | Signer và trust set hiện hành; IPC ACK riêng với HTTP; K1 mới bị từ chối, Order K2 vẫn tạo đơn.                      |

Các ca timestamp tương lai, kid lạ, chữ ký ngẫu nhiên, sai method/path và replay đồng thời nằm trong **Thử thêm** ở mục Chữ ký. Input0/âm/lẻ/SKU lạ nằm trong Thử thêm của đặt hàng. JWT sai issuer/audience, restart, timeout và traffic liên tục qua xoay khóa có trong tab cách ly.

## Đọc cột bằng chứng

1. **Lịch sử trong mục này** chỉ liệt kê các lời gọi được thực hiện từ mục đang xem, tối đa trong 25 lời gọi gần nhất của lab. Mỗi mục giữ lựa chọn lịch sử riêng khi chuyển qua lại.
2. **Đã gửi gì** lấy từ request proxy thực. Đường gọi phân biệt Browser→Order với công cụ lab→Inventory. Token và mật khẩu được che.
3. **Server kiểm gì** dùng event service, liên kết bằng request ID. Inventory ghi kết quả từng bước thật: đủ envelope, algorithm, kid, timestamp, định dạng nonce, chữ ký; sau đó kiểm nonce trong transaction giữ hàng. Khi một bước thất bại, các bước chưa chạy không được tô đạt.
4. **Nhận kết quả gì** là response thật. Lý do chi tiết ghi rõ là log nội bộ; bên gọi chỉ nhận lỗi xác thực chung. Nếu không có response thì UI ghi lỗi kết nối, không biến thành401 hayPASS.
5. **Dữ liệu trước/sau** gắn với request được chọn. Replay và tự refresh có các nút chọn request con cùng snapshot đầu/cuối nhóm. Refresh hiện token/family liên quan; xoay khóa hiện các bước và request gần đây.

Canonical giữ đúng bytes UTF-8 của chuỗi được ký, nối bằng newline và không thêm dòng trống cuối. Ca ký sai method/path hiển thị đúng giá trị cố ý ký sai. Ca kid lạ phân biệt kid trong chuỗi lúc ký với kid được gửi. Có thể mở chuỗi Inventory dựng lại và SHA-256(body) để đối chiếu. Secret/private key không đi kèm request.

## Hiểu xoay khóa K1 → K2

Trong chặng này, Order API là client gọi service; Inventory là server nhận. K1/K2 là hai cặp khóa của Order, mỗi cặp có private và public tương ứng. Order giữ private để ký; Inventory tin bản public của Order để kiểm. Browser không giữ khóa này; JWT có bộ khóa riêng.

UI có bảng từng cặp khóa, trạng thái private Order đang chọn và public Inventory đang tin. Không hiển thị giá trị khóa.

1. Bấm **Thử ký bằng private K2** trước bước1:401 vì kid K2 chưa được tin; chưa kiểm chữ ký.
2. **Inventory thêm public K2 của Order**: tin cả K1 và K2. Bấm thử private K2: HTTP200, signer Order vẫn K1.
3. **Order chuyển sang ký bằng private K2**: các order tiếp theo dùng K2. Chủ động gửi order để kiểm tra.
4. **Inventory ngừng tin public K1**: thử private K1 bị401, thử private K2 vẫn 200; Order dùng K2 vẫn hoạt động.

Hai nút thử K1/K2 gọi thẳng Inventory bằng khóa lab, số lượng1, nonce mới mỗi lần. Request được nhận và đủ kho sẽ tạo reservation, không tạo order. Hai nút không đổi signer Order. HTTP200 có thể reserved=false nếu hết hàng; xem response và snapshot để phân biệt xác thực với đủ hàng. Dòng dự kiến theo trust set chỉ là hướng dẫn, kết quả thực nằm trong cột bằng chứng. Reset để chạy lại từ đầu.

## JWT, refresh và logout

- Bảng JWT hiện đầy đủ header (alg/kid/typ) và toàn bộ claims thực có trong payload: sub/iss/aud/iat/exp/jti. Các claim được render động, không giới hạn danh sách cố định; không tự thêm claim không có trong token. Hiển thị ở JWT, Refresh/Logout và Xoay khóa.
- Claims trong browser chỉ được decode để quan sát. **jwt-accepted/validation** của Order mới là bằng chứng thư viện jose đã kiểm chữ ký, allowlist, iss/aud/exp và các claims bắt buộc trước khi dùng sub.
- Khi thư viện từ chối JWT, UI chỉ trình bày lỗi ghi nhận; không khẳng định các kiểm tra khác đã đạt.
- Thử hết hạn: vào JWT, chọn TTL5 → Áp dụng → login → đợi0s → Gửi JWT đã hết hạn. Không tự refresh trong mục JWT. TTL chỉ áp dụng token cấp tiếp theo, mặc định120s.
- Refresh A/B dùng nhãn ổn định; DB chỉ lưu SHA-256, không lưu token thô. Token A cũ và bản token trước logout được giữ ở bộ nhớ server lab theo cookie session HttpOnly để phục vụ phép thử.
- Sau reuseA, bấm **Refresh token hiện tại** để kiểm chứng B bị thu hồi. Đăng nhập lại trước lượt demo logout.
- Sau logout, bấm **Thử refresh token trước logout**: gửi lại token thực đã có trước logout, không chỉ gửi request thiếu cookie. Sau đó bấm **Gửi access cũ sau logout** khi JWT còn hạn để thấy policy offline.
- Trong Thử thêm của Refresh có tự refresh một lần khi401, mặc định tắt. Khi bật, nhóm thao tác hiện ba request riêng: order401 → refresh200 → order thử lại.

## Giao diện chỉ giữ bằng chứng trực quan

Đầu trang giữ tồn kho A1, số reservations, số đơn hàng và nút reset. Chỉ chuyển chế độ bằng nút tại mục demo; không còn selector chế độ ở đầu trang. Nếu chế độ hiện tại vẫn dùng được cho mục đang xem, có thể tiếp tục hoặc chủ động chuyển sang chế độ riêng của mục (thao tác này tạo database mới).

Không còn bảng database hiện hành, headers/log JSON gốc, request/response gốc hoặc JSON scenario trên web. Những phần request, response, log service, snapshot và assertions đã được trình bày trực quan vẫn giữ. Canonical phục vụ giải thích chữ ký vẫn hiển thị như đã chốt.

IPC thay TTL/keys có ACK từ service, không phải HTTP nghiệp vụ. Snapshot request đồng thời có thể gồm tác động của request khác; dùng đầu/cuối nhóm để đối chiếu tổng số reservation. Evidence đầy đủ vẫn được lưu trong file khi chạy test; việc bỏ vùng debug không thay đổi dữ liệu kiểm chứng hay cách các services xử lý.

Không hiển thị token nguyên chuỗi, secret hay private key trong state/log/evidence. Access token chỉ ở memory browser; không dùng localStorage/sessionStorage. Phần mật khẩu input là fixture công khai dành cho lab.

## Evidence của bố cục hiện tại

[28 luồng UI chính và57 ảnh](evidence/submission-2026-10-15T14-07-57.974Z/ui/captures.json), [ledger HTTP/log/SQLite](evidence/submission-2026-10-15T14-07-57.974Z/ui/observed-actions.json). Đây là lượt chỉ thu ảnh theo yêu cầu, không chạy lại browser regression suite. Bộ API36 scenario dùng để thu logs đạt; xem [REPORT.md](REPORT.md), [slide trình bày](REPORT.html) và [summary](evidence/submission-2026-10-15T14-07-57.974Z/summary.json). Evidence cũ được giữ nguyên để tham khảo, không dùng làm bộ nộp chính.
