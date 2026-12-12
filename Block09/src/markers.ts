export const markers: Record<string, { value: string; label: string }[]> = {
  sender: [
    {
      value: "after_job_update_before_outbox",
      label: "F1 · Sau UPDATE job, trước INSERT outbox / commit",
    },
    {
      value: "after_sender_commit_before_response",
      label: "F2 · Sau commit, trước response",
    },
  ],
  relay: [
    {
      value: "after_http_2xx_before_delivery_commit",
      label: "F3 · Sau HTTP 2xx, trước ghi DELIVERED",
    },
    {
      value: "after_retryable_attempt_commit",
      label: "F4 · Sau lưu attempt lỗi, trước lần retry tiếp",
    },
  ],
  receiver: [
    {
      value: "after_inbox_commit_before_response",
      label: "F4 · Sau commit inbox, trước response",
    },
  ],
  worker: [
    {
      value: "after_projection_write_before_commit",
      label: "F7 · Sau ghi projection, trước commit",
    },
  ],
};
export const faults = ["", "503", "429", "301", "400", "timeout", "disconnect"];
export function validMarker(role: string, value: string) {
  return value === "" || markers[role]?.some((m) => m.value === value);
}
