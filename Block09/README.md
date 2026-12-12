# Block09 — Giao sự kiện tin cậy

## Chạy trên Windows / PowerShell

Mở Docker Desktop, dùng Node.js 22.21 trở lên và chạy từ thư mục Block09.

```powershell
npm ci
docker compose up -d --wait
npm run migrate
npm run seed
npm start
```

- Mở [Web app](http://localhost:4900/) hoặc [Dashboard](http://localhost:4900/dashboard).
- `npm run seed` đặt lại dữ liệu demo. Khi chạy lại và muốn giữ dữ liệu, chạy `docker compose up -d --wait` rồi `npm start`.
- Dùng Ctrl+C tại cửa sổ `npm start` để dừng manager và các process con. `docker compose stop` dừng PostgreSQL và giữ volume.
- Cấu hình mặc định nằm trong [.env.example](.env.example). Nếu cần thay cổng hoặc kết nối, đặt biến môi trường PowerShell trước khi chạy. Ví dụ `$env:PORT='5900'` đổi cổng manager. Ứng dụng đọc biến môi trường từ process.

Mở [REPORT.md](REPORT.md) để đọc kiến trúc và kết quả. Mở [REPORT.html](REPORT.html) trực tiếp trong trình duyệt để trình bày ngoại tuyến. Bấm ảnh trong slide cuối để phóng to. Giữ thư mục `report-assets/` cạnh file HTML khi sao chép.

`npm test` chạy H0–F10. `npm run test:slide26` đối chiếu trạng thái DB qua thao tác thủ công trên môi trường kiểm thử riêng. `node src/report-capture.mjs` dựng lại ảnh từ audit với Chrome hoặc Edge đã cài.

## Giao diện theo trạng thái database

Dashboard ưu tiên **Tự thao tác demo**: chọn marker, gọi complete, kill/restart hoặc chạy tiếp, bật/tắt fault và chụp mốc DB. Phía dưới hiển thị các bảng theo thứ tự **jobs → outbox → delivery_attempts → inbox → video_summaries**. Mỗi chặng lấy bản ghi thật từ PostgreSQL; không render payload JSON thô. video_summaries không có cột status; UI dùng version và applied_count.

Các nút thủ công chỉ cấu hình qua IPC, gửi HTTP hoặc start/stop/kill process thật; không chạy SQL để ép status theo expected. Chỉ nút Đặt lại dữ liệu nạp lại fixture. Một request complete chờ marker không khóa API quản lý: vẫn có thể kill/resume/restart trong khi HTTP chưa trả lời. Request thủ công được manager theo dõi tối đa 120 giây; webhook relay vẫn timeout đúng 2 giây.

Mỗi service hiện PID, trạng thái thực tế, marker đang gắn và marker đã chạm. Chọn dropdown chưa gắn marker: phải bấm **Chuẩn bị & gắn marker** (hoặc **Khởi động** nếu service đang tắt). UI chặn hoàn tất job khi lựa chọn chưa áp dụng. Marker dùng một lần; khi AT_MARKER, chọn **Kill thật** hoặc **Chạy tiếp**. Receiver có thêm **Ngắt response** tại marker sau commit inbox.

**Điều kiện trang 26:** chuẩn bị F2 tự dừng relay bằng lệnh stop thật trước khi gắn marker sender. Nhờ vậy, lúc sender đã commit nhưng chưa trả response, E42 vẫn PENDING và inbox còn rỗng. Nếu để relay chạy, nó vẫn có thể giao E42 dù sender đang giữ response: đây chính là hiện tượng lỗi demo đã tái hiện, không phải lý do để sửa ngược status trong DB. Chuẩn bị F1/F2 từ chối dữ liệu cũ đã có DONE/outbox/inbox; hãy Reset trước ca mới. API cấu hình mức thấp có `prepare:false` để kiểm tra negative control; UI không dùng lựa chọn này.

**Giữ mốc F4:** khi gắn marker receiver sau commit inbox, hệ thống tạm dừng worker và gắn `after_retryable_attempt_commit` cho relay. Sau khi ngắt response hoặc timeout, relay lưu RETRYABLE rồi dừng. Inbox giữ RECEIVED và `video_summaries` rỗng. Bấm **Ngắt response** nếu receiver còn ở marker, sau đó **Chạy tiếp** ở relay. Khi outbox DELIVERED, **Khởi động** worker để quan sát PROCESSED và `applied_count = 1`. Nếu chỉ bật fault ngắt một lần, các service còn lại tiếp tục chạy theo lịch bình thường.

Kill dùng SIGKILL (Node trên Windows kết thúc process bằng cơ chế hệ điều hành), đợi sự kiện exit thật; UI ghi PID, signal và xác nhận exit. Chạy tiếp giải phóng điểm chờ trong mã, không ném exception. Marker giữ tác vụ nghiệp vụ nhưng process vẫn sống để nhận IPC; ở receiver, các request khác và timeout/retry của relay có thể tiếp tục. Trạng thái DB hiển thị là dữ liệu đã commit: ví dụ F1 đang UPDATE trong transaction nhưng bảng nhìn từ kết nối dashboard vẫn là READY.

Bộ chọn **Mốc đang xem** có cả mốc thủ công và checkpoint tự động. Kill/resume/restart tự chụp trước/sau; nút **Chụp mốc DB hiện tại** lưu thêm khi cần. Thao tác và phản hồi HTTP hiện ở bảng nhỏ phía trên; file đầy đủ lưu vào `evidence/manual-<session_id>.json`. Reset mở phiên mới, giữ file phiên trước. Bộ ca H0–F10 vẫn có trong mục tự động thu gọn; chỉ bộ ca này tự reset fixture.

### Thứ tự demo thủ công theo slide

Reset trước từng ca. Các bước dưới đây không dùng nút chạy ca tự động.

| Ca | Tự thao tác | Dữ liệu cần chỉ ra |
|---|---|---|
| H0 | Hoàn tất J42 | DONE, DELIVERED, ACKNOWLEDGED/202, PROCESSED, version 1 / count 1 |
| F1 | Dừng relay; gắn marker sender sau UPDATE; hoàn tất J42; chờ AT_MARKER; Kill; khởi động sender không marker; hoàn tất lại; bật relay | Trước/sau kill: READY, không outbox; phục hồi mới DONE và có E42 |
| F2 | Reset; chọn marker sender sau commit và Chuẩn bị & gắn (relay tự dừng); hoàn tất J42; Kill; khởi động sender không marker; hoàn tất lại; bật relay | DONE/PENDING, không attempt/inbox/summary ở mốc lỗi; gọi lại vẫn E42 |
| F3 | Gắn marker relay sau 2xx; hoàn tất J42; chờ AT_MARKER; Kill relay; khởi động relay không marker | PENDING/STARTED và inbox đã có; restart thành UNKNOWN + attempt mới ACKNOWLEDGED; count 1 |
| F4 | Reset; gắn marker receiver; hoàn tất J42; Ngắt response; chờ relay AT_MARKER; quan sát; Chạy tiếp relay; đợi DELIVERED rồi khởi động worker | PENDING/RETRYABLE, một inbox RECEIVED và chưa có bản tóm tắt; retry giữ một inbox, worker xử lý một lần |
| F5 | Mở mục thử webhook; lần lượt gửi body sửa, chữ ký sai, timestamp cũ/tương lai | HTTP 401 thật cho từng request; inbox và video_summaries rỗng |
| F6 | Gửi 5 bản sao đồng thời; đợi worker; gửi cùng ID khác body đã ký đúng | 5 HTTP 202, sau đó 409; một inbox và count 1 |
| F7 | Dừng worker; hoàn tất J42, đợi DELIVERED; chọn marker worker trước commit rồi Khởi động; chờ AT_MARKER; Kill; Khởi động không marker | RECEIVED, chưa có projection đã commit; restart thành PROCESSED/count 1 |
| F8 | Áp dụng 503; hoàn tất J42; đợi 4 attempts/DEAD; chọn Bình thường và Áp dụng; Replay E42 | 4 lần lỗi, inbox rỗng; vòng 2 giữ cùng ID/nội dung, cuối cùng được giao |
| F9 | Hoàn tất J43, đợi PROCESSED; hoàn tất J42 | Hai inbox PROCESSED, bản hiện tại vẫn version 2/count 1 |
| F10 | Dừng worker; hoàn tất J42; chụp mốc; Khởi động worker | DELIVERED/RECEIVED và chưa có projection; sau đó PROCESSED và có kết quả |

Để chứng minh có thể thay đổi đường chạy, lặp F1 hoặc F7 nhưng bấm **Chạy tiếp** thay vì Kill: transaction được commit bình thường. Nội dung fixture/ID được cố định theo đề; status, attempt UUID, thời gian và PID được tạo từ quá trình chạy thực.

`npm run test:render` kiểm tra các bảng/status và chuyển snapshot cho 22 tổ hợp trang/ca, gồm F10 với inbox RECEIVED nhưng video_summaries còn rỗng. Đây là kiểm tra renderer với DOM giả lập, không phải kiểm tra bố cục trong trình duyệt.

`npm run test:manual` khởi chạy manager riêng ở 4930, sender/receiver 4931/4932 và hai DB prefix `block09_manualtest`; kiểm thử từng thao tác thủ công thay vì gọi scenario runner, không reset DB demo. `npm run test:manual-render` kiểm tra renderer với các snapshot marker/kill thật đã lưu. Kết quả ở `manual-test-results.json` và `manual-render-results.json`.

`npm run test:slide26` chạy cùng bộ test nhưng đối chiếu đầy đủ jobs/outbox/attempts/inbox/video_summaries/replays ở từng mốc trước kill, sau kill, sau restart và các ca HTTP/version. Có kiểm tra F2 mặc định relay đang chạy, stale fixture trả 409 mà không sửa DB, F4 giữ mốc sau attempt lỗi và backoff F8. Xem `evidence/slide26-summary.md` để đọc bảng tóm tắt; `slide26-audit.json` lưu expected/observed và snapshot đầy đủ. `npm run test:marker-ui` kiểm tra logic phía client khi mới chọn marker chưa áp dụng và thông báo dữ liệu cũ.

## Kiến trúc và transaction

```mermaid
flowchart LR
 UI[Web app / Dashboard :4900] --> M[Manager + Harness]
 M --> S[Sender API :4901]
 S --> SD[(DB sender)]
 SD --> R[Relay]
 R -->|HTTP webhook + HMAC| A[Receiver API :4902]
 A --> RD[(DB receiver)]
 RD --> W[Receiver worker]
 W --> RD
```

Manager là process quản trị bổ sung, không thay bốn process nghiệp vụ. PostgreSQL Docker mở riêng cổng loopback 5499. DB `block09_sender` có jobs/outbox/delivery_attempts/replays; DB `block09_receiver` có inbox/video_summaries. Hai DB không có transaction chung.

- Sender: khóa job, UPDATE DONE và INSERT outbox cùng transaction. Complete lại trả cùng event ID.
- Relay: transaction 1 ghi STARTED, commit; HTTP ngoài transaction; transaction 2 ghi kết quả cùng outbox. Restart đổi STARTED thành UNKNOWN và tính vào vòng. Không có cờ đang gửi hoặc lease. Chỉ chạy một relay.
- Receiver: raw bytes → timestamp/HMAC → JSON/schema → INSERT inbox commit → 202. Unique(source,event_id); bản sao 202, khác raw body 409. Source cố định theo cấu hình secret.
- Worker: khóa inbox bằng FOR UPDATE SKIP LOCKED, UPSERT khi version lớn hơn, tăng applied_count và ghi PROCESSED trong cùng transaction.
- Raw body giữ nguyên qua retry/replay. Timestamp, chữ ký và attempt ID mới mỗi lần gửi. HMAC SHA256 ký `timestamp + '.' + raw_body`; cửa sổ ±300 giây.
- HTTP timeout 2 giây, không redirect. 2xx DELIVERED; timeout/network/429/5xx retry; 3xx/4xx khác DEAD. Tối đa 4 attempts/vòng, chờ 1/3/9 giây từ ended_at trước. Retry-After hợp lệ lấy thời gian chờ lớn hơn. Replay chỉ khi DEAD, giữ event/body và lưu lịch sử vòng mới.

DELIVERED chỉ xác nhận inbox đã commit; PROCESSED mới xác nhận cập nhật nghiệp vụ. Inbox không bảo đảm lời gọi email/LLM một lần. Retry hữu hạn không bảo đảm giao được tới receiver tắt vô thời hạn.

## API giữ đúng route đề bài

| Process | Route | Ý nghĩa |
|---|---|---|
| Sender | POST /jobs/:job_id/complete | 200 sau commit; gọi lại giữ event |
| Sender | GET /events/:event_id | Outbox và attempts |
| Sender | POST /events/:event_id/replay | DEAD → vòng mới; trạng thái khác 409 |
| Receiver | POST /webhooks/summaries | 202 sau lưu inbox; 400/401/409 theo contract |
| Receiver | GET /inbox/:event_id | RECEIVED hoặc PROCESSED |
| Receiver | GET /videos/:video_id/summary | Bản hiện tại hoặc 404 |

`:id` trong source là tên tham số nội bộ tương ứng các tham số đề, URL không đổi. Headers: X-Webhook-Timestamp, X-Webhook-Signature, X-Delivery-Attempt. API quản trị và cả hai API nghiệp vụ chỉ bind 127.0.0.1.

## Demo và điều khiển

Bắt đầu bằng Reset database để có J42/E42 version 1, J43/E43 version 2 trên V7. Web app bấm hoàn tất job để quan sát kết quả receiver. Dashboard có chọn H0/F1–F10, các bảng DB trực tiếp và bộ chọn mốc dữ liệu; attempts và kết quả được hiển thị thành từng chặng.

Mỗi ca tự reset fixture. Bật “Dừng tại checkpoint” để dừng ở trạng thái lỗi, xem snapshot rồi “Phục hồi / Chạy tiếp”. Reset hủy scenario hiện tại, dừng các process, seed lại đúng hai DB demo; evidence đã xuất không bị xóa. Một thao tác điều khiển hoặc scenario tại một thời điểm. Fault bổ sung: 503, 429/Retry-After, 301, 400, timeout, ngắt socket sau commit một lần.

```powershell
npm run control -- kill sender
npm run control -- start sender
npm run control -- stop relay
npm run control -- start relay
npm run control -- reset
npm run control -- run F3
npm run control -- continue
```

Các script `npm run sender`, `relay`, `receiver`, `worker` chạy process độc lập khi không dùng manager. Không chạy đồng thời với process cùng vai trò do manager sở hữu.

Snapshot ghi thời gian và dữ liệu thật. Các bảng được đọc lần lượt, không tuyên bố snapshot nguyên tử xuyên hai DB. Dashboard báo dữ liệu cũ khi mất SSE.

## Kiểm thử và bằng chứng

```powershell
npm run check
npm test
npm run test:contract
```

Test dùng DB `block09_test_sender`/`block09_test_receiver`, cổng 4911/4912; không reset demo. Không chạy hai bộ test đồng thời. `evidence/test-results.json` là kết quả lượt tổng hợp gần nhất; các JSON UUID lưu từng lần chạy, gồm cả lượt thất bại để không che lỗi.

| Ca | Điều cần kiểm |
|---|---|
| H0 | DONE / DELIVERED / PROCESSED, applied_count=1 |
| F1 | Kill sender sau UPDATE, trước outbox; rollback READY, không event; phục hồi |
| F2 | Kill sender sau commit trước response; DONE/PENDING; complete giữ event |
| F3 | Kill relay sau 2xx; STARTED→UNKNOWN; gửi lại, một inbox, áp dụng một lần |
| F4 | Socket ngắt sau commit; retry không thêm inbox |
| F5 | Payload sửa, chữ ký sai, timestamp cũ/tương lai: 401, không inbox |
| F6 | 5 request đồng thời đều 202; khác body đã ký đúng:409 |
| F7 | Kill worker trước commit: rollback projection, inbox RECEIVED; restart áp dụng một lần |
| F8 | 4 lần 503, DEAD; replay giữ event/body và thành công |
| F9 | Version 2 trước 1; cả hai PROCESSED, version=2, count=1 |
| F10 | Worker tắt: DELIVERED/RECEIVED/404; bật mới có kết quả |

F1/F2/F3/F7 phát IPC marker rồi đứng chờ; harness SIGKILL đúng PID thật. Evidence có marker, PID, lệnh kill/start, exit và snapshot checkpoint. Backoff đo timestamp thật, chỉ cho phép sai số sớm tối đa 50 ms, không ép khoảng chờ về 0. Hệ điều hành có thể làm chạy muộn hơn. Startup có thời hạn 120 giây, độc lập timeout webhook 2 giây.

Migration 001 chạy một lần trong transaction, có bảng migrations riêng ở mỗi DB. Các ca chưa đạt giữ status FAILED và lỗi thực tế, không đổi expected để khớp implementation.
