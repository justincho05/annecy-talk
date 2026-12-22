'use strict';
const $ = (sel) => document.querySelector(sel);
const escapeHTML = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const h = escapeHTML;
const icon = (name, size = 18, cls = '') =>
  `<svg aria-hidden="true" class="icon ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name] || paths.Circle}</svg>`;
const action = (a, id = '') => `data-do="${a}" data-id="${h(id)}"`;
const btn = (a, i, title, id = '', cls = '', size = 18) =>
  `<button type="button" class="ib ${cls}" ${action(a, id)} title="${h(title)}" aria-label="${h(title)}">${icon(i, size)}</button>`;
const line = (a, i, label, id = '', cls = '') =>
  `<button type="button" class="line ${cls}" ${action(a, id)}>${icon(i, 17)}<span>${h(label)}</span></button>`;
const cta = (a, label, id = '', cls = 'primary') =>
  `<button type="button" class="button ${cls}" ${action(a, id)}>${h(label)}</button>`;
const by = (array, id) => array.find((item) => item.id === id);
const named = (id) => by(state.members, id) || { name: '알 수 없음' };
const room = (id) => by(state.rooms, id);
const message = (id) => by(state.messages, id);
const topic = (r) => ['chat', 'board'].includes(r?.kind);
// Only the built-in, unchanged examples have a localized display name.
const defaultRoomNames = new Map([
  ['brand', '브랜드 디자인'],
  ['marketing', '마케팅'],
  ['project', '웹사이트 리뉴얼'],
  ['notes', '회의록'],
  ['mgmt', '운영진'],
  ['news', '공지사항'],
]);
const descriptionFor = (r) => {
  const builtin = {
    general: '팀원들과 자유롭게 이야기해 보세요.',
    news: '팀 전체 공지를 공유합니다.',
    brand: '캠페인 시안과 디자인 피드백을 나누는 공간',
  };
  return r.description && r.description === builtin[r.id] ? tr(r.description) : r.description;
};
const title = (r) => {
  if (
    r &&
    !state.prefs.aliases?.[r.id] &&
    ((r.kind === 'self' && r.name === '나와의 대화') ||
      (defaultRoomNames.has(r.id) && defaultRoomNames.get(r.id) === r.name) ||
      (r.id === 'general' && ['일반', '팀 라운지'].includes(r.name)))
  )
    return tr(r.name);
  return r?.kind === 'dm'
    ? r.name ||
        r.users
          .filter((id) => id !== state.me)
          .map((id) => named(id).name)
          .join(', ') ||
        tr('채팅')
    : r?.name || '';
};
const ball = (r) =>
  r.private && topic(r)
    ? 'LockKeyhole'
    : r.kind === 'board'
      ? 'Megaphone'
      : r.kind === 'self'
        ? 'Bookmark'
        : r.kind === 'dm'
          ? 'MessagesSquare'
          : 'Hash';
