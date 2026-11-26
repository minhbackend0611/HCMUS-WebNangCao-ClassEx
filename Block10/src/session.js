export function openSession() {
  const url = new URL(location.href);
  let id = url.searchParams.get('session');
  if (!id || !/^[a-f0-9-]{36}$/i.test(id)) {
    id = crypto.randomUUID();
    url.searchParams.set('session', id);
    history.replaceState(null, '', url);
  }
  const channel = new BroadcastChannel('shoplite:' + id);
  function link(path) {
    const target = new URL(path, location.href);
    target.searchParams.set('session', id);
    return target.href;
  }
  return { id, channel, link };
}
