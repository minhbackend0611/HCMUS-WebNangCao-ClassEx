# Block04 — các quyết định cuối cùng

Bản tổng hợp cuối ngày15/10/2026 theo code và các quyết định xuyên suốt cuộc trao đổi. **Đây là bản chốt sau triển khai, không giả làm tài liệu viết trước code.** [PLAN-ARCHIVE.md](PLAN-ARCHIVE.md) giữ nguyên PLAN đã có trong commit gốc; gồm phần kế hoạch ban đầu và các ghi nhận cập nhật. Git hiện chỉ có commit gộp, nên không dùng timestamp của bản tổng hợp này để chứng minh độc lập thời điểm lập kế hoạch. Không viết lại lịch sử Git.

## 1. Mục tiêu và cách tổ chức

Project độc lập trong Block04, dựa trên logic validation/đặt hàng/giữ hàng của Block03; không đưa tài liệu hay runtime cũ vào. Chọn REST giữa Order API và Inventory. Browser dùng JWT đại diện người dùng; Order ký request đại diện service. Thực hiện cả HMAC lẫn Ed25519, cùng hai phần mở rộng refresh rotation/logout và xoay khóa.

Ba process loopback: UI/proxy8080, Order8081, Inventory9090. Node>=22.21, TypeScript/tsx, Express, Zod, jose, bcryptjs và node:sqlite DatabaseSync; phiên bản khóa trong package-lock.json. Không cần Docker hay DB bên ngoài. SQLite của hai services tách riêng.

## 2. Các chế độ và dữ liệu

Baseline: chưa có chữ ký/JWT. HMAC: chỉ bảo vệ chặng Order→Inventory. JWT: HMAC + login/access, chưa cấp refresh. Refresh: thêm cookie/rotation/logout. Asymmetric: thay chữ ký nội bộ bằng Ed25519, giữ JWT và refresh.

Fixture A1 tồn10; user student có mật khẩu giả công khai, DB lưu bcrypt cost12. Quantity integer1..2147483647, SKU trim không rỗng tối đa80 ký tự; từ chối field thừa. Đủ kho tạo reservation và order; thiếu kho trả409 tại Order. Direct Inventory không tạo order.

Đổi chế độ hoặc reset tạo database mới, xóa phiên/UI history, đưa TTL và signer về mặc định. Giữ chế độ khi reset, giữ mục đang xem; file DB cũ và evidence không bị xóa.

## 3. Khóa: nơi lưu, nạp và sử dụng

Setup sinh secret HMAC32bytes, hai cặp Ed25519 s2s-k1/s2s-k2 và cặp jwt-1 riêng. Lưu file .local/lab.json, gitignored, tuyệt đối không đưa vào sản phẩm nộp. Launcher đọc file, truyền env trực tiếp khi spawn child, không cần file .env chứa khóa.

HMAC: Order/Inventory nhận SERVICE_HMAC_SECRET. Ed25519: Order nhận SERVICE_PRIVATE_KEYS, Inventory ban đầu chỉ nhận public K1 qua SERVICE_PUBLIC_KEYS. JWT key chỉ cấp cho Order. Không cấp private key/HMAC secret cho Inventory ở chế độ bất đối xứng.

Service parse env thành object state trong RAM: Order dùng state.kid/privateKeys; Inventory dùng state.trusted/publicKeys. kid là tên chọn khóa, không phải khóa và không truy vấn DB. Launcher lab giữ material cho thao tác thử có kiểm soát; các nút thử không phải khả năng của browser production.

Xoay khóa qua IPC có ACK: thêm public K2 vào Inventory, chuyển Order sang private K2, rồi ngừng tin public K1. Không restart giữa ba bước, không xóa nonce. Sau khi bỏ trust, public K1 có thể còn cache nhưng không được dùng kiểm request. Private K1 ở Order không bị xóa. Khởi động lượt demo mới về K1.

## 4. Chuỗi chuẩn hóa và chữ ký

