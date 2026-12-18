// The native clients also carry this adapter for servers shipped before mobile support.
(() => {
  if (window.AnnecyMobile || !document.getElementById('root')) return;
  const small = matchMedia('(max-width: 760px)');
  const native = /AnnecyMobile\//.test(navigator.userAgent);
  const root = document.getElementById('root');
  const bar = document.createElement('nav');
  bar.id = 'phoneTabs';
  bar.setAttribute('aria-label', 'Annecy Talk');
  document.body.append(bar);
  const side = () => document.body.classList.contains('show-side');
  function menu(el) {
    const entries = [['marks','Bookmark'],['search','Search'],['calendar','CalendarDays'],['alerts','Bell']];
    pop(el, line('profile','UserRound', '내 프로필') +
      entries.map(([id,ic]) => line('panel',ic,labels[id],id)).join('') +
      officeMenu() + more.map(([id,ic])=>line('panel',ic,labels[id],id)).join('') +
      '<hr>' + line('settings','Settings','환경설정') +
      (native ? '<button class="line" type="button" data-server>팀 주소 변경</button>' : ''));
  }
  function rooms() {
    if (panel) openPanel('');
    document.body.classList.add('show-side');
    update();
  }
  function back() {
    if (document.querySelector('.popover')) closePop();
    else if (document.querySelector('#dialog') && state) closeModal();
    else if (state && panel) openPanel('');
    else if (state && small.matches && !side()) rooms();
    else return false;
    return true;
  }
  window.AnnecyMobile = { back };
  const tabs = [['chat','MessagesSquare'],['people','Users'],['files','Folder'],['tasks','SquareCheckBig'],['more','Ellipsis']];
  function keepBottom() {
    const feed = root.querySelector('#feed:not(.board)');
    if (!feed || !feed.clientHeight || feed.scrollHeight - feed.scrollTop - feed.clientHeight > 40) return;
    requestAnimationFrame(() => { if (feed.isConnected) feed.scrollTop = feed.scrollHeight; });
  }
  function update() {
    const ready = !!root.querySelector('#center');
    const visible = small.matches && ready;
    if (visible && !document.body.classList.contains('phone-ready')) keepBottom();
    document.body.classList.toggle('phone-ready', visible);
    if (native && !document.getElementById('phoneServer') && (!visible || !ready)) {
      const server = document.createElement('button');
      server.id = 'phoneServer';
      server.dataset.server = '';
      server.textContent = '팀 주소 변경';
      document.body.append(server);
    }
    const server = document.getElementById('phoneServer');
    if (server) server.hidden = visible;
    if (!visible) return;
    const chosen = side() || !panel ? 'chat' : tabs.some(([id]) => id === panel) ? panel : 'more';
    bar.innerHTML = tabs.map(([id,ic]) => {
      const name = tr(id === 'more' ? '더보기' : labels[id]);
      return `<button type="button" data-tab="${id}" aria-current="${id===chosen?'page':'false'}">${icon(ic,22)}<span>${h(name)}</span></button>`;
    }).join('');
    if (!side()) return;
    const latest = new Map();
    for (const m of state.messages)
      if (!m.deleted && !m.parent) latest.set(m.room,m);
    for (const button of root.querySelectorAll('#rooms .room')) {
      if (button.querySelector('.roomPreview')) continue;
      const last = latest.get(button.dataset.id);
      const name = button.querySelector('.cut');
      const text = last && (last.text || last.files?.[0]?.name);
      if (!name || !text) continue;
      const preview = document.createElement('small');
      preview.textContent = text.replace(/\s+/g,' ').slice(0,120);
      preview.className = 'roomPreview cut';
      name.append(preview);
    }
  }
  bar.addEventListener('click', e => {
    const el = e.target.closest('[data-tab]');
    if (!el) return;
    e.stopPropagation();
    closePop();
    const id = el.dataset.tab;
    if (id === 'more') menu(el);
    else if (id === 'chat' && !side()) rooms();
    else openPanel(side() || id !== panel ? id : '');
    update();
  });
  document.addEventListener('click', e => {
    if (native && e.target.closest('[data-server]')) {
      e.preventDefault();
      location.href = 'annecy-connect://settings';
    }
  });
  // A soft keyboard's Return inserts a line break. Use the send button or Ctrl/Cmd+Enter.
  document.addEventListener('keydown', e => {
    if (small.matches && e.key==='Enter' && !e.ctrlKey && !e.metaKey && ['text','reply'].includes(e.target.id))
      e.stopImmediatePropagation();
  },true);
  let width = 0, fullHeight = 0;
  function viewport() {
    const view = window.visualViewport;
    const typing = document.activeElement?.matches('input,textarea,[contenteditable=true]');
    if (!small.matches || !view || view.scale !== 1) return;
    if (width !== innerWidth) {
      width = innerWidth;
      fullHeight = 0;
    }
    fullHeight = Math.max(fullHeight, view.height, innerHeight);
    keepBottom();
    document.body.classList.toggle('phone-typing', !!typing && fullHeight - view.height > 120);
    document.documentElement.style.setProperty('--phone-height',view.height+'px');
    document.documentElement.style.setProperty('--phone-y',view.offsetTop+'px');
  }
  new MutationObserver(update).observe(root,{childList:true});
  new MutationObserver(changes=>{
    if (changes.some(c=>c.oldValue?.split(' ').includes('show-side')!==side())) update();
  }).observe(document.body,{attributes:true,attributeFilter:['class'],attributeOldValue:true});
  window.addEventListener('resize', viewport);
  for (const event of ['resize','scroll']) window.visualViewport?.addEventListener(event,viewport);
  for (const event of ['focusin','focusout']) document.addEventListener(event,()=>requestAnimationFrame(viewport));
  small.addEventListener('change',()=>{viewport();update()});
  viewport();
  update();
})();
