import React, { Component, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import clsx from 'clsx';
import { money } from '../contract.js';

export const contractVersion = 1;
export const version = SHOPLITE_VERSION;
const h = React.createElement;

class Boundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { this.props.report(error); }
  render() { return this.state.failed ? null : this.props.children; }
}

function Catalog({ ctx }) {
  const { productId } = useSyncExternalStore(ctx.api.subscribe, ctx.api.snapshot);
  const products = ctx.api.products();
  if (useSyncExternalStore(ctx.demo.subscribe, ctx.demo.hasRenderFailure)) {
    throw new Error('Catalog render failed after mount');
  }
  if (!products.length) return h('p', null, 'Danh mục đang trống.');
  return h('div', { className: 'stack' }, products.map(product =>
    h('article', { key: product.id, className: clsx('item', 'catalog-item', { selected: productId === product.id }) },
      h('div', { className: 'row' },
        h('button', {
          type: 'button', className: 'quiet catalog-select', 'aria-pressed': productId === product.id,
          onClick: () => ctx.events.emit('product:selected:v1', { productId: product.id }),
        },
          h('span', { 'aria-hidden': true }, product.image + ' '), product.name),
        h('span', null, money(product.price))),
      h('button', {
        type: 'button', className: 'catalog-add',
        'aria-label': 'Thêm ' + product.name,
        onClick: () => ctx.events.emit('cart:add:v1', version === 'v2'
          ? { sku: product.sku, quantity: 1 }
          : { productId: product.id, quantity: 1 }),
      }, 'Thêm vào giỏ'))));
}

export function mount(el, ctx) {
  const root = createRoot(el, { onCaughtError() {} });
  let mounted = true;
  function unmount() {
    if (!mounted) return;
    mounted = false;
    root.unmount();
  }
  ctx.onCleanup(unmount);
  flushSync(() => root.render(h(Boundary, { report: ctx.reportError }, h(Catalog, { ctx }))));
  return { unmount };
}
