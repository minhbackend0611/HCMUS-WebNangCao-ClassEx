# Bằng Chứng Thực Nghiệm: [V2] F4 - LLM 503 kéo dài quá max retry -> DLQ -> Replay

- **Thời điểm thực thi:** 2026-11-18T15:42:28.546Z
- **Tổng thời gian chạy:** 13410 ms
- **Trạng thái:** **FAILED**
- **Marker / Fault giả lập:** `mock_fault_503 = true (Exceeded max attempts)`

---

## 1. Kết Quả Xác Minh (Verification Notes)
- Đúng 4 lượt thử được ghi nhận trong processing_attempts (Rule 5 & 6).
- Job chuyển thành DEAD_LETTERED và chuyển vào summaries.dlq.
- Replay API lấy message từ DLQ và publish lại vào summaries giữ nguyên message_id (Rule 7).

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
    "job_id": "J5130",
    "video_id": "V_F4",
    "status": "DEAD_LETTERED"
  }
]
```

### Bảng `processing_attempts`
```json
[
  {
    "id": 1,
    "job_id": "J5130",
    "message_id": "M5130",
    "attempt_number": 1,
    "worker_id": "W2",
    "redelivered": 0,
    "status": "TRANSIENT_ERROR",
    "error_type": "LLM_SERVER_503",
    "started_at": "2026-11-18 15:42:15",
    "finished_at": "2026-11-18 15:42:15"
  },
  {
    "id": 2,
    "job_id": "J5130",
    "message_id": "M5130",
    "attempt_number": 2,
    "worker_id": "W2",
    "redelivered": 0,
    "status": "TRANSIENT_ERROR",
    "error_type": "LLM_SERVER_503",
    "started_at": "2026-11-18 15:42:16",
    "finished_at": "2026-11-18 15:42:16"
  },
  {
    "id": 3,
    "job_id": "J5130",
    "message_id": "M5130",
    "attempt_number": 3,
    "worker_id": "W1",
    "redelivered": 0,
    "status": "TRANSIENT_ERROR",
    "error_type": "LLM_SERVER_503",
    "started_at": "2026-11-18 15:42:19",
    "finished_at": "2026-11-18 15:42:19"
  },
  {
    "id": 4,
    "job_id": "J5130",
    "message_id": "M5130",
    "attempt_number": 4,
    "worker_id": "W1",
    "redelivered": 0,
    "status": "TRANSIENT_ERROR",
    "error_type": "LLM_SERVER_503",
    "started_at": "2026-11-18 15:42:28",
    "finished_at": "2026-11-18 15:42:28"
  }
]
```

### Bảng `summaries`
```json
[]
```

---

## 4. Trạng Thái Workers & Mock-LLM
- **Số lần gọi Mock-LLM:** 4 lần
- **Trạng thái Worker W1:** RUNNING (PID: 260)
- **Trạng thái Worker W2:** STOPPED (PID: null)
