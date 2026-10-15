# Checklist sản phẩm nộp Block04

Bộ chính: [REPORT.md](REPORT.md), [REPORT.html](REPORT.html), [summary](evidence/submission-2026-10-15T14-07-57.974Z/summary.json). Kết quả36/36API,28 luồng UI/57 ảnh. Đây là kết quả chạy/thu thật, không phải xác nhận điểm của giảng viên.

## Giữ trong bài nộp

- README.md: chạy lại, keygen/env, script/versions, policy/trade-off.
- PLAN.md: quyết định cuối; PLAN-ARCHIVE.md: bản trong commit gốc, có giới hạn bằng chứng thời điểm.
- src/, client/, scripts/, tests/, package.json, package-lock.json, tsconfig.json, .gitignore, .prettierrc.json, .env.example.
- SIGNING-EXAMPLE.md: canonical/signature/verify thực, không có khóa.
- REPORT.md và REPORT.html; PRESENTATION.md, SCENARIOS-GUIDE.md, UI-DEMO-EVIDENCE.md hỗ trợ demo.
- Toàn thư mục **evidence/submission-2026-10-15T14-07-57.974Z/**: api/results.json, requests.csv, events.ndjson, cases/_.json/_.ndjson, environment.json; ui/captures.json, ảnh full/detail, observed-actions.json, events.ndjson; signature-examples.json, typecheck.log, summary.json, source-manifest.json.
- evidence/latest-submission.json giúp tìm bộ hiện tại. Các evidence lịch sử không bắt buộc mang vào gói nộp; không xóa chúng khỏi workspace.

## Loại khỏi gói nộp

- .local/ (khóa/DB runtime), node_modules/, .git/, .env thật, DB/sqlite, file log runtime chưa che.
- Secret/private key/access JWT/refresh token nguyên giá trị. Không copy .local/lab.json dù muốn người khác chạy; họ chạy npm run setup để sinh khóa mới.
- Slide đề/bài giảng tải về là tài liệu tham khảo, không phải source nhóm viết. Có thể lưu riêng nếu giảng viên cần, không cần gộp vào gói source.

## Kiểm tra trước khi gửi

- Mở REPORT.html từ thư mục source, ảnh trên slide và popup phải còn link tới evidence. Không gửi một mình REPORT.html vì ảnh là file cục bộ riêng.
- npm ci → npm run setup → npm start, Node>=22.21. Chạy từng ca theo script khi cần đối chiếu.
- npm run check:secrets; không có tracked .local/node_modules/.env/DB.
- Kiểm tra các file mới được đưa vào bản nộp: working tree chưa commit, HEAD không tự chứa các thay đổi này.
- Nhóm tự đọc diff và giải thích canonical, kid RAM, nonce DB, family, offline logout và private/public K1/K2.

## Ranh giới đánh giá

Tiêu chí kỹ thuật bắt buộc và hai phần mở rộng có evidence đạt. Tài liệu trước code có archive nhưng Git không có commit kế hoạch riêng để chứng minh độc lập thời điểm; PLAN cuối không được giả làm bản trước code. Phần nhóm tự trình bày/vấn đáp vẫn cần làm trực tiếp. Không dùng lời agent thay evidence hoặc kết luận giảng viên.
