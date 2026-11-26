const remotes = [
  { name: 'catalog', label: 'Catalog', route: 'products' },
  { name: 'cart', label: 'Cart', route: 'cart' },
];

async function request(path, body) {
  const options = body ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  } : { cache: 'no-store' };
  const response = await fetch('./lab/' + path, options);
  const data = await response.json();
  if (!response.ok) {
    const failure = data.failures?.length ? 'Gate từ chối · ' + data.failures.join(', ') : data.error;
    throw new Error(failure ?? 'HTTP ' + response.status);
  }
  return data;
}

async function showLabVersions() {
  const initial = await request('__versions');
  const panel = document.getElementById('lab-versions');
  const rows = document.getElementById('lab-version-rows');
  const fieldset = panel.querySelector('fieldset');
  const feedback = document.getElementById('lab-version-feedback');

  const activeCells = new Map();
  function showActive(active) {
    for (const [name, cell] of activeCells) cell.textContent = active[name] ?? '—';
  }

  async function update(task) {
    fieldset.disabled = true;
    feedback.dataset.error = 'false';
    feedback.textContent = 'Đang cập nhật…';
    try {
      feedback.textContent = await task();
    } catch (error) {
      feedback.dataset.error = 'true';
      feedback.textContent = error.message;
    } finally {
      fieldset.disabled = false;
    }
  }

  for (const { name, label, route } of remotes) {
    const row = rows.insertRow();
    row.dataset.labRemote = name;
    row.insertCell().textContent = label;
    const activeCell = row.insertCell();
    activeCell.dataset.labActive = name;
    activeCells.set(name, activeCell);

    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Phiên bản ' + label);
    for (const version of initial.variants[name]) {
      select.add(new Option(version, version, false, version === initial.active[name]));
    }
    row.insertCell().append(select);

    const actions = document.createElement('div');
    actions.className = 'row-actions';
    row.insertCell().append(actions);
    for (const [text, deploy] of [['Áp dụng qua gate', true], ['Nạp thử', false]]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.onclick = () => void update(async () => {
        const version = select.value;
        const selection = { remote: name, version };
        await request(deploy ? '__deploy' : '__manifest', deploy ? { action: 'deploy', ...selection } : selection);
        showActive((await request('__versions')).active);
        const prefix = deploy ? 'Đã áp dụng qua gate' : 'Manifest thử nghiệm đã trỏ tới';
        return prefix + ' ' + label + ' ' + version + '. Mở hoặc tải lại tab lab để xem.';
      });
      actions.append(button);
    }
    const open = document.createElement('a');
    open.textContent = 'Mở ' + label + ' ↗';
    open.href = './lab/' + route;
    open.target = '_blank';
    open.rel = 'noopener';
    actions.append(open);
  }

  showActive(initial.active);
  document.getElementById('refresh-lab-versions').onclick = () => void update(async () => {
    showActive((await request('__versions')).active);
    return 'Đã đọc lại manifest lab.';
  });
  panel.hidden = false;
}

if (['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) {
  void showLabVersions().catch(() => {});
}