const roomLabel = (r) => (r.kind === 'self' ? tr('나와의 대화') : title(r));
const fmt = (time, opts) => new Date(time).toLocaleString(uiLocale, opts);
const timeOf = (t) => fmt(t, { hour: 'numeric', minute: '2-digit' });
const dayOf = (t) => fmt(t, { month: 'long', day: 'numeric', weekday: 'short' });
const shortDate = (t) => fmt(t, { month: 'short', day: 'numeric' });
const isoLocal = (t) => {
  const d = new Date(t);
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const ymd = (t) => isoLocal(t).slice(0, 10);
const sizeText = (n) =>
  n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const filesOf = (m) => m.files || [];
const linksOf = (m) =>
  ((m.text || '').match(/(?:https?:\/\/|www\.)[^\s<>"']+/gi) || [])
    .map(linkParts)
    .filter(Boolean)
    .map((x) => x.href);
const labels = {
  split: '두 방 동시 보기',
  chat: '대화',
  people: '멤버',
  files: '파일',
  tasks: '할 일',
  calendar: '캘린더',
  marks: '북마크',
  links: '링크',
  album: '앨범',
  polls: '투표',
  mine: '내 글',
  scheduled: '예약 메시지',
  search: '검색',
  alerts: '알림',
  thread: '댓글',
  info: '대화방 정보',
  approve: '전자결재',
  stars: '즐겨찾기',
  drive: '내 드라이브',
  projects: '프로젝트',
};
const nav = [
  ['chat', 'MessagesSquare'],
  ['people', 'Users'],
  ['files', 'Folder'],
  ['tasks', 'SquareCheckBig'],
  ['calendar', 'CalendarDays'],
  ['marks', 'Bookmark'],
];
const more = [
  ['drive', 'FolderOpen'],
  ['polls', 'ChartColumn'],
  ['album', 'Images'],
  ['links', 'Link'],
  ['mine', 'UserRound'],
  ['scheduled', 'Clock3'],
  ['approve', 'FileCheck2'],
  ['projects', 'BriefcaseBusiness'],
  ['stars', 'Star'],
];
const emojis = [
  '👍',
  '❤️',
  '😊',
  '🙌',
  '👏',
  '🔥',
  '👀',
  '🎉',
  '✅',
  '👌',
  '😄',
  '😂',
  '😍',
  '🙋',
  '🙏',
  '💪',
  '🤔',
  '😮',
  '😢',
  '☀️',
  '🌿',
  '☕',
  '🥳',
  '✨',
  '🚀',
  '💙',
  '📌',
  '💡',
];
let state,
  current,
  panel = '',
  thread = '',
  activeDate = ymd(Date.now()),
  stream,
  loading = 0,
  toastTimer;
let composing = false,
  queuedUpdate = false;
let filter = {},
  folded = new Set(),
  drafts = {},
  attachments = {},
  replyDraft = '',
  editing = '',
  hiddenPins = new Set(),
  posting = false;
const currentRoom = () => room(current);
const my = () => named(state.me);
const starred = (id) => state.prefs.stars.includes(id);
const marked = (id) => state.prefs.marks.includes(id);
const unread = (r) => state.total[r.id] || 0;
const lastTime = (id) => state.last[id] || 0;
function avatar(id, n = 36, status = false) {
  const u = named(id);
  return `<span data-peer="${h(id)}" class="avatar tone${u.color || 0}" style="--n:${n}px">${u.photo ? `<img src="${h(u.photo)}" alt="">` : u.avatar ? `<img src="/media/${u.avatar}.jpg" alt="">` : h(u.name.slice(0, 1))}${status ? `<i class="dot ${u.statusLive === 'away' ? 'away' : u.online ? 'online' : ''}"></i>` : ''}</span>`;
}
function toast(text) {
  $('#toasts').textContent = tr(text);
  $('#toasts').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toasts').classList.remove('show'), 2800);
}
async function api(path, body) {
  const res = await fetch(
    path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Annecy': '1' },
          body: JSON.stringify(body),
        },
  );
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status });
  return data;
}
async function change(action, data = {}) {
  const result = await api('/action', { action, ...data });
  await refresh();
  return result;
}
function remember() {
  if ($('#text') && current) drafts[current] = $('#text').value;
  if ($('#reply')?.dataset.parent === thread && thread) replyDraft = replyDrafts[thread] = $('#reply').value;
  if ($('#inlineAnswer')?.dataset.parent === inline && inline) replyDrafts[inline] = $('#inlineAnswer').value;
}
function keeper(id) {
  const el = $(id);
  return el ? { top: el.scrollTop, bottom: el.scrollHeight - el.offsetHeight - el.scrollTop < 45 } : null;
}
function restore(id, pos, end = false) {
  const el = $(id);
  if (!el) return;
  el.scrollTop = end || pos?.bottom ? el.scrollHeight : pos?.top || 0;
}
function activeInput() {
  let el = document.activeElement;
  if (!el?.id || !['TEXTAREA', 'INPUT'].includes(el.tagName)) return;
  return { id: el.id, start: el.selectionStart, end: el.selectionEnd };
}
function reFocus(a) {
  if (!a) return;
  const el = document.getElementById(a.id);
  if (el && el !== document.activeElement) {
    el.focus({ preventScroll: true });
    if (a.start != null) el.setSelectionRange(a.start, a.end);
  }
}
function render(reset = false) {
  const videos = [...document.querySelectorAll('#root video')].map((v) => ({
    v,
    parent: v.closest('article')?.id,
    src: v.getAttribute('src'),
  }));
  const focus = activeInput(),
    scroll = keeper('#feed'),
    side = keeper('#rooms'),
    right = keeper('#results');
  remember();
  const r = currentRoom();
  document.body.classList.toggle('compact', !!state.prefs.compact);
  document.body.classList.toggle('with-panel', !!panel);
  $('#root').innerHTML = `<aside id="rail">${rail()}</aside><aside id="side">${sidebar()}</aside>
    <section id="center">${heading(r)}${notice(r)}${topTools(r)}
      <div id="feed" class="${isBoard(r) ? 'board' : ''}">${state.more && !isBoard(r) ? cta('history', '이전 메시지 더 보기', '', 'subtle older') : ''}${feed(r)}${state.more && isBoard(r) ? cta('history', '이전 게시글 더 보기', '', 'subtle older') : ''}</div>
      ${isBoard(r) ? `<div class="boardbar">${cta('newPoll', '투표 만들기', '', '')}<button class="button primary" ${action('write')}>${icon('SquarePen')}새 글 작성</button></div>` : composer(r)}
    </section>${panel ? `<aside id="panel">${panelHTML()}</aside>` : ''}`;
  for (const { v, parent, src } of videos) {
    if (!parent) continue;
    const movie = document.getElementById(parent)?.querySelector('video[src="' + src + '"]');
    if (movie) {
      const pos = v.currentTime,
        playing = !v.paused;
      movie.replaceWith(v);
      if (pos > 0 && v.currentTime === 0) v.currentTime = pos;
      if (playing) v.play().catch(() => {});
    }
  }
  fitInput();
  $('#rooms').scrollTop = side?.top || 0;
  restore('#feed', scroll, reset && !isBoard(r));
  if (
    reset &&
    r.id === 'brand' &&
    state.demo &&
    state.messages.filter((m) => m.room === 'brand').at(-1)?.id === 'six'
  )
    $('#feed').scrollTop = 0;
  if (reset && isBoard(r)) $('#feed').scrollTop = 0;
  restore('#results', right, !!thread && !right);
  reFocus(focus);
  afterRender();
}
function rail() {
  return `<button class="logo" title="Annecy Talk" ${action('panel', 'chat')}><img width="43" src="/media/logo.png" alt="Annecy Talk"></button>
   <nav>${nav.map(([id, i]) => `<button title="${h(tr(labels[id]))}" ${action('panel', id)} class="navitem ${id === (panel || 'chat') || (id === 'chat' && ['thread', 'info'].includes(panel)) ? 'on' : ''}">${icon(i, 23)}<span>${h(tr(labels[id]))}</span></button>`).join('')}
   <button class="navitem ${more.some((v) => v[0] === panel) ? 'on' : ''}" ${action('more')} title="${h(tr('더보기'))}">${icon('Ellipsis', 24)}<span>${h(tr('더보기'))}</span></button></nav>
   <div class="rail-end">${btn('settings', 'Settings', '환경설정', '', '', 22)}<button class="me" ${action('profile')} title="내 프로필">${avatar(state.me, 36, true)}</button></div>`;
}
function roomLine(r) {
  const n = unread(r),
    muted = state.prefs.muted.includes(r.id);
  const face =
    r.kind === 'dm' && r.users.length === 2
      ? avatar(
          r.users.find((x) => x !== state.me),
          26,
          true,
        )
      : r.kind === 'self'
        ? avatar(state.me, 26)
        : icon(ball(r), 17);
  return `<button draggable="${topic(r)}" class="room ${r.id === current ? 'selected' : ''} ${n ? 'bold' : ''} ${topic(r) ? '' : 'person'}" ${action('room', r.id)} title="${h(title(r))}">
  ${face}<span class="cut">${h(title(r))}</span>${state.prefs.unreadRooms?.includes(r.id) ? '<small class="blue">●</small>' : ''}${drafts[r.id] && r.id !== current ? '<small>' + h(tr('초안')) + '</small>' : ''}${muted ? icon('BellOff', 14) : ''}${n ? `<b class="count ${muted ? 'quiet' : ''}">${n}</b>` : ''}</button>`;
}
function group(id, name, rooms, add = '', folder = false) {
  const closed = folded.has(id);
  return `<div ${folder || id === 'topics' ? `data-folder="${folder ? h(name) : ''}"` : ''} class="group ${folder ? 'folder' : ''}"><div class="group-title"><button class="flex" ${action('fold', id)}>${icon(closed ? 'ChevronRight' : 'ChevronDown', 14)}${folder ? icon('Folder', 15) : ''}${h(name)} <small>${rooms.length}</small></button>${add ? btn(add, 'Plus', id === 'topics' ? '토픽 추가' : '채팅 시작', '', '', 16) : ''}</div>
    ${closed ? '' : rooms.map(roomLine).join('')}</div>`;
}
function sidebar() {
  const rest = Plus.ordered(state.rooms.filter((r) => Plus.favorites(r) && !starred(r.id))),
    topics = rest.filter(topic),
    chats = rest
      .filter((r) => !topic(r))
      .sort((a, b) => (a.kind === 'self' ? -1 : b.kind === 'self' ? 1 : lastTime(b.id) - lastTime(a.id)));
  const folderOf = (r) => state.prefs.folders[r.id];
  const folders = [...new Set(topics.map(folderOf).filter(Boolean))];
  const stars = Plus.ordered(state.rooms.filter((r) => Plus.favorites(r) && starred(r.id)));
  return `<header class="team"><button ${action('team')}><span class="cut">${state.demo ? 'Annecy Talk' : h(state.name)}</span>${icon('ChevronDown', 17)}</button>${btn('panel', 'Bell', '알림', 'alerts', state.rooms.some((r) => unread(r)) ? 'red-dot' : '', 20)}</header>
  <button class="quick" ${action('quick')}>${icon('Search', 16)} 대화방 검색 <kbd>⌘ J</kbd></button>
  ${inboxSummary()}<div id="rooms">
   ${stars.length ? group('stars', '즐겨찾기', stars) : ''}
   ${group(
     'topics',
     '토픽',
     topics.filter((r) => !folderOf(r)),
     'topics',
   )}
   ${
     folded.has('topics')
       ? ''
       : folders
           .map((n) =>
             group(
               'f:' + n,
               n,
               topics.filter((r) => folderOf(r) === n),
               '',
               true,
             ),
           )
           .join('')
   }
   ${group('chats', '채팅', chats, 'newDM')}
  </div>
  <footer class="teamfoot">${state.owner ? line('invite', 'UserRoundPlus', '멤버 초대') : line('panel', 'Users', '팀 멤버', 'people')}${btn('directory', 'Users', '조직도')}${btn('mail', 'Mail', '쪽지함', '', unreadNotes().length ? 'red-dot' : '')}${btn('panel', 'Search', '통합 검색', 'search')}</footer>`;
}
function heading(r) {
  const isStar = starred(r.id);
  return `<header class="heading">${btn('sidebar', 'Menu', '대화방 목록', '', 'mobile')}
    <div class="roomtitle">${
      r.kind === 'dm' && r.users.length === 2
        ? avatar(
            r.users.find((id) => id !== state.me),
            30,
            true,
          )
        : icon(ball(r), 22)
    }
    <h1 class="cut">${h(title(r))}</h1>${btn('star', 'Star', isStar ? '즐겨찾기 해제' : '즐겨찾기', r.id, isStar ? 'starred' : '', 18)}</div>
    <div class="spacer"></div>
    <button class="members" ${action('panel', 'people')} title="대화방 멤버">${r.users
      .filter((u) => u !== state.me)
      .slice(0, 3)
      .map((id) => avatar(id, 27))
      .join('')}<span>${r.users.length}${uiLocale === 'ko' ? '명' : ''}</span></button>
    <i class="divider"></i>
    ${btn('assistant', 'Sparkles', 'AI 도우미', '', 'assistBtn', 19)}${btn('roomSearch', 'Search', '대화방 검색', '', '', 20)}
    ${btn('mute', state.prefs.muted.includes(r.id) ? 'BellOff' : 'Bell', '대화방 알림', r.id, 'wide', 20)}
    ${btn('panel', 'PanelRight', '대화방 정보', 'info', panel === 'info' ? 'blue' : '', 19)}
    ${btn('roomMore', 'Ellipsis', '대화방 더보기', '', '', 21)}</header>`;
}
function notice(r) {
  return Plus.banner(r) + oldNotice(r);
}
function oldNotice(r) {
  const pin = r.pins.map(message).find((m) => m && !hiddenPins.has(m.id));
  if (!pin || hiddenPins.has(pin.id)) return '';
  return `<div class="pinned"><button class="flex" ${action('jump', pin.id)}>${icon('Pin', 16)}<b>공지</b><span class="cut">${h(pin.title || pin.text || pin.files[0]?.name)}</span></button>${r.pins.length > 1 ? cta('pins', '+' + (r.pins.length - 1), '', 'subtle') : ''}${btn('hidePin', 'X', '공지 접기', pin.id, '', 16)}</div>`;
}
function threadLine(m, children) {
  const ids = [...new Set(children.map((c) => c.author))].slice(0, 3);
  return `<button class="threadline" ${action('thread', m.id)}>${ids.map((id) => avatar(id, 21)).join('')}<b>${tr('댓글')} ${children.length}${uiLocale === 'ko' ? '개' : ''}</b>${icon('ChevronRight', 13)}</button>`;
}
function rich(text) {
  return richText(text);
}
function tile(f) {
  const pdf = /\.pdf$/i.test(f.name);
  return `<a class="filetile" href="/file/${f.id}?download=1" download="${h(f.name)}">
  <span class="filethumb ${pdf ? 'pdf' : ''}">${icon('FileText', 25)}${pdf ? '<b>PDF</b>' : ''}</span>
  <span class="fileinfo"><strong class="cut">${h(f.name)}</strong><small>${sizeText(f.size)}</small></span>${icon('Download', 18)}</a>${/\.(docx|pptx|xlsx|pdf|csv|txt|md)$/i.test(f.name) ? cta('preview', '문서 미리보기', f.id, 'subtle') : ''}`;
}
function gallery(files) {
  const imgs = files.filter((f) => f.type.startsWith('image/'));
  return (
    (imgs.length
      ? `<div class="photos ${imgs.length === 1 ? 'single' : ''}">${imgs.map((f) => `<button ${action('image', f.id)}><img alt="${h(f.name)}" src="/file/${f.id}"></button>`).join('')}</div>`
      : '') +
    files
      .filter((f) => !imgs.includes(f))
      .map((f) =>
        f.type.startsWith('video/')
          ? `<video class="movie" controls playsinline preload="metadata" src="/file/${f.id}"></video>` +
            tile(f)
          : tile(f),
      )
      .join('')
  );
}
function extras(m) {
  let html = '';
  if (m.task?.users) html += Plus.taskRow(m);
  else if (m.task)
    html += `<button class="taskrow ${m.task.done ? 'complete' : ''}" ${action('done', m.id)}>${icon(m.task.done ? 'CircleCheck' : 'Circle')}${h(named(m.task.assignee).name)} · ${m.task.done ? '완료' : '진행 중'} ${m.task.due ? '· ' + shortDate(m.task.due) + '까지' : ''}</button>`;
  if (m.approval) {
    const a = m.approval;
    html += `<div class="card">결재자 ${h(named(a.reviewer).name)} · ${{ pending: '승인 대기', accepted: '승인', declined: '반려' }[a.status]}${a.reviewer === state.me && a.status === 'pending' ? `<div class="flex">${cta('yes', '승인', m.id)}${cta('no', '반려', m.id, '')}</div>` : ''}</div>`;
  }
  if (m.poll) {
    const p = m.poll;
    html += `<div class="poll card"><b>${p.closed ? '투표 종료' : p.multiple ? '복수 선택' : '한 개 선택'}</b>${p.options
      .map((opt, i) => {
        const n = p.counts?.[i] ?? Object.values(p.votes).filter((a) => a.includes(i)).length;
        return `<button ${action('vote', m.id)} data-idx="${i}" ${p.closed ? 'disabled' : ''} class="${p.votes[state.me]?.includes(i) ? 'picked' : ''}"><span>${h(opt)}${
          p.anonymous || !n
            ? ''
            : `<small class="ballots">${h(
                Object.keys(p.votes)
                  .filter((k) => p.votes[k].includes(i))
                  .map((k) => named(k).name)
                  .join(', '),
              )}</small>`
        }</span><b>${n}표</b></button>`;
      })
      .join(
        '',
      )}<small>${p.anonymous ? '익명 투표' : '기명 투표'} · ${p.participants || 0}명 참여 ${p.ends ? ' · ' + fmt(p.ends, { dateStyle: 'short', timeStyle: 'short' }) : ''}</small>${state.me === m.author && (!p.ends || p.ends > Date.now()) ? cta('closePoll', p.closed ? '다시 열기' : '투표 마감', m.id, 'subtle') : ''}</div>`;
  }
  return html;
}
function item(m, inside = false) {
  if (m.deleted)
    return `<article class="message removed" id="${inside ? 'detail-' : 'msg-'}${m.id}">삭제된 메시지입니다.${!inside && state.messages.some((x) => x.parent === m.id) ? cta('thread', '답글', m.id, 'subtle') : ''}</article>`;
  const author = named(m.author),
    children = state.messages.filter((x) => x.parent === m.id);
  const reactions = Object.entries(m.reactions).filter(([, users]) => users.length);
  const r = room(m.room),
    mine = m.author === state.me;
  const badges = [
    m.task ? '할 일' : '',
    m.poll ? '투표' : '',
    m.approval ? '전자결재' : '',
    m.via ? h(named(m.via).name) + '님의 메시지 전달' : '',
  ].filter(Boolean);
  const receipts = r.users.filter(
    (u) =>
      u !== state.me &&
      (boardMessage(m) ? state.boardReadBy : state.readBy)[r.id]?.[u] < m.time &&
      !named(u).sample,
  );
  return `<article class="message" id="${inside ? 'detail' : 'msg'}-${m.id}">
    <button class="face" ${action('user', m.author)}>${avatar(m.author, inside ? 32 : 39)}</button>
    <div class="msgbody"><div class="meta"><button ${action('user', m.author)}>${h(author.name)}</button>${mine ? '<span class="mepill">나</span>' : ''}<time>${timeOf(m.time)}</time>${m.edited ? '<small>수정됨</small>' : ''}${marked(m.id) ? icon('Bookmark', 14, 'saved') : ''}${mine && receipts.length ? `<small title="아직 읽지 않은 멤버">${receipts.length}</small>` : ''}</div>
    ${badges.length ? `<span class="badge">${badges.join(' · ')}</span>` : ''}
    ${m.title ? `<h3>${h(m.title)}</h3>` : ''}${m.text ? `<div class="msgtext">${rich(m.text)}</div>` : ''}
    ${m.source ? cta('origin', '↳ ' + m.excerpt, m.source, 'subtle refPost') : ''}${Plus.linkCard(m)}${translated(m)}${gallery(m.files)}${extras(m)}${inline === m.id && !inside ? inlineForm(m) : ''}
    ${reactions.length || (children.length && !inside) ? `<div class="social">${reactions.map(([emoji, users]) => `<button class="reaction ${users.includes(state.me) ? 'picked' : ''}" title="${h(users.map((id) => named(id).name).join(', '))}" ${action('react', m.id)} data-emoji="${h(emoji)}">${h(emoji)} <span>${users.length}</span></button>`).join('')}${reactions.length ? btn('emojiFor', 'SmilePlus', '반응 추가', m.id, 'reactadd', 15) : ''}${children.length && !inside ? threadLine(m, children) : ''}</div>` : ''}
    ${!inside && isBoard(r) && !children.length ? line('thread', 'MessageCircle', '댓글 쓰기', m.id, 'board-reply') : ''}</div>
    <div class="tools">${btn('emojiFor', 'SmilePlus', '반응 달기', m.id)}${!inside ? btn('inline', 'CornerDownLeft', '인용 답장', m.id, '', 15) : ''}${!inside ? btn('thread', 'MessageCircle', '댓글', m.id) : ''}${btn('mark', 'Bookmark', marked(m.id) ? '북마크 삭제' : '북마크', m.id, marked(m.id) ? 'blue' : '')}${btn('msgMore', 'Ellipsis', '메시지 더보기', m.id)}</div></article>`;
}
function blank(iconName, label, subtitle = '') {
  return `<div class="empty">${icon(iconName, 31)}<b>${h(label)}</b>${subtitle ? `<p>${h(subtitle)}</p>` : ''}</div>`;
}
function feed(r) {
  const ms = state.messages.filter(
    (m) => m.room === r.id && !m.parent && !m.noticeOnly && (!topic(r) || boardMessage(m) === isBoard(r)),
  );
  if (isBoard(r)) ms.reverse();
  if (!ms.length)
    return blank(
      ball(r),
      title(r),
      descriptionFor(r) ||
        (r.kind === 'self'
          ? '메모와 파일을 나만 볼 수 있게 보관하세요.'
          : isBoard(r)
            ? '첫 번째 글을 작성해 보세요.'
            : '첫 메시지를 보내 보세요.'),
    );
  let date = '';
  return ms
    .map((m) => {
      const next = ymd(m.time);
      const sep =
        next === date
          ? ''
          : `<div class="date"><span>${next === ymd(Date.now()) ? tr('오늘') + ', ' : ''}${dayOf(m.time)}</span></div>`;
      date = next;
      return sep + item(m);
    })
    .join('');
}
function composer(r) {
  return `<div class="composearea"><div id="typing" hidden></div>${backlog()}<div id="compose">
    <div id="pending">${pending()}</div>
    <textarea id="text" rows="1" maxlength="16000" placeholder="${uiLocale === 'ko' ? h(title(r)) + '에 메시지 보내기' : h(tr('메시지 보내기'))}" aria-label="메시지 입력">${h(drafts[current] || '')}</textarea>
    <div id="format" hidden>${btn('format', 'Underline', '밑줄', '++') + btn('formatLink', 'Link', '링크') + btn('blockCode', 'CodeXml', '코드 블록')}${btn('format', 'FileText', '인용', '> ')}${btn('format', 'List', '목록', '- ')}${btn('format', 'Bold', '굵게', '**')}${btn('format', 'Italic', '기울임', '_')}${btn('format', 'Strikethrough', '취소선', '~~')}${btn('format', 'Code', '코드', '&#96;')}</div>
    <div class="toolbar">${btn('composeMore', 'Plus', '추가 기능', '', 'plus', 19)}
    ${btn('attach', 'Paperclip', '파일 첨부', '', '', 19)}${btn('emoji', 'Smile', '이모지', '', '', 19)}${btn('mention', 'AtSign', '멤버 언급', '', '', 19)}${btn('formatting', 'Type', '텍스트 서식', '', '', 19)}
    <i class="divider"></i>${btn('newTask', 'SquareCheckBig', '할 일 등록', '', '', 18)}${btn('schedule', 'CalendarClock', '예약 전송', '', '', 19)}
    ${nativeTalk?.capture || (window.annecyWindows && navigator.mediaDevices?.getDisplayMedia) ? btn('capture', 'ScanLine', '영역 캡처', 'image', 'captureBtn', 18) + btn('capture', 'Video', '화면 녹화 · 최대 30초', 'video', 'captureBtn', 19) : ''}
    <span class="spacer"></span><small>${state.prefs.enter ? '⌘ + Enter ' + tr('전송') : 'Shift + Enter ' + tr('줄바꿈')}</small><button class="send" title="전송" aria-label="전송" ${action('send')}>${icon('SendHorizontal', 18)}</button></div>
    </div></div>`;
}
function pending() {
  return (attachments[current] || [])
    .map(
      (f) =>
        `<span class="chip">${icon('Paperclip', 15)}<span class="cut">${h(f.name)}</span>${btn('detach', 'X', '첨부 해제', f.id, '', 14)}</span>`,
    )
    .join('');
}
function fitInput() {
  const t = $('#text');
  if (!t) return;
  t.style.height = 'auto';
  t.style.height = Math.min(160, t.scrollHeight) + 'px';
}
function options(values, value) {
  return values
    .map(
      ([key, label]) => `<option value="${h(key)}" ${key === value ? 'selected' : ''}>${h(label)}</option>`,
    )
    .join('');
}
function memberRow(m) {
  return `<button class="member" ${action('user', m.id)}>${avatar(m.id, 36, true)}<span><b>${h(m.name)}${m.id === state.me ? ' (나)' : ''}</b><small>${h(m.blocked ? '접근 차단됨' : m.status || [m.department, m.role].filter(Boolean).join(' · '))}</small></span>${m.sample ? '<small>예시</small>' : ''}</button>`;
}
function panelHTML() {
  const r = currentRoom();
  const actions = {
    drive: ['addDrive', '내 드라이브에 올리기'],
    tasks: ['newTask', '할 일 등록'],
    calendar: ['newEvent', '일정 추가'],
    polls: ['newPoll', '투표 만들기'],
    approve: ['newApproval', '결재 요청'],
    scheduled: ['schedule', '메시지 예약'],
    people: state.owner ? ['invite', '팀원 초대'] : null,
    album: ['newAlbum', '앨범 만들기'],
  };
  const extra = actions[panel];
  let body = '',
    footer = '';
  if (panel === 'split') {
    body = Plus.split();
    footer = Plus.splitBox();
  } else if (panel === 'info') {
    body = `<div class="info"><h3>${h(title(r))}</h3><p>${h(descriptionFor(r) || '')}</p><small>${r.private ? '비공개' : '공개'} · ${r.kind === 'board' ? '보드 보기' : '채팅 보기'}</small></div>
      ${roomMenu(r)}<hr><h4>참여 멤버 ${r.users.length}${uiLocale === 'ko' ? '명' : ''}</h4>${r.users.map((id) => memberRow(named(id))).join('')}`;
  } else if (panel === 'thread') {
    const parent = message(thread);
    if (!parent) return '';
    const replies = state.messages.filter((m) => m.parent === thread);
    body =
      item(parent, true) +
      `<h4>${tr('댓글')} ${replies.length}${uiLocale === 'ko' ? '개' : ''}</h4>` +
      replies.map((m) => item(m, true)).join('');
    footer = parent.deleted
      ? ''
      : `<div class="replybox">${btn('replyFile', 'Paperclip', '댓글 파일 첨부', thread)}<textarea id="reply" data-parent="${h(thread)}" maxlength="16000" placeholder="댓글을 입력하세요" rows="2">${h(replyDraft)}</textarea>${btn('sendReply', 'SendHorizontal', '댓글 보내기', '', 'send')}</div>`;
  } else if (panel === 'calendar') body = calendarHTML();
  else if (panel === 'stars')
    body =
      state.rooms
        .filter((r) => starred(r.id))
        .map(roomLine)
        .join('') || blank('Star', '즐겨찾기한 대화방이 없습니다.');
  else if (panel === 'projects')
    body = state.rooms
      .filter(topic)
      .map((r) => {
        const tasks = state.messages.filter((m) => m.room === r.id && m.task),
          count = tasks.filter((m) => m.task.done).length;
        return `<button class="result" ${action('project', r.id)}><b>${h(r.name)}</b><p>할 일 ${count} / ${tasks.length} 완료</p><progress value="${count}" max="${tasks.length || 1}"></progress></button>`;
      })
      .join('');
  else {
    const noFilter = ['alerts', 'scheduled', 'drive'].includes(panel);
    const noMembers = ['people', 'mine'].includes(panel);
    body =
      (!noFilter
        ? `<div class="filters"><div class="find">${icon('Search', 16)}<input id="query" placeholder="${panel === 'people' ? '이름, 부서, 직책 검색' : '검색어 입력'}" value="${h(filter.q)}"></div>
      ${
        panel !== 'people'
          ? `<div class="flex"><select data-filter="room" aria-label="대화방">${options([['', '전체 대화방'], ...state.rooms.map((r) => [r.id, title(r)])], filter.room)}</select>${noMembers ? '' : `<select data-filter="author" aria-label="작성자">${options([['', '모든 멤버'], ...state.members.map((u) => [u.id, u.name])], filter.author)}</select>`}</div>`
          : `<div class="flex"><select data-filter="room">${options(
              [
                ['', '전체 팀원'],
                [r.id, '현재 대화방'],
              ],
              filter.room,
            )}</select></div>`
      }
      ${
        panel === 'search'
          ? `<div class="flex"><select data-filter="kind">${options(
              [
                ['', '전체'],
                ['text', '메시지'],
                ['tasks', '할 일'],
                ['files', '파일'],
                ['polls', '투표'],
                ['links', '링크'],
                ['album', '앨범'],
              ],
              filter.kind,
            )}</select><input type="date" aria-label="기준일" data-filter="date" value="${h(filter.date)}"></div>`
          : ''
      }
      ${
        panel === 'tasks'
          ? `<div class="flex"><select data-filter="done">${options(
              [
                ['', '모든 할 일'],
                ['open', '진행 중'],
                ['done', '완료'],
                ['me', '내 할 일'],
              ],
              filter.done,
            )}</select></div>`
          : ''
      }
      ${
        panel === 'files'
          ? `<div class="flex"><select data-filter="type">${options(
              [
                ['', '모든 파일'],
                ['image', '이미지'],
                ['pdf', 'PDF'],
                ['etc', '기타 파일'],
              ],
              filter.type,
            )}</select></div>`
          : ''
      }</div>`
        : '') + `<div id="matches">${matches()}</div>`;
  }
  body = panelExtras() + body;
  if (
    state.more &&
    !['people', 'thread', 'info', 'alerts', 'calendar', 'projects', 'scheduled'].includes(panel)
  )
    body += cta('history', '이전 기록 더 보기', '', 'subtle older');
  return `<header class="panelhead"><h2>${labels[panel]}</h2><div class="spacer"></div>${extra ? btn(extra[0], 'Plus', extra[1]) : ''}${btn('closePanel', 'X', '닫기')}</header><div id="results" class="${panel === 'thread' ? 'thread' : ''}">${body}</div>${footer}`;
}
function matches() {
  const q = (filter.q || '').toLowerCase().trim();
  if (panel === 'people')
    return (
      state.members
        .filter(
          (m) =>
            (!filter.room || room(filter.room)?.users.includes(m.id)) &&
            [m.name, m.department, m.role].join(' ').toLowerCase().includes(q),
        )
        .map(memberRow)
        .join('') || blank('Users', '멤버를 찾지 못했습니다.')
    );
  const input = panel === 'scheduled' ? state.scheduled : state.messages;
  const kind = panel === 'search' ? filter.kind : panel;
  let rows = input
    .filter((m) => {
      if (m.deleted) return false;
      if (
        (filter.room && m.room !== filter.room) ||
        (filter.author && m.author !== filter.author) ||
        (filter.date && ymd(m.time) !== filter.date)
      )
        return false;
      if (
        q &&
        ![m.title, m.text, named(m.author).name, ...filesOf(m).map((f) => f.name)]
          .join(' ')
          .toLowerCase()
          .includes(q)
      )
        return false;
      if (kind === 'drive') return room(m.room)?.kind === 'self' && m.files.length > 0;
      if (kind === 'tasks')
        return (
          m.task &&
          (!filter.done ||
            (filter.done === 'me' && m.task.assignee === state.me) ||
            filter.done === (m.task.done ? 'done' : 'open'))
        );
      if (kind === 'polls') return m.poll;
      if (kind === 'approve') return m.approval;
      if (kind === 'text') return m.text;
      if (kind === 'links') return linksOf(m).length;
      if (kind === 'files' || kind === 'album') return filesOf(m).length;
      if (kind === 'marks') return marked(m.id);
      if (kind === 'mine') return m.author === state.me;
      if (kind === 'alerts')
        return (
          m.author !== state.me && (!state.prefs.muted.includes(m.room) || m.mentions?.includes(state.me))
        );
      return true;
    })
    .sort((a, b) => (panel === 'scheduled' ? a.time - b.time : b.time - a.time));
  if (kind === 'drive') {
    const files = Array.from(new Map(rows.flatMap((m) => m.files).map((f) => [f.id, f])).values());
    return (
      '<p class="driveintro">나와의 대화에 올린 파일을 보관합니다.</p>' +
      (files
        .map(
          (f) =>
            `<div class="driveitem">${tile(f)}${isBoard(currentRoom()) ? '' : cta('useFile', '현재 대화방에 첨부', f.id, 'subtle')}</div>`,
        )
        .join('') || blank('FolderOpen', '보관한 파일이 없습니다.'))
    );
  }
  const html = rows
    .map((m) => {
      const images = filesOf(m).filter((f) => f.type.startsWith('image/'));
      const filelist = filesOf(m).filter(
        (f) =>
          !filter.type ||
          filter.type === (images.includes(f) ? 'image' : /\.pdf$/i.test(f.name) ? 'pdf' : 'etc'),
      );
      if ((kind === 'album' && !images.length) || (kind === 'files' && !filelist.length)) return '';
      const header = `<small class="cut">${h(title(room(m.room)))} · ${h(named(m.author).name)} · ${shortDate(m.time)} ${timeOf(m.time)}</small>`;
      const desc = `<div class="excerpt">${h(m.title || m.text || m.files[0]?.name)}</div>`;
      if (panel === 'scheduled')
        return `<div class="result">${header}${desc}${cta('cancel', '예약 취소', m.id, 'subtle')}</div>`;
      return `<div class="result"><button class="block" ${action('jump', m.id)}>${header}${desc}</button>
    ${
      kind === 'files'
        ? filelist.map(tile).join('')
        : kind === 'album'
          ? gallery(images)
          : kind === 'links'
            ? linksOf(m)
                .map((url) => `<a target="_blank" href="${h(url)}" rel="noreferrer">${h(url)}</a>`)
                .join('<br>')
            : extras(m)
    }</div>`;
    })
    .join('');
  return html || blank('Inbox', q ? '검색 결과가 없습니다.' : '표시할 항목이 없습니다.');
}
function calendarHTML() {
  const base = new Date(activeDate + 'T12:00:00'),
    year = base.getFullYear(),
    month = base.getMonth();
  const start = new Date(year, month, 1).getDay();
  const items = [
    ...Plus.occurrences(+new Date(year, month, 1), +new Date(year, month + 1, 1) - 1),
    ...state.messages.filter((m) => m.task?.due).map((m) => ({ ...m, title: m.text, time: m.task.due })),
  ].sort((a, b) => a.time - b.time);
  let grid = '';
  for (let i = 1 - start; i <= new Date(year, month + 1, 0).getDate(); i++) {
    const day = ymd(new Date(year, month, i));
    grid +=
      i <= 0
        ? '<span></span>'
        : `<button class="${day === activeDate ? 'active' : ''} ${day === ymd(Date.now()) ? 'today' : ''} ${items.some((e) => ymd(e.time) === day) ? 'has' : ''}" ${action('date', day)}>${i}</button>`;
  }
  const events = items.filter((e) => ymd(e.time) === activeDate);
  return `<div class="month">${btn('month', 'ChevronLeft', '이전 달', '-1')}<b>${new Date(year, month, 1).toLocaleDateString(uiLocale, { year: 'numeric', month: 'long' })}</b>${btn('month', 'ChevronRight', '다음 달', '1')}</div>
    <div class="calendar">${weekdays()
      .map((d) => `<small>${d}</small>`)
      .join('')}${grid}</div>
    <div class="calhead"><b>${dayOf(base)}</b>${cta('newEvent', '일정 추가', '', 'subtle')}</div>
    ${events.map((e) => `<div class="result" draggable="${!!(!e.task && e.author === state.me && !e.repeat)}" data-event="${e.id}"> <small>${h(Plus.calendarName(e))} · ${e.task ? '할 일' : timeOf(e.time)}</small><h3>${h(e.title)}</h3>${e.task ? extras(e) : `<p>${h(e.note)}</p>${cta('meeting', '일정 상세', e.id, 'subtle')}${e.author === state.me ? cta('removeEvent', '일정 삭제', e.id, 'subtle') : ''}`}</div>`).join('') || blank('Calendar', '일정이 없습니다.')}`;
}
function roomMenu(r) {
  return (
    roomActions(r) +
    Plus.roomMenu(r) +
    line('newPin', 'Pin', '공지 등록') +
    (r.pins.length ? line('pins', 'Pin', '고정 목록') : '') +
    (r.pin ? line('jump', 'Megaphone', '현재 공지 보기', r.pin) : '') +
    line('scoped', 'Folder', '파일 보기', 'files') +
    line('scoped', 'Link', '링크 보기', 'links') +
    line('scoped', 'UserRound', '내 글 보기', 'mine') +
    (topic(r) ? line('folder', 'FolderPlus', '폴더로 이동') : '') +
    (topic(r) && (r.owner === state.me || state.admin) ? line('editRoom', 'Pencil', '토픽 정보 변경') : '') +
    (r.kind !== 'self' ? line('leave', 'LogOut', '대화방 나가기', '', 'danger') : '')
  );
}
function pop(el, html, cls = '') {
  $('#popup').innerHTML = `<div class="popover ${cls}">${html}</div>`;
  const rect = el.getBoundingClientRect(),
    menu = $('.popover');
  menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 10, rect.left)) + 'px';
  menu.style.top =
    Math.max(
      8,
      rect.bottom + menu.offsetHeight + 12 > innerHeight ? rect.top - menu.offsetHeight - 7 : rect.bottom + 7,
    ) + 'px';
}
function modal(name, html, saveText = '', kind = '', wide = false) {
  $('#overlay').innerHTML =
    `<div class="shade"><form class="dialog ${wide ? 'large' : ''}" id="dialog" data-kind="${kind}" role="dialog" aria-label="${h(name)}"><header><h2>${h(name)}</h2>${btn('close', 'X', '닫기')}</header>
  <div class="inner">${html}</div>${saveText ? `<footer>${cta('close', '취소', '', '')}<button class="button primary" type="submit">${saveText}</button></footer>` : ''}</form></div>`;
  $('#dialog input:not([type=checkbox]):not([type=radio]), #dialog textarea')?.focus();
}
const field = (label, name, value = '', placeholder = '', req = true, max = 100, type = 'text') =>
  `<label>${label}<input type="${type}" name="${name}" maxlength="${max}" value="${h(value)}" placeholder="${h(placeholder)}" ${req ? 'required' : ''}></label>`;
