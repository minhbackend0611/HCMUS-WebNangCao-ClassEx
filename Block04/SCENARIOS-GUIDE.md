# Giải thích kịch bản kiểm chứng trên web

## Cách đọc kết quả

Mở tab **Kiểm chứng cách ly**, chọn **Kịch bản → Chạy kiểm chứng**. Hệ thống tự tạo hai services và dữ liệu riêng, gửi request thật rồi kiểm tra kết quả. Kịch bản tự chọn mốc phù hợp; không phụ thuộc chế độ demo hiện hành.

- **PASS**: hệ thống xử lý đúng điều kịch bản mong đợi. Ví dụ, request giả mạo bị401 là PASS.
- **FAIL**: có điều kiện kiểm tra không đạt. Đọc failure để biết mong đợi nào khác thực tế; chưa thể kết luận ngay là lỗi bảo mật hay lỗi môi trường.
- **Không chạy được kịch bản**: lỗi khởi chạy hoặc gọi bộ kiểm chứng; khác với một assertion trả FAIL.
- Bảng request hiện các bước theo thứ tự, gồm cả login/setup. Vì vậy một ca từ chối JWT có thể có login200 trước order401.
- Tồn kho ở đầu trang thuộc **luồng chính**. Kịch bản chạy cách ly, nên xem snapshot bên dưới để biết dữ liệu của kịch bản.

Mã HTTP: **200** xử lý thành công; **201** tạo order; **204** logout xong; **401** không xác thực được; **403** nguồn gọi không được phép; **409** thiếu hàng; **503** Inventory không kết nối được; **504** Inventory trả lời quá chậm.

## 1. Baseline và nghiệp vụ

| Tên trên web                            | Thử điều gì?                                                                       | Kết quả đúng cần thấy                                                                  |
| --------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Baseline · gọi thẳng Inventory không ký | Chưa bật xác thực, gọi thẳng kho mà bỏ qua Order. Sau đó thử đặt hàng đủ và thiếu. | Direct call200, kho10→8 và reservation0→1, order vẫn0. Order hợp lệ201; thiếu hàng409. |
| Nghiệp vụ · đủ hàng                     | Login rồi đặt A1 số lượng2.                                                        | Order201, một reservation và một order.                                                |
| Nghiệp vụ · thiếu hàng                  | Login rồi đặt20 trong khi chỉ có10.                                                | Order409, không tạo reservation/order.                                                 |

**Reservation** là bản ghi giữ hàng ở Inventory; **order** là đơn được tạo ở Order API. Có reservation mà không có order trong baseline cho thấy việc bỏ qua Order có thể tác động trực tiếp đến kho.

## 2. Chữ ký Order → Inventory

Chữ ký chứng minh request do service có khóa hợp lệ tạo ra. **Nonce** là mã ngẫu nhiên dùng một lần; **timestamp** là thời điểm ký; **kid** là tên khóa để verifier chọn public key.

