# Đối chiếu trang 26

Các mốc lấy từ API quản lý, PostgreSQL và process thật trên DB kiểm thử riêng. Mốc đầu tái hiện F2 khi bỏ điều kiện tắt relay; đây là negative control, không phải trạng thái yêu cầu của ca F2. Các mốc còn lại tuân theo điều kiện trang 26.

| Mốc | jobs | outbox | attempts | inbox | video_summaries | Khớp expected |
|---|---|---|---|---|---|---|
| F2 reproduction: relay left running (not the slide setup) | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 1 / 1 | E42 / 1 / 1 / ACKNOWLEDGED / 202 | sender / E42 / 1 / PROCESSED | V7 / 1 / 1 | Có |
| H0 initial | J42 / READY; J43 / READY | Rỗng | Rỗng | Rỗng | Rỗng | Có |
| H0 final | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 1 / 1 | E42 / 1 / 1 / ACKNOWLEDGED / 202 | sender / E42 / 1 / PROCESSED | V7 / 1 / 1 | Có |
| after_job_update_before_outbox at marker | J42 / READY; J43 / READY | Rỗng | Rỗng | Rỗng | Rỗng | Có |
| after_job_update_before_outbox stays at checkpoint | J42 / READY; J43 / READY | Rỗng | Rỗng | Rỗng | Rỗng | Có |
| after_job_update_before_outbox after kill | J42 / READY; J43 / READY | Rỗng | Rỗng | Rỗng | Rỗng | Có |
| after_job_update_before_outbox after recovery | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 1 / 1 | E42 / 1 / 1 / ACKNOWLEDGED / 202 | sender / E42 / 1 / PROCESSED | V7 / 1 / 1 | Có |
| after_sender_commit_before_response at marker | J42 / DONE; J43 / READY | E42 / J42 / PENDING / 1 / 1 | Rỗng | Rỗng | Rỗng | Có |
| after_sender_commit_before_response stays at checkpoint | J42 / DONE; J43 / READY | E42 / J42 / PENDING / 1 / 1 | Rỗng | Rỗng | Rỗng | Có |
| after_sender_commit_before_response after kill | J42 / DONE; J43 / READY | E42 / J42 / PENDING / 1 / 1 | Rỗng | Rỗng | Rỗng | Có |
| after_sender_commit_before_response after recovery | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 1 / 1 | E42 / 1 / 1 / ACKNOWLEDGED / 202 | sender / E42 / 1 / PROCESSED | V7 / 1 / 1 | Có |
| F1 alternative: resume without kill | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 1 / 1 | E42 / 1 / 1 / ACKNOWLEDGED / 202 | sender / E42 / 1 / PROCESSED | V7 / 1 / 1 | Có |
| F3 after 2xx before delivery commit | J42 / DONE; J43 / READY | E42 / J42 / PENDING / 1 / 1 | E42 / 1 / 1 / STARTED /  | sender / E42 / 1 / PROCESSED | V7 / 1 / 1 | Có |
| F3 after kill | J42 / DONE; J43 / READY | E42 / J42 / PENDING / 1 / 1 | E42 / 1 / 1 / STARTED /  | sender / E42 / 1 / PROCESSED | V7 / 1 / 1 | Có |
| F3 after restart | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 1 / 1 | E42 / 1 / 1 / UNKNOWN / ; E42 / 1 / 2 / ACKNOWLEDGED / 202 | sender / E42 / 1 / PROCESSED | V7 / 1 / 1 | Có |
| F4 after first lost response | J42 / DONE; J43 / READY | E42 / J42 / PENDING / 1 / 1 | E42 / 1 / 1 / RETRYABLE /  | sender / E42 / 1 / RECEIVED | Rỗng | Có |
| F4 checkpoint remains visible | J42 / DONE; J43 / READY | E42 / J42 / PENDING / 1 / 1 | E42 / 1 / 1 / RETRYABLE /  | sender / E42 / 1 / RECEIVED | Rỗng | Có |
| F4 retry accepted before worker starts | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 1 / 1 | E42 / 1 / 1 / RETRYABLE / ; E42 / 1 / 2 / ACKNOWLEDGED / 202 | sender / E42 / 1 / RECEIVED | Rỗng | Có |
| F4 after retry | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 1 / 1 | E42 / 1 / 1 / RETRYABLE / ; E42 / 1 / 2 / ACKNOWLEDGED / 202 | sender / E42 / 1 / PROCESSED | V7 / 1 / 1 | Có |
| F7 uncommitted projection | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 1 / 1 | E42 / 1 / 1 / ACKNOWLEDGED / 202 | sender / E42 / 1 / RECEIVED | Rỗng | Có |
| F7 after kill rollback | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 1 / 1 | E42 / 1 / 1 / ACKNOWLEDGED / 202 | sender / E42 / 1 / RECEIVED | Rỗng | Có |
| F7 after worker restart | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 1 / 1 | E42 / 1 / 1 / ACKNOWLEDGED / 202 | sender / E42 / 1 / PROCESSED | V7 / 1 / 1 | Có |
| F5 all rejected requests | J42 / READY; J43 / READY | Rỗng | Rỗng | Rỗng | Rỗng | Có |
| F6 duplicates and conflicting payload | J42 / READY; J43 / READY | Rỗng | Rỗng | sender / E42 / 1 / PROCESSED | V7 / 1 / 1 | Có |
| F8 four failures before replay | J42 / DONE; J43 / READY | E42 / J42 / DEAD / 1 / 1 | E42 / 1 / 1 / RETRYABLE / 503; E42 / 1 / 2 / RETRYABLE / 503; E42 / 1 / 3 / RETRYABLE / 503; E42 / 1 / 4 / RETRYABLE / 503 | Rỗng | Rỗng | Có |
| F8 replay round 2 | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 2 / 1 | E42 / 1 / 1 / RETRYABLE / 503; E42 / 1 / 2 / RETRYABLE / 503; E42 / 1 / 3 / RETRYABLE / 503; E42 / 1 / 4 / RETRYABLE / 503; E42 / 2 / 1 / ACKNOWLEDGED / 202 | sender / E42 / 1 / PROCESSED | V7 / 1 / 1 | Có |
| F9 version 2 applied first | J42 / READY; J43 / DONE | E43 / J43 / DELIVERED / 1 / 2 | E43 / 1 / 1 / ACKNOWLEDGED / 202 | sender / E43 / 2 / PROCESSED | V7 / 2 / 1 | Có |
| F9 old version processed but skipped | J42 / DONE; J43 / DONE | E42 / J42 / DELIVERED / 1 / 1; E43 / J43 / DELIVERED / 1 / 2 | E42 / 1 / 1 / ACKNOWLEDGED / 202; E43 / 1 / 1 / ACKNOWLEDGED / 202 | sender / E42 / 1 / PROCESSED; sender / E43 / 2 / PROCESSED | V7 / 2 / 1 | Có |
| F10 worker stopped | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 1 / 1 | E42 / 1 / 1 / ACKNOWLEDGED / 202 | sender / E42 / 1 / RECEIVED | Rỗng | Có |
| F10 worker resumed | J42 / DONE; J43 / READY | E42 / J42 / DELIVERED / 1 / 1 | E42 / 1 / 1 / ACKNOWLEDGED / 202 | sender / E42 / 1 / PROCESSED | V7 / 1 / 1 | Có |
