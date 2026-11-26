import '@angular/compiler';
import { Component, ErrorHandler, createComponent, signal } from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import clsx from 'clsx';
import { money } from '../contract.js';

export const contractVersion = 1;
export const version = SHOPLITE_VERSION;

class CartComponent {}
Component({
  selector: 'shoplite-cart',
  standalone: true,
  jit: true,
  template: [
    '<div [class]="css">',
    '@if (crash()) { {{ fail() }} }',
    '@if (lines().length === 0) { <p>Giỏ hàng đang trống.</p> }',
    '@for (line of lines(); track line.product.sku) {',
    '  <div class="item"><strong>{{ line.product.name }}</strong>',
    '    <div class="row"><div class="stepper">',
    '      <button type="button" [attr.aria-label]="\'Giảm \' + line.product.name" (click)="change(line.product.sku, -1)">−</button>',
    '      <span>{{ line.quantity }}</span>',
    '      <button type="button" [attr.aria-label]="\'Tăng \' + line.product.name" (click)="change(line.product.sku, 1)">+</button>',
    '    </div><span>{{ format(line.quantity * line.product.price) }}</span></div>',
    '  </div>',
    '}',
    '<div class="row total"><strong>Tổng tiền</strong><strong data-testid="cart-total">{{ format(total()) }}</strong></div>',
    '</div>',
  ].join('\n'),
})(CartComponent);

export async function mount(el, ctx) {
  const storageKey = 'shoplite:cart:' + ctx.api.sessionId;
  const quantities = new Map();
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '{}');
    for (const { id, sku } of ctx.api.products()) {
      const quantity = stored?.[id] ?? stored?.[sku];
      if (Number.isInteger(quantity) && quantity > 0 && quantity <= 99) quantities.set(id, quantity);
    }
  } catch {
    // A fresh cart still works when persistence is unavailable.
  }

  const lines = signal([]);
  const total = signal(0);
  const crash = signal(false);
  function update() {
    const cart = ctx.api.products().filter(item => quantities.has(item.id))
      .map(product => ({ product, quantity: quantities.get(product.id) }));
    quantities.clear();
    for (const { product, quantity } of cart) quantities.set(product.id, quantity);
    try { localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(quantities))); } catch { /* optional persistence */ }
    lines.set(cart);
    const amount = cart.reduce((sum, line) => sum + line.quantity * line.product.price, 0);
    total.set(amount);
    ctx.events.emit('cart:updated:v1', { count: cart.reduce((sum, line) => sum + line.quantity, 0), total: amount });
  }
  function change(sku, delta) {
    const product = ctx.api.products().find(item => item.sku === sku);
    if (!product) return;
    const next = Math.min(99, Math.max(0, (quantities.get(product.id) || 0) + delta));
    if (next) quantities.set(product.id, next);
    else quantities.delete(product.id);
    update();
  }
  ctx.events.on('cart:add:v1', payload => {
    if ((version === 'v1' && 'sku' in payload) || (version === 'v3' && 'productId' in payload)) {
      ctx.log('event', 'CART_PAYLOAD_UNSUPPORTED', payload);
      return;
    }
    const product = ctx.api.products().find(item => item.sku === payload.sku || item.id === payload.productId);
    if (product) change(product.sku, payload.quantity);
  });
  if (ctx.demo.failMount) throw new Error('Cart mount failed after subscribing');

  const app = await createApplication({ providers: [{ provide: ErrorHandler, useValue: { handleError: ctx.reportError } }] });
  let mounted = true;
  function unmount() {
    if (!mounted) return;
    mounted = false;
    app.destroy();
  }
  ctx.onCleanup(unmount);
  ctx.signal.throwIfAborted();

  const component = createComponent(CartComponent, { hostElement: el, environmentInjector: app.injector });
  Object.assign(component.instance, {
    css: clsx('stack', 'cart'), lines, total, crash, change, format: money,
    fail() { throw new Error('Cart v2 bad release failed during Angular render'); },
  });
  app.attachView(component.hostView);
  ctx.api.subscribeProducts?.(update);
  update();
  component.changeDetectorRef.detectChanges();
  if (version === 'v2-bad') {
    const timer = setTimeout(() => {
      crash.set(true);
      try { component.changeDetectorRef.detectChanges(); }
      catch (error) { ctx.reportError(error); }
    }, 450);
    ctx.onCleanup(() => clearTimeout(timer));
  }
  return { unmount };
}
