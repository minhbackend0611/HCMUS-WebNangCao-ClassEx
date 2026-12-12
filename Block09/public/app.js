const $ = (id) => document.getElementById(id),
  dashboard = document.body.dataset.page === "dashboard";
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const labels = {
  READY: "Sẵn sàng",
  DONE: "Đã hoàn tất",
  PENDING: "Chờ giao",
  DELIVERED: "Đã giao",
  DEAD: "Hết lượt / bị từ chối",
  RECEIVED: "Đã lưu bền vững",
  PROCESSED: "Đã xử lý",
  RUNNING: "Đang chạy",
  STARTING: "Đang khởi động",
  STOPPED: "Đã dừng",
  AT_MARKER: "Đang ở marker",
  PAUSED: "Chờ phục hồi",
  PASSED: "Kiểm chứng đạt",
  FAILED: "Kiểm chứng chưa đạt",
  STARTED: "Đang gửi / chưa chốt",
  ACKNOWLEDGED: "Đã xác nhận",
  RETRYABLE: "Sẽ gửi lại",
  REJECTED: "Bị từ chối",
  UNKNOWN: "Không biết kết quả",
};
const roleNames = {
  sender: "Sender API",
  relay: "Relay",
  receiver: "Receiver API",
  worker: "Receiver worker",
};
const scenarios = {
  H0: ["Luồng thành công", "Giao và xử lý bình thường"],
  F1: ["Sender chết trước outbox", "Chứng minh rollback nguyên tử"],
  F2: ["Sender chết sau commit", "Commit bền vững, client mất phản hồi"],
  F3: ["Relay chết sau 2xx", "Phục hồi attempt UNKNOWN"],
  F4: ["Mất phản hồi sau inbox", "Gửi lại không thêm bản sao"],
  F5: ["Chữ ký & thời gian sai", "4 request bị từ chối · HTTP 401"],
  F6: ["Năm bản sao đồng thời", "Một inbox · Xung đột nội dung 409"],
  F7: ["Worker chết trước commit", "Rollback nghiệp vụ và dấu xử lý"],
  F8: ["Hết lượt gửi & replay", "Backoff 1–3–9 giây · Vòng mới"],
  F9: ["Phiên bản cũ đến sau", "Giữ version 2 · Không tăng count"],
  F10: ["Đã giao, chưa xử lý", "Worker tắt · API kết quả 404"],
};
let selectedScenario = "H0";
const markerSelection = {},
  seenMarker = {};
let current = null,
  viewKey = "live",
  previous = "",
  lastRun = "",
  lastPhase = "",
  pending = false,
  shown = null;
const badge = (value, custom) => {
  const tone = [
    "PASSED",
    "RUNNING",
    "DONE",
    "DELIVERED",
    "PROCESSED",
    "ACKNOWLEDGED",
  ].includes(value)
    ? "good"
    : ["FAILED", "DEAD", "REJECTED"].includes(value)
      ? "bad"
      : [
            "PENDING",
            "RECEIVED",
            "PAUSED",
            "RETRYABLE",
            "UNKNOWN",
            "STARTED",
            "AT_MARKER",
          ].includes(value)
        ? "warn"
        : "blue";
  return (
    '<span class="badge ' +
    tone +
    '" title="' +
    esc(value) +
    '">' +
    esc(custom || labels[value] || value) +
    (!custom &&
    [
      "DONE",
      "PENDING",
      "DELIVERED",
      "DEAD",
      "RECEIVED",
      "PROCESSED",
      "STARTED",
      "ACKNOWLEDGED",
      "RETRYABLE",
      "REJECTED",
      "UNKNOWN",
    ].includes(value)
      ? '<span class="badge-code">' + esc(value) + "</span>"
      : "") +
    "</span>"
  );
};
const time = (v) =>
  v
    ? new Date(v).toLocaleTimeString("vi-VN", {
        hour12: false,
        fractionalSecondDigits: 3,
      })
    : "—";
const empty = (title, description = "") =>
  '<div class="empty"><strong>' +
  esc(title) +
  "</strong>" +
  esc(description) +
  "</div>";