const area = (label, name, value = '', req = true, placeholder = '내용을 입력하세요') =>
  `<label>${label}<textarea rows="4" name="${name}" maxlength="16000" placeholder="${h(placeholder)}" ${req ? 'required' : ''}>${h(value)}</textarea></label>`;
const checkBox = (name, label, checked = false) =>
  `<label class="check"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}>${label}</label>`;
const pick = (label, name, vals, value) =>
  `<label>${label}<select name="${name}">${options(vals, value)}</select></label>`;
function picker(users = []) {
  return `<input id="memberQuery" placeholder="이름, 부서, 직책으로 검색"><div class="pickers">${
    state.members
      .filter((m) => m.id !== state.me && !m.blocked)
      .map(
        (m) =>
          `<label class="check" data-filtername="${h([m.name, m.department, m.role].join(' ').toLowerCase())}"><input name="users" type="checkbox" value="${m.id}" ${users.includes(m.id) ? 'checked disabled' : ''}>${avatar(m.id, 30)}${h(m.name)}<small>${h(m.department)} ${m.sample ? '· 예시' : ''}</small></label>`,
      )
      .join('') || '<p>참여한 팀원이 없습니다. 먼저 멤버를 초대해 주세요.</p>'
  }</div>`;
}
function roomDialog(edit = false) {
  const r = edit ? currentRoom() : {},
    folders = [...new Set(Object.values(state.prefs.folders).filter(Boolean))];
  let body =
    field('토픽 이름', 'name', r.original || r.name, '예) 제품 디자인') +
    area('설명 (선택)', 'description', r.description, false, '토픽의 용도를 알려주세요.');
  if (!edit)
    body +=
      `<div class="flex">${pick('공개 범위', 'access', [
        ['public', '공개'],
        ['private', '비공개'],
      ])}${pick('보기 방식', 'view', [
        ['chat', '챗 보기'],
        ['board', '보드 보기'],
      ])}</div>` +
      checkBox('optIn', '공개 토픽은 직접 참여한 직원만 입장') +
      field('폴더 (선택)', 'folder', '', '새 폴더 이름 또는 기존 폴더', false, 30) +
      (folders.length ? `<small>기존 폴더 · ${h(folders.join(', '))}</small>` : '');
  if (!edit || r.private)
    body += `<div id="privatePeople" ${r.private ? '' : 'hidden'}><small>선택한 직원이 초대를 수락하면 참여합니다.</small>${picker(r.users)}</div>`;
  modal(
    edit ? '토픽 정보 변경' : '새 토픽 만들기',
    body,
    edit ? '저장' : '만들기',
    edit ? 'editRoom' : 'newRoom',
  );
}
function postDialog(kind) {
  const names = {
    write: '새 글 작성',
    newPin: '공지 등록',
    newTask: '할 일 등록',
    newPoll: '투표 만들기',
    newApproval: '결재 요청',
    newEvent: '일정 추가',
    schedule: '메시지 예약',
    newAlbum: '앨범 만들기',
  };
  const r = currentRoom(),
    members = r.users.map((u) => [u, named(u).name]);
  let html = `<p class="destination">${icon(ball(r), 15)} ${h(title(r))}</p>`;
  const now = new Date(Date.now() + 3600000);
  if (['write', 'newAlbum', 'newEvent', 'newApproval'].includes(kind))
    html += field('제목', 'title', '', '제목을 입력하세요', true, 150);
  if (kind === 'newEvent')
    html +=
      field(
        '시작 일시',
        'when',
        activeDate + 'T' + isoLocal(now).slice(11),
        '',
        true,
        100,
        'datetime-local',
      ) + area('메모 (선택)', 'note', '', false);
  else if (kind === 'newTask')
    html +=
      field('할 일', 'text', '', '해야 할 일을 입력하세요', true, 280) +
      pick('담당자', 'assignee', members, state.me) +
      field('마감일 (선택)', 'when', '', '', false, 80, 'date');
  else if (kind === 'newPoll')
    html +=
      field('질문', 'text', '', '어떤 의견이 궁금한가요?') +
      area('선택지 · 한 줄에 하나씩', 'choices', '', true, '첫 번째 선택지\n두 번째 선택지') +
      checkBox('multiple', '복수 선택 허용') +
      checkBox('anonymous', '익명 투표') +
      field('마감 시간 (선택)', 'ends', '', '', false, 80, 'datetime-local');
  else {
    if (kind === 'schedule')
      html +=
        field('전송 일시', 'when', isoLocal(now), '', true, 120, 'datetime-local') +
        '<small>이 Mac에서 앱이 종료된 동안에는 다음 실행 시 전송됩니다.</small>';
    if (kind === 'newApproval') html += pick('결재자', 'reviewer', members);
    html += area(
      kind === 'newAlbum' ? '설명 (선택)' : '내용',
      'text',
      kind === 'schedule' ? drafts[current] : '',
      kind !== 'newAlbum',
    );
    if (kind === 'write')
      html +=
        '<details><summary>투표 추가 (선택)</summary>' +
        area('선택지 · 한 줄에 하나씩', 'choices', '', false) +
        checkBox('multiple', '복수 선택 허용') +
        checkBox('anonymous', '익명 투표') +
        field('마감 시간 (선택)', 'ends', '', '', false, 80, 'datetime-local') +
        '</details>';
    if (['write', 'newAlbum', 'newApproval'].includes(kind))
      html += `<label>${kind === 'newAlbum' ? '사진 선택' : '첨부 파일 (선택)'}<input name="uploads" type="file" multiple ${kind === 'newAlbum' ? 'accept="image/*" required' : ''}></label>`;
  }
  modal(names[kind], html, kind === 'schedule' ? '예약하기' : '등록', kind);
}
function showQuick() {
  modal(
    '대화방 검색',
    `<input id="quickQuery" placeholder="토픽 또는 멤버 검색" autocomplete="off"><div id="quickList">${state.rooms.map(roomLine).join('')}</div>`,
  );
}
function showInvite() {
  modal(
    '멤버 초대',
    `<h3>${h(state.name)}</h3>${state.hosted ? '<p>초대 링크는 24시간 동안 한 번 사용할 수 있습니다.</p>' : `<p>같은 네트워크에서 이 Mac이 켜져 있는 동안 참여할 수 있습니다. 초대 링크는 24시간 동안 한 번 사용할 수 있습니다.</p><p>링크를 만들면 이 Mac의 로컬 네트워크 연결이 열립니다. 전송 구간이 암호화되지 않으므로 신뢰하는 네트워크에서만 사용하세요.</p>`}
   ${state.hosted ? '' : cta('phonePair', '내 휴대폰 연결')}
   ${state.hosted ? '' : state.address ? `<p>이미 참여한 멤버의 재접속 주소<br><strong>${h(state.address)}</strong></p>` : cta('openNetwork', '기존 멤버의 재접속 허용', '', '')}${line('teamInvite', 'Users', '역할 지정 및 메일 초대')}<div id="inviteLink">${cta('makeInvite', '초대 링크 만들기', '', '')}</div>${state.sharing ? line('stop', 'WifiOff', '모든 팀의 네트워크 연결 끄기', '', 'danger') : ''}`,
  );
}
let pairingTimer;
async function pairPhone(el) {
  el.disabled = true;
  try {
    const pair = await api('/invite', { phone: true });
    if (!el.isConnected) {
      await api('/cancel-phone', { id: pair.id });
      return;
    }
    state.sharing = true;
    state.address = new URL(pair.url).origin + '/';
    clearTimeout(pairingTimer);
    modal(
      '내 휴대폰 연결',
      `<div class="phonePair" data-pair="${pair.id}">
      <b>${h(state.name)}</b><h2>휴대폰 카메라로 스캔하세요</h2>
      <p>같은 Wi-Fi에서 링크를 열고 <strong>대화 시작</strong>을 누르면<br>두 화면에서 1:1 채팅이 열립니다.</p>
      <div id="phoneCode"></div>
      <div id="pairState" role="status">연결 대기 중 · 10분간 한 번 사용 가능</div>
      <p>휴대폰은 팀의 공개 대화에 참여할 수 있는 멤버로 연결됩니다. 신뢰하는 네트워크에서만 사용하세요.</p>
      ${cta('phonePair', '새 코드 만들기', '', '')}
    </div>`,
    );
    const code = $('#phoneCode');
    pairingTimer = setTimeout(
      () => {
        if (!code.isConnected) return;
        code.replaceChildren();
        $('#pairState').textContent = '코드가 만료됐습니다. 새 코드를 만들어 주세요.';
      },
      Math.max(0, pair.until - Date.now()),
    );
    const native = nativeTalk?.phoneQR;
    if (native) {
      try {
        const image = new Image();
        image.alt = '휴대폰 연결 QR 코드';
        image.src = await native.postMessage(pair.url);
        await image.decode();
        code.append(image);
        return;
      } catch {
        /* The single-use link also works without the native renderer. */
      }
    }
    if (!code.isConnected) return;
    $('.phonePair h2').textContent = '휴대폰에서 연결 링크를 여세요';
    code.innerHTML = `<input aria-label="휴대폰 연결 링크" readonly id="shareurl" value="${h(pair.url)}">${cta('copyLink', '링크 복사')}`;
  } finally {
    el.disabled = false;
  }
}
function showPerson(id) {
  const u = named(id);
  modal(
    '프로필',
    `<div class="profile">${avatar(id, 72, true)}<h2>${h(u.name)}</h2>${profileExtras(u)}${id === state.me ? '' : cta('favoritePerson', state.prefs.contacts?.includes(id) ? '즐겨찾기 해제' : '즐겨찾기', id, 'subtle')}${Plus.away(u) ? h(u.away.note) : ''}<p>${h([u.department, u.role].filter(Boolean).join(' · '))}</p>${u.status ? `<p>${h(u.status)}</p>` : ''}${u.sample ? '<p>예시 멤버로, 메시지에 답장하지 않습니다.</p>' : ''}${id === state.me ? cta('profile', '내 프로필 수정') : u.blocked ? '' : cta('dm', '채팅하기', id)}${state.admin && !u.sample && id !== state.me ? cta('block', u.blocked ? '차단 해제' : '팀 접근 차단', id, u.blocked ? '' : 'danger') : ''}</div>`,
  );
}
function closeModal() {
  const id = $('.phonePair')?.dataset.pair;
  clearTimeout(pairingTimer);
  if (id && id !== state?.phonePair?.id) api('/cancel-phone', { id }).catch(report);
  $('#overlay').innerHTML = '';
  editing = '';
}
function closePop() {
  $('#popup').innerHTML = '';
}
function go(id) {
  if (!room(id)) return;
  remember();
  storeDrafts();
  inline = '';
  closeModal();
  closePop();
  document.body.classList.remove('show-side');
  panel = '';
  thread = '';
  replyDraft = '';
  filter = {};
  if (current !== id) enterRoom(id);
  current = id;
  localStorage.setItem(cacheKey + 'room', current);
  $('#root').innerHTML = '';
  render(true);
  markRead();
}
function openPanel(name, scope = {}, parent = '') {
  remember();
  if (parent) inline = '';
  thread = parent;
  replyDraft = replyDrafts[parent] || '';
  if (parent) touchThread(parent);
  panel = name === 'chat' ? '' : name;
  filter = scope;
  document.body.classList.remove('show-side');
  render();
  if ($('#results')) $('#results').scrollTop = parent ? $('#results').scrollHeight : 0;
  if (name === 'search') $('#query')?.focus();
  if (!panel && matchMedia('(max-width: 760px)').matches) queueMicrotask(markRead);
}
function jump(id) {
  const m = message(id);
  if (!m) return;
  if (m.noticeOnly) {
    modal('공지', item(m, true));
    return;
  }
  showSource(m);
  go(m.room);
  if (m.parent) openPanel('thread', {}, m.parent);
  const node = document.getElementById((m.parent ? 'detail-' : 'msg-') + id);
  node?.scrollIntoView({ block: 'center' });
  node?.classList.add('flash');
}

