# Bằng Chứng Thực Nghiệm: [V0] B0 - Đo bản đồng bộ Baseline (5 Request)

- **Thời điểm thực thi:** 2026-11-18T15:42:05.154Z
- **Tổng thời gian chạy:** 2666 ms
- **Trạng thái:** **PASSED**
- **Marker / Fault giả lập:** `Không (Chạy đồng bộ tuần tự, chặn HTTP request)`

---

## 1. Kết Quả Xác Minh (Verification Notes)
- Cả 5 request đều nhận mã 200 OK trực tiếp từ API.
- Thời gian phản hồi trung bình: 533 ms.
- Queue RabbitMQ luôn trống (0 message) vì không dùng broker.
- Mock-LLM được gọi 5 lần cho 5 job tuần tự.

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
    "job_id": "J2484",
    "version": 1,
    "status": "DONE",
    "latency_ms": 545
  },
  {
    "job_id": "J3022",
    "version": 2,
    "status": "DONE",
    "latency_ms": 532
  },
  {
    "job_id": "J3555",
    "version": 3,
    "status": "DONE",
    "latency_ms": 524
  },
  {
    "job_id": "J4078",
    "version": 4,
    "status": "DONE",
    "latency_ms": 532
  },
  {
    "job_id": "J4611",
    "version": 5,
    "status": "DONE",
    "latency_ms": 533
  }
]
```

### Bảng `processing_attempts`
```json
[]
```

### Bảng `summaries`
```json
[
  {
    "job_id": "J2484",
    "version": 1,
    "summary_snippet": "### Tóm tắt nội dung video: Video V_B0 (UF8uR6Z6KLc)\n\n**Điểm chính:**\n- **Chủ đề..."
  },
  {
    "job_id": "J3022",
    "version": 2,
    "summary_snippet": "### Tóm tắt nội dung video: Video V_B0 (UF8uR6Z6KLc)\n\n**Điểm chính:**\n- **Chủ đề..."
  },
  {
    "job_id": "J3555",
    "version": 3,
    "summary_snippet": "### Tóm tắt nội dung video: Video V_B0 (UF8uR6Z6KLc)\n\n**Điểm chính:**\n- **Chủ đề..."
  },
  {
    "job_id": "J4078",
    "version": 4,
    "summary_snippet": "### Tóm tắt nội dung video: Video V_B0 (UF8uR6Z6KLc)\n\n**Điểm chính:**\n- **Chủ đề..."
  },
  {
    "job_id": "J4611",
    "version": 5,
    "summary_snippet": "### Tóm tắt nội dung video: Video V_B0 (UF8uR6Z6KLc)\n\n**Điểm chính:**\n- **Chủ đề..."
  }
]
```

---

## 4. Trạng Thái Workers & Mock-LLM
- **Số lần gọi Mock-LLM:** 5 lần
- **Trạng thái Worker W1:** STOPPED (PID: null)
- **Trạng thái Worker W2:** STOPPED (PID: null)
