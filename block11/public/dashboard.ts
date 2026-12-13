import { api, ApiError, button, element, hourLabel, hours, notice, shortDate, type Booking, type Snapshot } from './shared.js';

const login = element<HTMLFormElement>('login-form');
const editForm = element<HTMLFormElement>('edit-form');
const editDialog = element<HTMLDialogElement>('edit-dialog');
const resetDialog = element<HTMLDialogElement>('reset-dialog');
const filter = element<HTMLSelectElement>('filter');
let snapshot: Snapshot | undefined;
let editing: { row: Booking; generation: number } | undefined;
let pending = false;
const field = <T extends HTMLInputElement | HTMLSelectElement>(name: string) => editForm.elements.namedItem(name) as T;
for (const hour of hours) field<HTMLSelectElement>('hour').add(new Option(hourLabel(hour), String(hour)));

function renderRows() {
  const list = element('records');
  list.replaceChildren();
  if (!snapshot) return;
  const { start, end, generation, names, bookings } = snapshot;
  element('snapshot').textContent = `${shortDate(start)} – ${shortDate(end)} · Bộ dữ liệu ${generation}`;
  const rows = bookings.filter(row => !filter.value || row.account === filter.value);
  for (const row of rows) {
    const tr = document.createElement('tr');
    for (const value of [row.id, names[row.account], `Sân ${row.court}`, shortDate(row.day), hourLabel(row.hour)]) {
      tr.insertCell().textContent = value;
    }
    const status = document.createElement('span');
    status.className = `status ${row.status}`;
    status.textContent = row.status === 'confirmed' ? 'Đã xác nhận' : 'Đã hủy';
    tr.insertCell().append(status);
    tr.insertCell().textContent = String(row.version);
    const edit = button('Sửa', () => openEdit(row));
    edit.setAttribute('aria-label', `Sửa ${row.id}`);
    tr.insertCell().append(edit);
    list.append(tr);
  }
  if (!rows.length) {
    const row = document.createElement('tr');
    const cell = row.insertCell();
    cell.colSpan = 8;
    cell.textContent = 'Không có đơn cho bộ lọc này.';
    list.append(row);
  }
  const confirmed = bookings.filter(row => row.status === 'confirmed').length;
  element('metrics').replaceChildren(...[
    ['Tổng số đơn', bookings.length], ['Đã xác nhận', confirmed], ['Đã hủy', bookings.length - confirmed],
  ].map(([label, value]) => {
    const card = document.createElement('div');
    const number = document.createElement('strong');
    card.className = 'metric';
    number.textContent = String(value);
    card.append(String(label), number);
    return card;
  }));
}
function render() {
  element('login-panel').hidden = Boolean(snapshot);
  element('data-panel').hidden = !snapshot;
  element('admin-actions').hidden = !snapshot;
  renderRows();
}

async function refresh() {
  try {
    snapshot = await api<Snapshot>('/api/admin/bookings');
  } catch (error) {
    snapshot = undefined;
    if (!(error instanceof ApiError) || ![401, 403].includes(error.status)) throw error;
  }
}
async function run(work: () => Promise<void>, errorTarget = 'notice') {
  if (pending) return;
  pending = true;
  try { await work(); } catch (error) { notice(error as Error, errorTarget); }
  finally { pending = false; render(); }
}
function openEdit(row: Booking) {
  if (pending || !snapshot) return;
  editing = { row, generation: snapshot.generation };
  element('edit-title').textContent = `Sửa ${row.id}`;
  for (const key of ['account', 'court', 'day', 'hour', 'status'] as const) field(key).value = String(row[key]);
  field<HTMLInputElement>('day').min = snapshot.start;
  field<HTMLInputElement>('day').max = snapshot.end;
  notice('', 'edit-notice');
  editDialog.showModal();
}
filter.onchange = renderRows;
login.onsubmit = event => {
  event.preventDefault();
  void run(async () => {
    await api('/api/session/admin', 'POST', { password: new FormData(login).get('password') });
    login.reset();
    notice('');
    await refresh();
  });
};
editForm.onsubmit = event => {
  event.preventDefault();
  void run(async () => {
    if (!editing || !snapshot) return;
    const { row, generation } = editing;
    try {
      await api(`/api/admin/bookings/${row.id}`, 'PATCH', {
        account: field('account').value, court: Number(field('court').value), day: field('day').value,
        hour: Number(field('hour').value), status: field('status').value, generation, version: row.version,
      }, snapshot.csrf);
    } catch (error) {
      if (error instanceof ApiError && ([401, 403].includes(error.status) || ['RESET', 'STALE'].includes(error.code ?? ''))) {
        editDialog.close();
        await refresh();
        notice(error);
        return;
      }
      throw error;
    }
    editDialog.close();
    await refresh();
    notice(`Đã cập nhật ${row.id}.`);
  }, 'edit-notice');
};
element('refresh').onclick = () => void run(async () => {
  await refresh();
  notice(snapshot ? 'Đã tải dữ liệu hiện tại.' : 'Hãy đăng nhập lại để xem dữ liệu.');
});
element('reset').onclick = () => { if (!pending) resetDialog.showModal(); };
element('do-reset').onclick = () => {
  if (pending) return;
  resetDialog.close();
  void run(async () => {
    if (!snapshot) return;
    try {
      await api('/api/admin/reset', 'POST', undefined, snapshot.csrf);
    } catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status)) await refresh();
      throw error;
    }
    await refresh();
    notice('Đã khôi phục lịch demo cho cả ba tài khoản.');
  });
};
document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach(btn => {
  btn.onclick = () => element<HTMLDialogElement>(btn.dataset.close!).close();
});
void run(refresh);
