import { createApp, h, shallowRef } from 'vue';
import clsx from 'clsx';
import { money } from '../contract.js';

export const contractVersion = SHOPLITE_CONTRACT;
export const version = SHOPLITE_VERSION;

export function mount(el, ctx) {
  const product = shallowRef();
  function select({ productId }) { product.value = ctx.api.products().find(item => item.id === productId); }
  select(ctx.api.snapshot());
  ctx.events.on('product:selected:v1', select);
  ctx.api.subscribeProducts?.(() => select(ctx.api.snapshot()));

  const app = createApp({
    setup: () => () => {
      const item = product.value;
      if (!item) return h('p', 'Chọn một sản phẩm.');
      return h('div', { class: clsx('stack', 'detail') }, [
        h('div', { class: 'illustration', role: 'img', 'aria-label': item.name }, item.image),
        h('h3', item.name), h('strong', money(item.price)), h('p', item.description),
      ]);
    },
  });
  app.config.errorHandler = ctx.reportError;
  app.mount(el);
  let mounted = true;
  function unmount() {
    if (!mounted) return;
    mounted = false;
    app.unmount();
  }
  ctx.onCleanup(unmount);
  return { unmount };
}
