# Bằng Chứng Thực Nghiệm: [V3] F1 - Sập Worker trước khi gọi LLM (before_llm_call)

- **Thời điểm thực thi:** 2026-11-18T15:42:08.588Z
- **Tổng thời gian chạy:** 831 ms
- **Trạng thái:** **PASSED**
- **Marker / Fault giả lập:** `before_llm_call (Trigger process.exit(1))`

---

## 1. Kết Quả Xác Minh (Verification Notes)
- Attempt 1 bị sập (status CRASHED, error_type: WORKER_CRASHED_BEFORE_LLM).
- RabbitMQ tự động giao lại message (Attempt 2 có cờ redelivered = 1).
- Worker còn lại nhận message, gọi LLM và commit DB thành công (SUCCEEDED).
- Không mất message nào, job kết thúc DONE an toàn.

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
    "job_id": "J7752",
    "video_id": "V_F1",
    "status": "DONE"
  }
]
```

### Bảng `processing_attempts`
```json
[
  {
    "id": 1,
    "job_id": "J7752",
    "message_id": "M7752",
    "attempt_number": 1,
    "worker_id": "W1",
    "redelivered": 0,
    "status": "CRASHED",
    "error_type": "WORKER_CRASHED_BEFORE_LLM",
    "started_at": "2026-11-18 15:42:07",
    "finished_at": "2026-11-18 15:42:07"
  },
  {
    "id": 2,
    "job_id": "J7752",
    "message_id": "M7752",
    "attempt_number": 2,
    "worker_id": "W2",
    "redelivered": 1,
    "status": "SUCCEEDED",
    "error_type": null,
    "started_at": "2026-11-18 15:42:07",
    "finished_at": "2026-11-18 15:42:08"
  }
]
```

### Bảng `summaries`
```json
[
  {
    "job_id": "J7752",
    "summary": "### Tóm tắt nội dung video: Video V_F1 (UF8uR6Z6KLc)\n\n**Điểm chính:**\n- **Chủ đề chính:** Tổng quan ..."
  }
]
```

---

## 4. Trạng Thái Workers & Mock-LLM
- **Số lần gọi Mock-LLM:** 1 lần
- **Trạng thái Worker W1:** CRASHED (PID: null)
- **Trạng thái Worker W2:** RUNNING (PID: 195)
