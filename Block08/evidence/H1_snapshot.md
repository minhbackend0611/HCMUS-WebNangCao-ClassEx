# Bằng Chứng Thực Nghiệm: [V1] H1 - Hai video gửi đồng thời (Parallel Consumers)

- **Thời điểm thực thi:** 2026-11-18T15:42:07.321Z
- **Tổng thời gian chạy:** 644 ms
- **Trạng thái:** **PASSED**
- **Marker / Fault giả lập:** `Không (Tải đồng thời)`

---

## 1. Kết Quả Xác Minh (Verification Notes)
- Cả hai job J1 (J6676) và J2 (J6694) đều hoàn tất DONE.
- Các worker tham gia xử lý: W2, W1.
- Cả 2 message đều được phân phối theo mô hình Competing Consumers của RabbitMQ.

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
    "job_id": "J6676",
    "video_id": "V_H1_A",
    "status": "DONE"
  },
  {
    "job_id": "J6694",
    "video_id": "V_H1_B",
    "status": "DONE"
  }
]
```

### Bảng `processing_attempts`
```json
[
  {
    "id": 1,
    "job_id": "J6676",
    "message_id": "M6676",
    "attempt_number": 1,
    "worker_id": "W2",
    "redelivered": 0,
    "status": "SUCCEEDED",
    "error_type": null,
    "started_at": "2026-11-18 15:42:06",
    "finished_at": "2026-11-18 15:42:07"
  },
  {
    "id": 2,
    "job_id": "J6694",
    "message_id": "M6694",
    "attempt_number": 1,
    "worker_id": "W1",
    "redelivered": 0,
    "status": "SUCCEEDED",
    "error_type": null,
    "started_at": "2026-11-18 15:42:06",
    "finished_at": "2026-11-18 15:42:07"
  }
]
```

### Bảng `summaries`
```json
[
  {
    "job_id": "J6676",
    "snippet": "### Tóm tắt nội dung video: Video V_H1_A (UF8uR6Z6KLc)\n\n**Đi..."
  },
  {
    "job_id": "J6694",
    "snippet": "### Tóm tắt nội dung video: Video V_H1_B (UF8uR6Z6KLc)\n\n**Đi..."
  }
]
```

---

## 4. Trạng Thái Workers & Mock-LLM
- **Số lần gọi Mock-LLM:** 2 lần
- **Trạng thái Worker W1:** STOPPED (PID: null)
- **Trạng thái Worker W2:** STOPPED (PID: null)
