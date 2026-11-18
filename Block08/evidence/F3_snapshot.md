# Bằng Chứng Thực Nghiệm: [V2] F3 - Video không có caption (Permanent Error -> DLQ)

- **Thời điểm thực thi:** 2026-11-18T15:42:14.682Z
- **Tổng thời gian chạy:** 315 ms
- **Trạng thái:** **PASSED**
- **Marker / Fault giả lập:** `PERMANENT_ERROR (NO_CAPTION_PERMANENT)`

---

## 1. Kết Quả Xác Minh (Verification Notes)
- Không retry vô ích: Bảng processing_attempts chỉ có đúng 1 attempt duy nhất.
- Attempt có status PERMANENT_ERROR, error_type: NO_CAPTION_PERMANENT.
- Job chuyển ngay sang DEAD_LETTERED.
- Queue summaries.dlq ghi nhận đúng 1 message bị cô lập.

---

## 2. Snapshot RabbitMQ Queues
| Hàng đợi (Queue) | Ready Messages | Unacked Messages | Trạng thái mong đợi |
| :--- | :---: | :---: | :--- |
| `summaries` (Chính) | **0** | **0** | Trống sau khi worker hoàn tất |
| `summaries.retry` (TTL Backoff) | **0** | - | Chỉ chứa message khi đang chờ retry |
| `summaries.dlq` (Dead Letter) | **1** | - | Lưu trữ lỗi vĩnh viễn hoặc quá max retry |

---

## 3. Snapshot Database Tables
### Bảng `jobs`
```json
[
  {
    "job_id": "J4364",
    "video_id": "V9",
    "status": "DEAD_LETTERED"
  }
]
```

### Bảng `processing_attempts`
```json
[
  {
    "id": 1,
    "job_id": "J4364",
    "message_id": "M4364",
    "attempt_number": 1,
    "worker_id": "W2",
    "redelivered": 0,
    "status": "PERMANENT_ERROR",
    "error_type": "NO_CAPTION_PERMANENT",
    "started_at": "2026-11-18 15:42:14",
    "finished_at": "2026-11-18 15:42:14"
  }
]
```

### Bảng `summaries`
```json
[]
```

---

## 4. Trạng Thái Workers & Mock-LLM
- **Số lần gọi Mock-LLM:** 0 lần
- **Trạng thái Worker W1:** STOPPED (PID: null)
- **Trạng thái Worker W2:** RUNNING (PID: 239)
