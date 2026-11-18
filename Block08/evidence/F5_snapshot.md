# Bằng Chứng Thực Nghiệm: [V3] F5 - Sập sau Commit DB trước khi ACK (Idempotency)

- **Thời điểm thực thi:** 2026-11-18T15:42:29.826Z
- **Tổng thời gian chạy:** 831 ms
- **Trạng thái:** **PASSED**
- **Marker / Fault giả lập:** `after_commit_before_ack (Trigger process.exit(1))`

---

## 1. Kết Quả Xác Minh (Verification Notes)
- Attempt 1: SUCCEEDED, đã commit bản tóm tắt vào bảng summaries nhưng process bị kill trước khi gửi ack.
- Attempt 2: Nhận message với redelivered = 1, phát hiện job đã DONE trong DB.
- Attempt 2 ghi status DUPLICATE và ack ngay lập tức, không gọi lại LLM (bảo toàn chi phí API).
- Bảng summaries chỉ có đúng 1 bản ghi duy nhất (UNIQUE constraint job_id).

---

## 2. Snapshot RabbitMQ Queues
| Hàng đợi (Queue) | Ready Messages | Unacked Messages | Trạng thái mong đợi |
| :--- | :---: | :---: | :--- |
| `summaries` (Chính) | **0** | **0** | Trống sau khi worker hoàn tất |
| `summaries.retry` (TTL Backoff) | **0** | - | Chỉ chứa message khi đang chờ retry |
| `summaries.dlq` (Dead Letter) | **0** | - | Lưu trữ lỗi vĩnh viễn hoặc quá max retry |

---

## 3. Snapshot Database Tables
### Bảng `jobs`
```json
[
  {
    "job_id": "J8993",
    "video_id": "V_F5",
    "status": "DONE"
  }
]
```

### Bảng `processing_attempts`
```json
[
  {
    "id": 1,
    "job_id": "J8993",
    "message_id": "M8993",
    "attempt_number": 1,
    "worker_id": "W2",
    "redelivered": 0,
    "status": "SUCCEEDED",
    "error_type": null,
    "started_at": "2026-11-18 15:42:29",
    "finished_at": "2026-11-18 15:42:29"
  },
  {
    "id": 2,
    "job_id": "J8993",
    "message_id": "M8993",
    "attempt_number": 2,
    "worker_id": "W2",
    "redelivered": 1,
    "status": "DUPLICATE",
    "error_type": null,
    "started_at": "2026-11-18 15:42:29",
    "finished_at": "2026-11-18 15:42:29"
  }
]
```

### Bảng `summaries`
```json
[
  {
    "job_id": "J8993",
    "summary": "### Tóm tắt nội dung video: Video V_F5 (UF8uR6Z6KLc)\n\n**Điểm chính:**\n- **Chủ đề chính:** Tổng quan ..."
  }
]
```

---

## 4. Trạng Thái Workers & Mock-LLM
- **Số lần gọi Mock-LLM:** 1 lần
- **Trạng thái Worker W1:** STOPPED (PID: null)
- **Trạng thái Worker W2:** CRASHED (PID: null)
