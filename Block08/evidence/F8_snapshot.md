# Bằng Chứng Thực Nghiệm: [V3] F8 - Sập sau LLM trước khi Commit DB (Khoảng hở 3)

- **Thời điểm thực thi:** 2026-11-18T15:42:32.819Z
- **Tổng thời gian chạy:** 1235 ms
- **Trạng thái:** **PASSED**
- **Marker / Fault giả lập:** `after_llm_before_commit (Trigger process.exit(1))`

---

## 1. Kết Quả Xác Minh (Verification Notes)
- Attempt 1: CRASHED tại marker after_llm_before_commit.
- Message chưa ack được RabbitMQ giao lại cho Worker 2 (redelivered = 1).
- Vì DB chưa commit nên Worker 2 thực hiện gọi LLM và commit an toàn.
- Job hoàn tất với status DONE.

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
    "job_id": "J1576",
    "video_id": "V_F8",
    "status": "DONE"
  }
]
```

### Bảng `processing_attempts`
```json
[
  {
    "id": 1,
    "job_id": "J1576",
    "message_id": "M1576",
    "attempt_number": 1,
    "worker_id": "W1",
    "redelivered": 0,
    "status": "CRASHED",
    "error_type": "WORKER_CRASHED_AFTER_LLM_BEFORE_COMMIT",
    "started_at": "2026-11-18 15:42:31",
    "finished_at": "2026-11-18 15:42:32"
  },
  {
    "id": 2,
    "job_id": "J1576",
    "message_id": "M1576",
    "attempt_number": 2,
    "worker_id": "W1",
    "redelivered": 1,
    "status": "SUCCEEDED",
    "error_type": null,
    "started_at": "2026-11-18 15:42:32",
    "finished_at": "2026-11-18 15:42:32"
  }
]
```

### Bảng `summaries`
```json
[
  {
    "job_id": "J1576",
    "summary": "### Tóm tắt nội dung video: Video V_F8 (UF8uR6Z6KLc)\n\n**Điểm chính:**\n- **Chủ đề chính:** Tổng quan ..."
  }
]
```

---

## 4. Trạng Thái Workers & Mock-LLM
- **Số lần gọi Mock-LLM:** 2 lần
- **Trạng thái Worker W1:** CRASHED (PID: null)
- **Trạng thái Worker W2:** STOPPED (PID: null)
