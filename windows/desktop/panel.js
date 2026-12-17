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
window.panel.details().then((data) => {
  if (data.sources) {
    el('sources').hidden = false;
    for (const [i, source] of data.sources.entries()) {
      const button = document.createElement('button'),
        preview = document.createElement('img'),
        name = document.createElement('span');
      preview.src = source.image;
      preview.alt = '';
      name.textContent = button.title = source.name;
      button.append(preview, name);
      button.onclick = () => window.panel.select(i);
      el('list').append(button);
    }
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
