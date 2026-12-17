const el = (id) => document.getElementById(id);
el('cancel').onclick = () => window.close();
window.onkeydown = (e) => {
  if (e.key === 'Escape') window.close();
};
async function submit(value) {
  el('submit').disabled = el('local').disabled = true;
  el('error').textContent = '연결 확인 중…';
  try {
    el('error').textContent = (await window.panel.select(value)) || '';
  } finally {
    el('submit').disabled = el('local').disabled = false;
  }
}
function showSources() {
  const list = el('list'), refresh = el('refresh'), status = el('status');
  const buttons = new Map();
  let timer, selecting = false, round = 0;
  function render(sources) {
    const keys = new Set(sources.map((s) => s.key));
    for (const [key, button] of buttons) {
      if (keys.has(key)) continue;
      button.remove();
      buttons.delete(key);
    }
    for (const { key, name, image } of sources) {
      let button = buttons.get(key);
      if (!button) {
        button = document.createElement('button');
        const preview = document.createElement('img');
        preview.alt = '';
        button.append(preview, document.createElement('span'));
        button.onclick = async () => {
          if (selecting) return;
          selecting = true;
          clearTimeout(timer);
          try {
            if (await window.panel.select(key)) return;
          } catch {}
          selecting = false;
          status.textContent = '창을 선택할 수 없습니다. 목록을 새로고침해 주세요.';
        };
        buttons.set(key, button);
        list.append(button);
      }
      button.lastChild.textContent = button.title = name;
      if (image) button.firstChild.src = image;
    }
  }
  async function update() {
    if (selecting || refresh.disabled) return;
    clearTimeout(timer);
    refresh.disabled = true;
    try {
      const sources = await window.panel.sources(round !== 0 && round !== 2);
      if (selecting || !sources) return;
      render(sources);
      status.textContent = sources.length
        ? '원하는 창이 없으면 새로고침하세요.'
        : '열려 있는 창을 찾지 못했습니다. 창을 연 뒤 새로고침하세요.';
    } catch {
      status.textContent = '목록을 불러오지 못했습니다. 새로고침해 주세요.';
    } finally {
      refresh.disabled = false;
      // List window names immediately, then pick up previews and late-starting apps.
      const delay = [350, 900, 1200, 2200][round++];
      if (!selecting && delay) timer = setTimeout(update, delay);
    }
  }
  refresh.onclick = () => {
    round = 0;
    update();
  };
  update();
}
window.panel.details().then((data) => {
  if (data.sources) {
    el('sources').hidden = false;
    showSources();
  } else {
    el('team').hidden = false;
    el('url').value = data.origin;
    el('url').focus();
    el('local').onclick = () => submit('');
    el('connect').onsubmit = (e) => {
      e.preventDefault();
      submit(el('url').value);
    };
  }
});
