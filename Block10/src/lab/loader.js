// A document pins its initial manifest. Retry is an explicit refresh.
export function createLoader({ region, readManifest, context, log, timeout = 3000 }) {
  let generation = 0;
  let active;
  let teardown = Promise.resolve();

  function stop(attempt) {
    if (!attempt || attempt.signal.aborted) return teardown;
    attempt.controller.abort();
    clearTimeout(attempt.timer);
    const callbacks = [...attempt.cleanups].reverse();
    attempt.cleanups.clear();
    teardown = teardown.then(async () => {
      try {
        if (attempt.handle) await attempt.handle.unmount();
      } catch (error) {
        log('UNMOUNT_ERROR', attempt, error);
      }
      for (const cleanup of callbacks) {
        try { await cleanup(); }
        catch (error) { log('CLEANUP_ERROR', attempt, error); }
      }
      attempt.host.remove();
    });
    return teardown;
  }

  return async function load(remote, refresh = false) {
    const previous = active;
    const oldStopped = stop(previous);
    const controller = new AbortController();
    const host = document.createElement('div');
    host.dataset.remote = remote;
    const attempt = active = {
      id: ++generation, remote, controller, signal: controller.signal,
      host, cleanups: new Set(), start: performance.now(), phase: 'manifest', route: location.pathname + location.search,
    };
    const stale = () => attempt !== active || attempt.signal.aborted;
    const onCleanup = cleanup => {
      if (!stale()) attempt.cleanups.add(cleanup);
      else Promise.resolve().then(cleanup).catch(error => log('CLEANUP_ERROR', attempt, error));
    };
    const fail = (code, error) => {
      if (stale()) return;
      attempt.failure = code;
      void stop(attempt);
      const fallback = document.createElement('p');
      fallback.setAttribute('role', 'alert');
      fallback.dataset.code = code;
      fallback.textContent = `${remote} tạm thời không khả dụng (${code}).`;
      const retry = document.createElement('button');
      retry.textContent = 'Thử lại';
      retry.onclick = () => void load(remote, true);
      region.replaceChildren(fallback, retry);
      log(code, attempt, error);
    };

    await oldStopped;
    if (stale()) return;
    region.textContent = 'Đang tải…';
    attempt.timer = setTimeout(() => fail('TIMEOUT'), timeout);
    try {
      const manifest = await readManifest(refresh, attempt.signal);
      if (stale()) return log('LATE_IGNORED', attempt);
      const entry = manifest.remotes[remote];
      attempt.version = entry?.version;
      if (!entry || !manifest.supportedMajors.includes(entry.contractMajor)) {
        return fail('INCOMPATIBLE');
      }
      attempt.phase = 'load';
      const url = new URL(entry.entry, document.baseURI);
      if (refresh && ['LOAD_FAILED', 'TIMEOUT'].includes(previous?.failure)) {
        url.searchParams.set('attempt', String(attempt.id));
      }
      const module = await import(url.href);
      if (stale()) return log('LATE_IGNORED', attempt);
      if (typeof module.mount !== 'function' || module.version !== entry.version ||
          module.contractMajor !== entry.contractMajor) return fail('INVALID_MODULE');

      attempt.phase = 'mount';
      // Keep partial and stale renders outside the live slot until mount finishes.
      const handle = await module.mount(host, context(attempt.signal, onCleanup,
        error => fail('RUNTIME_FAILURE', error)));
      if (stale()) {
        try { await handle?.unmount?.(); }
        catch (error) { log('UNMOUNT_ERROR', attempt, error); }
        return log('LATE_IGNORED', attempt);
      }
      if (typeof handle?.unmount !== 'function') return fail('INVALID_MODULE');
      attempt.handle = handle;
      clearTimeout(attempt.timer);
      region.replaceChildren(host);
      log('READY', attempt);
    } catch (error) {
      if (stale()) return log('LATE_IGNORED', attempt);
      fail(attempt.phase === 'mount' ? 'MOUNT_ERROR' : 'LOAD_FAILED', error);
    }
  };
}
