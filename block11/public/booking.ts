import { addDays, api, ApiError, button, element, hourLabel, hours, localDate, notice, sameSlot, shortDate, when, type Booking, type Slot, type Snapshot } from './shared.js';

type Draft = { id: string; version: number; generation: number; slot: Slot };
type ModelContext = { registerTool(tool: {
  name: string; description: string; inputSchema: object; annotations: object;
  execute: (input: Record<string, unknown>) => Promise<object>;
}): unknown };

const orders = element<HTMLSelectElement>('orders');
const confirm = element<HTMLButtonElement>('confirm');
const login = element<HTMLFormElement>('customer-login');
const token = element<HTMLInputElement>('mcp-token');
const allowWrite = element<HTMLInputElement>('mcp-allow-write');
function hideToken() {
  token.value = '';
  element('token-panel').hidden = true;
}
let schedule: Snapshot | undefined;
let activeId = '';
let selectedDay = '';
let week = 0;
let draft: Draft | undefined;
let invalidDraft = false;
let pending = false;
const activeBooking = () => schedule?.bookings.find(row => row.id === activeId);

function isPast(slot: Slot) {
  return Date.parse(`${slot.day}T${hourLabel(slot.hour)}:00+07:00`) <= Date.now();
}

function chooseSlot(slot: Slot, booking: Booking) {
  if (!schedule || pending) throw new Error('Trang đang cập nhật. Hãy thử lại.');
  if (slot.day < schedule.start || slot.day > schedule.end || isPast(slot)) throw new Error('Chọn một giờ trong tương lai thuộc lịch demo.');
  if (booking.status !== 'confirmed') throw new Error('Đơn này đã hủy.');
  if (sameSlot(booking, slot) || schedule.occupied.some(other => sameSlot(other, slot))) throw new Error('Hãy chọn khung giờ khác còn trống.');
  draft = { id: booking.id, version: booking.version, generation: schedule.generation, slot };
  invalidDraft = false;
  notice('');
  render();
}

