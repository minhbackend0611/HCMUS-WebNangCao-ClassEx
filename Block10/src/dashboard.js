import { money, scenarios, slots } from './contract.js';
import { openSession } from './session.js';

const { channel, link } = openSession();
const $ = selector => document.querySelector(selector);
$('#shop-link').href = link('./index.html');
const confirm = $('#confirm-contract');
let latest;
let lastSeen = 0;
const nextStage = { healthy: 'expand', expand: 'migrate', migrate: 'contract' };

function command(action, value) {
  channel.postMessage({ type: 'command', action, value, confirmed: confirm.checked });
}
function button(parent, label, action, value) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.dataset.action = action;
  element.dataset.value = value;
  element.disabled = true;
  element.onclick = () => command(action, value);
  parent.append(element);
  return element;
}
for (const [id, label] of Object.entries(scenarios)) button($('#scenarios'), id + ' · ' + label, 'scenario', id);
for (const [id, label] of Object.entries({ expand: 'Expand', migrate: 'Migrate', contract: 'Contract' })) {
  button($('#migration'), label, 'stage', id);
}
button($('#probes'), 'Thử productId', 'probe', 'legacy');
button($('#probes'), 'Thử SKU', 'probe', 'sku');
$('#rollback').dataset.action = 'rollback';
$('#rollback').onclick = () => command('rollback');
$('#rollback').disabled = true;

const labels = { catalog: 'Catalog', cart: 'Cart', detail: 'Product Detail' };
const rows = Object.fromEntries(slots.map(slot => {
  const row = $('#remotes').insertRow();
  row.dataset.slot = slot;
  row.insertCell().textContent = labels[slot];
  for (let i = 0; i < 5; i++) row.insertCell().textContent = '—';
  button(row.insertCell(), 'Retry', 'retry', slot);
  return [slot, row];
}));

function controls() {
  const online = Boolean(latest && Date.now() - lastSeen < 6000);
  const ready = online && Boolean(latest.manifest.id);
  const allHealthy = ready && slots.every(slot => latest.states[slot]?.status === 'healthy');
  $('#connection').textContent = online ? 'Đã kết nối' : latest ? 'Mất kết nối' : 'Đang chờ ShopLite';
  const canConfirm = allHealthy && latest.stage === 'migrate';
  confirm.disabled = !canConfirm;
  if (!canConfirm) confirm.checked = false;
  for (const control of document.querySelectorAll('button[data-action]')) {
    const { action, value } = control.dataset;
    control.disabled = !ready ||
      (action === 'stage' && (!allHealthy || nextStage[latest.stage] !== value || (value === 'contract' && !confirm.checked))) ||
      (action === 'probe' && (!allHealthy || !['expand', 'migrate', 'contract'].includes(latest.stage))) ||
      (action === 'rollback' && latest.stage !== 'bad-release');
  }
}

function render(data) {
  const definitions = {
    'Shell': data.manifest.id ? 'Đang chạy' : 'Đang khởi động',
    'Điều hướng': data.route,
    'Mock auth': data.signedIn ? 'Đã đăng nhập' : 'Khách',
    'Giỏ': data.cart.count + ' · ' + money(data.cart.total),
    'Giai đoạn': data.stage,
    'Manifest': data.manifest.id ?? '—',
    'Ca': data.scenario,
  };
  $('#shell-state').replaceChildren(...Object.entries(definitions).map(([label, value]) => {
    const group = document.createElement('div');
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = value;
    group.append(term, description);
    return group;
  }));
  for (const [slot, row] of Object.entries(rows)) {
    const remote = data.states[slot];
    row.dataset.status = remote?.status ?? '';
    const values = [remote?.version, remote?.status, remote?.attemptId,
      remote && remote.durationMs + ' ms', remote?.errorCode];
    values.forEach((value, i) => { row.cells[i + 1].textContent = value ?? '—'; });
  }
  $('#activity').replaceChildren(...data.log.map(entry => {
    const item = document.createElement('li');
    item.dataset.code = entry.errorCode;
    item.textContent = [
      entry.timestamp.slice(11, 23), entry.remote, entry.version, entry.attemptId == null ? null : '#' + entry.attemptId,
      entry.phase, entry.errorCode, entry.durationMs + ' ms',
      entry.detail === undefined ? null : JSON.stringify(entry.detail),
    ].filter(Boolean).join(' · ');
    return item;
  }));
  controls();
}

confirm.addEventListener('change', controls);
channel.addEventListener('message', ({ data }) => {
  if (data?.type !== 'snapshot') return;
  lastSeen = Date.now();
  latest = data;
  render(data);
});
setInterval(controls, 500);
channel.postMessage({ type: 'hello' });
controls();
