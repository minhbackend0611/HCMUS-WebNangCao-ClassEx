# Web Nâng Cao - Bộ Bài Tập Thực Hành (Class Exercises)

Kho lưu trữ tập trung (Monorepo) quản lý toàn bộ các bài tập thực hành theo từng **Block** trong học kỳ.

---

## 📊 Bảng Theo Dõi Tiến Độ Môn Học (Block Tracker Matrix)

| Block | Chủ đề bài tập | Thư mục | Trạng thái | Báo cáo & Tài liệu |
| :---: | :--- | :---: | :---: | :---: |
| **01** | **Cart API** (RESTful API, OpenAPI 3.1, Validation, Logging) | [`Block01/`](Block01/) | 🟢 **100% Hoàn thành** (9/9 PASS) | [REPORT.md](Block01/REPORT.md) / [REPORT.html](Block01/REPORT.html) |
| **02** | **API Composition & N+1 Mitigation** (Microservices, BFF, GraphQL, DataLoader, Tracing) | [`Block02/`](Block02/) | 🟢 **100% Hoàn thành** (29/29 PASS) | [REPORT.md](Block02/REPORT.md) / [REPORT.html](Block02/REPORT.html) |
| **03** | **REST và gRPC** (Node.js/TS, Protobuf, Schema Evolution, Performance) | [`Block03/`](Block03/) | 🟢 **100% Hoàn thành** | [README.md](Block03/README.md) / [PRESENTATION.md](Block03/PRESENTATION.md) |
| **04** | *Đang cập nhật...* | `Block04/` | ⚪ *Chưa bắt đầu* | - |
| **05** | *Đang cập nhật...* | `Block05/` | ⚪ *Chưa bắt đầu* | - |
| **...** | *Các block tiếp theo (đến Block 20+)* | `...` | ⚪ *Chưa bắt đầu* | - |

---

## 🛡️ Chính Sách Bảo Mật Biến Môi Trường (Security Policy)

Repo áp dụng cơ chế **Phòng thủ đa tầng** để bảo đảm **100% không bao giờ lộ thông tin nhạy cảm** lên GitHub:
1. **Root `.gitignore`:** Tự động chặn đệ quy mọi file `.env`, `**/.env.*`, `node_modules/`, `logs/` ở tất cả các Block con.
2. **Block `.gitignore`:** Phòng thủ kép nội bộ tại từng thư mục Block.
3. **Native Git Pre-commit Hook:** Tự động quét và hủy lệnh commit ngay lập tức nếu phát hiện file `.env` bị đưa vào staging area.
4. **Mẫu an toàn:** Mỗi Block chỉ commit file `.env.example` chứa các giá trị mẫu đã được làm sạch.

---

## 👥 Hướng Dẫn Dành Cho Thành Viên Trong Nhóm (Team Workflow)

### 1. Sau khi Clone Repo lần đầu:
Kích hoạt Git Pre-commit Hook bảo vệ secrets (chỉ cần chạy 1 lần duy nhất):
```bash
git config core.hooksPath .githooks
```

### 2. Quy trình làm việc trên từng Block (Branching Model):
* **Nhánh `main`:** Lưu trữ code sạch, hoàn chỉnh và đã đạt nghiệm thu để nộp bài.
* **Tạo nhánh mới khi làm bài tập:**
  ```bash
  # Ví dụ làm bài Block 02:
  git checkout main
  git pull origin main
  git checkout -b feat/block02
  ```
* **Làm việc độc lập:** Mỗi Block hoàn toàn độc lập (`cd BlockXX`, tự chạy `npm install`, `npm run dev`, `docker compose up -d` riêng).
* **Mở Pull Request (PR):** Sau khi hoàn thành và tự kiểm thử đạt yêu cầu, push nhánh lên GitHub và tạo Pull Request để đồng đội review trước khi merge vào `main`.

### 3. Quy ước Commit Message (Conventional Commits):
* `feat(blockXX): <mô tả tính năng mới>`
* `fix(blockXX): <mô tả sửa lỗi>`
* `docs(blockXX): <cập nhật tài liệu, báo cáo>`
* `test(blockXX): <bổ sung kiểm thử nghiệm thu>`
