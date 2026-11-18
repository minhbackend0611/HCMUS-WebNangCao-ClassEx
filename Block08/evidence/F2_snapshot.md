# Bằng Chứng Thực Nghiệm: [V2] F2 - LLM trả 429 hai lần đầu (Exponential Backoff)

- **Thời điểm thực thi:** 2026-11-18T15:42:13.907Z
- **Tổng thời gian chạy:** 4866 ms
- **Trạng thái:** **PASSED**
- **Marker / Fault giả lập:** `mock_fault_429 = 2 (Transient Error)`

---

## 1. Kết Quả Xác Minh (Verification Notes)
- Attempt 1: TRANSIENT_ERROR, Mã lỗi RATE_LIMIT_429, routing vào summaries.retry với TTL 1000ms.
- Attempt 2: TRANSIENT_ERROR, Mã lỗi RATE_LIMIT_429, routing vào summaries.retry với TTL 3000ms.
- Attempt 3: SUCCEEDED, hoàn tất tóm tắt và đổi job sang DONE.
- Tổng số lần gọi LLM: 3 lần.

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
    "job_id": "J9033",
    "video_id": "V_F2",
    "status": "DONE"
  }
]
```

### Bảng `processing_attempts`
```json
[
  {
    "id": 1,
    "job_id": "J9033",
    "message_id": "M9034",
    "attempt_number": 1,
    "worker_id": "W2",
    "redelivered": 0,
    "status": "TRANSIENT_ERROR",
    "error_type": "RATE_LIMIT_429",
    "started_at": "2026-11-18 15:42:09",
    "finished_at": "2026-11-18 15:42:09"
  },
  {
    "id": 2,
    "job_id": "J9033",
    "message_id": "M9034",
    "attempt_number": 2,
    "worker_id": "W1",
    "redelivered": 0,
    "status": "TRANSIENT_ERROR",
    "error_type": "RATE_LIMIT_429",
    "started_at": "2026-11-18 15:42:10",
    "finished_at": "2026-11-18 15:42:10"
  },
  {
    "id": 3,
    "job_id": "J9033",
    "message_id": "M9034",
    "attempt_number": 3,
    "worker_id": "W1",
    "redelivered": 0,
    "status": "SUCCEEDED",
    "error_type": null,
    "started_at": "2026-11-18 15:42:13",
    "finished_at": "2026-11-18 15:42:13"
  }
]
```

### Bảng `summaries`
```json
[
  {
    "job_id": "J9033",
    "summary": "### Tóm tắt nội dung video: Video V_F2 (UF8uR6Z6KLc)\n\n**Điểm chính:**\n- **Chủ đề chính:** Tổng quan ..."
  }
]
```

---

## 4. Trạng Thái Workers & Mock-LLM
- **Số lần gọi Mock-LLM:** 3 lần
- **Trạng thái Worker W1:** RUNNING (PID: 216)
- **Trạng thái Worker W2:** STOPPED (PID: null)