Canonical UTF-8, mỗi trường một dòng LF, không LF cuối: v1 / algorithm / kid / HTTP method / path / Unix timestamp giây / nonce / SHA256 hex của raw body. Route /inventory/reservations; không query hay Content-Encoding. Order serialize một lần rồi ký và gửi đúng buffer; Inventory hash raw bytes nhận được.

Headers X-Service-Algorithm/Kid/Timestamp/Nonce/Signature. HMAC-SHA256 dùng secret decode base64url, output base64url. So sánh bằng timingSafeEqual sau kiểm độ dài. Ed25519 dùng cùng canonical, private key ký và public tương ứng kiểm. Canonical không chứa khóa, không phải ciphertext; canonical giống nhau vẫn có thể sai chữ ký nếu dùng khóa khác.

Timestamp ±60s theo verifier. Nonce random32bytes base64url, giữ SQLite180s; khóa unique và giao dịch chung với reservation để chống replay đồng thời. Request đã xác thực nhưng thiếu hàng cũng tiêu thụ nonce. Nonce và refresh tồn tại qua restart cùng DB.

## 5. Thứ tự kiểm và lỗi

Inventory kiểm đủ envelope, algorithm cấu hình, kid trong RAM, timestamp, định dạng nonce và chữ ký; sau đó kiểm method/input và vào transaction kiểm/ghi nonce rồi tồn kho/reservation. Lỗi401 chỉ UNAUTHENTICATED; reason chi tiết ở event nội bộ. Request sai không đi tới nghiệp vụ giữ hàng.

Snapshot phục vụ demo vẫn đọc DB trước/sau request, kể cả trước verifier; do đó **không tuyên bố toàn bộ request sai không chạm DB**. Đây là instrumentation lab, khác truy vấn nonce/nghiệp vụ. Order kiểm JWT offline trước gọi Inventory và ghi đơn.

Các mã:201 tạo order,409 thiếu hàng,400 input,401 auth,502 Inventory auth rejection qua Order,503 unavailable,504 timeout2s. Không retry nội bộ. Không thay đồng hồ hệ thống khi demo hết hạn.

## 6. Login và access JWT

Bcrypt qua library, cost12; user lạ vẫn chạy dummy compare và nhận cùng401 với sai mật khẩu. JWT dùng jose, EdDSA allowlist duy nhất, key riêng. Claims sub/iss=block04-order/aud=block04-browser/iat/exp/jti; TTL mặc định120s. jwtVerify kiểm signature/allowlist/iss/aud/exp và claims bắt buộc trước dùng sub trong nghiệp vụ.

Access chỉ ở memory browser, không localStorage/sessionStorage. Header và mọi claims thực có được hiển thị thành bảng; decode quan sát không thay xác minh. Không đưa nguyên token vào report/log. TTL hook1s cho API evidence hết hạn,5s cho ảnh demo,120s mặc định; hook chỉ ảnh hưởng token cấp tiếp theo.

## 7. Refresh, family và logout

Refresh random32bytes, opaque không phải JWT. SQLite lưu SHA256 hash, user_id/family_id/expires_at/revoked_at/replaced_by. Family có thời hạn tuyệt đối7ngày; rotation không kéo dài family.

Transaction đổi A→B, revoke A và liên kết replaced_by. A dùng lại: thu hồi mọi token trong family, commit trước401. Hai refresh đồng thời: chỉ một lần thành công, reuse thu hồi cả B. Logout thu hồi family, xóa cookie, xóa access hiện tại trong UI. Access JWT cũ vẫn được nhận tới exp do kiểm offline; không denylist/introspection.

Refresh trong cookie HttpOnly/SameSiteStrict/Path=/; Secure=false trên HTTP localhost, bật theo cấu hình khi HTTPS phù hợp. Kiểm Origin nếu có và không CORS. Bản A cũ/token trước logout phục vụ demo giữ trong memory server lab theo session cookie HttpOnly, không trả raw token về browser hay lưu plaintext trong DB. Sau logout, nút thử gửi lại chính token đã giữ trước logout.

