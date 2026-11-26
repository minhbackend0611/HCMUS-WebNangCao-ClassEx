import { money, scenarios, slots } from './contract.js';
import { openSession } from './session.js';

const { channel, link } = openSession();
const $ = selector => document.querySelector(selector);
$('#shop-link').href = link('./index.html');
const confirm = $('#confirm-contract');
const productForm = $('#product-form');
const productFeedback = $('#product-feedback');
const cancelEdit = $('#cancel-product-edit');
const productFields = ['name', 'sku', 'price', 'image', 'description'];
let latest;
let lastSeen = 0;
let editingProductId;
let pendingProductRequest;
let renderedProducts;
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
  const actions = document.createElement('div');
  actions.className = 'row-actions';
  row.insertCell().append(actions);
  button(actions, 'Retry', 'retry', slot);
  const toggle = button(actions, 'Tắt', 'remote', slot);
  toggle.onclick = () => command('remote', { slot, enabled: latest.states[slot]?.status === 'disabled' });
  return [slot, row];
}));

function controls() {
  const online = Boolean(latest && Date.now() - lastSeen < 6000);
  const ready = online && Boolean(latest.manifest.id);
  const allHealthy = ready && slots.every(slot => latest.states[slot]?.status === 'healthy');
  const hasDisabledRemote = ready && slots.some(slot => latest.states[slot]?.status === 'disabled');
  $('#connection').textContent = online ? 'Đã kết nối' : latest ? 'Mất kết nối' : 'Đang chờ ShopLite';
  const canConfirm = allHealthy && latest.stage === 'migrate';
  confirm.disabled = !canConfirm;
  if (!canConfirm) confirm.checked = false;
  if (!online && pendingProductRequest) {
    pendingProductRequest = undefined;
    productFeedback.textContent = 'Mất kết nối. Kiểm tra danh sách trước khi thử lại.';
  }
  const canChangeProducts = ready && !pendingProductRequest;
  productForm.querySelector('fieldset').disabled = !canChangeProducts;
  for (const control of document.querySelectorAll('#product-rows button')) control.disabled = !canChangeProducts;
  for (const control of document.querySelectorAll('button[data-action]')) {
    const { action, value } = control.dataset;
    control.disabled = !ready ||
      (action === 'retry' && latest.states[value]?.status === 'disabled') ||
      (action === 'scenario' && value !== 'H0' && hasDisabledRemote) ||
      (action === 'stage' && (!allHealthy || nextStage[latest.stage] !== value || (value === 'contract' && !confirm.checked))) ||
      (action === 'probe' && (!allHealthy || !['expand', 'migrate', 'contract'].includes(latest.stage))) ||
      (action === 'rollback' && latest.stage !== 'bad-release');
  }
}

function editProduct(product) {
  editingProductId = product?.id;
  productForm.reset();
  for (const name of productFields) productForm.elements[name].value = product?.[name] ?? '';
  const label = product ? 'Lưu thay đổi' : 'Thêm sản phẩm';
  $('#product-form-title').textContent = product ? 'Sửa sản phẩm' : label;
  productForm.querySelector('[type="submit"]').textContent = label;
  cancelEdit.hidden = !product;
  if (product) productForm.elements.name.focus();
}

function sendProductCommand(action, value) {
  if (productForm.querySelector('fieldset').disabled) return;
  const requestId = crypto.randomUUID();
  pendingProductRequest = { requestId, action, id: value.id };
  productFeedback.textContent = 'Đang lưu…';
  channel.postMessage({ type: 'command', action, value, requestId });
  controls();
}

function renderProducts(products) {
  const serialized = JSON.stringify(products);
  if (renderedProducts === serialized) return;
  renderedProducts = serialized;
  const body = $('#product-rows');
  body.replaceChildren();
  if (!products.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = 4;
    cell.textContent = 'Chưa có sản phẩm.';
  }
  for (const product of products) {
    const row = body.insertRow();
    for (const value of [product.name, product.sku, money(product.price)]) row.insertCell().textContent = value;
    const cell = row.insertCell();
    const actions = document.createElement('div');
    actions.className = 'row-actions';
    cell.append(actions);
    for (const [label, onClick] of [
      ['Sửa', () => editProduct(product)],
      ['Xóa', () => {
        if (window.confirm('Xóa “' + product.name + '” khỏi danh mục và giỏ của phiên này?')) {
          sendProductCommand('product-delete', { id: product.id });
        }
      }],
    ]) {
      const control = document.createElement('button');
      control.type = 'button';
      control.textContent = label;
      control.setAttribute('aria-label', label + ' ' + product.name);
      control.onclick = onClick;
      actions.append(control);
    }
  }
}

cancelEdit.onclick = () => editProduct();
productForm.addEventListener('submit', event => {
  event.preventDefault();
  const value = Object.fromEntries(new FormData(productForm));
  sendProductCommand('product-save', { ...value, price: Number(value.price), id: editingProductId });
});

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
    const toggle = row.querySelector('[data-action="remote"]');
    const label = remote?.status === 'disabled' ? 'Bật' : 'Tắt';
    toggle.textContent = label;
    toggle.setAttribute('aria-label', label + ' ' + labels[slot]);
    const values = [remote?.version, remote?.status, remote?.attemptId,
      remote?.durationMs == null ? null : remote.durationMs + ' ms', remote?.errorCode];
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
  renderProducts(data.products ?? []);
  controls();
}

confirm.addEventListener('change', controls);
channel.addEventListener('message', ({ data }) => {
  if (data?.type === 'product-result' && pendingProductRequest && data.requestId === pendingProductRequest.requestId) {
    const { action, id } = pendingProductRequest;
    pendingProductRequest = undefined;
    if (!data.error && (action === 'product-save' || id === editingProductId)) editProduct();
    productFeedback.textContent = data.error ?? (action === 'product-delete' ? 'Đã xóa sản phẩm.' : 'Đã lưu sản phẩm.');
    controls();
    return;
  }
  if (data?.type !== 'snapshot') return;
  lastSeen = Date.now();
  latest = data;
  render(data);
});
setInterval(controls, 500);
channel.postMessage({ type: 'hello' });
controls();