| Tên trên web                          | Thử điều gì?                                                              | Kết quả đúng cần thấy                                                  |
| ------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Inventory · thiếu chữ ký              | Gọi kho không kèm credential service.                                     | 401; dữ liệu không đổi.                                                |
| Inventory · sai chữ ký                | Gắn chuỗi chữ ký ngẫu nhiên.                                              | 401; dữ liệu không đổi.                                                |
| Inventory · sửa body sau khi ký       | Ký quantity2 rồi đổi thành3 trước khi gửi.                                | 401; không được giữ3 sản phẩm.                                         |
| Inventory · replay request            | Gửi lại nguyên request đã được chấp nhận, cùng nonce/chữ ký.              | 200 rồi401; chỉ giữ hàng một lần.                                      |
| Inventory · replay đồng thời          | Gửi hai bản giống nhau cùng lúc.                                          | Một200, một401; chỉ một reservation. Thứ tự response có thể khác nhau. |
| Inventory · timestamp cũ              | Ký bằng thời điểm quá cũ, ngoài cửa sổ ±60giây.                           | 401.                                                                   |
| Inventory · timestamp tương lai       | Ký bằng thời điểm quá xa trong tương lai.                                 | 401.                                                                   |
| Inventory · kid lạ                    | Khai tên khóa Inventory không tin cậy.                                    | 401.                                                                   |
| Inventory · khóa sai                  | Tạo chữ ký HMAC đúng cấu trúc nhưng dùng secret khác.                     | 401.                                                                   |
| Inventory · ký sai method             | Ký như thể request là PUT, nhưng thực tế gửi POST.                        | 401; chữ ký phải khớp method thực tế.                                  |
| Inventory · ký sai path               | Ký cho /other nhưng gửi tới /inventory/reservations.                      | 401; không thể mang chữ ký của route khác sang dùng.                   |
| Inventory · chữ ký Ed25519 hợp lệ     | Order ký bằng private key đúng, Inventory kiểm bằng public key tương ứng. | 200, giữ hàng thành công.                                              |
| Inventory · Ed25519 sai khóa          | Giữ tên kid hợp lệ nhưng ký bằng private key khác.                        | 401; tên khóa đúng chưa đủ.                                            |
| Inventory · nonce tồn tại sau restart | Gửi hợp lệ, restart services với DB cũ rồi replay request đó.             | 200 trước restart,401 sau restart; không giữ thêm hàng.                |

**Sai chữ ký** là thay chữ ký bằng dữ liệu rác; **khóa sai** là thực sự ký nhưng dùng khóa không đúng. Hai trường hợp đều phải bị từ chối.

## 3. Login và access JWT

JWT là thẻ xác thực người dùng. **iss** là bên phát token, **aud** là đối tượng được phép nhận token, **exp** là thời điểm token hết hạn.

| Tên trên web                                 | Thử điều gì?                                                                         | Kết quả đúng cần thấy                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Login · sai password / user không tồn tại    | So sánh login sai mật khẩu với login bằng username không có.                         | Cả hai401 và cùng nội dung response, tránh tiết lộ tài khoản có tồn tại hay không. |
| JWT · login và access token, chưa có refresh | Login trong mode JWT, đặt hàng bằng access; gọi refresh/logout để xác nhận chưa bật. | Login200, order201; không refresh cookie, refresh/logout404; TTL120s.              |
| JWT · thiếu token                            | Gửi order mà không có Bearer token.                                                  | 401, không tạo reservation/order.                                                  |
| JWT · sai chữ ký                             | Token có hình thức hợp lệ nhưng ký bằng khóa khác.                                   | 401, không tạo reservation/order.                                                  |
| JWT · alg=none                               | Token tự khai không cần chữ ký.                                                      | 401; API không chấp nhận bỏ kiểm chữ ký.                                           |
| JWT · hết hạn, gọi token cũ trực tiếp        | Login lấy token TTL1giây, chờ hết hạn rồi gọi Order bằng token cũ.                   | Login200, order401; xem exp. Không tự refresh che mất401.                          |
| JWT · sai issuer                             | Token được ký bằng khóa đúng nhưng khai bên phát không đúng.                         | 401; chữ ký đúng chưa đủ.                                                          |
| JWT · sai audience                           | Token được ký bằng khóa đúng nhưng cấp cho đối tượng khác.                           | 401; không được mang token của hệ thống khác sang dùng.                            |

Các ca JWT bị từ chối phải dừng trước bước gọi Inventory. Xem trace để phân biệt lỗi ở Browser→Order với lỗi chữ ký ở Order→Inventory.

## 4. Refresh token và logout

Access JWT dùng để gọi API; refresh token dùng để xin access token mới. Refresh token **A** đổi thành **B** sau mỗi lần refresh. Các token nối tiếp nhau trong cùng phiên thuộc một **family**.

