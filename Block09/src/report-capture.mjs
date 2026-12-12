import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
const read = name => JSON.parse(readFileSync(new URL("evidence/" + name, root), "utf8"));
const audit = read("slide26-audit.json");
assert.equal(audit.status, "PASSED");
const cases = [
  ["H0", "Giao và xử lý bình thường", ["H0 initial", "H0 final"]],
  ["F1", "Sender chết trước khi ghi outbox", ["after_job_update_before_outbox after kill", "after_job_update_before_outbox after recovery"]],
  ["F2", "Sender chết sau commit", ["after_sender_commit_before_response after kill", "after_sender_commit_before_response after recovery"]],
  ["F3", "Relay chết sau HTTP 2xx", ["F3 after kill", "F3 after restart"]],
  ["F4", "Mất phản hồi sau khi lưu inbox", ["F4 after first lost response", "F4 retry accepted before worker starts", "F4 after retry"]],
  ["F5", "Webhook không vượt qua xác thực", ["F5 all rejected requests"]],
  ["F6", "Bản sao và xung đột nội dung", ["F6 duplicates and conflicting payload"]],
  ["F7", "Worker chết trước khi commit", ["F7 after kill rollback", "F7 after worker restart"]],
  ["F8", "Hết lượt retry và replay", ["F8 four failures before replay", "F8 replay round 2"]],
  ["F9", "Version cũ đến sau version mới", ["F9 version 2 applied first", "F9 old version processed but skipped"]],
  ["F10", "Đã giao trong lúc worker tắt", ["F10 worker stopped", "F10 worker resumed"]],
];
const titles = {
  H0: ["Fixture ban đầu", "Kết quả cuối"],
  F1: ["Sau kill sender", "Sau khởi động và complete lại"],
  F2: ["Sau kill sender, relay đã dừng", "Sau khởi động sender và relay"],
  F3: ["Sau kill relay", "Sau restart và retry"],
  F4: ["Sau lần gửi lỗi", "Sau retry, worker vẫn dừng", "Sau khởi động worker"],
  F5: ["Sau bốn request bị từ chối"],
  F6: ["Sau gửi bản sao và xung đột"],
  F7: ["Sau kill worker, transaction rollback", "Sau restart worker"],
  F8: ["Sau bốn phản hồi 503", "Sau replay vòng 2"],
  F9: ["Sau khi xử lý E43", "Sau khi E42 đến muộn"],
  F10: ["Worker đang dừng", "Sau khởi động worker"],
};
const esc = value => String(value ?? "—").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const time = value => new Date(value).toLocaleString("vi-VN", {timeZone:"Asia/Ho_Chi_Minh", hour12:false});
const files = readdirSync(new URL("evidence/", root)).filter(n => /^manual-[0-9a-f-]{36}\.json$/.test(n));
function requests(id, at) {
  if (!["F5","F6"].includes(id)) return [];
  const expected = id === "F5" ? ["tampered","bad-signature","old","future"] : ["duplicates","conflict"];
  const sessions = files.map(file => ({ file, ...read(file) }))
    .filter(s => Date.parse(s.started_at) <= Date.parse(at) && expected.every(t => s.history.some(h => h.label.startsWith("Webhook " + t + " ") && h.results?.length)));
  sessions.sort((a,b) => Date.parse(b.started_at) - Date.parse(a.started_at));
  assert.ok(sessions[0], id + " response evidence");
  return {file:sessions[0].file, rows:expected.map(t => {
    const h = sessions[0].history.find(row => row.label.startsWith("Webhook " + t + " "));
    return [t,h.results.map(r => r.status).join(", ")];
  })};
}
function table(heads, rows) {
  return '<table><thead><tr>' + heads.map(h=>'<th>'+esc(h)+'</th>').join('') + '</tr></thead><tbody>' +
    (rows.length ? rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('') : '<tr><td colspan="'+heads.length+'" class="empty">Rỗng</td></tr>') + '</tbody></table>';
}
function panel(s, title) {
  const a = s.observed;
  const stopped = Object.entries(s.processes).filter(([,p])=>p.status === "STOPPED").map(([name,p])=>name+" · PID "+p.pid);
  return '<article><h2>'+esc(title)+'</h2><p class="meta">'+time(s.at)+(stopped.length ? " · Đã dừng "+esc(stopped.join(", ")) : "")+'</p>'+
    '<h3>DB sender · jobs / outbox</h3>'+table(["Job","Status"],a.jobs)+table(["Event","Job","Status","Vòng","Version"],a.outbox)+
    '<h3>DB sender · delivery_attempts</h3>'+table(["Event","Vòng","Lần","Outcome","HTTP"],a.attempts)+
    '<h3>DB receiver · inbox / video_summaries</h3>'+table(["Nguồn","Event","Version","Status"],a.inbox)+table(["Video","Version","applied_count"],a.video)+'</article>';
}
const chrome = [process.env.REPORT_CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(p=>p&&existsSync(p));
assert.ok(chrome, "Set REPORT_CHROME to a Chromium executable");
const scratch = mkdtempSync(resolve(tmpdir(),"block09-report-"));
const assets = new URL("report-assets/",root);
mkdirSync(assets,{recursive:true});
const css = `*{box-sizing:border-box}body{margin:0;padding:28px 36px;background:#edf3f0;color:#19342d;font:17px 'Segoe UI',sans-serif}h1{font-size:32px;margin:0 0 8px}p{margin:0}header{margin-bottom:18px}header p,.meta{color:#49635b;font-size:14px}.grid{display:grid;gap:14px;align-items:start}article,.http{min-width:0;background:white;padding:15px;border:1px solid #ccdcd5;border-radius:10px}h2{margin:0 0 5px;font-size:20px}h3{font-size:14px;margin:13px 0 5px;color:#276651}table{width:100%;border-collapse:collapse;font:14px Consolas,monospace;margin:0 0 4px}th,td{text-align:left;padding:4px 5px;border-bottom:1px solid #e2ebe6}th{background:#f2f7f4;color:#416557}.empty{color:#62786d}.http{margin-top:14px}.http h2{font-size:17px}footer{font-size:12px;color:#526b60;margin-top:12px;overflow-wrap:anywhere}`;
const manifest = [];
for (const [id,title,names] of cases) {
  const snapshots = names.map(n=>audit.checkpoints.find(s=>s.name===n));
  assert.ok(snapshots.every(s=>s?.matched),id);
  const http = requests(id,snapshots.at(-1).at);
  const retries = id === "F8" ? [...snapshots[0].sender.delivery_attempts].sort((a,b)=>a.ordinal-b.ordinal).slice(1).map(a=>{
    const previous = snapshots[0].sender.delivery_attempts.find(p=>p.ordinal===a.ordinal-1);
    return (Date.parse(a.started_at)-Date.parse(previous.ended_at))+" ms";
  }) : [];
  const html = '<!doctype html><html lang="vi"><meta charset="utf-8"><style>'+css+'</style><body><header><h1>'+esc(id+" · "+title)+'</h1><p>Ảnh chụp bản hiển thị snapshot PostgreSQL từ lần kiểm thử thực tế · Giờ Việt Nam</p></header>'+
    '<div class="grid" style="grid-template-columns:repeat('+names.length+',minmax(0,1fr))">'+snapshots.map((s,i)=>panel(s,titles[id][i])).join('')+'</div>'+
    (http.rows ? '<div class="http"><h2>Phản hồi HTTP ghi nhận</h2>'+table(["Request","HTTP"],http.rows)+'</div>' : '')+
    (retries.length ? '<div class="http"><h2>Khoảng chờ đo từ attempt trước</h2><p>'+esc(retries.join(" · "))+'</p></div>' : '')+
    '<footer>slide26-audit.json · '+time(audit.at)+(http.file ? " · "+esc(http.file) : "")+'</footer></body></html>';
  const page = resolve(scratch,id+".html");
  writeFileSync(page,html);
  for (const [suffix, scale] of [["",1],["-thumb",0.30]]) {
    const target = new URL(id+suffix+".png",assets);
    const out = spawnSync(chrome,["--headless","--disable-gpu","--disable-extensions","--no-first-run","--hide-scrollbars","--user-data-dir="+resolve(scratch,"profile"),"--window-size=1500,880","--force-device-scale-factor="+scale,"--screenshot="+fileURLToPath(target),pathToFileURL(page).href],{windowsHide:true,encoding:"utf8",timeout:30000});
    assert.equal(out.status,0,out.stderr);
    assert.ok(existsSync(target),id+suffix+" screenshot missing");
  }
  manifest.push({id,title,snapshots:names,httpSource:http.file});
  console.log(id,"captured");
}
writeFileSync(new URL("manifest.json",assets),JSON.stringify({source:"../evidence/slide26-audit.json",auditAt:audit.at,cases:manifest},null,2));
