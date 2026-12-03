export type Account = 'minh' | 'lan' | 'khoa';
export type Slot = { court: number; day: string; hour: number };
export type Booking = Slot & { id: string; account: Account; status: 'confirmed' | 'cancelled'; version: number };
export type Snapshot = {
  generation: number; start: string; end: string; occupied: Slot[]; bookings: Booking[];
  csrf: string | null; names: Record<Account, string>; account?: Account | null;
};

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}

export async function api<T>(path: string, method = 'GET', body?: unknown, csrf?: string | null): Promise<T> {
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['X-Lab-Request'] = '1';
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (csrf) headers['X-CSRF-Token'] = csrf;
  const response = await fetch(path, { method, headers, body: JSON.stringify(body), cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new ApiError(data.error ?? 'Không thể hoàn tất yêu cầu.', response.status, data.code);
  return data;
}

export function element<T extends HTMLElement>(id: string) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Thiếu phần tử ${id}`);
  return node as T;
}
export function notice(message: string | Error = '', id = 'notice') {
  const target = element(id);
  target.textContent = typeof message === 'string' ? message : message.message;
  target.dataset.error = String(typeof message !== 'string');
}
export const localDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
export const shortDate = (day: string) => day.split('-').slice(1).reverse().join('/');
export const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
export const when = (slot: Slot) => `Sân ${slot.court} · ${shortDate(slot.day)} · ${hourLabel(slot.hour)}`;
export const sameSlot = (a: Slot, b: Slot) => a.court === b.court && a.day === b.day && a.hour === b.hour;
export const hours = Array.from({ length: 16 }, (_, index) => index + 6);
export function addDays(day: string, days: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function button(text: string, act: () => void) {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = text;
  node.onclick = act;
  return node;
}
