import { createElement as h, createRoot, flushSync, useState } from '@shop/ui-react';
import '@shop/ds';
import { inventory } from '../spec.js';
import css from 'shoplite-catalog-css';

export const version = LAB_VERSION;
export const contractMajor = LAB_MAJOR;

function Catalog({ ctx }) {
  const [message, setMessage] = useState('');
  const category = ctx.query.category ?? '';
  const page = ctx.query.page === '2' ? '2' : '1';
  const filter = query => ctx.router.navigate('products', '?' + new URLSearchParams(query));
  const offset = (Number(page) - 1) * 2;
  const products = inventory.filter(item => !category || item.category === category).slice(offset, offset + 2);
  return h('div', null,
    h('div', { className: 'catalog-tools' },
      h('label', null, 'Danh mục ', h('select', {
        'aria-label': 'Danh mục', value: category,
        onChange: event => filter({ category: event.target.value, page: '1' }),
      }, h('option', { value: '' }, 'Tất cả'), h('option', { value: 'tea' }, 'Trà'), h('option', { value: 'coffee' }, 'Cà phê'))),
      h('label', null, 'Trang ', h('select', {
        'aria-label': 'Trang', value: page,
        onChange: event => filter({ category, page: event.target.value }),
      }, h('option', { value: '1' }, '1'), h('option', { value: '2' }, '2')))),
    h('ul', null, products.map(item => h('li', { key: item.id }, `${item.id} · ${item.name} `,
      h('button', {
        className: 'btn', disabled: !ctx.session.user,
        onClick: () => ctx.api.addToCart(item.id).then(() => setMessage(`Đã thêm ${item.id}`), error => {
          if (!ctx.signal.aborted) setMessage(error.message);
        }),
      }, `Thêm ${item.id}`)))),
    h('p', { role: 'status' }, message),
    h('footer', { 'data-testid': 'version' }, `catalog ${version}`));
}

export function mount(el, ctx) {
  if (version === '1.5.0') {
    el.append('Catalog chưa vẽ xong');
    throw new Error('Catalog 1.5.0 lỗi sau khi tạo một phần DOM');
  }
  const style = document.createElement('style');
  style.dataset.remoteStyle = 'catalog';
  style.textContent = css;
  document.head.append(style);
  ctx.onCleanup(() => style.remove());
  const root = createRoot(el, { onUncaughtError: ctx.reportError });
  const unmount = () => { root.unmount(); style.remove(); };
  try { flushSync(() => root.render(h(Catalog, { ctx }))); }
  catch (error) { unmount(); throw error; }
  return { unmount };
}
