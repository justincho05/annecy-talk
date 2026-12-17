'use strict';
const nativeTalk = window.annecyWindows || window.webkit?.messageHandlers;
// Session-aware persistence, account management, topic access and message delivery.
const tokenId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
let focusedSource = '',
  mailDepth = 30,
  historyDepth = 80,
  dataCursor = '',
  cacheKey = '',
  initialReads = {},
  lastCursorTime = 0;
let replyDrafts = {},
  outbox = [],
  failures = {},
  roomViews = {},
  inline = '',
  noteTab = 'inbox',
  noteOpened = '';
const browserClient = tokenId();
function readLocal(k, empty) {
  try {
    return JSON.parse(localStorage.getItem(cacheKey + k) ?? 'null') ?? empty;
  } catch {
    return empty;
  }
}
function writeLocal(k, v) {
  try {
    localStorage.setItem(cacheKey + k, JSON.stringify(v));
  } catch {
    toast('기기에 임시 저장할 수 없습니다.');
  }
}
function storeDrafts() {
  if (!cacheKey) return;
  writeLocal('compose', { drafts, replyDrafts, attachments });
}
function initUser(next) {
  cacheKey = 'annecy:2:' + next.team + ':' + next.me + ':';
  const data = readLocal('compose', {});
  drafts = data.drafts || {};
  attachments = data.attachments || {};
  replyDrafts = data.replyDrafts || {};
  outbox = readLocal('outbox', []);
  folded = new Set(readLocal('folded', []));
  roomViews = readLocal('views', {});
  initialReads = { ...next.prefs.reads };
}
async function receiveState() {
  const next = await api(
    '/state?sync=' +
      dataCursor +
      '&depth=' +
      historyDepth +
      '&mail=' +
      mailDepth +
      '&source=' +
      encodeURIComponent(focusedSource),
  );
  if (state && next.removed) {
    const byId = new Map(state.messages.map((m) => [m.id, m]));
    for (const id of next.removed) byId.delete(id);
    for (const m of next.messages) byId.set(m.id, m);
    next.messages = [...byId.values()].sort((a, b) => a.time - b.time);
  }
  return next;
}
function tabFor(r) {
  return topic(r) ? roomViews[r.id] || r.kind : 'chat';
}
function isBoard(r) {
  return tabFor(r) === 'board';
}
function boardMessage(m) {
  return !!(m.board ?? room(m.room)?.kind === 'board');
}
function showSource(m) {
  if (!m) return;
  const root = m.parent ? message(m.parent) || m : m;
  if (topic(room(root.room))) roomViews[root.room] = boardMessage(root) ? 'board' : 'chat';
}
function persistOutbox() {
  writeLocal('outbox', outbox);
}
function clearDelivered(entry) {
  outbox = outbox.filter((e) => e.nonce !== entry.nonce);
  persistOutbox();
  const { room: dest, parent, text } = entry;
  if (parent) {
    if (replyDrafts[parent]?.trim() === text) delete replyDrafts[parent];
    if (thread === parent && replyDraft.trim() === text) replyDraft = '';
    if (inline === parent) inline = '';
  } else {
    if (drafts[dest]?.trim() === text) drafts[dest] = '';
    attachments[dest] = (attachments[dest] || []).filter((f) => !entry.files.includes(f.id));
  }
  const box = dest === current && (parent ? thread === parent : true) ? $(parent ? '#reply' : '#text') : null;
  if (box?.value.trim() === text) box.value = '';
  storeDrafts();
}
async function deliver(entry) {
  if (!outbox.some((e) => e.nonce === entry.nonce)) {
    outbox.push(entry);
    persistOutbox();
  }
  try {
    await api('/action', entry);
    clearDelivered(entry);
  } catch (err) {
    if (entry.room === current) render();
    throw err;
  }
}
function sendRecord(dest, text, parent, files) {
  const ids = files.map((f) => f.id);
  const retry = outbox.find(
    (e) =>
      e.room === dest &&
      e.parent === parent &&
      e.text === text &&
      JSON.stringify(e.files) === JSON.stringify(ids),
  );
  return deliver(
    retry || { action: 'post', room: dest, text, parent, files: ids, board: false, nonce: tokenId() },
  );
}
function backlog() {
  return (
    outbox
      .filter((e) => e.room === current)
      .map(
        (e) =>
          `<div class="delay"><span class="cut">${h(e.text || '첨부 파일')}</span>${cta('resend', '다시 보내기', e.nonce, 'subtle')}${btn('discard', 'X', '닫기', e.nonce)}</div>`,
      )
      .join('') + (failures[current] ? cta('retryUpload', '남은 파일 다시 보내기', current, 'subtle') : '')
  );
}
function accountFields(optional = false) {
  return `<label>아이디<input name="login" autocomplete="username" maxlength="64" minlength="2" ${optional ? '' : 'required'} value="${h(state?.login)}"></label><label>비밀번호<input name="password" type="password" minlength="8" maxlength="256" autocomplete="new-password" ${optional ? '' : 'required'} placeholder="8자 이상"></label>`;
}
function signIn() {
  $('#overlay').replaceChildren();
  $('#popup').replaceChildren();
  $('#root').innerHTML =
    `<form class="splash sign" data-kind="login"><img width="60" src="/media/logo.png" alt=""><strong>Annecy Talk</strong>${accountFields().replace('new-password', 'current-password')}<input name="otp" aria-label="2단계 인증" placeholder="인증 번호 또는 복구 코드 (설정한 경우)" autocomplete="one-time-code"><button class="button primary" type="submit">로그인</button>${cta('register', '초대 코드로 가입', '', '')}<small>${location.protocol === 'http:' ? '신뢰하는 네트워크에서만 로그인하세요.' : ''}</small></form>`;
  const teams = Plus.remembered();
  if (teams.length) {
    const input = $('[name=login]');
    input.value = teams[0].login;
    input.setAttribute('list', 'knownTeams');
    input.insertAdjacentHTML(
      'afterend',
      '<datalist id="knownTeams">' +
        teams.map((x) => '<option value="' + h(x.login) + '">' + h(x.name) + '</option>').join('') +
        '</datalist>',
    );
  }
}
function joinPage(needCode) {
  const required = location.protocol === 'https:';
  modal(
    '팀에 참여하기',
    (needCode ? field('초대 코드', 'token', '', '초대 코드 또는 링크', true, 500) : '') +
      field('팀에서 사용할 이름', 'name', '', '이름을 입력하세요', true, 24) +
      (required
        ? ''
        : '<small>직원 계정 등록은 선택 사항입니다. 같은 계정으로 다른 기기에서 로그인할 수 있습니다.</small>') +
      accountFields(!required),
    '참여하기',
    'join',
  );
}
function roomActions(r) {
  return (
    line('mode', 'Bell', '이 대화 알림') +
    (topic(r)
      ? line('alias', 'Pencil', '나에게 보이는 채널 이름', r.id) +
        (r.canManage ? line('manage', 'Users', '채널 관리', r.id) : '')
      : '')
  );
}
function manageRoom(id) {
  const r = room(id);
  if (!r?.canManage) return;
  const creator = r.owner === state.me || state.admin;
  const pending = (state.outgoing || []).filter((i) => i.room === id);
  modal(
    '채널 관리',
    `<h3>${h(title(r))}</h3><div class="flex">${cta('visibility', r.private ? '공개로 변경' : '비공개로 변경', id, '')}${r.private ? cta('addPeer', '동료 초대', id) : ''}</div>
 ${pending.map((i) => `<div class="teamrow">${h(named(i.to).name)} · 초대 대기 ${cta('cancelInvite', '초대 취소', i.id, 'subtle')}</div>`).join('')}
 <h4>참여자</h4>${r.users
   .map((k) => {
     const manager = r.managers.includes(k),
       fixed = k === r.owner || k === state.members[0].id || k === state.me;
     return `<div class="teamrow">${avatar(k, 28)}<span>${h(named(k).name)} ${k === r.owner ? '· 개설자' : manager ? '· 관리자' : ''}</span>
 ${creator && !fixed ? cta('manager', manager ? '권한 해제' : '관리자 지정', k, 'subtle') : ''}
 ${r.private && !fixed && !manager ? cta('exclude', '제외', k, 'subtle danger') : ''}</div>`;
   })
   .join('')}${creator ? line('closeRoom', 'Trash2', '채널 폐쇄', id, 'danger') : ''}`,
  );
  $('#dialog').dataset.room = id;
}
function confirmRoom(r, op, id, title, body) {
  modal(title, body, '확인', 'access');
  Object.assign($('#dialog').dataset, { room: r.id, operation: op, target: id });
}
function inboxRooms() {
  return (
    state.invitations
      .map(
        (i) =>
          `<div class="result"><strong>${h(i.name)}</strong><p>${h(named(i.from).name)} · 비공개 채널 초대</p><div class="flex">${cta('accept', '수락', i.id)}${cta('decline', '거절', i.id, '')}</div></div>`,
      )
      .join('') || blank('Users', '대기 중인 초대 없음')
  );
}
async function suiteAction(a, id, el) {
  const r = state && (room($('#dialog')?.dataset.room) || currentRoom());
  switch (a) {
    case 'account':
      modal(
        '직원 계정',
        `<p>${h(my().name)} · ${h(state.name)}</p><p>아이디로 다른 기기에서도 내 대화에 접속합니다. 비밀번호 변경 시 다른 기기는 로그아웃됩니다.</p>${state.owner && !state.hosted ? '<small>관리자 계정을 등록하면 다음 앱 실행부터 로그인이 필요합니다. 이 Mac의 팀 전체에 적용됩니다.</small>' : ''}` +
          (state.login ? field('현재 비밀번호', 'previous', '', '', true, 256, 'password') : '') +
          accountFields() +
          (state.login ? line('logout', 'LogOut', '로그아웃') : ''),
        '저장',
        'account',
      );
      break;
    case 'logout':
      storeDrafts();
      stream?.close();
      await api('/logout', {});
      location.replace('/');
      break;
    case 'register':
      joinPage(true);
      break;
    case 'backup':
      el.disabled = true;
      try {
        await api('/backup', {});
        toast('백업을 저장했습니다.');
      } finally {
        el.disabled = false;
      }
      break;
    case 'invitations':
      modal('내 초대', inboxRooms());
      break;
    case 'accept':
    case 'decline': {
      const result = await change('respond', { id, accept: a === 'accept' });
      closeModal();
      if (result.room) go(result.room);
      break;
    }
    case 'alias': {
      const t = room(id);
      modal(
        '나에게 보이는 채널 이름',
        field('표시할 이름', 'name', state.prefs.aliases[id], t.original, false, 80) +
          cta('original', '원래 이름으로', id, ''),
        '저장',
        'alias',
      );
      editing = id;
      break;
    }
    case 'original':
      await change('alias', { room: id, name: '' });
      closeModal();
      break;
    case 'manage':
      manageRoom(id);
      break;
    case 'addPeer': {
      const t = room(id);
      const choices = state.members.filter((u) => !u.blocked && !u.sample && !t.users.includes(u.id));
      if (!choices.length) {
        toast('초대할 직원이 없습니다.');
        break;
      }
      modal(
        '동료 초대',
        pick(
          '직원',
          'id',
          choices.map((m) => [m.id, m.name]),
        ),
        '초대 보내기',
        'roomInvite',
      );
      editing = id;
      break;
    }
    case 'inviteFrom': {
      const options = state.rooms.filter((t) => t.private && t.canManage && !t.users.includes(id));
      if (!options.length) {
        toast('초대 가능한 비공개 채널이 없습니다.');
        break;
      }
      modal(
        '그룹방 초대하기',
        pick(
          '그룹방 선택',
          'room',
          options.map((t) => [t.id, title(t)]),
        ),
        '초대 보내기',
        'inviteFrom',
      );
      editing = id;
      break;
    }
    case 'visibility':
      confirmRoom(
        r,
        a,
        id,
        '채널 공개 범위',
        r.private
          ? '<p>기존 대화와 파일을 팀 전체에 공개합니다.</p>'
          : '<p>계속 참여할 멤버를 선택하세요. 개설자와 채널 관리자는 유지됩니다.</p>' +
              picker([r.owner, ...r.managers]),
      );
      break;
    case 'exclude':
    case 'manager':
    case 'cancelInvite':
    case 'closeRoom':
      confirmRoom(
        r,
        a === 'closeRoom' ? 'close' : a,
        id,
        {
          exclude: '멤버 제외',
          manager: '관리자 권한 변경',
          cancelInvite: '초대 취소',
          closeRoom: '채널 폐쇄',
        }[a],
        a === 'closeRoom'
          ? '<p>모든 참여자의 목록에서 사라지고 기존 대화와 파일에 접근할 수 없게 됩니다.</p>'
          : `<p>${h(title(r))} · ${h(named(id).name === '알 수 없음' ? '대기 중인 초대' : named(id).name)}</p>`,
      );
      break;
    case 'history': {
      const box = $('#feed'),
        before = box?.scrollHeight || 0;
      historyDepth += 80;
      await refresh();
      if ($('#feed') && !isBoard(currentRoom()))
        $('#feed').scrollTop += Math.max(0, $('#feed').scrollHeight - before);
      break;
    }
    case 'discard':
      outbox = outbox.filter((e) => e.nonce !== id);
      persistOutbox();
      render();
      break;
    case 'resend': {
      const pending = outbox.find((e) => e.nonce === id);
      if (!pending) break;
      el.disabled = true;
      try {
        await deliver(pending);
        await refresh();
      } finally {
        el.disabled = false;
      }
      break;
    }
    case 'retryUpload':
      if (id === current && failures[id]) await queueFiles(failures[id]);
      break;
    case 'close':
      if (!state) {
        location.replace('/');
        break;
      }
      closeModal();
      break;
    default:
      return false;
  }
  return true;
}
async function suiteSubmit(kind, form, b, users) {
  switch (kind) {
    case 'login':
      await api('/login', b);
      location.replace('/');
      return true;
    case 'account':
      await api('/account', b);
      await refresh();
      toast('직원 계정을 저장했습니다.');
      break;
    case 'join': {
      const token = (b.token || location.hash).split('#join=').at(-1).trim();
      await api('/join', { ...b, token });
      location.replace('/');
      return true;
    }
    case 'alias':
      await change(kind, { room: editing, name: b.name });
      break;
    case 'roomInvite':
    case 'inviteFrom':
      await change(
        'roomInvite',
        kind === 'inviteFrom' ? { room: b.room, id: editing } : { room: editing, id: b.id },
      );
      toast('초대를 보냈습니다.');
      break;
    case 'access': {
      const d = form.dataset;
      const r = room(d.room);
      await change('manage', {
        room: d.room,
        operation: d.operation,
        id: d.target,
        private: !r.private,
        users,
      });
      if (d.operation !== 'close' && room(d.room)?.canManage) {
        manageRoom(d.room);
        return true;
      }
      break;
    }
    default:
      return false;
  }
  closeModal();
  return true;
}
