import { createHash } from "node:crypto";

// These are observations of committed rows, not a claim of a distributed transaction.
export function evidence(
  id: string | undefined,
  phase: string,
  s: any,
  requests: any[] = [],
  logs: any[] = [],
) {
  const checks: any[] = [];
  const add = (
    title: string,
    expected: string,
    observed: string,
    pass: boolean,
  ) => checks.push({ title, expected, observed, pass });
  const jobs = s.sender.jobs,
    out = s.sender.outbox,
    attempts = s.sender.delivery_attempts;
  const inbox = s.receiver.inbox,
    projections = s.receiver.video_summaries;
  const final = phase === "final",
    checkpoint = phase === "checkpoint";
  const projection = projections.find((p: any) => p.video_id === "V7");
  if (final && id === "F5") {
    add(
      "Từ chối request không hợp lệ",
      "4 phản hồi HTTP 401",
      `${requests.filter((r) => r.status === 401).length} phản hồi 401`,
      requests.filter((r) => r.status === 401).length === 4,
    );
    add(
      "Không lưu dữ liệu bị từ chối",
      "Inbox rỗng",
      `${inbox.length} bản ghi`,
      inbox.length === 0,
    );
    add(
      "Không cập nhật nghiệp vụ",
      "Chưa có bản tóm tắt",
      `${projections.length} bản tóm tắt`,
      projections.length === 0,
    );
  } else if (final && id) {
    add(
      "Mỗi sự kiện chỉ áp dụng một lần",
      "applied_count = 1",
      `applied_count = ${projection?.applied_count ?? "chưa có"}`,
      projection?.applied_count === 1,
    );
    add(
      "Giữ phiên bản mới nhất",
      `Phiên bản ${id === "F9" ? 2 : 1}`,
      `Phiên bản ${projection?.version ?? "chưa có"}`,
      projection?.version === (id === "F9" ? 2 : 1),
    );
    add(
      "Nhận bền vững, không thêm bản sao",
      `${id === "F9" ? 2 : 1} inbox, tất cả PROCESSED`,
      `${inbox.length} inbox; ${inbox.filter((i: any) => i.status === "PROCESSED").length} đã xử lý`,
      inbox.length === (id === "F9" ? 2 : 1) &&
        inbox.every((i: any) => i.status === "PROCESSED"),
    );
    if (id !== "F6") {
      add(
        "Hoàn tất job cùng ý định gửi",
        "Mỗi job DONE có đúng một outbox",
        `${jobs.filter((j: any) => j.status === "DONE").length} job DONE / ${out.length} sự kiện`,
        jobs
          .filter((j: any) => j.status === "DONE")
          .every(
            (j: any) =>
              out.filter((o: any) => o.job_id === j.job_id).length === 1,
          ),
      );
      add(
        "Sender đã nhận xác nhận giao",
        "Tất cả outbox DELIVERED",
        out.map((o: any) => `${o.event_id}: ${o.status}`).join(" · "),
        out.length > 0 && out.every((o: any) => o.status === "DELIVERED"),
      );
    }
    if (id === "F3")
      add(
        "Phục hồi attempt dang dở",
        "1 UNKNOWN, 1 ACKNOWLEDGED",
        attempts.map((a: any) => a.outcome).join(" · "),
        attempts.length === 2 &&
          attempts.filter((a: any) => a.outcome === "UNKNOWN").length === 1 &&
          attempts.filter((a: any) => a.outcome === "ACKNOWLEDGED").length ===
            1,
      );
    if (id === "F6") {
      add(
        "Năm bản sao đồng thời",
        "5 phản hồi 202",
        `${requests.filter((r) => r.status === 202).length} phản hồi 202`,
        requests.filter((r) => r.status === 202).length === 5,
      );
      add(
        "Cùng ID nhưng nội dung khác",
        "HTTP 409",
        `HTTP ${requests.find((r) => r.label === "Cùng ID, nội dung khác")?.status ?? "chưa có"}`,
        requests.some(
          (r) => r.label === "Cùng ID, nội dung khác" && r.status === 409,
        ),
      );
    }
    if (id === "F8")
      add(
        "Replay tạo vòng mới, giữ sự kiện",
        "E42 vòng 2, có lịch sử replay",
        `${out[0]?.event_id} · vòng ${out[0]?.round} · ${s.sender.replays.length} thao tác`,
        out[0]?.event_id === "E42" &&
          out[0]?.round === 2 &&
          s.sender.replays.length === 1,
      );
  }
  if (checkpoint && id === "F1") {
    add(
      "Rollback job chưa commit",
      "J42 READY",
      jobs[0]?.status,
      jobs[0]?.status === "READY",
    );
    add(
      "Không có outbox nửa vời",
      "0 sự kiện",
      `${out.length} sự kiện`,
      out.length === 0,
    );
  }
  if (checkpoint && id === "F2") {
    add(
      "Job đã commit",
      "J42 DONE",
      jobs[0]?.status,
      jobs[0]?.status === "DONE",
    );
    add(
      "Ý định gửi còn bền vững",
      "E42 PENDING",
      out[0]?.status,
      out[0]?.status === "PENDING",
    );
    add(
      "Client mất phản hồi sau commit",
      "Lỗi kết nối được ghi nhận",
      requests.some((r) => r.error)
        ? "Đã ghi nhận lỗi kết nối"
        : "Chưa ghi nhận",
      requests.some((r) => r.error),
    );
  }
  if (checkpoint && id === "F3") {
    add(
      "Receiver đã lưu sự kiện",
      "1 inbox",
      `${inbox.length} inbox`,
      inbox.length === 1,
    );
    add(
      "Sender chưa đánh dấu giao",
      "PENDING / STARTED",
      `${out[0]?.status} / ${attempts[0]?.outcome}`,
      out[0]?.status === "PENDING" && attempts[0]?.outcome === "STARTED",
    );
  }
  if (checkpoint && id === "F4") {
    add("Worker chưa cập nhật nghiệp vụ", "Inbox RECEIVED, chưa có bản tóm tắt", `${inbox[0]?.status ?? '—'} / ${projections.length} bản tóm tắt`, inbox[0]?.status === "RECEIVED" && projections.length === 0);
    add(
      "Inbox tồn tại dù mất phản hồi",
      "1 inbox",
      `${inbox.length} inbox`,
      inbox.length === 1,
    );
    add(
      "Sender phân loại lỗi tạm thời",
      "Có RETRYABLE",
      attempts.map((a: any) => a.outcome).join(" · "),
      attempts.some((a: any) => a.outcome === "RETRYABLE"),
    );
  }
  if (checkpoint && id === "F7") {
    add(
      "Dấu xử lý chưa commit",
      "Inbox RECEIVED",
      inbox[0]?.status,
      inbox[0]?.status === "RECEIVED",
    );
    add(
      "Thay đổi nghiệp vụ đã rollback",
      "Chưa có projection",
      `${projections.length} bản tóm tắt`,
      projections.length === 0,
    );
  }
  if (checkpoint && id === "F8") {
    add(
      "Hết đúng bốn lần gửi",
      "4 lần, event DEAD",
      `${attempts.length} lần · ${out[0]?.status}`,
      attempts.length === 4 && out[0]?.status === "DEAD",
    );
    add(
      "Receiver chưa nhận sự kiện",
      "Inbox rỗng",
      `${inbox.length} inbox`,
      inbox.length === 0,
    );
  }
  if (checkpoint && id === "F9")
    add(
      "Phiên bản mới được xử lý trước",
      "Version 2, applied_count = 1",
      `Version ${projection?.version} · count ${projection?.applied_count}`,
      projection?.version === 2 && projection?.applied_count === 1,
    );
  if (checkpoint && id === "F10") {
    add(
      "Đã giao, chưa xử lý",
      "DELIVERED / RECEIVED",
      `${out[0]?.status} / ${inbox[0]?.status}`,
      out[0]?.status === "DELIVERED" && inbox[0]?.status === "RECEIVED",
    );
    add(
      "Ứng dụng chưa có kết quả",
      "API tóm tắt HTTP 404",
      `HTTP ${requests.find((r) => r.path === "/videos/V7/summary")?.status ?? "chưa có"}`,
      requests.some((r) => r.path === "/videos/V7/summary" && r.status === 404),
    );
  }
  if (["F1", "F2", "F3", "F7"].includes(id || "") && (checkpoint || final)) {
    const role = id === "F3" ? "relay" : id === "F7" ? "worker" : "sender";
    const mark = logs.find((l) => l.role === role && l.type === "marker");
    const kill = logs.find(
      (l) => l.role === role && l.type === "kill" && l.pid === mark?.pid,
    );
    const exit = logs.find(
      (l) => l.role === role && l.type === "exit" && l.pid === mark?.pid,
    );
    add(
      "Kill process thật tại marker",
      "Marker → SIGKILL → process thoát",
      mark
        ? `${mark.name} · PID ${mark.pid}${exit ? " · đã thoát" : ""}`
        : "Chưa có marker",
      Boolean(mark && kill && exit),
    );
  }
  const ordered = [...attempts].sort(
    (a: any, b: any) => Date.parse(a.started_at) - Date.parse(b.started_at),
  );
  const retries = ordered.map((a: any) => {
    const prev = ordered.find(
      (p: any) =>
        p.event_id === a.event_id &&
        p.round === a.round &&
        p.ordinal === a.ordinal - 1,
    );
    const measured = prev?.ended_at
      ? Date.parse(a.started_at) - Date.parse(prev.ended_at)
      : null;
    const minimum = prev ? [1000, 3000, 9000][a.ordinal - 2] : null;
    return {
      ...a,
      wait_ms: measured,
      minimum_ms: minimum,
      backoff_ok: measured === null ? null : measured >= minimum! - 50,
    };
  });
  if (id === "F8" && (checkpoint || final))
    for (const a of retries.filter((a: any) => a.round === 1 && a.ordinal > 1))
      add(
        `Backoff trước lần ${a.ordinal}`,
        `Ít nhất ${a.minimum_ms / 1000} giây (dung sai 50 ms)`,
        `${(a.wait_ms / 1000).toFixed(3)} giây`,
        a.backoff_ok,
      );
  const integrity = out.map((o: any) => {
    const i = inbox.find((i: any) => i.event_id === o.event_id);
    return {
      event_id: o.event_id,
      sender_hash: createHash("sha256").update(o.raw_body).digest("hex"),
      receiver_hash: i
        ? createHash("sha256").update(i.raw_body).digest("hex")
        : null,
      match: i ? o.raw_body === i.raw_body : null,
    };
  });
  if (final && id && id !== "F5" && id !== "F6")
    add(
      "Giữ nguyên nội dung khi giao lại",
      "Hash sender và receiver trùng nhau",
      integrity.every((i: any) => i.match)
        ? "Tất cả sự kiện trùng khớp"
        : "Có sự kiện chưa trùng khớp",
      integrity.length > 0 && integrity.every((i: any) => i.match),
    );
  return { phase, checks, attempts: retries, integrity };
}
