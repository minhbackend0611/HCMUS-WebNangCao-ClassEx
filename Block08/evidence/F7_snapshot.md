# Bằng Chứng Thực Nghiệm: [V1] F7 - Hai yêu cầu tóm tắt lại video V7 (Version Ordering)

- **Thời điểm thực thi:** 2026-11-18T15:42:31.123Z
- **Tổng thời gian chạy:** 842 ms
- **Trạng thái:** **FAILED**
- **Marker / Fault giả lập:** `Version Racing (version 1 vs version 2)`

---

## 1. Kết Quả Xác Minh (Verification Notes)
- Cả hai job version 1 và version 2 đều được xử lý và lưu bản ghi lịch sử vào database.
- Trường current_summary_version của video V7 là 2 (Rule 8).
- Không xảy ra tình trạng job cũ xong sau ghi đè làm mất bản tóm tắt mới.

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
    "job_id": "J0275",
    "video_id": "V7",
    "version": 1,
    "status": "DONE"
  },
  {
    "job_id": "J0291",
    "video_id": "V7",
    "version": 2,
    "status": "DONE"
  }
]
```

### Bảng `processing_attempts`
```json
[
  {
    "id": 1,
    "job_id": "J0275",
    "message_id": "M0275",
    "attempt_number": 1,
    "worker_id": "W2",
    "redelivered": 0,
    "status": "SUCCEEDED",
    "error_type": null,
    "started_at": "2026-11-18 15:42:30",
    "finished_at": "2026-11-18 15:42:30"
  },
  {
    "id": 2,
    "job_id": "J0291",
    "message_id": "M0291",
    "attempt_number": 1,
    "worker_id": "W2",
    "redelivered": 0,
    "status": "SUCCEEDED",
    "error_type": null,
    "started_at": "2026-11-18 15:42:30",
    "finished_at": "2026-11-18 15:42:30"
  }
]
```

### Bảng `summaries`
```json
[
  {
    "job_id": "J0275",
    "version": 1,
    "snippet": "### Tóm tắt nội dung video: Video V7 (UF8uR6Z6KLc)\n\n**Điểm c..."
  },
  {
    "job_id": "J0291",
    "version": 2,
    "snippet": "### Tóm tắt nội dung video: Video V7 (UF8uR6Z6KLc)\n\n**Điểm c..."
  }
]
```

---

## 4. Trạng Thái Workers & Mock-LLM
- **Số lần gọi Mock-LLM:** 2 lần
- **Trạng thái Worker W1:** RUNNING (PID: 304)
- **Trạng thái Worker W2:** RUNNING (PID: 305)
