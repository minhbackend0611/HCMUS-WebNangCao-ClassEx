import React, { useEffect, useState } from "react";
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export default function StateOverview({
  state,
  user,
}: {
  state: any;
  user: string;
}) {
  const [person, setPerson] = useState(user);
  const [org, setOrg] = useState("acme");
  const [selected, setSelected] = useState("");
  const [access, setAccess] = useState<any>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setPerson(user), [user]);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setAccess({});
    setError("");
    Promise.all(
      (state?.users || []).map(async (u: string) => {
        const r = await fetch("/lab/access/" + u);
        const d = await r.json();
        if (!r.ok) throw Error(d.error);
        return [u, d];
      }),
    )
      .then((rows) => {
        const d = Object.fromEntries(rows);
        if (live) setAccess(d);
      })
      .catch((e) => {
        if (live) setError(e.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [state?.capturedAt]);
  const resources = state?.resources || [];
  const rels = state?.relationships || [];
  const files = resources.filter(
    (r: any) => r.type === "file" && r.org === org,
  );
  const chosen =
    resources.find((r: any) => r.id === selected && r.org === org) || files[0];
  const suspended = rels.some(
    (r: any) =>
      r.resource.objectType === "organization" &&
      r.resource.objectId === org &&
      r.relation === "suspended" &&
      r.subject.object.objectId === person,
  );
  const owner = rels.find(
    (r: any) =>
      r.resource.objectType === "organization" &&
      r.resource.objectId === org &&
      r.relation === "owner",
  );
  const name = (id: string) =>
    resources.find((r: any) => r.id === id)?.name ||
    ({ acme: "Acme", beta: "Beta" } as any)[id] ||
    title(id);
  const ancestry = new Set<string>([org]);
  let node = chosen;
  while (node) {
    ancestry.add(node.id);
    node = resources.find((r: any) => r.id === node.parent);
  }
  const grants = rels.filter(
    (r: any) =>
      ancestry.has(r.resource.objectId) &&
      ["viewer", "editor", "owner", "guest_viewer", "member"].includes(
        r.relation,
      ) &&
      r.resource.objectType !== "group" &&
      ((r.subject.object.objectType === "user" &&
        r.subject.object.objectId === person) ||
        (r.subject.object.objectType === "group" &&
          rels.some(
            (m: any) =>
              m.resource.objectType === "group" &&
              m.resource.objectId === r.subject.object.objectId &&
              m.relation === "member" &&
              m.subject.object.objectId === person,
          ))),
  );
  const decision = (id: string, p: string) => access[person]?.[id]?.[p];
  function badge(id: string, p: string, label: string) {
    const d = decision(id, p);
    return (
      <span
        className={
          "access-badge " +
          (d === "ALLOWED"
            ? "yes"
            : d === "CONDITIONAL"
              ? "maybe"
              : d === "DENIED"
                ? "no"
                : "pending")
        }
      >
        {d === "ALLOWED"
          ? "✓"
          : d === "CONDITIONAL"
            ? "?"
            : d === "DENIED"
              ? "−"
              : "…"}{" "}
        {label}
      </span>
    );
  }
  function tree(parent: string, depth = 0): React.ReactNode {
    return resources
      .filter((r: any) => r.org === org && r.parent === parent)
      .map((r: any) => (
        <div key={r.id}>
          <button
            className={"tree-row " + (r.id === chosen?.id ? "selected" : "")}
            style={{ paddingLeft: 18 + depth * 23 }}
            onClick={() => r.type === "file" && setSelected(r.id)}
          >
            <span className={"resource-icon " + r.type}>
              {r.type === "folder" ? "▱" : "▤"}
            </span>
            <span className="tree-name">
              {r.name}
              {r.type === "folder" && (
                <small>Thư mục · quyền truyền xuống tài liệu bên trong</small>
              )}
            </span>
            {r.type === "file" && (
              <div className="access-badges">
                {badge(r.id, "view", "Xem")}
                {badge(r.id, "edit", "Sửa")}
              </div>
            )}
          </button>
          {r.type === "folder" && tree(r.id, depth + 1)}
        </div>
      ));
  }
  return (
    <div className="human-state">
      <div className="state-intro">
        <div>
          <p className="eyebrow">AI ĐƯỢC LÀM GÌ?</p>
          <h3>Không gian làm việc hiện tại</h3>
          <p>
            Chọn một người để xem quyền của họ trên từng tài liệu. Bấm vào tài
            liệu để xem các quyền đã được cấp.
          </p>
        </div>
        <label>
          Giải thích chi tiết cho
          <select
            aria-label="Xem quyền của"
            value={person}
            onChange={(e) => setPerson(e.target.value)}
          >
            {state?.users?.map((u: string) => (
              <option key={u} value={u}>
                {title(u)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="org-switch">
        {["acme", "beta"].map((o) => (
          <button
            key={o}
            className={org === o ? "active" : ""}
            onClick={() => {
              setOrg(o);
              setSelected("");
            }}
          >
            {o === "acme" ? "A" : "B"} · {title(o)}
          </button>
        ))}
        <span>
          Chủ sở hữu:{" "}
          <b>{owner ? title(owner.subject.object.objectId) : "—"}</b>
        </span>
      </div>
      {state?.forcedSnapshot && (
        <p className="error">
          Bài thực hành V2 đang cố ý kiểm tra bằng snapshot cũ trước khi thu hồi
          quyền. Kết quả bên dưới có thể cho phép truy cập dù quyền đã bị xóa.
        </p>
      )}
      <div className="everyone-matrix">
        <div className="mini-heading">
          QUYỀN CỦA TẤT CẢ MỌI NGƯỜI{" "}
          <span>
            {loading ? "Đang hỏi SpiceDB…" : "Bấm vào ô để xem vì sao"}
          </span>
        </div>
        <div className="matrix-scroll">
          <table aria-label="Quyền của tất cả thành viên">
            <thead>
              <tr>
                <th>Thành viên</th>
                {resources
                  .filter((f: any) => f.type === "file")
                  .map((f: any) => (
                    <th key={f.id}>
                      {f.parent ? `${name(f.parent)}/${f.name}` : f.name}
                      <small>{title(f.org)}</small>
                    </th>
                  ))}
              </tr>
            </thead>
            <tbody>
              {(state?.users || []).map((u: string) => (
                <tr key={u}>
                  <th>
                    <span className="matrix-avatar">{title(u)[0]}</span>
                    {title(u)}
                  </th>
                  {resources
                    .filter((f: any) => f.type === "file")
                    .map((f: any) => {
                      const d = access[u]?.[f.id];
                      const can = (p: string) => d?.[p] === "ALLOWED";
                      const text = !d
                        ? "Đang kiểm tra…"
                        : can("manage")
                          ? "Toàn quyền"
                          : can("edit")
                            ? "Xem và sửa"
                            : can("view")
                              ? "Chỉ xem"
                              : d.view === "CONDITIONAL"
                                ? "Cần điều kiện"
                                : "Không có quyền";
                      const tone = !d
                        ? "pending"
                        : can("view")
                          ? "yes"
                          : d.view === "CONDITIONAL"
                            ? "maybe"
                            : "no";
                      return (
                        <td key={f.id}>
                          <button
                            aria-label={`${title(u)} · ${f.name}: ${text}`}
                            className={
                              "matrix-cell " +
                              tone +
                              (person === u && chosen?.id === f.id
                                ? " matrix-selected"
                                : "")
                            }
                            onClick={() => {
                              setPerson(u);
                              setOrg(f.org);
                              setSelected(f.id);
                            }}
                          >
                            <span>
                              {can("view")
                                ? "✓"
                                : d?.view === "CONDITIONAL"
                                  ? "?"
                                  : d
                                    ? "−"
                                    : "…"}
                            </span>
                            {text}
                          </button>
                        </td>
                      );
                    })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="matrix-note">
          Toàn quyền = xem, sửa và quản lý chia sẻ. Kết quả áp dụng thời gian,
          thiết bị, snapshot và trạng thái khóa hiện tại.
        </p>
      </div>
      <div className="state-summary">
        <div>
          <strong>{files.length}</strong>
          <span>Tài liệu trong tổ chức</span>
        </div>
        <div>
          <strong>
            {loading || error
              ? "…"
              : files.filter((f: any) => decision(f.id, "view") === "ALLOWED")
                  .length}
          </strong>
          <span>{title(person)} được xem</span>
        </div>
        <div>
          <strong>
            {loading || error
              ? "…"
              : files.filter((f: any) => decision(f.id, "edit") === "ALLOWED")
                  .length}
          </strong>
          <span>{title(person)} được chỉnh sửa</span>
        </div>
        <div className={suspended ? "suspended" : ""}>
          <strong>{suspended ? "Đang tạm khóa" : "Không bị tạm khóa"}</strong>
          <span>
            {suspended
              ? state?.version === 4
                ? "V4 chưa áp dụng trạng thái khóa vào quyền"
                : "Quyền trong tổ chức này bị chặn"
              : "Trạng thái trong " + title(org)}
          </span>
        </div>
      </div>
      {error && (
        <p role="alert" className="error">
          Không lấy được quyền: {error}. Chưa thể kết luận ai có quyền.
        </p>
      )}
      <div className="state-explorer">
        <div className="human-tree">
          <div className="mini-heading">
            THƯ MỤC & TÀI LIỆU {loading && <span>Đang kiểm tra quyền…</span>}
          </div>
          {tree(org)}
          <div className="permission-legend">
            <span className="yes">✓ Được phép</span>
            <span className="no">− Không có quyền</span>
            <span className="maybe">? Cần thêm điều kiện</span>
          </div>
        </div>
        <aside className="access-detail">
          <p className="eyebrow">TÀI LIỆU ĐANG CHỌN</p>
          <h3>▤ {chosen?.name}</h3>
          <p>{title(person)} có thể làm gì?</p>
          <div className="access-badges">
            {chosen && (
              <>
                {badge(chosen.id, "view", "Xem")}
                {badge(chosen.id, "edit", "Sửa")}
                {badge(chosen.id, "manage", "Chia sẻ")}
              </>
            )}
          </div>
          <p className="verified">
            Quyết định thực tế từ SpiceDB, với thời gian và thiết bị hiện tại.
          </p>
          <h4>Các quyền được cấp liên quan</h4>
          {grants.length ? (
            grants.map((g: any, i: number) => (
              <div className="grant-story" key={i}>
                <span>
                  {g.relation === "editor"
                    ? "✎"
                    : g.relation === "owner"
                      ? "♛"
                      : "◉"}
                </span>
                <div>
                  <b>
                    {g.subject.object.objectType === "group"
                      ? "Qua nhóm " + g.subject.object.objectId
                      : "Cấp cho " + title(person)}
                  </b>
                  <p>
                    {
                      (
                        {
                          viewer: "Quyền xem",
                          editor: "Quyền xem và sửa",
                          owner: "Chủ sở hữu tổ chức",
                          member: "Thành viên tổ chức",
                          guest_viewer: "Khách được xem",
                        } as any
                      )[g.relation]
                    }{" "}
                    tại <b>{name(g.resource.objectId)}</b>.
                  </p>
                  {g.optionalCaveat && (
                    <small>
                      Chỉ trước 17:00 ngày 01/11/2026 (giờ Việt Nam), trên thiết
                      bị tin cậy.
                    </small>
                  )}
                  {g.relation === "member" && (
                    <small>
                      {state?.version === 1
                        ? "V1 cho thành viên xem toàn bộ tài liệu — lỗ hổng đang minh họa."
                        : "Tư cách thành viên tự nó không cấp quyền xem."}
                    </small>
                  )}
                </div>
              </div>
            ))
          ) : (
            <p>
              Không có quyền cấp trực tiếp hoặc qua nhóm trên tài liệu và các
              thư mục cha.
            </p>
          )}
          <p className="note">
            Quyền đã cấp có thể bị giới hạn bởi điều kiện hoặc tạm khóa. Kết quả
            Xem / Sửa / Chia sẻ ở trên là kết luận cuối cùng.
          </p>
        </aside>
      </div>
      <div className="group-section">
        <h4>Nhóm trong {title(org)}</h4>
        <div className="group-cards">
          {state?.groups
            ?.filter((g: any) => g[1] === org)
            .map((g: any) => (
              <div key={g[0]} className="group-card">
                <b>♧ {g[0]}</b>
                <div>
                  {g[2].length ? (
                    g[2].map((u: string) => (
                      <span
                        key={u}
                        className={
                          u === person ? "member selected-member" : "member"
                        }
                      >
                        {title(u)}
                      </span>
                    ))
                  ) : (
                    <small>Chưa có thành viên</small>
                  )}
                </div>
                <small>
                  {rels
                    .filter(
                      (r: any) =>
                        r.subject.object.objectType === "group" &&
                        r.subject.object.objectId === g[0],
                    )
                    .map(
                      (r: any) =>
                        (r.relation === "editor" ? "Xem và sửa" : "Chỉ xem") +
                        " · " +
                        name(r.resource.objectId),
                    )
                    .join(" / ") || "Chưa được cấp quyền tài liệu"}
                </small>
              </div>
            ))}
          {!state?.groups?.length && (
            <p>V1 dùng quyền cấp trực tiếp. Nhóm xuất hiện từ V2.</p>
          )}
        </div>
      </div>
      <p className="inspector-disclaimer">
        Đây là góc nhìn tổng quan của người học, hiển thị cả tài liệu bị chặn.
        Danh sách trong Application chỉ hiển thị tài liệu người dùng thực sự
        được truy cập.
      </p>
    </div>
  );
}
