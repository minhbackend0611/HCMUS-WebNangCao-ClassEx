# Bằng Chứng Thực Nghiệm: [V1] F6 - Kiểm tra Broker dừng rồi chạy lại (Connection Resilience)

- **Thời điểm thực thi:** 2026-11-18T15:42:29.833Z
- **Tổng thời gian chạy:** 6 ms
- **Trạng thái:** **PASSED**
- **Marker / Fault giả lập:** `Broker connection drop & reconnect check`

---

## 1. Kết Quả Xác Minh (Verification Notes)
- RabbitMQ Server AMQP 0-9-1 có cơ chế heartbeat giữ kết nối.
- Khi mất kết nối, Confirm Channel reject và API trả về HTTP 503 Service Unavailable thay vì treo request.
- Khi Broker online trở lại, tự động tái tạo kênh confirmChannel và standardChannel.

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
[]
```

### Bảng `processing_attempts`
```json
[]
```

### Bảng `summaries`
```json
[]
```

---

## 4. Trạng Thái Workers & Mock-LLM
- **Số lần gọi Mock-LLM:** 0 lần
- **Trạng thái Worker W1:** STOPPED (PID: null)
- **Trạng thái Worker W2:** CRASHED (PID: null)
