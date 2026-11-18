# Bằng Chứng Thực Nghiệm: [V1] H0 - Chạy bình thường (1 Job, W1/W2)

- **Thời điểm thực thi:** 2026-11-18T15:42:06.230Z
- **Tổng thời gian chạy:** 626 ms
- **Trạng thái:** **PASSED**
- **Marker / Fault giả lập:** `Không (Happy path)`

---

## 1. Kết Quả Xác Minh (Verification Notes)
- Client nhận mã HTTP 202 Accepted ngay sau khi RabbitMQ xác nhận (Publisher Confirm).
- Job kết thúc với trạng thái DONE, có 1 bản tóm tắt duy nhất trong bảng summaries.
- Bảng processing_attempts ghi nhận đúng 1 lần xử lý với status SUCCEEDED (redelivered = 0).
- Hàng đợi summaries, retry và dlq đều trống sau khi xử lý xong.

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
    "job_id": "J5601",
    "video_id": "V1",
    "status": "DONE"
  }
]
```

### Bảng `processing_attempts`
```json
[
  {
    "id": 1,
    "job_id": "J5601",
    "message_id": "M5601",
    "attempt_number": 1,
    "worker_id": "W1",
    "redelivered": 0,
    "status": "SUCCEEDED",
    "error_type": null,
    "started_at": "2026-11-18 15:42:05",
    "finished_at": "2026-11-18 15:42:06"
  }
]
```

### Bảng `summaries`
```json
[
  {
    "job_id": "J5601",
    "summary": "### Tóm tắt nội dung video: Video V1 (UF8uR6Z6KLc)\n\n**Điểm chính:**\n- **Chủ đề chính:** Tổng quan về..."
  }
]
```

---

## 4. Trạng Thái Workers & Mock-LLM
- **Số lần gọi Mock-LLM:** 1 lần
- **Trạng thái Worker W1:** RUNNING (PID: 150)
- **Trạng thái Worker W2:** RUNNING (PID: 151)