function render() {
  if (!schedule) return;
  const { account, names, bookings, start, end, occupied } = schedule;
  const current = activeBooking();
  const maxWeek = 2;
  element('signed').textContent = account ? `Đang đăng nhập bằng tài khoản ${names[account]}.` : 'Đăng nhập để xem và đổi lịch của bạn.';
  login.hidden = Boolean(account);
  element('customer-actions').hidden = !account;
  orders.replaceChildren(new Option(bookings.length ? 'Chọn một đơn' : 'Chưa có đơn', ''));
  for (const row of bookings) orders.add(new Option(`${row.id} · ${when(row)}${row.status === 'cancelled' ? ' · Đã hủy' : ''}`, row.id));
  orders.value = activeId;
  orders.disabled = !bookings.length || pending;
  element('saved').textContent = current ? `Lịch đã lưu: ${when(current)} · ${current.status === 'confirmed' ? 'Đã xác nhận' : 'Đã hủy'}` : '';
  const draftBox = element('draft');
  draftBox.hidden = !draft;
  if (draft && current) draftBox.textContent = `${invalidDraft ? 'Khung giờ cần đổi' : 'Bản nháp'} · ${draft.id}: ${when(current)} → ${when(draft.slot)}`;
  confirm.disabled = !draft || invalidDraft || pending;
  element<HTMLButtonElement>('prev').disabled = week === 0;
  element<HTMLButtonElement>('next').disabled = week === maxWeek;
  element('period').textContent = `${shortDate(start)} – ${shortDate(end)} · Giờ Việt Nam`;
  const weekStart = addDays(start, week * 7);
  element('week-label').textContent = `${shortDate(weekStart)} – ${shortDate(addDays(weekStart, 6))}`;
  const dayButtons = element('days');
  dayButtons.replaceChildren();
  for (let index = 0; index < 7; index++) {
    const day = addDays(weekStart, index);
    const date = new Date(`${day}T12:00:00+07:00`);
    const weekday = new Intl.DateTimeFormat('vi', { weekday: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(date);
    const tab = button(weekday, () => { selectedDay = day; render(); });
    const strong = document.createElement('strong');
    strong.textContent = shortDate(day);
    tab.append(strong);
    tab.setAttribute('aria-pressed', String(day === selectedDay));
    dayButtons.append(tab);
  }
  const table = document.createElement('table');
  table.className = 'slot-table';
  const header = table.createTHead().insertRow();
  for (const label of ['Giờ', 'Sân 1', 'Sân 2', 'Sân 3']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    header.append(th);
  }
  const tbody = table.createTBody();
  for (const hour of hours) {
    const row = tbody.insertRow();
    const time = document.createElement('th');
    time.scope = 'row';
    time.textContent = hourLabel(hour);
    row.append(time);
    for (const court of [1, 2, 3]) {
      const slot = { court, day: selectedDay, hour };
      const taken = occupied.some(item => sameSlot(item, slot));
      const past = isPast(slot);
      const cell = row.insertCell();
      if (taken || past) {
        const badge = document.createElement('span');
        badge.className = taken ? 'occupied' : 'past';
        badge.textContent = taken ? 'Đã đặt' : 'Đã qua';
        cell.append(badge);
      } else {
        const isSelected = draft && sameSlot(slot, draft.slot);
        const action = button(isSelected ? 'Đã chọn' : 'Còn trống', () => {
          if (!current) return;
          try { chooseSlot(slot, current); } catch (error) { notice(error as Error); }
        });
        action.disabled = !current || current.status !== 'confirmed' || pending;
        action.setAttribute('aria-label', `${isSelected ? 'Đã chọn' : 'Còn trống'} · ${when(slot)}`);
        action.setAttribute('aria-pressed', String(Boolean(isSelected)));
        cell.append(action);
      }
    }
  }
  element('grid').replaceChildren(table);
}

async function refresh() {
  const prior = schedule;
  const next = await api<Snapshot>('/api/booking');
  const contextChanged = prior && (prior.account !== next.account || prior.generation !== next.generation);
  if (contextChanged) {
    activeId = '';
    draft = undefined;
    hideToken();
    allowWrite.checked = false;
  }
  schedule = next;
  if (!selectedDay || selectedDay < next.start || selectedDay > next.end) {
    selectedDay = localDate.format() >= next.start && localDate.format() <= next.end ? localDate.format() : next.start;
    week = Math.floor((Date.parse(selectedDay) - Date.parse(next.start)) / 604800000);
  }
  if (!activeBooking()) activeId = '';
  if (draft && activeBooking()?.version !== draft.version) {
    draft = undefined;
    notice('Đơn đã thay đổi. Hãy chọn lại khung giờ.');
  }
  if (contextChanged && prior?.generation !== next.generation) notice('Dữ liệu demo đã được reset.');
}

async function run(work: () => Promise<void>) {
  if (pending) return;
  pending = true;
  render();
  try { await work(); } catch (error) { notice(error as Error); }
  finally { pending = false; render(); }
}

orders.onchange = () => {
  activeId = orders.value;
  draft = undefined;
  notice('');
  render();
};
login.onsubmit = event => {
  event.preventDefault();
  void run(async () => {
    const data = new FormData(login);
    await api('/api/session/login', 'POST', {
      account: String(data.get('account')).trim().toLowerCase(), password: data.get('password'),
    });
    login.reset();
    notice('');
    await refresh();
  });
};
element('logout').onclick = () => void run(async () => {
  try {
    await api('/api/session/logout', 'POST', undefined, schedule?.csrf);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
  }
  hideToken();
  notice('');
  await refresh();
});
element('issue-token').onclick = () => void run(async () => {
  const issued = await api<{ token: string; expiresAt: string; allowWrite: boolean }>(
    '/api/session/mcp-token', 'POST', { allowWrite: allowWrite.checked }, schedule?.csrf,
  );
  token.value = issued.token;
  const scope = issued.allowWrite ? 'Quyền xem đơn và đổi lịch.' : 'Quyền xem đơn.';
  element('token-expiry').textContent = `${scope} Hết hạn lúc ${new Date(issued.expiresAt).toLocaleString('vi', { timeZone: 'Asia/Ho_Chi_Minh' })} (giờ Việt Nam). Đăng xuất hoặc tạo token mới sẽ thu hồi token này.`;
  element('token-panel').hidden = false;
  token.select();
});
element('hide-token').onclick = hideToken;
element('refresh').onclick = () => void run(async () => { notice(''); await refresh(); });
for (const [id, direction] of [['prev', -1], ['next', 1]] as const) {
  element(id).onclick = () => {
    if (!schedule) return;
    week += direction;
    selectedDay = addDays(schedule.start, week * 7);
    render();
  };
}
confirm.onclick = () => void run(async () => {
  if (!draft || !schedule || draft.id !== activeId || invalidDraft) return;
  try {
    await api(`/api/booking/${draft.id}`, 'PATCH', {
      ...draft.slot, version: draft.version, generation: draft.generation,
    }, schedule.csrf);
    draft = undefined;
    await refresh();
    notice('Đã lưu lịch mới.');
  } catch (error) {
    invalidDraft = true;
    if (!(error instanceof ApiError)) throw error;
    if (error.code !== 'SLOT_TAKEN') draft = undefined;
    await refresh();
    notice(error);
  }
});

const context = (document as Document & { modelContext?: ModelContext }).modelContext;
async function webSession() {
  const csrf = schedule?.csrf;
  const live = await api<Snapshot>('/api/booking');
  if (!csrf || !live.account || live.csrf !== csrf || schedule?.csrf !== csrf || pending) {
    throw new Error('Phiên đăng nhập đã thay đổi. Hãy làm mới trang và đăng nhập lại.');
  }
  return live;
}
if (!context) {
  element('tool-status').textContent = 'WebMCP chưa được bật trong trình duyệt này.';
} else {
  Promise.resolve().then(() => context.registerTool({
    name: 'xem_don_cua_toi',
    description: 'Đọc đơn của tài khoản đang đăng nhập trên trang đặt sân.',
    inputSchema: { type: 'object', additionalProperties: false },
    annotations: { readOnlyHint: true },
    async execute() {
      const { account, bookings } = await webSession();
      return { account, bookings };
    },
  })).then(() => context.registerTool({
    name: 'soan_doi_lich',
    description: 'Điền bản nháp đổi lịch cho mã đơn đang mở. Thay đổi form, không lưu vào cơ sở dữ liệu.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['bookingId', 'day', 'court', 'hour'],
      properties: {
        bookingId: { type: 'string', pattern: '^DS-[0-9]+$', description: 'Mã đơn đang mở' },
        day: { type: 'string', pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$', description: 'Ngày theo YYYY-MM-DD, giờ Việt Nam' },
        court: { type: 'integer', minimum: 1, maximum: 3 },
        hour: { type: 'integer', minimum: 6, maximum: 21 },
      },
    },
    annotations: { readOnlyHint: false },
    async execute({ bookingId, day, court, hour }) {
      const booking = activeBooking();
      if (!booking || bookingId !== booking.id) throw new Error('Mã đơn phải khớp với đơn đang mở.');
      const live = await webSession();
      if (activeBooking() !== booking || live.generation !== schedule?.generation ||
          !live.bookings.some(row => row.id === booking.id && row.version === booking.version)) {
        throw new Error('Đơn hoặc dữ liệu đã thay đổi. Hãy làm mới và chọn lại đơn.');
      }
      if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
          !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day ||
          typeof court !== 'number' || ![1, 2, 3].includes(court) ||
          typeof hour !== 'number' || !hours.includes(hour)) throw new Error('Tham số khung giờ không hợp lệ.');
      chooseSlot({ day, court, hour }, booking);
      return { bookingId, day, court, hour, saved: false };
    },
  })).then(() => {
    element('tool-status').textContent = 'WebMCP: có thể điền bản nháp cho đơn đang mở.';
  }).catch(() => {
    element('tool-status').textContent = 'Không thể đăng ký tool WebMCP trong trình duyệt này.';
  });
}
void run(refresh);
