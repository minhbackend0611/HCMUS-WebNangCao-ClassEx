import { Component, ErrorHandler, createApplication, createComponent, signal } from '@shop/ui-angular';
import '@shop/ds';

export const version = LAB_VERSION;
export const contractMajor = LAB_MAJOR;

class Cart {}
Component({
  selector: 'shoplite-lab-cart', standalone: true, jit: true,
  template: `
    @if (lines().length) {
      <ul>@for (line of lines(); track line.id) {
        <li>{{ line.id }} · {{ line.name }} × {{ line.quantity }}</li>
      }</ul>
    } @else { <p>Giỏ hàng đang trống.</p> }
    <button type="button" (click)="add()" [disabled]="!user">Thêm T-01</button>
    <button type="button" (click)="browse()">Xem sản phẩm</button>
    <footer data-testid="version">cart {{ version }}</footer>
  `,
})(Cart);

export async function mount(el, ctx) {
  const application = await createApplication({ providers: [
    { provide: ErrorHandler, useValue: { handleError: ctx.reportError } },
  ] });
  let mounted = true;
  let unsubscribe;
  const unmount = () => {
    if (!mounted) return;
    mounted = false;
    // The historical 1.5.0 artifact omitted precisely this cleanup.
    if (version !== '1.5.0') unsubscribe?.();
    application.destroy();
  };
  ctx.onCleanup(unmount);
  ctx.signal.throwIfAborted();
  const snapshot = await ctx.api.readCart();
  ctx.signal.throwIfAborted();
  const lines = signal(snapshot.lines);
  const debug = window.__cartDebug ??= { handlerCalls: 0 };
  unsubscribe = ctx.onCartChanged(() => {
    debug.handlerCalls++;
    if (ctx.signal.aborted) return;
    void ctx.api.readCart().then(next => lines.set(next.lines), error => {
      if (!ctx.signal.aborted) ctx.reportError(error);
    });
  });
  const component = createComponent(Cart, { hostElement: el, environmentInjector: application.injector });
  Object.assign(component.instance, {
    user: ctx.session.user, version, lines,
    browse: () => contractMajor === 2 ? ctx.router.push('products') : ctx.router.navigate('products'),
    add: () => void ctx.api.addToCart('T-01').catch(error => {
      if (!ctx.signal.aborted) ctx.reportError(error);
    }),
  });
  application.attachView(component.hostView);
  component.changeDetectorRef.detectChanges();
  return { unmount };
}
