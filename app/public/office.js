'use strict';
const departments = [
  '대표이사',
  '실장',
  '경영지원팀',
  '구매팀',
  '브랜드운영팀',
  '물류팀',
  '해외영업1팀',
  '해외영업2팀',
  '해외영업3팀',
  '폴란드지사',
  '베트남지사',
  '러시아지사',
  '관리계정',
];
const dept = (m) => m.department || '부서 미지정';
const staff = () => state.members.filter((m) => !m.sample && !m.blocked);
const recipients = () => staff().filter((m) => m.id !== state.me);
const bulkEligible = (m) =>
  !['대표', '대표님', '대표이사', '실장', '실장님'].includes(m.role?.trim()) &&
  !['대표이사', '실장'].includes(dept(m));
const unreadNotes = () => state.notes.filter((n) => n.to.includes(state.me) && !n.read.includes(state.me));
const noteQueue = [];
const activeTasks = () => state.prefs.personal.filter((x) => !x.done && x.remind && x.remind <= Date.now());
function departmentField(d) {
  return `<label>부서<input name="department" value="${h(d)}" maxlength="60" list="teamList"><datalist id="teamList">${departments.map((v) => `<option value="${v}"></option>`).join('')}</datalist></label>`;
}
const liveLabel = (m) => ({ online: '온라인', away: '자리 비움', offline: '오프라인' })[m.statusLive];
function profileExtras(u) {
  return (
    `<small>${liveLabel(u) || ''}</small><p>${[u.email, u.phone].filter(Boolean).map(h).join('<br>')}</p>` +
    (u.id !== state.me && !u.sample && !u.blocked
      ? `<div class="flex">${cta('newNote', '쪽지 보내기', u.id, '')}${cta('inviteFrom', '그룹방 초대하기', u.id, '')}</div>`
      : '')
  );
}
function directory() {
  modal(
    '조직도',
    `<input id="staffSearch" type="search" placeholder="이름, 부서, 직책 검색"><div class="org" id="tree"></div>`,
  );
  const list = $('#tree'),
    source = staff(),
    groups = [...new Set([...departments, ...source.map(dept)])];
  function paint(q = '') {
    const hits = source.filter((m) =>
      [m.name, dept(m), tr(dept(m)), m.role].join(' ').toLowerCase().includes(q.toLowerCase()),
    );
    const branch = (d) => {
      const team = hits.filter((m) => dept(m) === d);
      if (q && !team.length) return '';
      return `<details ${q || team.length ? 'open' : ''}><summary>${h(tr(d))} <small>${team.length}</small></summary>${team.map((m) => `<div class="teamrow">${avatar(m.id, 28, true)}<button class="staffLink" ${action('user', m.id)}>${h(m.name)}<small>${h(m.role)} · ${h(tr(liveLabel(m)))}</small></button>${m.id === state.me ? cta('room', tr('나와의 대화'), state.rooms.find((r) => r.kind === 'self').id, 'subtle') : btn('newNote', 'Mail', '쪽지 보내기', m.id) + btn('dm', 'MessagesSquare', '채팅하기', m.id)}</div>`).join('')}</details>`;
    };
    list.innerHTML = `<h3>${h(state.demo ? '주식회사 아네시' : state.name)} · ${h(tr(hits.length + '명'))}</h3>${branch('대표이사')}<div class="branch">${branch('실장')}<div class="branch">${groups
      .filter((d) => !['대표이사', '실장', '관리계정'].includes(d))
      .map(branch)
      .join('')}</div></div>${branch('관리계정')}`;
  }
  paint();
  $('#staffSearch').oninput = (e) => paint(e.target.value);
}
function mailbox(box = 'inbox') {
  noteTab = box;
  noteOpened = '';
  modal(
    '쪽지함',
    `<div class="flex">${cta('mail', '받은 쪽지', 'inbox', box === 'inbox' ? 'primary' : '')}${cta('mail', '보낸 쪽지', 'sent', box === 'sent' ? 'primary' : '')}${cta('newNote', '쪽지 쓰기', '', '')}</div><div id="notesList"></div>`,
  );
  noteList();
}
function noteList() {
  const list = $('#notesList');
  if (!list) return;
  list.innerHTML =
    state.notes
      .filter((n) => (noteTab === 'sent' ? n.from === state.me : n.to.includes(state.me)))
      .reverse()
      .map(
        (n) =>
          `<button class="result noteRow" ${action('viewNote', n.id)}><small>${h(noteTab === 'sent' ? n.to.map((x) => named(x).name).join(', ') : named(n.from).name)} · ${shortDate(n.time)} ${timeOf(n.time)}</small>
 <div class="cut">${!n.read.includes(state.me) && noteTab === 'inbox' ? '<b class="blue">안 읽음 · </b>' : ''}${h(n.text || n.files[0]?.name)}</div>${n.files.length ? '📎 ' + n.files.length : ''}</button>`,
      )
      .join('') || blank('Mail', noteTab === 'sent' ? '보낸 쪽지가 없습니다.' : '받은 쪽지가 없습니다.');
  if (state.olderNotes) list.innerHTML += cta('olderNotes', '이전 쪽지 더 보기', '', 'subtle');
}
function showNote(n) {
  if (!n) return;
  noteOpened = n.id;
  const mine = n.from === state.me;
  modal(
    mine ? '보낸 쪽지' : '받은 쪽지',
    `<strong>${h(named(n.from).name)} → ${h(n.to.map((x) => named(x).name).join(', '))}</strong><small>${dayOf(n.time)} ${timeOf(n.time)} ${mine ? ' · 읽음 ' + n.read.length + ' / ' + n.to.length : ''}</small><div class="msgtext">${rich(n.text)}</div>${n.files.map(tile).join('')}<div class="flex">${cta('mail', '쪽지함', mine ? 'sent' : 'inbox', '')}${!mine ? cta('noteReply', '답장하기', n.from) : ''}</div>`,
  );
  if (!mine && !n.read.includes(state.me)) api('/action', { action: 'readNote', id: n.id }).catch(report);
}
function newNote(id, reply = false) {
  const peers = recipients(),
    groups = [...new Set(peers.filter(bulkEligible).map(dept))];
  const chooser = `<div class="flex"><select id="bulk"><option value="">부서 목록</option><option value="*">전체 직원</option>${groups.map((g) => `<option value="${h(g)}">${h(tr(g))}</option>`).join('')}</select>${cta('uncheck', '선택 해제', '', 'subtle')}</div>
 <small>일괄 선택 시 본인과 대표·실장 직책은 제외됩니다. 개인별로 추가할 수 있습니다.</small>
 <input type="search" id="memberQuery" placeholder="이름, 부서, 직책 검색"><div class="pickers notePick">${peers.map((m) => `<label class="check" data-filtername="${h([m.name, dept(m), tr(dept(m)), m.role].join(' ').toLowerCase())}"><input type="checkbox" name="users" value="${m.id}" ${id === m.id ? 'checked' : ''}>${h(m.name)} <small>${h(tr(dept(m)))}</small></label>`).join('') || '<small>실제 팀원을 초대해 주세요.</small>'}</div>`;
  modal(
    reply ? '쪽지 답장' : '쪽지 쓰기',
    (reply ? `<b>${h(named(id).name)}</b><input hidden name="users" value="${id}">` : chooser) +
      area('쪽지 내용', 'text', '', false) +
      `<label>파일 첨부<input name="uploads" type="file" multiple></label><small>파일당 1GB · 최대 100개</small>`,
    reply ? '답장 보내기' : '쪽지 보내기',
    'note',
  );
  if ($('#bulk'))
    $('#bulk').onchange = (e) => {
      const team = e.target.value;
      document.querySelectorAll('.notePick input').forEach((input) => {
        const m = named(input.value);
        if (bulkEligible(m) && (team === '*' || dept(m) === team)) input.checked = true;
      });
    };
}
function officeMenu() {
  return (
    Plus.menu() +
    line('directory', 'Users', '조직도') +
    line('mail', 'Mail', '쪽지함') +
    line('personalList', 'SquareCheckBig', '내 할 일') +
    line('invitations', 'UserPlus', '내 초대') +
    line('mentions', 'AtSign', '내 멘션') +
    line('threads', 'MessageCircle', '안 읽은 답글') +
    line('draftList', 'Pencil', '작성 중인 답글') +
    line('assistant', 'Sparkles', 'AI 도우미') +
    `<a class="line" href="https://annecyworks.com/" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${icon('Globe', 17)}아네시 웍스 접속하기</a><hr>`
  );
}
function inboxSummary() {
  const links = [
    ['invitations', '내 초대', state.invitations.length],
    ['mail', '쪽지함', unreadNotes().length],
    ['mentions', '내 멘션', state.alerts.length],
    ['threads', '안 읽은 답글', state.threads.length],
    ['personalList', '내 할 일', activeTasks().length],
  ];
  return `<div class="inboxLinks">${links
    .filter((x) => x[2])
    .map(([a, label, n]) => `<button ${action(a)}>${label} <b>${n}</b></button>`)
    .join('')}</div>`;
}
function panelExtras() {
  const x = Plus.panelTools(panel);
  if (x) return x;
  if (panel === 'people')
    return `<div class="flex mini">${cta('directory', '조직도', '', '')}${cta('mail', '쪽지함', '', '')}</div>`;
  if (panel === 'tasks')
    return (
      line('assignTask', 'Users', '여러 담당자 지정') + line('personalList', 'SquareCheckBig', '내 할 일')
    );
  if (panel === 'alerts')
    return (
      line('noticeFeed', 'Bell', '알림센터') +
      line('mentions', 'AtSign', '내 멘션') +
      line('threads', 'MessageCircle', '안 읽은 답글') +
      line('invitations', 'UserPlus', '내 초대')
    );
  return '';
}
function messageList(type) {
  const map = {
    threads: '안 읽은 답글',
    mentions: '내 멘션',
    pins: '고정 목록',
    draftList: '작성 중인 답글',
  };
  const ids = {
    threads: state.threads,
    mentions: state.alerts,
    pins: currentRoom().pins,
    draftList: Object.keys(replyDrafts).filter((k) => replyDrafts[k]?.trim()),
  }[type];
  const rows = ids
    .map(message)
    .filter((m) => m && !m.deleted)
    .sort((a, b) => b.time - a.time);
  const filterable = type === 'mentions' || type === 'threads';
  const select =
    filterable && rows.length
      ? pick('대화방', 'roomFilter', [
          ['', '전체 대화방'],
          ...[...new Set(rows.map((m) => m.room))].map((id) => [id, title(room(id))]),
        ])
      : '';
  modal(
    map[type],
    select +
      (type === 'mentions' && rows.length ? cta('seenAll', '전부 읽기', String(rows[0].time), '') : '') +
      (rows
        .map(
          (m) =>
            `<div class="teamrow" data-room="${h(m.room)}"><button class="result noteRow" ${action(type === 'mentions' ? 'seenOne' : type === 'draftList' ? 'openDraft' : 'jump', m.id)}><small>${h(title(room(m.room)))} · ${h(named(m.author).name)} · ${shortDate(m.time)}</small><div class="cut">${h(type === 'draftList' ? replyDrafts[m.id] : m.text || m.files[0]?.name)}</div></button>${type === 'pins' ? btn('unpin', 'X', '고정 해제', m.id) : ''}</div>`,
        )
        .join('') || blank('Inbox', '표시할 항목이 없습니다.')) +
      (state.more && type === 'draftList' ? cta('draftMore', '이전 기록 더 보기', '', '') : ''),
  );
  const chooser = $('#dialog [name=roomFilter]');
  if (chooser)
    chooser.onchange = () =>
      document
        .querySelectorAll('#dialog .teamrow')
        .forEach((row) => (row.hidden = !!chooser.value && row.dataset.room !== chooser.value));
}
function personalList() {
  modal(
    '내 할 일',
    state.prefs.personal
      .slice()
      .sort((x, y) => Number(x.done) - Number(y.done) || (x.remind || Infinity) - (y.remind || Infinity))
      .map(
        (x) =>
          `<div class="teamrow"><button ${action('personalToggle', x.source)} class="tick" aria-label="${x.done ? '다시 열기' : '완료'}">${x.done ? '✓' : '○'}</button><button class="staffLink ${x.done ? 'complete' : ''}" ${action('jump', x.source)}>${h(x.title)}<small>${x.remind ? fmt(x.remind, { dateStyle: 'short', timeStyle: 'short' }) : '원문 보기'}</small></button>
  ${x.done ? '' : btn('personal', 'Pencil', '할 일 수정', x.source)}${btn('personalRemove', 'Trash2', '삭제하기', x.source)}</div>`,
      )
      .join('') || blank('SquareCheckBig', '메시지나 댓글의 더보기에서 내 할 일에 추가하세요.'),
  );
}
function personalEditor(id) {
  const m = message(id),
    x = state.prefs.personal.find((x) => x.source === id);
  if (x?.done) {
    personalList();
    return;
  }
  modal(
    '내 할 일',
    field(
      '할 일',
      'title',
      x?.title || (m.title || m.text || m.files[0]?.name || '').slice(0, 160),
      '',
      true,
      160,
    ) +
      field('알림 시간', 'remind', x?.remind ? isoLocal(x.remind) : '', '', false, 80, 'datetime-local') +
      `<div class="flex">${cta('timePreset', '1시간 후', 'hour', 'subtle')}${cta('timePreset', '내일 오전 9시', 'tomorrow', 'subtle')}${cta('timePreset', '알림 해제', '', 'subtle')}</div><small>나만 볼 수 있습니다. 앱을 닫으면 다음 접속 시 확인합니다.</small>`,
    '저장',
    'personal',
  );
  editing = id;
}
async function officeAction(a, id, el) {
  switch (a) {
    case 'olderNotes':
      mailDepth += 30;
      await refresh();
      noteList();
      break;
    case 'directory':
      directory();
      break;
    case 'mail':
      mailbox(id || 'inbox');
      break;
    case 'viewNote':
      showNote(state.notes.find((n) => n.id === id));
      break;
    case 'newNote':
    case 'noteReply':
      newNote(id, a === 'noteReply');
      break;
    case 'uncheck':
      document.querySelectorAll('.notePick input').forEach((c) => (c.checked = false));
      $('#bulk').value = '';
      break;
    case 'threads':
    case 'mentions':
    case 'pins':
    case 'draftList':
      messageList(a);
      break;
    case 'draftMore':
      historyDepth += 80;
      await refresh();
      messageList('draftList');
      break;
    case 'openDraft':
      jump(id);
      openPanel('thread', {}, id);
      break;
    case 'seenAll':
      await change('readMentions', { id: 'all', through: Number(id) });
      messageList('mentions');
      break;
    case 'seenOne':
      await change('readMentions', { id });
      jump(id);
      break;
    case 'unpin':
      await change('pin', { id });
      messageList('pins');
      break;
    case 'personalList':
      personalList();
      break;
    case 'personal':
      personalEditor(id);
      break;
    case 'timePreset': {
      const d = new Date();
      if (id === 'tomorrow') {
        d.setDate(d.getDate() + 1);
        d.setHours(9, 0, 0, 0);
      } else d.setHours(d.getHours() + 1);
      $('#dialog [name=remind]').value = id ? isoLocal(d) : '';
      break;
    }
    case 'personalToggle':
      await change(a, { id });
      personalList();
      break;
    case 'personalRemove':
      confirmBox('personalDelete', '삭제하기', '내 할 일에서 삭제할까요?', id);
      break;
    case 'hide':
      confirmBox(
        'hide',
        '나에게서만 삭제',
        '내 화면과 검색에서 숨깁니다. 다른 멤버의 대화는 유지됩니다.',
        id,
      );
      break;
    default:
      return false;
  }
  return true;
}
async function officeSubmit(kind, form, b, users) {
  const id = editing;
  switch (kind) {
    case 'note': {
      const originals = [...form.querySelector('[name=uploads]').files];
      if (!users.length || (!b.text.trim() && !originals.length))
        throw Error('받는 직원과 쪽지 내용을 확인하세요.');
      if (
        users.length > 1 &&
        !confirm(users.length + (uiLocale === 'ko' ? '' : ' ') + tr('명에게 쪽지를 보낼까요?'))
      )
        return true;
      const files = (form.uploaded ??= await uploadFiles(originals, true));
      await change('note', {
        nonce: (form.dataset.nonce ??= tokenId()),
        text: b.text,
        to: users,
        files: files.map((f) => f.id),
      });
      mailbox('sent');
      toast('쪽지를 보냈습니다.');
      return true;
    }
    case 'hide':
    case 'personalDelete':
      await change(kind, { id });
      break;
    case 'personal':
      await change('personal', { id, title: b.title, remind: b.remind ? +new Date(b.remind) : 0 });
      break;
    default:
      return false;
  }
  closeModal();
  if (kind.startsWith('personal')) personalList();
  return true;
}
function officeRefresh() {
  noteList();
  if ($('#dialog')?.getAttribute('aria-label') === '내 초대') $('#dialog .inner').innerHTML = inboxRooms();
  nextNote();
}
function nextNote() {
  if (!state || $('#dialog') || !noteQueue.length || !allowed()) return;
  const id = noteQueue.shift(),
    n = unreadNotes().find((n) => n.id === id);
  if (n) showNote(n);
}