## 8. UI cuối cùng

Hai tab Demo tương tác và Kiểm chứng cách ly. Demo có Baseline/Chữ ký/JWT/Refresh–Logout/Xoay khóa. Chọn mục chỉ đổi view, không tự reset/chuyển chế độ. Một nút chuyển chế độ tại mục đang xem; đầu trang chỉ thống kê tồn A1/reservations/orders và reset.

Hai cột: input/nút thử và bằng chứng thật theo request. Sáu nút chữ ký chính: valid, unsigned, tamper, replay, stale, wrong key; biến thể và input khác nằm trong Thử thêm. Canonical luôn hiện khi giải thích chữ ký; body lúc ký/nhận đặt cạnh nhau. Từng bước verifier chỉ đánh đạt khi có event; dừng sớm thì bước sau chưa thực hiện.

Không có bảng database hiện hành, JSON/log/request-response gốc trên UI. Giữ request/response dạng bảng, log format, snapshots và assertions. Lịch sử lọc theo mục, nhóm replay/auto refresh có request con. Snapshot lịch sử khác thống kê hiện hành. Auto refresh opt-in ở Refresh; mục JWT không tự refresh.

Xoay khóa giải thích Order là client của Inventory; K1/K2 là cặp khóa thuộc Order. Browser không giữ khóa S2S. Bảng private/public theo từng cặp, signer/trust hiện hành, ba bước và hai nút thử private K1/K2. Nút thử dùng khóa lab gọi thẳng Inventory qty1/nonce mới, không tạo order hay đổi signer. K2 trước trust401, sau thêm publicK2 được nhận; sau bỏ publicK1 thì K1 mới401, K2 còn dùng được. HTTP200 không đồng nghĩa còn hàng: xem reserved và snapshot.

## 9. Evidence và sản phẩm nộp

Theo yêu cầu cuối, không chạy lại browser regression suite. Thu ảnh thật ở UI người dùng cho các nút chính, không cần ảnh Thử thêm hay tab cách ly; thu logs tương ứng có requestId/status/reason/snapshot. Bộ API scenarios chạy độc lập để xuất logs đầy đủ cả required rejection và extension; bổ sung jwt-login-only chứng minh chế độ JWT chưa cấp refresh, TTL120 và access hợp lệ.

Lệnh evidence:submission tạo một thư mục timestamp gồm API results/events/per-case logs/requests.csv, ví dụ HMAC/Ed25519 tính bằng khóa lab không lộ khóa, ảnh UI full/detail, ledger đã che credential, environment và SHA256 source-manifest. Không lấy ảnh code hay lời agent thay evidence. Giữ lịch sử cũ nhưng chỉ link một bộ mới nhất trong báo cáo.

Sản phẩm: README chạy lại/keygen/env/scripts/versions; PLAN cuối và archive; source/lockfile; ví dụ canonical có output thực; bảng HMAC/Ed25519; REPORT.md bám tiêu chí/cách làm/sản phẩm; REPORT.html slide light mode có sơ đồ, ảnh bấm phóng to; audit checklist với đường dẫn bằng chứng. Không nộp .local, DB runtime, node_modules, .env thật, private key, secret, access/refresh nguyên giá trị.

## 10. Giới hạn và phần nhóm phải tự làm

HTTP loopback và SQLite single instance là lab, không benchmark/production audit. Chữ ký không mã hóa và không thay TLS. JWT offline không thu hồi tức thì. Chưa có transaction phân tán giữa giữ hàng và tạo order; crash có thể để lại reservation. Snapshot instrumentation thêm DB reads. Lab controls có quyền ký bằng fixture, không đưa ra Internet như API production.

Nhóm cần tự đọc diff, giải thích log và trình bày Problem/Solution/Demo/Evidence/Trade-off; không thể coi báo cáo agent là bằng chứng nhóm đã bảo vệ bài. Đánh giá tách tiêu chí kỹ thuật/sản phẩm có evidence khỏi năng lực thuyết trình trực tiếp.
