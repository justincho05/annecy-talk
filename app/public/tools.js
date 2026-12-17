'use strict';
paths.Mail = '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>';
paths.CornerDownLeft = '<path d="M20 5v7a3 3 0 0 1-3 3H4m5-5-5 5 5 5"/>';
let typingClock = 0,
  localActivity = Date.now(),
  lastPresence = 0;
const peerTyping = new Map();
function topTools(r) {
  const boards = state.boardTotals[r.id] || 0,
    chats = (state.total[r.id] || 0) - boards;
  return topic(r)
    ? `<div class="viewTabs"><button ${action('view', 'chat')} aria-pressed="${!isBoard(r)}">${tr('채팅')}${chats ? ' · ' + chats : ''}</button><button ${action('view', 'board')} aria-pressed="${isBoard(r)}">${tr('게시판')}${boards ? ' · ' + boards : ''}</button><span class="spacer"></span><small id="presence"></small></div>`
    : '';
}
function linkParts(part) {
  let value = part.replace(/[.,!?;:。！？、]+$/u, '');
  for (const [a, b] of [
    ['(', ')'],
    ['[', ']'],
    ['{', '}'],
  ])
    while (value.endsWith(b) && value.split(b).length > value.split(a).length) value = value.slice(0, -1);
  const href = /^www\./i.test(value) ? 'https://' + value : value;
  try {
    const url = new URL(href);
    if (!url.username && !url.password && ['http:', 'https:'].includes(url.protocol)) return { value, href };
  } catch {}
}
function richText(text) {
  return String(text || '')
    .split(/((?:https?:\/\/|www\.)[^\s<>"']+)/gi)
    .map((part, i) => {
      if (i % 2) {
        const info = linkParts(part);
        if (!info) return h(part);
        const { value, href } = info;
        return `<a href="${h(href)}" target="_blank" rel="noreferrer">${h(value)}</a>${h(part.slice(value.length))}`;
      }
      return h(part)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/~~(.+?)~~/g, '<s>$1</s>')
        .replace(/\x60(.+?)\x60/g, '<code>$1</code>')
        .replace(/_(\S[^_\n]*?)_/g, '<em>$1</em>')
        .replace(/@([\p{L}\p{N}_.-]+)/gu, '<span class="mention">@$1</span>');
    })
    .join('');
}
function inlineForm(m) {
  return `<div class="inlinebox"><small>${h((m.text || m.title || '').slice(0, 80))}</small><div class="flex"><textarea rows="2" id="inlineAnswer" data-parent="${h(m.id)}" placeholder="답장 내용">${h(replyDrafts[m.id])}</textarea>${btn('answer', 'SendHorizontal', '답장 보내기', m.id)}${btn('inline', 'X', '닫기')}</div></div>`;
}
function notificationFields() {
  const p = state.prefs;
  return (
    checkBox('onlyMentions', '멘션만', p.onlyMentions) +
    checkBox('sound', '알림 소리', p.sound) +
    pick(
      '방해 금지',
      'quiet',
      [
        ['keep', '현재 설정 유지'],
        ['0', '방해 금지 해제'],
        ['1', '1시간 동안 끄기'],
        ['8', '8시간 동안 끄기'],
      ],
      'keep',
    ) +
    (p.quiet > Date.now() ? `<small>${timeOf(p.quiet)}까지 방해 금지</small>` : '') +
    (window.Notification && Notification.permission === 'default' && !window.webkit?.messageHandlers?.notify
      ? cta('allowNotifications', '컴퓨터 알림 켜기', '', '')
      : '')
  );
}
function allowed(m, p = state.prefs) {
  if (!p.notify || p.quiet > Date.now()) return false;
  if (!m) return true;
  const mode = p.muted.includes(m.room) ? 'off' : p.modes[m.room] || 'inherit';
  return (
    mode === 'all' ||
    (mode !== 'off' && (mode === 'mentions' || p.onlyMentions ? m.mentions?.includes(state.me) : true))
  );
}
let audioCtx;
function alertUser(text) {
  toast(text);
  if (state.prefs.sound && audioCtx && (!window.webkit?.messageHandlers?.notify || document.hasFocus())) {
    const tone = audioCtx.createOscillator(),
      gain = audioCtx.createGain();
    gain.gain.value = 0.07;
    tone.frequency.value = 630;
    tone.connect(gain);
    gain.connect(audioCtx.destination);
    tone.start();
    tone.stop(audioCtx.currentTime + 0.11);
  }
  if (window.webkit?.messageHandlers?.notify)
    window.webkit.messageHandlers.notify.postMessage({ text, sound: !!state.prefs.sound });
  else if (window.Notification?.permission === 'granted' && document.hidden)
    try {
      new Notification('Annecy Talk', { body: text });
    } catch {}
}
function incoming(next) {
  const m = next.messages
    .filter(
      (m) =>
        !m.deleted &&
        m.author !== next.me &&
        !message(m.id) &&
        m.time >= lastCursorTime &&
        allowed(m, next.prefs),
    )
    .at(-1);
  if (
    m &&
    (m.parent ||
      m.room !== current ||
      document.hidden ||
      !document.hasFocus() ||
      m.mentions?.includes(next.me) ||
      boardMessage(m) !== isBoard(currentRoom()))
  )
    alertUser(named(m.author).name + ' · ' + (m.title || m.text || '파일').slice(0, 80));
  for (const note of next.notes)
    if (
      note.to.includes(next.me) &&
      !note.read.includes(next.me) &&
      !state.notes.some((n) => n.id === note.id) &&
      allowed(undefined, next.prefs)
    ) {
      noteQueue.push(note.id);
      alertUser('쪽지함 · ' + named(note.from).name);
    }
}
function touchThread(id) {
  const replies = state.messages.filter((m) => m.parent === id);
  const time = replies.at(-1)?.time;
  if (time && !document.hidden && time > (state.prefs.threadRead[id] || 0)) {
    state.prefs.threadRead[id] = time;
    api('/action', { action: 'readThread', id, time }).catch(report);
  }
}
function heartbeat(typing = false) {
  if (!state || !current) return;
  const now = Date.now();
  if (typing && now - lastPresence < 1100) return;
  lastPresence = now;
  api('/presence', {
    client: browserClient,
    room: current,
    active: !document.hidden && now - localActivity < 180000,
    typing,
  }).catch(() => {});
}
function onPresence(e) {
  const data = JSON.parse(e.data);
  if (data.id === state.me) return;
  const peer = named(data.id);
  peer.statusLive = data.status;
  peer.online = data.status === 'online';
  peerTyping.set(data.id, { rooms: data.typing, until: Date.now() + 5600 });
  for (const dot of document.querySelectorAll('[data-peer="' + data.id + '"] .dot')) {
    dot.classList.toggle('online', peer.online);
    dot.classList.toggle('away', data.status === 'away');
  }
  showPresence();
}
function showPresence() {
  if (!state || !currentRoom()) return;
  const users = currentRoom().users;
  if ($('#presence'))
    $('#presence').textContent =
      tr('접속 중') + ' ' + users.filter((k) => named(k).online).length + ' / ' + users.length;
  const box = $('#typing');
  if (!box) return;
  const names = users
    .filter((k) => peerTyping.get(k)?.until > Date.now() && peerTyping.get(k).rooms.includes(current))
    .map((k) => named(k).name);
  box.hidden = !names.length;
  box.textContent = names.join(', ') + ' ' + tr('입력 중…');
}
function handleTyping(t) {
  const now = Date.now();
  if (now - typingClock > 1100) {
    heartbeat(true);
    typingClock = now;
  }
  $('#suggest')?.remove();
  const match = t.value.slice(0, t.selectionStart).match(/(?:^|\s)@([^@\n]{0,30})$/u);
  if (!match) return;
  const list = [
    'all',
    ...currentRoom()
      .users.filter((k) => k !== state.me && !named(k).blocked)
      .map((k) => named(k).name),
  ]
    .filter((n) => n.toLowerCase().startsWith(match[1].toLowerCase()))
    .slice(0, 10);
  if (!list.length) return;
  const popup = document.createElement('div');
  popup.id = 'suggest';
  popup.className = 'popover';
  popup.innerHTML = list.map((n) => line('suggestion', 'AtSign', '@' + n, n)).join('');
  popup.dataset.target = t.id;
  popup.dataset.from = t.selectionStart - match[1].length - 1;
  popup.dataset.to = t.selectionStart;
  document.body.append(popup);
  const rect = t.getBoundingClientRect();
  popup.style.left = Math.max(6, Math.min(rect.left, innerWidth - popup.offsetWidth - 8)) + 'px';
  popup.style.top = Math.max(8, rect.top - popup.offsetHeight - 6) + 'px';
  popup.onmousedown = (e) => e.preventDefault();
}
document.addEventListener('keydown', (e) => {
  const box = $('#suggest');
  if (box && e.key === 'Escape') {
    box.remove();
    e.stopImmediatePropagation();
    return;
  }
  if (box && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    e.stopImmediatePropagation();
    box.querySelector('button')?.click();
    return;
  }
  if (e.target.id === 'inlineAnswer' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $('[data-do=answer]')?.click();
  }
});
document.addEventListener('pointerdown', (e) => {
  localActivity = Date.now();
  if (!e.target.closest('#suggest')) $('#suggest')?.remove();
  if (state?.prefs.sound && window.AudioContext) {
    audioCtx ??= new AudioContext();
    audioCtx.resume().catch(() => {});
  }
});
document.addEventListener('keydown', () => (localActivity = Date.now()));
document.addEventListener('contextmenu', (e) => {
  if (!state || e.target.closest('input,textarea,a,video')) return;
  const entry = e.target.closest('article.message,.room');
  if (!entry) return;
  const trigger = entry.querySelector('[data-do=msgMore]');
  if (!trigger && !entry.classList.contains('room')) return;
  e.preventDefault();
  const anchor = {
    getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }),
  };
  if (trigger) act({ dataset: trigger.dataset, ...anchor }).catch(report);
  else {
    const id = entry.dataset.id,
      r = room(id);
    if (!r) return;
    pop(
      anchor,
      line('room', 'MessagesSquare', '채널 열기', id) +
        line('star', 'Star', starred(id) ? '즐겨찾기 해제' : '즐겨찾기', id) +
        line('mute', 'Bell', '이 대화 알림', id) +
        (topic(r) ? line('alias', 'Pencil', '이름 변경', id) : '') +
        (r.canManage ? line('manage', 'Users', '채널 관리', id) : ''),
    );
  }
});
let reminding = false;
async function tickTools() {
  if (!state) return;
  showPresence();
  nextNote();
  if (state.messages.some((m) => m.poll?.ends && m.poll.ends <= Date.now() && !m.poll.closed))
    refresh().catch(() => {});
  if (!reminding && allowed()) {
    const task = activeTasks().find((x) => !x.notified);
    if (task) {
      reminding = true;
      try {
        const res = await change('reminded', { id: task.source });
        if (res.notify) alertUser('할 일 알림 · ' + task.title);
      } catch {
      } finally {
        reminding = false;
      }
    }
  }
}
let revision;
async function versionCheck() {
  const v = await api('/version');
  revision ??= v.running;
  if (!$('#updateTip') && (v.changed || revision !== v.running)) {
    const tip = document.createElement('div');
    tip.id = 'updateTip';
    tip.innerHTML = v.changed
      ? '새 버전이 있습니다. 서버를 다시 시작하세요.'
      : '새 버전이 적용되었습니다. ' + cta('reload', '새로고침');
    document.body.append(tip);
  }
}
function startTools() {
  heartbeat();
  versionCheck().catch(() => {});
  setInterval(() => heartbeat(), 18000);
  setInterval(tickTools, 2000);
  setInterval(() => versionCheck().catch(() => {}), 45000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      localActivity = Date.now();
      refresh().catch(() => {});
      if (thread) touchThread(thread);
    }
    heartbeat();
  });
}
function afterRender() {
  showPresence();
  queueMicrotask(observeTranslations);
}
async function toolsAction(a, id, el) {
  switch (a) {
    case 'suggestion': {
      const b = $('#suggest');
      if (!b) break;
      const t = document.getElementById(b.dataset.target);
      if (t) {
        t.setRangeText('@' + id + ' ', +b.dataset.from, +b.dataset.to, 'end');
        t.focus();
        remember();
        storeDrafts();
      }
      b.remove();
      break;
    }
    case 'view':
      remember();
      storeDrafts();
      roomViews[current] = id;
      writeLocal('views', roomViews);
      inline = '';
      render(true);
      markRead();
      break;
    case 'inline':
      remember();
      if (thread === id) openPanel('');
      inline = inline === id ? '' : id;
      render();
      $('#inlineAnswer')?.focus();
      break;
    case 'answer': {
      const text = $('#inlineAnswer')?.value.trim();
      if (!text || posting) break;
      posting = true;
      try {
        await sendRecord(current, text, id, []);
        await refresh();
      } finally {
        posting = false;
      }
      break;
    }
    case 'mode':
      modal(
        '이 대화 알림',
        pick(
          '알림 받기',
          'mode',
          [
            ['inherit', '기본 알림 설정 따르기'],
            ['all', '모든 새 메시지'],
            ['mentions', '멘션만'],
            ['off', '알림 끄기'],
          ],
          state.prefs.muted.includes(current) ? 'off' : state.prefs.modes[current],
        ),
        '저장',
        'roomMode',
      );
      break;
    case 'allowNotifications':
      await Notification.requestPermission();
      break;
    default:
      return assistantAction(a, id, el);
  }
  return true;
}
async function toolsSubmit(kind, form, b) {
  if (kind === 'roomMode') {
    await change(kind, { room: current, mode: b.mode });
    closeModal();
    return true;
  }
  return assistantSubmit(kind, form, b);
}
