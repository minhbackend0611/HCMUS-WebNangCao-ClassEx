# Block 06 · MiniDrive và SpiceDB

MiniDrive minh họa phân quyền theo mô hình Zanzibar cho môn Web Nâng Cao (HCMUS). Backend Express gọi SpiceDB qua gRPC để kiểm quyền trên file. PostgreSQL lưu dữ liệu ứng dụng. Giao diện React cho phép đổi danh tính demo, xem quyền của từng thành viên và theo dõi luồng HTTP, gRPC và SQL.

- [Báo cáo Markdown](REPORT.md) giải thích Zanzibar, các đánh đổi trong bài báo Google và cách MiniDrive tích hợp SpiceDB.
- [Slide trình chiếu](REPORT.html) mở trực tiếp trong trình duyệt. Dùng phím **← / →** để đổi slide và bấm ảnh để phóng to.
- [Hướng dẫn lab](LIVE_LAB.md) có cấu hình, kịch bản V1–V5 và hướng dẫn kiểm thử.

## Chạy MiniDrive

Cần Node.js 22.18 trở lên, Docker Compose và kết nối mạng cho lần tải đầu tiên.

> **Trước khi chạy lệnh, hãy mở Docker Desktop và đợi Docker Engine khởi động.** Khi thấy mục `Server`, chạy các lệnh bên dưới.

Chạy trong thư mục `Block06`.

```sh
npm ci
npm run lab
```

Mở [MiniDrive](http://localhost:3100). [SpiceDB Playground](http://localhost:3101) là môi trường riêng để thử schema và quan hệ.

## Ví dụ · Bob đọc `budget.txt`

1. Chọn **V1**, chọn **Act as → bob**, nhập `budget` vào **Resource ID** rồi bấm **Read**. Bob là thành viên Acme nên kế thừa quyền đọc ở Finance. Kết quả là `200 · ALLOWED`.
2. Chọn **V2** và lặp lại với cùng người dùng, ID và thao tác. V2 bỏ quyền đọc mặc định của thành viên Acme. Bob thuộc Engineering, còn quyền ở Finance được cấp cho nhóm `acme-finance`. Kết quả là `403 · DENIED`.
3. Trong **Request journey**, bấm bước `checkPermission` để xem API hỏi SpiceDB về quyền `view`. Đối chiếu với [bốn ảnh trong báo cáo](REPORT.html#evidence-v1).

## Mã nguồn và kiểm thử

- [src/model.ts](src/model.ts) chứa schema, quan hệ mẫu và kịch bản. [src/engine.ts](src/engine.ts) gọi SpiceDB. [src/server.ts](src/server.ts) áp dụng quyết định ở các route.
- [web/](web/) chứa giao diện React, [fixtures/](fixtures/) chứa dữ liệu thử cho Playground và [evidence/](evidence/) chứa ảnh trace V1 và V2.
- Khi MiniDrive đang chạy, dùng `npm run test:regression` để kiểm tra backend hoặc `npm run test:ui` để kiểm tra giao diện. Chạy tuần tự vì các bộ test thay đổi trạng thái lab.

[TaskFlow](index.html) là bản mô phỏng riêng của phần Task Management API. Có thể mở trực tiếp trong trình duyệt.