const fact = (label, value) =>
  "<span>" + esc(label) + " <b>" + esc(value) + "</b></span>";
function set(id, html) {
  if ($(id) && $(id).innerHTML !== html) $(id).innerHTML = html;
}
function table(headers, rows, cls = "") {
  return rows.length
    ? '<div class="scroll"><table class="' +
        cls +
        '"><thead><tr>' +
        headers.map((h) => "<th>" + esc(h) + "</th>").join("") +
        "</tr></thead><tbody>" +
        rows
          .map(
            (r) =>
              "<tr>" + r.map((c) => "<td>" + c + "</td>").join("") + "</tr>",
          )
          .join("") +
        "</tbody></table></div>"
    : empty(
        "Chưa có dữ liệu",
        "Các bằng chứng sẽ xuất hiện khi có thao tác thực tế.",
      );
}
function toast(message) {
  $("toast").textContent = message;
  $("toast").style.display = "block";
  setTimeout(() => ($("toast").style.display = "none"), 5000);
}
const errorText = (e) =>
  ({
    "Operation active": "Hệ thống đang thực hiện thao tác khác.",
    "Reset active": "Đang đặt lại dữ liệu.",
    "Scenario/reset active": "Hãy hoàn tất hoặc đặt lại ca đang chạy.",
    "Process stopped": "Tiến trình đang dừng. Hãy khởi động lại trước.",
  })[e] || e;