function report(err) {
  if (err.status === 423) {
    Plus.gate().catch((e) => toast(e.message));
    return;
  }
  if (err.status === 401 && state) {
    location.reload();
    return;
  }
  toast(err.message === 'Failed to fetch' ? '연결이 끊겼습니다. 잠시 후 다시 시도하세요.' : err.message);
}
function markRead() {
  if (matchMedia('(max-width: 760px)').matches && (document.body.classList.contains('show-side') || panel))
    return;
  if (!document.hidden && currentRoom() && unread(currentRoom())) {
    const time = lastTime(current),
      board = isBoard(currentRoom()),
      boardCount = state.boardTotals[current] || 0;
    const count = board ? boardCount : state.total[current] - boardCount;
    if (!count) return;
    (board ? state.prefs.boardReads : state.prefs.reads)[current] = time;
    state.total[current] -= count;
    if (board) state.boardTotals[current] = 0;
    api('/action', { action: 'read', room: current, time, board }).catch(report);
  }
}
async function refresh() {
  const key = ++loading;
  const next = await receiveState();
  if (key !== loading) return;
  if (state && (next.team !== state.team || next.me !== state.me)) {
    location.reload();
    return;
  }
  if (!state) initUser(next);
  else {
    incoming(next);
    if (!next.rooms.some((r) => r.id === current)) {
      closeModal();
      closePop();
      inline = '';
    }
  }
  dataCursor = next.cursor;
  lastCursorTime = Math.max(lastCursorTime, ...next.messages.slice(-20).map((m) => m.time));
  state = next;
  Plus.apply();
  setLanguage(state.prefs.language);
  if (thread && state.threads.some((id) => message(id)?.parent === thread)) touchThread(thread);
  if (state.phonePair && state.phonePair.id === $('.phonePair')?.dataset.pair && room(state.phonePair.room)) {
    go(state.phonePair.room);
    toast('휴대폰이 연결됐습니다.');
    return;
  }
  const newRoom = !currentRoom();
  if (newRoom) {
    const last =
      localStorage.getItem('phone:' + state.team) ||
      localStorage.getItem(cacheKey + 'room') ||
      localStorage.getItem('room:' + state.team);
    localStorage.removeItem('phone:' + state.team);
    current = room(last)?.id || state.rooms[0].id;
    enterRoom(current);
    localStorage.setItem(cacheKey + 'room', current);
    thread = '';
    panel = '';
    filter = {};
    $('#root').innerHTML = '';
  }
  if (thread && !message(thread)) {
    thread = '';
    panel = '';
  }
  render(newRoom);
  markRead();
  officeRefresh();
}
async function start() {
  if (location.hash.startsWith('#display=')) return ScreenShare.helper();
  if (location.hash.startsWith('#phone=')) {
    $('#root').innerHTML = `<form class="splash phoneStart" data-kind="phone">
      <img src="/media/logo.png" width="64" alt=""><b>Annecy Talk</b>
      <h1>Mac과 1:1로 대화하기</h1>
      <p>휴대폰을 팀 멤버로 연결합니다.<br>본인 Mac에서 연 QR 코드인지 확인하세요.</p>
      <button class="button primary" type="submit">대화 시작</button>
      <p role="alert" id="phoneError"></p></form>`;
    return;
  }
  if (location.hash.startsWith('#join=')) {
    joinPage(false);
    return;
  }
  try {
    await refresh();
    stream = new EventSource('/live');
    stream.addEventListener('presence', onPresence);
    startTools();
    if (location.hash === '#cloud') {
      history.replaceState(null, '', '/');
      Plus.act({ dataset: { do: 'cloud' } }).catch(report);
    }
    stream.onmessage = () => {
      if (composing) {
        queuedUpdate = true;
        return;
      }
      refresh().catch(report);
    };
    stream.addEventListener('revoke', () => {
      stream.close();
      location.reload();
    });
    stream.onerror = () => {
      document.body.classList.add('offline');
    };
    stream.onopen = () => document.body.classList.remove('offline');
  } catch (e) {
    if (e.status === 423) return Plus.gate();
    if (e.status === 401) {
      signIn();
      return;
    }
    $('#root').innerHTML =
      `<div class="splash"><img src="/media/logo.png" width="60" alt="">Annecy Talk<p>${h(e.status === 401 ? '앱을 다시 열거나 새 초대 링크로 참여해 주세요.' : e.message)}</p>${cta('reload', '다시 연결')}</div>`;
  }
}
function insert(text, wrap = false) {
  const t = $('#text');
  if (!t) return;
  const a = t.selectionStart,
    b = t.selectionEnd;
  t.setRangeText(wrap ? text + t.value.slice(a, b) + text : text, a, b, 'end');
  t.focus();
  if (wrap) t.setSelectionRange(a + text.length, b + text.length);
  remember();
  fitInput();
}
async function send(reply = false) {
  if (posting) return;
  const target = reply ? $('#reply') : $('#text');
  if (!target) return;
  const text = target.value.trim(),
    dest = current,
    files = reply ? [] : attachments[dest] || [];
  if (!text && !files.length) {
    target.focus();
    return;
  }
  const parent = reply ? thread : undefined;
  posting = true;
  try {
    await sendRecord(dest, text, parent, files);
    await refresh();
    restore(reply ? '#results' : '#feed', null, true);
    $(reply ? '#reply' : '#text')?.focus();
  } finally {
    posting = false;
  }
}
async function uploadFiles(files, bulk = false) {
  if (files.length > (bulk ? 100 : 10)) throw new Error('첨부 수를 확인해 주세요.');
  const results = [];
  for (const f of files) {
    if (f.size > 1024 ** 3) throw new Error('파일당 최대 1GB까지 첨부할 수 있습니다.');
    const resp = await fetch('/file', {
      method: 'POST',
      headers: {
        'X-Annecy': '1',
        'X-Name': encodeURIComponent(f.name),
        'Content-Type': f.type || 'application/octet-stream',
      },
      body: f,
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error);
    results.push(data);
  }
  return results;
}
async function queueFiles(files) {
  const dest = current;
  if (!$('#text')) {
    toast('새 글 작성에서 첨부해 주세요.');
    return;
  }
  if ((attachments[dest]?.length || 0) + files.length > 10)
    throw new Error('한 번에 10개까지 첨부할 수 있습니다.');
  const allFiles = [...(attachments[dest] || []), ...files];
  if (allFiles.length > 1 && allFiles.some((f) => /^video\/(mp4|webm|quicktime)$/.test(f.type)))
    throw Error('동영상은 하나씩 전송해 주세요.');
  delete failures[dest];
  for (let i = 0; i < files.length; i++) {
    try {
      const [file] = await uploadFiles([files[i]]);
      (attachments[dest] ??= []).push(file);
      storeDrafts();
    } catch (e) {
      failures[dest] = files.slice(i);
      render();
      throw e;
    }
  }
  if (current === dest && $('[data-do=retryUpload]')) render();
  if (dest === current && $('#pending')) {
    $('#pending').innerHTML = pending();
    $('#text').focus();
  }
}
function confirmBox(kind, name, body, id) {
  modal(name, `<p>${h(body)}</p>`, name, kind);
  editing = id;
}
function emojiBox(el, id) {
  pop(
    el,
    emojis
      .map((e) => `<button ${action(id ? 'react' : 'insert', id || e)} data-emoji="${e}">${e}</button>`)
      .join(''),
    'emojis',
  );
}
function teamSwitch(id) {
  stream?.close();
  api('/action', { action: 'switch', id })
    .then(() => location.reload())
    .catch(report);
}
async function act(el) {
  const a = el.dataset.do,
    id = el.dataset.id;
  const r = state && currentRoom();
  closePop();
  if (
    el.closest('.extension') &&
    ['room', 'mentions', 'threads', 'personalList', 'summary', 'origin', 'screen'].includes(a)
  )
    closeModal();
  if (await Plus.act(el)) return;
  if ((await suiteAction(a, id, el)) || (await officeAction(a, id, el)) || (await toolsAction(a, id, el)))
    return;
  switch (a) {
    case 'reload':
      location.reload();
      return;
    case 'close':
      if (state) closeModal();
      return;
    case 'sidebar':
      document.body.classList.toggle('show-side');
      return;
    case 'team':
      pop(
        el,
        `<div class="teamname">${h(state.name)} ${state.demo ? '<small>예시 팀</small>' : ''}</div>` +
          line('teamLogin', 'Users', '팀 계정 전환') +
          state.teams
            .map((t) => line('switch', t.id === state.team ? 'Check' : 'Users', t.name, t.id))
            .join('') +
          (state.owner
            ? '<hr>' +
              line('newTeam', 'Plus', '새 팀 만들기') +
              line('rename', 'Pencil', '팀 이름 변경') +
              line('invite', 'UserPlus', '멤버 초대')
            : '') +
          '<hr>' +
          line('profile', 'UserRound', '내 프로필') +
          line('account', 'UserRound', '직원 계정') +
          Plus.settings() +
          (state.login ? line('logout', 'LogOut', '로그아웃') : '') +
          line('settings', 'Settings', '환경설정'),
      );
      return;
    case 'newTeam':
      modal(
        '새 팀 만들기',
        field('팀 이름', 'name', '', '새 팀 이름', true, 40) +
          '<p>일반, 공지사항, 나와의 대화가 있는 빈 팀으로 시작합니다.</p>',
        '만들기',
        'newTeam',
      );
      return;
    case 'rename':
      modal('팀 이름 변경', field('팀 이름', 'name', state.name, '', true, 40), '저장', 'teamName');
      return;
    case 'switch':
      teamSwitch(id);
      return;
    case 'invite':
      showInvite();
      return;
    case 'phonePair':
      await pairPhone(el);
      return;
    case 'openNetwork':
      await api('/open', {});
      await refresh();
      showInvite();
      return;
    case 'block': {
      const enabled = named(id).blocked;
      confirmBox(
        'block',
        enabled ? '차단 해제' : '팀 접근 차단',
        enabled
          ? '기존 멤버가 다시 접속할 수 있도록 허용할까요?'
          : '이 멤버의 접속을 차단하고 예약 중인 메시지를 취소할까요?',
        id,
      );
      return;
    }
    case 'makeInvite': {
      el.disabled = true;
      try {
        const { url } = await api('/invite', {});
        $('#inviteLink').innerHTML =
          `<input readonly id="shareurl" value="${h(url)}">${cta('copyLink', '링크 복사')}`;
        state.sharing = true;
        $('#shareurl').select();
      } finally {
        el.disabled = false;
      }
      return;
    }
    case 'copyLink': {
      const input = $('#shareurl');
      input.select();
      if (document.execCommand('copy')) toast('링크를 복사했습니다.');
      else {
        await navigator.clipboard.writeText(input.value);
        toast('링크를 복사했습니다.');
      }
      return;
    }
    case 'stop':
      await api('/stop', {});
      state.sharing = false;
      state.address = '';
      closeModal();
      toast('다른 기기와의 연결을 껐습니다.');
      return;
    case 'profile': {
      const u = my();
      modal(
        '내 프로필',
        `<div class="profile" style="min-height:80px;padding:0">${avatar(u.id, 64, true)}</div><label>프로필 사진<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label>` +
          field('이름', 'name', u.name, '', true, 24) +
          field('상태 메시지', 'status', u.status, '예) 오후 미팅 중', false, 50) +
          `<div class="flex">${departmentField(u.department)}${field('직책', 'role', u.role, '', false, 30)}</div>` +
          field('이메일', 'email', u.email, '', false, 254, 'email') +
          field('핸드폰', 'phone', u.phone, '', false, 40, 'tel') +
          pick(
            '프로필 아이콘',
            'color',
            [
              ['', '현재 사진 유지'],
              ...[...'파보민오남분'].map((_, i) => [
                String(i),
                ['블루', '퍼플', '민트', '오렌지', '네이비', '핑크'][i] + ' · 이름 첫 글자',
              ]),
            ],
            '',
          ),
        '저장',
        'profile',
      );
      return;
    }
    case 'settings':
      modal(
        '환경설정',
        checkBox('notify', '새 메시지 알림', state.prefs.notify) +
          notificationFields() +
          checkBox('enter', '⌘ + Enter로 전송', state.prefs.enter) +
          checkBox('compact', '대화 간격 좁게', state.prefs.compact) +
          '<hr><h3>단축키</h3><p>⌘ J　대화방 이동<br>⌘ K　전체 검색<br>⌘ F　대화방 검색<br>Esc　메뉴 닫기</p>' +
          (state.owner ? line('invite', 'Wifi', '팀 초대 및 네트워크 설정') : '') +
          line('language', 'AtSign', '언어 및 번역') +
          line('account', 'UserRound', '직원 계정') +
          Plus.settings() +
          (state.owner ? line('backup', 'FolderOpen', '지금 백업') : '') +
          '<small>Annecy Talk 3.0</small>',
        '저장',
        'settings',
      );
      return;
    case 'room':
      go(id);
      return;
    case 'fold':
      if (folded.has(id)) folded.delete(id);
      else folded.add(id);
      writeLocal('folded', [...folded]);
      render();
      return;
    case 'topics':
      pop(
        el,
        line('newRoom', 'Plus', '새 토픽 만들기') +
          line('browse', 'Search', '참여 가능한 토픽') +
          line('folder', 'FolderPlus', '폴더 만들기'),
      );
      return;
    case 'newRoom':
      roomDialog();
      return;
    case 'editRoom':
      roomDialog(true);
      return;
    case 'browse':
      modal(
        '참여 가능한 토픽',
        state.publicRooms.map((r) => line('joinRoom', 'Hash', r.name, r.id)).join('') ||
          blank('Hash', '모든 공개 토픽에 참여 중입니다.'),
      );
      return;
    case 'joinRoom':
      await change('join', { room: id });
      go(id);
      return;
    case 'folder':
      modal(
        '토픽 폴더',
        pick(
          '이동할 토픽',
          'room',
          state.rooms.filter(topic).map((x) => [x.id, x.name]),
          current,
        ) +
          field(
            '폴더 이름',
            'name',
            state.prefs.folders[current],
            '비워 두면 폴더에서 꺼냅니다.',
            false,
            30,
          ) +
          '<p>같은 폴더 이름을 입력하면 토픽이 한곳에 모입니다. 즐겨찾기를 해제하면 폴더에서 볼 수 있습니다.</p>',
        '저장',
        'folder',
      );
      return;
    case 'newDM':
      if (!state.members.some((m) => m.id !== state.me && !m.blocked)) {
        if (state.owner) showInvite();
        else toast('채팅할 팀원이 없습니다.');
        return;
      }
      modal(
        '새 채팅',
        field('그룹 이름 (선택)', 'name', '', '', false) +
          checkBox('separate', '동일 멤버로 새 그룹 만들기') +
          picker() +
          '<p>최대 9명의 상대를 선택할 수 있습니다.</p>',
        '채팅 시작',
        'newDM',
      );
      return;
    case 'user':
      showPerson(id);
      return;
    case 'dm': {
      const result = await change('room', { kind: 'dm', users: [id] });
      go(result.room);
      return;
    }
    case 'panel':
      if (id === 'chat' && innerWidth < 761) {
        document.body.classList.remove('show-side');
        openPanel('');
        return;
      }
      openPanel(
        panel === id ? '' : id,
        id === 'people' && el.classList.contains('members') ? { room: current } : {},
      );
      return;
    case 'scoped':
      openPanel(id, { room: current });
      return;
    case 'project':
      openPanel('tasks', { room: id });
      return;
    case 'roomSearch':
      openPanel('search', { room: current });
      return;
    case 'closePanel':
      openPanel('');
      return;
    case 'jump':
      jump(id);
      return;
    case 'quick':
      showQuick();
      return;
    case 'more':
      pop(
        el,
        officeMenu() +
          more.map(([k, i]) => line('panel', i, labels[k], k)).join('') +
          '<hr>' +
          line('settings', 'Settings', '환경설정'),
      );
      return;
    case 'roomMore':
      pop(el, roomMenu(r));
      return;
    case 'hidePin':
      hiddenPins.add(id);
      render();
      return;
    case 'star':
    case 'mute':
      await change(a, { room: id });
      if (a === 'mute')
        toast(state.prefs.muted.includes(id) ? '대화방 알림을 껐습니다.' : '대화방 알림을 켰습니다.');
      return;
    case 'leave':
      confirmBox(
        'leave',
        '나가기',
        r.private ? '비공개 대화방은 초대를 받아야 다시 들어올 수 있습니다.' : '이 토픽에서 나갈까요?',
        current,
      );
      return;
    case 'emojiFor':
      emojiBox(el, id);
      return;
    case 'emoji':
      emojiBox(el);
      return;
    case 'insert':
      insert(id);
      return;
    case 'mention':
      pop(
        el,
        line('insert', 'AtSign', '@all', '@all ') +
          [...new Set(r.users.map((k) => named(k).department).filter(Boolean))]
            .map((n) => line('insert', 'Users', '@부서:' + n, '@부서:' + n + ' '))
            .join('') +
          r.users.map((x) => line('insert', 'AtSign', named(x).name, '@' + named(x).name + ' ')).join(''),
      );
      return;
    case 'formatting':
      $('#format').hidden = !$('#format').hidden;
      $('#text').focus();
      return;
    case 'blockCode':
      insert(String.fromCharCode(96).repeat(3), true);
      return;
    case 'format':
      insert(id === '&#96;' ? String.fromCharCode(96) : id, !id.endsWith(' '));
      return;
    case 'composeMore':
      pop(
        el,
        line('screen', 'PanelRight', '화면 공유') +
          line('polish', 'Sparkles', '글 다듬기') +
          line('assignTask', 'Users', '여러 담당자 지정') +
          line('newTask', 'SquareCheckBig', '할 일') +
          line('newPoll', 'ChartColumn', '투표') +
          line('newEvent', 'CalendarPlus', '일정') +
          line('newAlbum', 'Images', '앨범') +
          line('newApproval', 'FileCheck2', '전자결재') +
          line('schedule', 'Clock', '메시지 예약'),
      );
      return;
    case 'write':
    case 'newPin':
    case 'newTask':
    case 'newPoll':
    case 'newEvent':
    case 'schedule':
    case 'newAlbum':
    case 'newApproval':
      remember();
      postDialog(a);
      return;
    case 'capture': {
      const dest = current;
      let file;
      if (window.annecyWindows) {
        file = await windowsCapture(id);
        if (!file) return;
      } else {
        const encoded = await nativeTalk.capture.postMessage(id);
        const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
        const video = id === 'video';
        file = new File(
          [bytes],
          (video ? '화면 녹화 ' : '화면 캡처 ') +
            isoLocal(Date.now()).replace(':', '-') +
            (video ? '.mov' : '.png'),
          { type: video ? 'video/quicktime' : 'image/png' },
        );
      }
      if (current !== dest) go(dest);
      await queueFiles([file]);
      toast('첨부했습니다. 전송 전에 확인해 주세요.');
      return;
    }
    case 'attach':
      pop(
        el,
        line(
          'upload',
          'Paperclip',
          matchMedia('(max-width: 760px)').matches ? '이 기기에서 첨부' : '이 컴퓨터에서 첨부',
        ) + line('panel', 'FolderOpen', '내 드라이브', 'drive'),
      );
      return;
    case 'upload':
      $('#upload').click();
      return;
    case 'addDrive':
      modal(
        '내 드라이브에 올리기',
        '<label>파일 선택<input name="uploads" type="file" multiple required></label>',
        '올리기',
        'drive',
      );
      return;
    case 'useFile': {
      const f = state.messages.flatMap((m) => m.files).find((f) => f.id === id);
      const files = attachments[current] || [];
      if (files.length >= 10) throw new Error('한 번에 10개까지 첨부할 수 있습니다.');
      if (!files.find((x) => x.id === id)) attachments[current] = [...files, f];
      openPanel('');
      $('#text').focus();
      return;
    }
    case 'detach':
      attachments[current] = attachments[current].filter((f) => f.id !== id);
      storeDrafts();
      $('#pending').innerHTML = pending();
      return;
    case 'send':
      await send();
      return;
    case 'sendReply':
      await send(true);
      return;
    case 'thread':
      openPanel('thread', {}, id);
      $('#reply')?.focus();
      return;
    case 'image': {
      const f = [...state.messages, ...state.notes, ...state.albums, ...state.drives]
        .flatMap((x) => x.files)
        .find((x) => x.id === id);
      modal(
        f.name,
        `<img class="fullimg" src="/file/${id}" alt="${h(f.name)}"><a class="button" download="${h(f.name)}" href="/file/${id}?download=1">${icon('Download')}다운로드</a>`,
        '',
        '',
        true,
      );
      return;
    }
    case 'msgMore': {
      const m = message(id);
      pop(
        el,
        Plus.receipt(m) +
          Plus.messageMenu(m) +
          line('personal', 'SquareCheckBig', '내 할 일에 추가', id) +
          line('hide', 'X', '나에게서만 삭제', id) +
          line('forward', 'Forward', '전달', id) +
          line('copy', 'Copy', '텍스트 복사', id) +
          line('mark', 'Bookmark', marked(id) ? '북마크 해제' : '북마크', id) +
          (!m.parent ? line('pin', 'Pin', r.pins.includes(id) ? '공지 해제' : '공지 등록', id) : '') +
          (m.author === state.me
            ? '<hr>' +
              line('edit', 'Pencil', '수정', id) +
              line('delete', 'Trash2', '모두에게서 삭제', id, 'danger')
            : ''),
      );
      return;
    }
    case 'copy': {
      const m = message(id);
      const str = [m.title, m.text, ...m.files.map((f) => f.name)].filter(Boolean).join('\n');
      const input = document.createElement('textarea');
      input.value = str;
      document.body.appendChild(input);
      input.select();
      const ok = document.execCommand('copy');
      input.remove();
      if (!ok) await navigator.clipboard.writeText(str);
      toast('복사했습니다.');
      return;
    }
    case 'forward':
      modal(
        '메시지 전달',
        pick(
          '받을 대화방',
          'to',
          state.rooms.map((x) => [x.id, title(x)]),
        ),
        '전달',
        'forward',
      );
      editing = id;
      return;
    case 'edit':
      modal('메시지 수정', area('내용', 'text', message(id).text), '저장', 'edit');
      editing = id;
      return;
    case 'delete':
      if (Date.now() - message(id).time > 300000) {
        toast('모두에게서 삭제는 보낸 뒤 5분 이내에 가능합니다.');
        return;
      }
      confirmBox('delete', '메시지 삭제', '모두에게서 삭제할까요? 삭제 안내와 기존 답글은 남습니다.', id);
      return;
    case 'vote':
      await change('vote', { id, vote: Number(el.dataset.idx) });
      return;
    case 'react':
      await change('react', { id, emoji: el.dataset.emoji });
      return;
    case 'yes':
    case 'no':
      await change('review', { id, accept: a === 'yes' });
      return;
    case 'removeEvent':
      confirmBox(a, '일정 삭제', '선택한 일정을 삭제할까요?', id);
      return;
    case 'mark':
    case 'pin':
    case 'done':
    case 'closePoll':
    case 'cancel':
      await change(a, { id });
      return;
    case 'month': {
      const d = new Date(activeDate + 'T12:00:00');
      d.setDate(1);
      d.setMonth(d.getMonth() + Number(id));
      activeDate = ymd(d);
      render();
      return;
    }
    case 'date':
      activeDate = id;
      render();
      return;
  }
}
async function submit(form) {
  const kind = form.dataset.kind;
  if (kind === 'plus') return Plus.submit(form);
  const data = new FormData(form),
    b = Object.fromEntries(data);
  const id = editing,
    users = data.getAll('users');
  if (
    (await suiteSubmit(kind, form, b, users)) ||
    (await officeSubmit(kind, form, b, users)) ||
    (await toolsSubmit(kind, form, b))
  )
    return;
  if (kind === 'phone') {
    try {
      const result = await api('/join', { token: location.hash.slice(7) });
      localStorage.setItem('phone:' + result.team, result.room);
      location.replace('/');
    } catch (err) {
      $('#phoneError').textContent =
        err.status === 403
          ? '사용했거나 만료된 코드입니다. Mac에서 새 코드를 만들어 주세요.'
          : '연결하지 못했습니다. 같은 Wi-Fi인지 확인하고 다시 시도하세요.';
    }
    return;
  }
  if (kind === 'newTeam') {
    await api('/action', { action: 'newTeam', name: b.name });
    location.reload();
    return;
  }
  let info;
  switch (kind) {
    case 'profile': {
      const file = data.get('photo');
      delete b.photo;
      if (file?.size) {
        if (file.size > 12582912) throw new Error('프로필 사진은 12MB 이하로 선택해 주세요.');
        const src = URL.createObjectURL(file);
        try {
          const image = new Image();
          image.src = src;
          await image.decode();
          const size = Math.min(image.naturalWidth, image.naturalHeight);
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 160;
          canvas
            .getContext('2d')
            .drawImage(
              image,
              (image.naturalWidth - size) / 2,
              (image.naturalHeight - size) / 2,
              size,
              size,
              0,
              0,
              160,
              160,
            );
          b.photo = canvas.toDataURL('image/jpeg', 0.83);
        } finally {
          URL.revokeObjectURL(src);
        }
      }
      await change(kind, { ...b, color: b.color !== '' ? Number(b.color) : undefined });
      break;
    }
    case 'teamName':
    case 'settings':
    case 'folder':
      await change(kind, b);
      break;
    case 'newRoom':
    case 'newDM':
      info = await change('room', {
        ...b,
        users,
        kind: kind === 'newDM' ? 'dm' : b.view,
        auto: !b.optIn,
        private: b.access === 'private',
      });
      break;
    case 'editRoom':
      await change('editRoom', { room: current, ...b, users });
      break;
    case 'leave':
      await change(kind, { room: id });
      break;
    case 'block':
    case 'removeEvent':
    case 'edit':
    case 'delete':
      await change(kind, { id, text: b.text });
      break;
    case 'forward':
      await change(kind, { room: b.to, id });
      toast('전달했습니다.');
      break;
    case 'drive': {
      const files = await uploadFiles(data.getAll('uploads'));
      await change('drive', { files: files.map((f) => f.id) });
      toast('내 드라이브에 저장했습니다.');
      break;
    }
    case 'newEvent': {
      const time = +new Date(b.when);
      await change('event', { room: current, title: b.title, note: b.note, time });
      activeDate = ymd(time);
      openPanel('calendar');
      break;
    }
    default: {
      if (!kind) return;
      const post = {
        nonce: (form.dataset.nonce ??= tokenId()),
        board: isBoard(currentRoom()),
        room: current,
        title: b.title,
        text: b.text,
        pin: kind === 'newPin',
      };
      if (kind === 'newTask')
        post.task = { assignee: b.assignee, due: b.when ? +new Date(b.when + 'T18:00:00') : null };
      if (kind === 'newPoll' || (kind === 'write' && b.choices.trim()))
        post.poll = {
          options: b.choices
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          multiple: !!b.multiple,
          anonymous: !!b.anonymous,
          ends: b.ends ? +new Date(b.ends) : 0,
        };
      if (kind === 'newApproval') post.approval = b.reviewer;
      if (kind === 'schedule') post.sendAt = +new Date(b.when);
      const uploads = data.getAll('uploads').filter((f) => f.name);
      if (uploads.length)
        post.files = (form.uploaded ??= await uploadFiles(
          uploads,
          kind === 'write' || isBoard(currentRoom()),
        )).map((f) => f.id);
      if (kind === 'schedule') post.files = (attachments[current] || []).map((f) => f.id);
      info = await change('post', post);
      if (info.scheduled) {
        if ($('#text')) $('#text').value = '';
        drafts[current] = '';
        attachments[current] = [];
        openPanel('scheduled');
        toast('예약했습니다.');
      } else {
        const feed = $('#feed');
        feed.scrollTop = isBoard(currentRoom()) ? 0 : feed.scrollHeight;
      }
    }
  }
  closeModal();
  if (['newRoom', 'newDM'].includes(kind)) go(info.room);
}
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-do]');
  if (button) {
    event.preventDefault();
    act(button).catch(report);
    return;
  }
  if (!event.target.closest('.popover')) closePop();
  if (event.target.classList.contains('shade') && state) closeModal();
  if (event.target.closest('#center')) document.body.classList.remove('show-side');
});
document.addEventListener('submit', async (event) => {
  event.preventDefault();
  const f = event.target,
    button = f.querySelector('[type=submit]');
  if (!button || button.disabled) return;
  button.disabled = true;
  try {
    await submit(f);
  } catch (e) {
    report(e);
  } finally {
    button.disabled = false;
  }
});
document.addEventListener('compositionstart', () => {
  composing = true;
});
document.addEventListener('compositionend', () => {
  composing = false;
  if (queuedUpdate) {
    queuedUpdate = false;
    refresh().catch(report);
  }
});
document.addEventListener('input', (event) => {
  const t = event.target;
  if (t.form) {
    delete t.form.dataset.nonce;
    if (t.type === 'file') delete t.form.uploaded;
  }
  if (['text', 'reply', 'inlineAnswer'].includes(t.id)) {
    remember();
    storeDrafts();
    handleTyping(t);
  }
  if (t.id === 'text') {
    fitInput();
    remember();
  }
  if (t.id === 'query') {
    filter.q = t.value;
    $('#matches').innerHTML = matches();
  }
  if (t.id === 'quickQuery')
    $('#quickList').innerHTML =
      state.rooms
        .filter((r) => title(r).toLowerCase().includes(t.value.trim().toLowerCase()))
        .map(roomLine)
        .join('') || blank('Search', '일치하는 대화방이 없습니다.');
  if (t.id === 'memberQuery')
    for (const e of document.querySelectorAll('[data-filtername]'))
      e.hidden = !e.dataset.filtername.includes(t.value.trim().toLowerCase());
});
document.addEventListener('change', (event) => {
  const t = event.target;
  if (t.dataset.filter) {
    filter[t.dataset.filter] = t.value;
    $('#matches').innerHTML = matches();
  }
  if (t.name === 'access') $('#privatePeople').hidden = t.value !== 'private';
  if (t.id === 'upload') {
    const files = [...t.files];
    t.value = '';
    queueFiles(files).catch(report);
  }
});
document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229 || !state) return;
  const cmd = e.metaKey || e.ctrlKey;
  if (e.key === 'Escape') {
    if ($('.popover')) closePop();
    else if ($('#dialog')) closeModal();
    else if (panel) openPanel('');
    else document.body.classList.remove('show-side');
    return;
  }
  if (e.target.id === 'quickQuery' && e.key === 'Enter') {
    e.preventDefault();
    $('#quickList button')?.click();
    return;
  }
  if ($('#dialog')) return;
  if (cmd && ['k', 'j', 'f'].includes(e.key.toLowerCase())) {
    e.preventDefault();
    if (e.key === 'j') showQuick();
    else openPanel('search', e.key === 'f' ? { room: current } : {});
    return;
  }
  if (
    ['text', 'reply'].includes(e.target.id) &&
    e.key === 'Enter' &&
    !e.shiftKey &&
    (!state.prefs.enter || cmd)
  ) {
    e.preventDefault();
    send(e.target.id === 'reply').catch(report);
  }
});
document.addEventListener('dragover', (e) => {
  if (e.dataTransfer.types.includes('Files')) e.preventDefault();
});
document.addEventListener('drop', (e) => {
  if (e.target.type !== 'file' && e.dataTransfer.files.length) {
    e.preventDefault();
    queueFiles([...e.dataTransfer.files]).catch(report);
  }
});
document.addEventListener('paste', (e) => {
  if (e.target.id === 'text' && e.clipboardData.files.length) {
    e.preventDefault();
    queueFiles([...e.clipboardData.files]).catch(report);
  }
});
window.addEventListener('pagehide', () => {
  if (state) {
    remember();
    storeDrafts();
  }
});
document.addEventListener('visibilitychange', () => {
  if (state) {
    markRead();
    observeTranslations();
  }
});
// Scanning in an existing browser tab can change just the URL fragment.
window.addEventListener('hashchange', () => {
  if (/^#(?:phone|join)=/.test(location.hash) || $('#phoneError')) location.reload();
});
start();