| Tên trên web                          | Thử điều gì?                                                                  | Kết quả đúng cần thấy                                                      |
| ------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Refresh · rotation A → B              | Login, dùng refresh A để lấy token mới, rồi đặt hàng bằng access token mới.   | Refresh200, refresh token đổi giá trị; order201.                           |
| Refresh · reuse A thu hồi cả family   | A đã đổi B; cố dùng A lần nữa, sau đó thử dùng B.                             | A cũ401; B cũng401 vì cả family bị thu hồi.                                |
| Refresh · từ chối sau logout          | Login, logout rồi dùng lại refresh token.                                     | Logout204, refresh401.                                                     |
| Refresh · hết hạn                     | Dùng refresh TTL1giây, đợi hết hạn rồi refresh.                               | 401.                                                                       |
| Refresh · hai request đồng thời       | Dùng cùng A để refresh hai lần cùng lúc.                                      | Một200, một401; token mới từ lần200 cũng bị thu hồi vì đã phát hiện reuse. |
| Refresh · thu hồi tồn tại sau restart | A đổi B, dùng lại A để thu hồi family; restart services với DB cũ rồi dùng B. | B vẫn401; restart không làm family sống lại.                               |
| Logout · JWT offline còn dùng đến exp | Logout, thử refresh và thử gọi Order bằng access JWT cũ còn hạn.              | Refresh401 nhưng order201. Đúng policy JWT offline của bài.                |

Các kịch bản nhóm này còn kiểm tra cột hash trong DB chứa hash SHA-256, không chứa nguyên refresh token.

**Điểm dễ nhầm:** sau khi bấm Đăng xuất, UI xóa access token nên thao tác đặt hàng thủ công nhận401. Scenario cuối cố tình giữ bản token cũ trong bộ nhớ của script để chứng minh server vẫn chấp nhận JWT đó đến exp.

## 5. Xoay khóa và lỗi vận hành

| Tên trên web                            | Thử điều gì?                                                                         | Kết quả đúng cần thấy                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Ed25519 · xoay K1 → K2 với traffic thật | Thêm public K2 ở Inventory → Order đổi kýK2 → gỡ trustK1, trong khi vẫn gửi request. | Traffic thiếu hàng vẫn409, không lỗi xác thực; request mới kýK1 bị401; Order dùngK2 tạo đơn201. |
| Nghiệp vụ · Inventory dừng              | Login rồi dừng Inventory trước khi gửi order.                                        | Order503. Snapshot cuối có thể ghi unavailable vì không đọc được Inventory đã dừng.             |
| Nghiệp vụ · timeout không trừ kho       | Inventory chậm2.5giây, trong khi Order chỉ chờ2giây.                                 | Order504; trong ca lab này Inventory hủy trước commit, không có reservation/order.              |
| CSRF · Origin khác bị từ chối           | Gửi login với Origin giả lập một website khác.                                       | 403. Đây là kiểm tra policy Origin, không phải mô phỏng đầy đủ mọi kiểu CSRF.                   |

Traffic khi xoay khóa cố tình dùng SKU không có hàng, nên409 là dấu hiệu **xác thực đã qua và nghiệp vụ vẫn xử lý được**. Cách này không làm cạn fixture trong lúc kiểm tra xoay khóa.

## Snapshot và kết quả assertions là gì?

### Snapshot: bảng dữ liệu trước/sau có mốc lời gọi

Web hiển thị bảng đầu/cuối toàn kịch bản và các bảng **Trước khi gửi #N / Sau khi nhận response #N**, gắn với số # trong bảng request. Mỗi request có thêm cột **Thử điều gì?** để phân biệt bước chuẩn bị, tấn công và kiểm tra sau tấn công. Dữ liệu JSON vẫn nằm trong mục thu gọn để đối chiếu.

Nếu các lời gọi chạy đồng thời, snapshot là trạng thái quan sát tại thời điểm đọc và có thể bao gồm tác động của request khác. Không quy toàn bộ thay đổi cho riêng một hàng; đối chiếu đầu/cuối nhóm. Số # là thứ tự bắt đầu lời gọi, không nhất thiết là thứ tự nhận response.

Ví dụ dữ liệu nền của kịch bản replay:

```json
{
  "before": { "stock": 10, "reservations": 0, "orders": 0 },
  "after": { "stock": 8, "reservations": 1, "orders": 0 },
  "passed": true
}
```

Đọc là: ban đầu có10 sản phẩm; sau hai lần gửi cùng request chỉ mất2 sản phẩm và chỉ có một reservation. Orders vẫn0 vì script gọi thẳng Inventory.

| Trường       | Ý nghĩa                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------ |
| before       | Dữ liệu trước khi thực hiện kịch bản.                                                      |
| after        | Dữ liệu sau kịch bản.                                                                      |
| stock        | Số lượng A1 còn trong kho.                                                                 |
| reservations | Số bản ghi giữ hàng thành công.                                                            |
| orders       | Số đơn hàng tạo thành công.                                                                |
| checkpoints  | Snapshot ở bước trung gian; hiện dùng để tách direct-call trong baseline.                  |
| exp          | Thời điểm hết hạn access JWT, tính bằng số giây từ Unix epoch; không phải số giây còn lại. |
| passed       | true nếu tất cả assertions của kịch bản đều chạy qua; false nếu có kiểm tra thất bại.      |
| failure      | Thông báo kiểm tra thất bại, chỉ có khi có lỗi tương ứng.                                  |
| unavailable  | Không lấy được snapshot; không có nghĩa là dữ liệu bằng0.                                  |

Trường không có giá trị được bỏ khỏi JSON, nên không phải scenario nào cũng có exp, checkpoints hoặc failure. Snapshot này tóm tắt kho/reservation/order; **không phải toàn bộ DB**, nên không thấy trạng thái refresh family trong đó.

### Assertions: những điều script yêu cầu phải đúng

Ví dụ replay có các điều kiện:

1. Hai lần gọi phải gồm một200 và một401.
2. Số reservation chỉ tăng1.
3. Tồn kho chỉ giảm2.

Chỉ nhìn401 chưa đủ: nếu server trả 401 nhưng vẫn trừ kho thêm lần nữa thì assertion dữ liệu sẽ bắt lỗi và scenario FAIL.

Web hiện hiển thị **kết quả tổng hợp** passed/failure; không hiển thị riêng từng assertion thành một dòng. Mỗi scenario có bộ assertions riêng, không phải scenario nào cũng kiểm tra mọi trường snapshot.

### Riêng baseline có hai mốc “sau” khác nhau

```text
Bắt đầu:                  stock10 / reservations0 / orders0
Gọi thẳng Inventory:      stock 8 / reservations1 / orders0
Đặt hàng hợp lệ qua Order: stock 6 / reservations2 / orders1
Đặt quá số lượng:         giữ nguyên
```

- checkpoints.directBefore/directAfter chứng minh lỗ hổng gọi thẳng Inventory.
- after là trạng thái cuối **toàn kịch bản**, tính cả lần tạo order tiếp theo.
- Vì vậy after=stock6 không có nghĩa direct-call đầu tiên đã trừ4 sản phẩm.

## Cách kiểm tra một scenario trong 30giây

1. Đọc tên để biết hành vi đang thử.
2. Xem bảng HTTP: request nào là setup/login, request nào là mục tiêu kiểm tra.
3. Xem before/after: dữ liệu có thay đổi đúng mong đợi không?
4. Xem passed/failure, rồi mở Nhật ký xác thực đã lọc để đọc reason của request đang hiển thị.

Trace ưu tiên request kết quả cuối; không phải danh sách mọi request trong scenario. Muốn xem tất cả request dùng bảng HTTP; muốn xem toàn bộ events/chi tiết từng bước xoay khóa, xem report HTML/JSON trong evidence.

Nếu demo ngắn, ưu tiên: **baseline-direct → inventory-missing → inventory-tamper → inventory-replay → inventory-stale → jwt-none → jwt-expired → refresh-reuse → logout-access-valid → key-rotation**, kèm thao tác login/đặt hàng thủ công.