async function post(path, body = {}) {
  if (pending) return;
  pending = true;
  lock();
  try {
    const r = await fetch("/api/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await r.json();
    if (!r.ok) throw Error(errorText(data.error || "HTTP " + r.status));
    set("manual-warning", "");
    if (path.startsWith("jobs/"))
      set(
        "last-action",
        '<div class="action-result">' +
          badge("DONE", "HTTP " + r.status) +
          " <b>" +
          esc(data.job_id) +
          "</b> đã hoàn tất · Sự kiện <b>" +
          esc(data.event_id) +
          "</b>. Gọi lại giữ nguyên ID này.</div>",
      );
    if (
      path.startsWith("manual/") ||
      path.startsWith("process/") ||
      path === "fault"
    ) {
      viewKey = "live";
      previous = "";
    }
    if (path === "reset") {
      Object.keys(markerSelection).forEach((k) => delete markerSelection[k]);
      viewKey = "live";
      previous = "";
    }
    if (path.startsWith("process/") || path === "fault" || path === "reset") {
      const fresh = await fetch("/api/state");
      if (fresh.ok) render(await fresh.json(), true);
    }
    toast("Đã thực hiện");
    return data;
  } catch (e) {
    toast(e.message);
    set(
      "manual-warning",
      '<p class="manual-warning">' + esc(e.message) + "</p>",
    );
  } finally {
    pending = false;
    lock();
  }
}
function lock() {
  const running = ["RUNNING", "PAUSED"].includes(current?.active?.status);
  document
    .querySelectorAll("[data-scenario],[data-job],#scenario-select")
    .forEach((b) => (b.disabled = pending || running));
  document
    .querySelectorAll(
      "[data-control],[data-marker-choice],[data-manual-job],[data-manual-replay],#capture-db,#set-manual-fault,#send-probe",
    )
    .forEach(
      (b) =>
        (b.disabled = pending || running || b.dataset.unavailable === "true"),
    );
  if ($("continue"))
    $("continue").disabled = pending || current?.active?.status !== "PAUSED";
  if ($("reset")) $("reset").disabled = pending;
}
function journey(s) {
  const ids = [
    ...new Set([
      ...s.sender.outbox.map((o) => o.event_id),
      ...s.receiver.inbox.map((i) => i.event_id),
    ]),
  ];
  return ids.length
    ? ids
        .map((id) => {
          const o = s.sender.outbox.find((o) => o.event_id === id),
            i = s.receiver.inbox.find((i) => i.event_id === id),
            job = s.sender.jobs.find((j) => j.job_id === o?.job_id);
          const steps = [
            [
              "Job & outbox",
              !!o && job?.status === "DONE",
              o ? "DONE + sự kiện đã lưu" : "Gửi trực tiếp để kiểm inbox",
            ],
            ["Receiver nhận", !!i, i?.status || "Chưa có inbox"],
            [
              "Sender xác nhận",
              o?.status === "DELIVERED",
              o?.status || "Không qua relay",
            ],
            [
              "Worker xử lý",
              i?.status === "PROCESSED",
              i?.status === "PROCESSED" ? "PROCESSED" : "Chưa commit nghiệp vụ",
            ],
          ];
          return (
            '<article class="journey-card"><div class="journey-head"><b>' +
            esc(id) +
            "</b><span>" +
            esc(o?.job_id || i?.payload?.data?.job_id || "") +
            ' · V7</span></div><div class="journey-steps">' +
            steps
              .map(
                ([title, ok, note]) =>
                  '<div class="step ' +
                  (ok ? "done" : "") +
                  '"><span>' +
                  (ok ? "✓" : "○") +
                  "</span><b>" +
                  title +
                  "</b><small>" +
                  esc(note) +
                  "</small></div>",
              )
              .join("") +
            "</div>" +
            (o?.status === "DELIVERED" && i?.status === "RECEIVED"
              ? '<div class="journey-note">Sự kiện đã giao bền vững; worker chưa cập nhật bản tóm tắt. Đây là ranh giới DELIVERED / PROCESSED.</div>'
              : "") +
            "</article>"
          );
        })
        .join("")
    : empty(
        "Chưa có sự kiện",
        "Hoàn tất một job hoặc chạy H0 để bắt đầu quan sát.",
      );
}
function projectionCards(rows) {
  return rows.length
    ? rows
        .map(
          (p) =>
            '<div class="projection"><div class="version">v' +
            p.version +
            "</div><div><b>" +
            esc(p.video_id) +
            " · Bản mới nhất tại receiver</b><p>" +
            esc(p.summary) +
            "</p><small>Đã cập nhật nghiệp vụ <b>" +
            p.applied_count +
            "</b> lần · applied_count = " +
            p.applied_count +
            "</small></div></div>",
        )
        .join("")
    : empty(
        "Receiver chưa có bản tóm tắt",
        "API kết quả sẽ trả 404; chỉ xuất hiện sau khi worker commit.",
      );
}
function renderApp(s) {
  set(
    "jobs",
    s.sender.jobs
      .map(
        (j) =>
          '<article class="job-card"><div class="video-cover ' +
          (j.version === 2 ? "v2" : "") +
          '"><span class="tag">VIDEO ' +
          esc(j.video_id) +
          '</span><span class="play-icon">▷</span></div><div class="job-body"><div class="section-heading"><span class="tag">' +
          esc(j.job_id) +
          " · PHIÊN BẢN " +
          j.version +
          "</span>" +
          badge(j.status) +
          "</div><h2>Kết quả video " +
          esc(j.video_id) +
          "</h2><p>" +
          esc(j.summary) +
          '</p><button class="primary" data-job="' +
          esc(j.job_id) +
          '">' +
          (j.status === "DONE"
            ? "Gọi lại lệnh hoàn tất"
            : "Hoàn tất & gửi kết quả") +
          "</button></div></article>",
      )
      .join(""),
  );
  set("summary", projectionCards(s.receiver.video_summaries));
  set("journey", journey(s));
}

function snapshotFor(s, key) {
  return key.startsWith("manual:")
    ? s.manual?.snapshots?.find((x) => x.id === key.slice(7))
    : key === "live"
      ? null
      : s.active?.snapshots?.[Number(key)];
}
function renderManual(s) {
  if (!s.manual) {
    set("manual-processes", empty("Đang chờ backend điều khiển demo"));
    return;
  }
  const buttons = (role, p) => {
    const alive = ["RUNNING", "STARTING", "AT_MARKER"].includes(p.status),
      held = p.status === "AT_MARKER";
    const b = (action, label, disabled) =>
      '<button data-control="' +
      action +
      '" data-role="' +
      role +
      '" data-unavailable="' +
      disabled +
      '" ' +
      (action === "kill" ? 'class="danger"' : "") +
      ">" +
      label +
      "</button>";
    return (
      '<div class="actions">' +
      b("start", "Khởi động", alive) +
      b("config", "Chuẩn bị & gắn marker", !alive || held) +
      b("kill", "Kill thật", !alive) +
      b("stop", "Dừng", !alive) +
      (held
        ? b("resume", "Chạy tiếp", false) +
          (role === "receiver" ? b("disconnect", "Ngắt response", false) : "")
        : "") +
      "</div>"
    );
  };
  set(
    "manual-processes",
    '<div class="scroll"><table class="manual-services"><thead><tr><th>Service / PID thật</th><th>Trạng thái hiện tại</th><th>Marker cho lần chạy tiếp theo</th><th>Thao tác</th></tr></thead><tbody>' +
      Object.entries(s.processes)
        .map(([role, p]) => {
          if (
            p.status === "AT_MARKER" &&
            seenMarker[role] !== p.pid + ":" + p.hitAt
          ) {
            markerSelection[role] = "";
            seenMarker[role] = p.pid + ":" + p.hitAt;
          }
          const selected = markerSelection[role] ?? p.armedMarker ?? "";
          const opts =
            '<option value="">Không gắn marker</option>' +
            (s.markerOptions?.[role] || [])
              .map(
                (m) =>
                  '<option value="' +
                  esc(m.value) +
                  '" ' +
                  (selected === m.value ? "selected" : "") +
                  ">" +
                  esc(m.label) +
                  "</option>",
              )
              .join("");
          const context =
            p.context && p.status === "AT_MARKER"
              ? Object.entries(p.context)
                  .map(([k, v]) => k + " = " + v)
                  .join(" · ")
              : "";
          return (
            "<tr><td><b>" +
            esc(roleNames[role]) +
            "</b><small>PID " +
            esc(p.pid || "—") +
            "</small></td><td>" +
            status(p.status) +
            (p.marker
              ? '<small class="marker-hit">Đã chạm: ' +
                esc(p.marker) +
                "</small><small>" +
                esc(context) +
                "</small>"
              : "") +
            '</td><td><select data-marker-choice="' +
            role +
            '" aria-label="Marker ' +
            role +
            '">' +
            opts +
            "</select><small>Đang gắn: " +
            esc(p.armedMarker || "không có") +
            "</small></td><td>" +
            buttons(role, p) +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div>",
  );
  set(
    "manual-fault-status",
    "Fault thực tế ở receiver: " +
      (s.processes.receiver?.fault || "không có") +
      ". " +
      (s.processes.receiver?.fault === "disconnect"
        ? "Sẽ tự tắt sau một lần ngắt kết nối."
        : ""),
  );
  const history = s.manual.history.slice(-10).reverse();
  set(
    "manual-history",
    history.length
      ? '<h3 class="history-title">Thao tác & phản hồi thực tế</h3>' +
          table(
            ["Thời điểm", "Thao tác", "Kết quả thực tế"],
            history.map((h) => [
              time(h.started_at),
              esc(h.label) +
                (h.pid
                  ? "<small>PID " +
                    esc(h.pid) +
                    (h.pidAfter && h.pidAfter !== h.pid
                      ? " → " + esc(h.pidAfter)
                      : "") +
                    (h.signal ? " · " + esc(h.signal) : "") +
                    (h.exit
                      ? " · Đã nhận exit " + esc(h.exit.signal ?? h.exit.code)
                      : "") +
                    "</small>"
                  : "") +
                (h.marker ? "<small>" + esc(h.marker) + "</small>" : ""),
              h.status === "PENDING"
                ? "Đang chờ response / service"
                : h.error
                  ? '<span class="db-status bad">Lỗi</span><small>' +
                    esc(errorText(h.error)) +
                    "</small>"
                  : h.results
                      ?.map(
                        (r) =>
                          '<span class="db-status ' +
                          (r.status < 300 ? "good" : "warn") +
                          '">HTTP ' +
                          r.status +
                          "</span>" +
                          (r.event_id
                            ? "<small>" + esc(r.event_id) + "</small>"
                            : ""),
                      )
                      .join(" ") || "Đã thực hiện",
            ]),
          )
      : "",
  );
}
function renderRun(s) {
  const a = s.active;
  set(
    "scenarios",
    '<label for="scenario-select" class="field-label">Tình huống kiểm chứng</label><div class="scenario-picker"><select id="scenario-select">' +
      Object.entries(scenarios)
        .map(
          ([id, [title]]) =>
            '<option value="' +
            id +
            '" ' +
            (selectedScenario === id ? "selected" : "") +
            ">" +
            id +
            " · " +
            title +
            "</option>",
        )
        .join("") +
      '</select><button id="run-scenario" class="primary" data-scenario="' +
      selectedScenario +
      '">Chạy tình huống</button></div><p id="scenario-desc" class="hint">' +
      esc(scenarios[selectedScenario][1]) +
      "</p>",
  );
  set(
    "run",
    a
      ? '<div class="run-line"><div>' +
          badge(
            a.status,
            a.status === "PASSED"
              ? "Đã chạy xong"
              : a.status === "FAILED"
                ? "Lỗi khi chạy"
                : undefined,
          ) +
          " <b>" +
          esc(a.id) +
          " · " +
          esc(scenarios[a.id]?.[0] || "") +
          "</b><p>" +
          esc(
            a.status === "PAUSED"
              ? a.checkpoint
              : a.status === "PASSED"
                ? "Ca đã hoàn tất. Trạng thái các bảng được hiển thị bên dưới."
                : a.status === "FAILED"
                  ? errorText(a.error || "Ca kiểm chứng chưa đạt.")
                  : a.checkpoint
                    ? "Đang phục hồi và chờ xử lý hoàn tất…"
                    : "Đang chuẩn bị dữ liệu và chạy tình huống…",
          ) +
          "</p></div>" +
          (a.status === "PAUSED"
            ? '<button id="continue" class="primary">Phục hồi / Chạy tiếp</button>'
            : "") +
          "</div>"
      : '<p class="hint">Chế độ thủ công: các bảng bên dưới phản ánh thao tác và service đang chạy.</p>',
  );
  const opts =
    '<option value="live">Trực tiếp · Đang cập nhật</option>' +
    (a?.snapshots || [])
      .map(
        (x, i) =>
          '<option value="' +
          i +
          '">' +
          esc(x.label) +
          " · " +
          time(x.at) +
          "</option>",
      )
      .join("") +
    (s.manual?.snapshots || [])
      .map(
        (x) =>
          '<option value="manual:' +
          x.id +
          '">' +
          esc(x.label) +
          " · " +
          time(x.at) +
          "</option>",
      )
      .join("");
  if ($("snapshot").innerHTML !== opts) $("snapshot").innerHTML = opts;
  if (viewKey !== "live" && !snapshotFor(s, viewKey)) viewKey = "live";
  $("snapshot").value = viewKey;
}

function status(value) {
  const tone = ["DONE", "DELIVERED", "PROCESSED", "ACKNOWLEDGED"].includes(
    value,
  )
    ? "good"
    : ["DEAD", "REJECTED"].includes(value)
      ? "bad"
      : ["PENDING", "RECEIVED", "RETRYABLE", "UNKNOWN", "STARTED"].includes(
            value,
          )
        ? "warn"
        : "blue";
  return (
    '<span class="db-status ' +
    tone +
    '">' +
    esc(value) +
    "</span><small>" +
    esc(labels[value] || "") +
    "</small>"
  );
}
function storedBody(raw) {
  try {
    const p = JSON.parse(raw);
    return (
      "Version " +
      esc(p.data?.version) +
      "<small>" +
      esc(p.data?.summary) +
      "</small>"
    );
  } catch {
    return "—";
  }
}
function renderDatabase(s) {
  const snap = snapshotFor(s, viewKey),
    v = snap || s;
  set(
    "view-caption",
    '<div class="view-caption"><b>' +
      esc(snap ? snap.label : "Dữ liệu trực tiếp") +
      "</b><small>" +
      time(v.at) +
      (snap ? " · Bản ghi cố định tại mốc này" : " · Cập nhật từ PostgreSQL") +
      "</small></div>",
  );
  const out = v.sender.outbox,
    inbox = v.receiver.inbox,
    summaries = v.receiver.video_summaries;
  const compact = (name, values) =>
    "<span>" +
    name +
    "<b>" +
    esc(values.length ? [...new Set(values)].join(" · ") : "Chưa có bản ghi") +
    "</b></span>";
  set(
    "db-progress",
    compact(
      "jobs",
      v.sender.jobs.map((j) => j.status),
    ) +
      compact(
        "outbox",
        out.map((o) => o.status),
      ) +
      compact(
        "delivery_attempts",
        v.sender.delivery_attempts.map((a) => a.outcome),
      ) +
      compact(
        "inbox",
        inbox.map((i) => i.status),
      ) +
      compact(
        "video_summaries",
        summaries.map((p) => "v" + p.version + " · count " + p.applied_count),
      ),
  );

  const stage = (n, name, db, description, headers, rows) =>
    '<section class="db-stage"><div class="db-stage-heading"><span class="step-number">' +
    n +
    "</span><div><h3>" +
    name +
    "</h3><p>" +
    description +
    '</p></div><span class="tag">DB ' +
    db +
    "</span></div>" +
    (rows.length
      ? table(headers, rows)
      : empty("Chưa có bản ghi trong " + name)) +
    "</section>";
  const attempts = [...v.sender.delivery_attempts].sort(
    (a, b) =>
      Date.parse(a.started_at) - Date.parse(b.started_at) ||
      a.ordinal - b.ordinal,
  );
  set(
    "db-stages",
    stage(
      1,
      "jobs",
      "sender",
      "Job đã hoàn tất hay còn chờ xử lý?",
      ["Job / video", "Status", "Version", "Nội dung lưu"],
      v.sender.jobs.map((j) => [
        esc(j.job_id) + "<small>" + esc(j.video_id) + "</small>",
        status(j.status),
        esc(j.version),
        esc(j.summary),
      ]),
    ) +
      stage(
        2,
        "outbox",
        "sender",
        "Ý định gửi được lưu cùng job; status chuyển khi relay nhận kết quả.",
        [
          "Event / job",
          "Status",
          "Vòng gửi",
          "Lịch gửi tiếp",
          "Nội dung đã lưu",
        ],
        out.map((o) => [
          esc(o.event_id) + "<small>" + esc(o.job_id) + "</small>",
          status(o.status),
          esc(o.round),
          o.status === "PENDING" ? time(o.next_attempt_at) : "—",
          storedBody(o.raw_body),
        ]),
      ) +
      stage(
        3,
        "delivery_attempts",
        "sender",
        "Mỗi lần gửi có một bản ghi riêng; attempt dang dở chuyển UNKNOWN khi relay restart.",
        ["Event / vòng / lần", "Outcome", "HTTP", "Bắt đầu / kết thúc"],
        attempts.map((a) => [
          esc(a.event_id) +
            " · vòng " +
            a.round +
            " · lần " +
            a.ordinal +
            '<small title="' +
            esc(a.attempt_id) +
            '">' +
            esc(a.attempt_id) +
            "</small>",
          status(a.outcome),
          a.http_status ? esc(a.http_status) : "Chưa có phản hồi",
          time(a.started_at) + "<small>" + time(a.ended_at) + "</small>",
        ]),
      ) +
      stage(
        4,
        "inbox",
        "receiver",
        "RECEIVED: đã lưu bền vững. PROCESSED: worker đã commit nghiệp vụ.",
        ["Event / nguồn", "Status", "Nhận / xử lý", "Nội dung đã lưu"],
        inbox.map((i) => [
          esc(i.event_id) + "<small>" + esc(i.source) + "</small>",
          status(i.status),
          time(i.received_at) + "<small>" + time(i.processed_at) + "</small>",
          storedBody(i.raw_body),
        ]),
      ) +
      stage(
        5,
        "video_summaries",
        "receiver",
        "Bản tóm tắt hiện tại; chỉ tăng applied_count khi version mới được áp dụng.",
        ["Video", "Version", "applied_count", "Nội dung đã lưu"],
        summaries.map((p) => [
          esc(p.video_id),
          "<b>" + p.version + "</b>",
          "<b>" + p.applied_count + "</b>",
          esc(p.summary),
        ]),
      ) +
      (v.sender.replays.length
        ? '<p class="hint">replays: ' +
          v.sender.replays
            .map(
              (r) =>
                esc(r.event_id) +
                " chuyển sang vòng " +
                r.round +
                " lúc " +
                time(r.created_at),
            )
            .join(" · ") +
          "</p>"
        : ""),
  );
}
function render(s, force = false) {
  current = s;
  $("connection").classList.remove("offline");
  $("connection").textContent = "Trực tiếp · " + time(s.at);
  const fingerprint = JSON.stringify({ ...s, at: null });
  if (!force && fingerprint === previous) {
    lock();
    return;
  }
  previous = fingerprint;
  if (dashboard) {
    const run = s.active?.run_id || "",
      phase = s.active?.status || "";
    if (run !== lastRun) {
      if (s.active?.id) selectedScenario = s.active.id;
      viewKey = "live";
      lastRun = run;
      lastPhase = "";
    }
    if (
      phase !== lastPhase &&
      ["PAUSED", "PASSED", "FAILED"].includes(phase) &&
      s.active?.snapshots?.length
    )
      viewKey = String(s.active.snapshots.length - 1);
    lastPhase = phase;
    renderManual(s);
    renderRun(s);
    renderDatabase(s);
  } else renderApp(s);
  lock();
}
document
  .querySelector('[data-nav="' + document.body.dataset.page + '"]')
  ?.classList.add("selected");
document.addEventListener("change", (e) => {
  if (e.target.dataset.markerChoice)
    markerSelection[e.target.dataset.markerChoice] = e.target.value;
  if (e.target.id === "scenario-select") {
    selectedScenario = e.target.value;
    $("scenario-desc").textContent = scenarios[selectedScenario][1];
    $("run-scenario").dataset.scenario = selectedScenario;
  }
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || b.disabled) return;
  if (b.dataset.scenario)
    post("scenarios/" + b.dataset.scenario, { guided: $("guided").checked });
  if (b.dataset.job) post("jobs/" + b.dataset.job + "/complete");
  if (b.dataset.control) {
    const role = b.dataset.role;
    post("process/" + role + "/" + b.dataset.control, {
      marker:
        markerSelection[role] ?? current?.processes[role]?.armedMarker ?? "",
    });
  }
  if (b.dataset.manualJob) {
    const changed = Object.entries(markerSelection).find(
      ([role, value]) =>
        value !== (current?.processes[role]?.armedMarker || ""),
    );
    if (changed) {
      const message =
        "Bạn mới chọn marker của " +
        roleNames[changed[0]] +
        ". Hãy bấm Chuẩn bị & gắn marker (hoặc Khởi động nếu service đang tắt) trước khi hoàn tất job.";
      toast(message);
      set(
        "manual-warning",
        '<p class="manual-warning">' + esc(message) + "</p>",
      );
      return;
    }
    post("manual/complete", { job_id: b.dataset.manualJob });
  }
  if (b.dataset.manualReplay)
    post("manual/replay", { event_id: b.dataset.manualReplay });
  if (b.id === "capture-db")
    post("manual/capture", { label: "Mốc DB tự chụp" });
  if (b.id === "set-manual-fault")
    post("fault", { fault: $("manual-fault").value });
  if (b.id === "send-probe")
    post("manual/probe", {
      type: $("probe-type").value,
      job_id: $("probe-job").value,
    });
  if (b.id === "continue") post("continue");
  if (b.id === "reset") post("reset");
});
$("snapshot")?.addEventListener("change", () => {
  viewKey = $("snapshot").value;
  render(current, true);
});
const stream = new EventSource("/api/events");
stream.onmessage = (e) => {
  try {
    render(JSON.parse(e.data));
  } catch (e) {
    toast("Không hiển thị được dữ liệu: " + e.message);
  }
};
stream.onerror = () => {
  $("connection").classList.add("offline");
  $("connection").textContent = "Mất kết nối · Dữ liệu có thể đã cũ";
};
