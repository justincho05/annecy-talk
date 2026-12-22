'use strict';
const languages = {
  ko: '한국어',
  en: 'English',
  vi: 'Tiếng Việt',
  ru: 'Русский',
  fr: 'Français',
  pl: 'Polski',
  ja: '日本語',
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  es: 'Español',
  de: 'Deutsch',
  pt: 'Português',
  th: 'ไทย',
  id: 'Bahasa Indonesia',
  uk: 'Українська',
  ar: 'العربية',
  it: 'Italiano',
  tr: 'Türkçe',
  mn: 'Монгол',
  uz: 'Oʻzbekcha',
  ne: 'नेपाली',
  hi: 'हिन्दी',
  tl: 'Filipino',
};
let uiLocale = 'ko',
  languageTarget = 'ko',
  dictionary = {};
const equivalents = {
  멤버: '동료',
  북마크: '저장한 메시지',
  더보기: '더 보기',
  토픽: '채널',
  환경설정: '설정',
  '대화방 검색': '대화 검색',
  '내 프로필': '내 프로필 수정',
  '팀 멤버': '직원 목록',
  채팅: '대화',
  '멤버 초대': '동료 초대',
  '전체 대화방': '전체',
  '모든 멤버': '전체 직원',
  채팅하기: '1:1 대화하기',
  전송: '보내기',
  '새 채팅': '새 개인 메시지',
  본문: '내용',
  '토픽 이름': '채널 이름',
  '새 토픽 만들기': '채널 만들기',
  '통합 검색': '메시지 검색',
  즐겨찾기: '즐겨찾기 채널',
  '새 메시지 알림': '모든 새 메시지',
  직책: '직무',
  댓글: '답글',
  '댓글 보내기': '답장 보내기',
  '파일 보기': '사진 및 파일',
  '파일 첨부': '사진·파일 첨부',
  전부: '전체',
  '텍스트 복사': '메시지 복사',
  '대화방 목록': '대화 목록 열기',
  '새 팀 만들기': '팀 워크스페이스',
  '공지 등록': '고정',
  '공지 해제': '고정 해제',
  '멤버 언급': '멘션할 참여자',
  '검색어 입력': '메시지 검색어',
  '인용 답장': '메시지에 답장',
  알림: '알림 설정',
  '알림 해제': '알림 끄기',
  '모든 할 일': '할 일',
  '내 글': '내가 쓴 메시지만',
  '이전 기록 더 보기': '더 보기',
  '이전 메시지 더 보기': '더 보기',
  '토픽 추가': '채널 만들기',
  '댓글 쓰기': '답글 작성',
  '메시지 입력': '메시지 작성',
  '채팅 시작': '1:1 대화하기',
  '기본 알림 설정 따르기': '기본 알림',
  '동료 초대하기': '동료 초대',
  '현재 공지 보기': '고정 메시지',
  '표시할 항목이 없습니다.': '검색 결과가 없습니다.',
  '입력 중…': '{0}님이 입력 중…',

  '컴퓨터 알림 켜기': '시스템 알림 켜기',
  '전체 검색': '메시지 검색',
  '대화방 알림': '이 대화 알림',
  '대화방 멤버': '직원 목록',
  '이름, 부서, 직책으로 검색': '이름, 부서, 직책 검색',
  '삭제된 메시지입니다.': '삭제한 메시지입니다.',

  '채팅 보기': '대화',
  '보드 보기': '게시판',
  '내용을 입력하세요': '메시지 작성',
  '이름을 입력하세요': '이름',
  '전체 팀원': '전체 직원',
};
function weekdays() {
  const day = new Intl.DateTimeFormat(uiLocale, { weekday: 'short' });
  return Array.from({ length: 7 }, (_, i) => day.format(new Date(2023, 0, 1 + i)));
}
function tr(s) {
  if (uiLocale === 'ko') return s;
  if (!Object.hasOwn(dictionary, s)) {
    const shortcut = s.match(/^(⌘ [JKF]|Esc)　(.+)$/);
    if (shortcut) return shortcut[1] + '　' + tr(shortcut[2]);
    const team = s.match(/^해외영업([123])팀$/);
    if (team) return tr('해외영업') + ' ' + team[1];
    const count = s.match(/^(\d+)명$/);
    if (count && dictionary['{0}명']) return dictionary['{0}명'].replace('{0}', count[1]);
    const number = s.match(/^(.*?)(\d+)(명|개|건)?$/);
    if (number && number[1].trim()) {
      const label = number[1].trim();
      if (Object.hasOwn(dictionary, label) || Object.hasOwn(equivalents, label))
        return tr(label) + ' ' + number[2];
    }
    if (s.includes(' · ')) return s.split(' · ').map(tr).join(' · ');
  }
  const value = Object.hasOwn(dictionary, s) ? dictionary[s] : dictionary[equivalents[s]];
  return typeof value === 'string' ? value.replace('{0}', '') : s;
}
function translateNode(node) {
  if (uiLocale === 'ko') return;
  if (node.nodeType === 3) {
    const el = node.parentElement,
      v = node.data.trim();
    if (
      !v ||
      !el ||
      el.closest('select[name=language]') ||
      el.closest(
        '.noTranslate,.staffLink,.profile p,.destination,.info h3,.info p,.chip,.msgtext,.translation,.excerpt,.org .staffLink,.roomtitle,.filetile,.teamrow .staffLink,#tree summary,.aiResult,.msgbody h3,.profile h2,.teamname,.check .avatar,.meta button,.ballots,.noteRow,textarea,[data-do="room"],[data-do="user"],.pinned .cut,.poll button span,[data-filtername]',
      )
    )
      return;
    if (!/[가-힣]/.test(v)) return;
    const next = tr(v);
    if (next !== v) node.data = node.data.replace(v, () => next);
    return;
  }
  if (node.nodeType !== 1 || node.matches('script,style,svg')) return;
  for (const k of ['title', 'aria-label', 'placeholder']) {
    const v = node.getAttribute(k);
    if (!v) continue;
    if (node.id === 'text' && k === 'placeholder') node.setAttribute(k, tr('메시지 보내기'));
    else if (!node.matches('[data-do=room],[data-filtername]') && tr(v) !== v) node.setAttribute(k, tr(v));
  }
  for (const c of node.childNodes) translateNode(c);
}
const observer = new MutationObserver((batch) => {
  if (uiLocale !== 'ko') for (const e of batch) for (const n of e.addedNodes) translateNode(n);
});
observer.observe(document.body, { childList: true, subtree: true });
async function setLanguage(code) {
  if (code === languageTarget || !Object.hasOwn(languages, code)) return;
  languageTarget = code;
  try {
    const dict = code === 'ko' ? {} : await (await fetch('/locales/' + code + '.json')).json();
    if (code !== languageTarget) return;
    dictionary = dict;
    uiLocale = code;
    document.documentElement.lang = code;
    document.documentElement.classList.toggle('rtlText', code === 'ar');
    const desktop = window.annecyWindows || window.webkit?.messageHandlers;
    desktop?.locale?.postMessage(code);
    if (state) render();
    translateNode($('#overlay'));
  } catch {
    if (code !== languageTarget) return;
    languageTarget = uiLocale;
    toast('언어 파일을 불러올 수 없습니다.');
  }
}
const textCache = new Map(),
  waiting = new Set(),
  failed = new Set(),
  expanded = new Set();
const textKey = (m) =>
  JSON.stringify([state.team, state.me, state.ai.chat, state.prefs.language, m.id, m.title, m.text]);
let translating = false;
function translatingRoom() {
  return (
    !!state?.ai?.chat &&
    !state.prefs.translationOff &&
    ((state.prefs.auto && state.prefs.provider === state.ai.chat) ||
      (state.ai.localChat && currentRoom()?.translate))
  );
}
function translated(m) {
  if (!translatingRoom()) return '';
  const key = textKey(m),
    value = textCache.get(key);
  if (failed.has(key)) return cta('retryTranslate', tr('번역 다시 시도'), m.id, 'subtle');
  if (!value || value === [m.title, m.text].filter(Boolean).join('\n')) return '';
  return `<div class="translation"><p>${h(value)}</p>${cta('originalText', tr(expanded.has(key) ? '원문 닫기' : '원문 보기'), m.id, 'subtle')}</div>`;
}
const translationObserver = new IntersectionObserver((items) => {
  for (const e of items) if (e.isIntersecting && e.target.isConnected) waiting.add(e.target.dataset.source);
  if (waiting.size) void processTranslations();
});
function observeTranslations() {
  translationObserver.disconnect();
  waiting.clear();
  if (!translatingRoom() || document.hidden) return;
  document.querySelectorAll('article.message').forEach((el) => {
    const m = message(el.id.replace(/^(msg|detail)-/, ''));
    if (!m || m.deleted || m.noticeOnly || m.room !== current || !(m.text || m.title)) return;
    const key = textKey(m);
    el.dataset.source = m.id;
    if (el.querySelector('.translation') && !expanded.has(key)) el.classList.add('translated');
    if (!textCache.has(key) && !failed.has(key)) translationObserver.observe(el);
  });
}
async function processTranslations() {
  if (translating || !waiting.size || document.hidden || !translatingRoom()) return;
  const batch = [];
  let length = 0;
  for (const id of [...waiting]) {
    const m = message(id);
    if (!m || m.room !== current || textCache.has(textKey(m)) || failed.has(textKey(m))) {
      waiting.delete(id);
      continue;
    }
    if (
      batch.length >= 8 ||
      (batch.length && length + (m.text || '').length > (state.ai.localChat ? 1200 : 35000))
    )
      break;
    waiting.delete(id);
    batch.push([m.id, textKey(m)]);
    length += (m.text || '').length;
  }
  if (!batch.length) return;
  translating = true;
  const progress = [];
  // A reply can arrive after a language switch, edit, deletion or account change.
  const stillCurrent = (id, key) => {
    const m = state && message(id);
    return m && !m.deleted && m.room === current && translatingRoom() && textKey(m) === key;
  };
  for (const [id] of batch)
    for (const prefix of ['msg-', 'detail-']) {
      const body = document.getElementById(prefix + id)?.querySelector('.msgbody');
      if (!body) continue;
      const info = document.createElement('small');
      info.className = 'modelProgress';
      info.textContent = tr('번역 중…');
      body.append(info);
      progress.push(info);
    }
  try {
    const res = await api('/ai', {
      kind: 'translate',
      room: current,
      language: state.prefs.language,
      ids: batch.map((x) => x[0]),
      provider: state.ai.chat,
    });
    for (const [id, key] of batch) {
      if (!stillCurrent(id, key)) continue;
      const value = res.items.find((x) => x.id === id)?.text;
      if (value?.trim()) textCache.set(key, value);
      else failed.add(key);
    }
  } catch {
    for (const [id, key] of batch) if (stillCurrent(id, key)) failed.add(key);
  } finally {
    progress.forEach((node) => node.remove());
    translating = false;
    if (state && !composing) render();
    if (waiting.size) setTimeout(processTranslations, 500);
  }
}
let turns = [],
  answers = [],
  summaryQuery;
async function loadSource(id) {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) return;
  focusedSource = id;
  await refresh();
}
function assistantMenu() {
  modal(
    'AI 도우미',
    line('language', 'Globe', '언어 및 번역') +
      line('summary', 'FileText', '대화 요약') +
      line('webSearch', 'Search', 'AI 검색') +
      `<small>${state.ai.chat ? h(state.ai.chat) : tr('번역 모델 미연결')}</small>`,
  );
}
function languageMenu() {
  modal(
    '언어 및 번역',
    pick('내 언어', 'language', Object.entries(languages), state.prefs.language) +
      `<label class="check"><input name="auto" type="checkbox" ${state.prefs.auto && state.prefs.provider === state.ai.chat ? 'checked' : ''} ${state.ai.chat ? '' : 'disabled'}>자동 번역</label><p>${state.ai.localChat ? '<b>' + h(tr('로컬 번역')) + '</b> · Qwen3<br>' + h(tr('표시 중인 대화와 댓글만 번역합니다.')) : state.ai.chat ? h(tr('자동 번역을 켜면 표시된 메시지와 댓글을 선택한 번역 서비스로 전송합니다.')) + ' · ' + h(state.ai.chat) : '메뉴는 모델 없이 전환됩니다. 메시지 번역은 관리자가 모델을 연결해야 합니다.'}</p>`,
    '저장',
    'language',
  );
  const { language, auto } = $('#dialog').elements;
  language.onchange = () => {
    if (!auto.disabled) auto.checked = true;
  };
}
function summaryMenu() {
  const today = ymd(Date.now()),
    unread = state.messages.some(
      (m) =>
        m.room === current &&
        !m.deleted &&
        !m.parent &&
        m.author !== state.me &&
        m.time <= enteredAt[current] &&
        m.time > ((boardMessage(m) ? initialBoards : initialReads)[current] || 0),
    );
  modal(
    '대화 요약',
    pick(
      '요약 범위',
      'period',
      [
        ['unread', '안 읽은 메시지'],
        ['today', '오늘'],
        ['week', '최근 7일'],
        ['range', '기간 선택'],
      ],
      unread ? 'unread' : 'today',
    ) +
      `<div class="flex" id="dates" hidden>${field('시작일', 'from', today, '', true, 20, 'date')}${field('종료일', 'to', today, '', true, 20, 'date')}</div><p>안 읽은 메시지는 방에 들어온 시점 기준이며, 기간 요약은 답글을 포함합니다. 첨부파일 내용은 제외됩니다.</p>` +
      (state.ai.chat
        ? checkBox(
            'external',
            state.ai.localChat
              ? h(tr('AI 요약')) + ' · Qwen3'
              : h(tr('AI 요약 · 작성자와 원문을')) + ' ' + h(state.ai.chat) + ' ' + h(tr('에 전송')),
            false,
          )
        : '<small>기본 요약 · 이 서버에서 주요 문장을 분류합니다.</small>') +
      '<div id="digest"></div>',
    '요약하기',
    'digest',
  );
  $('#dialog [name=period]').onchange = (e) => ($('#dates').hidden = e.target.value !== 'range');
}
async function summarize(offset) {
  const target = $('#digest');
  if (!target) return;
  const loader = document.createElement('small');
  loader.textContent = tr('대화를 요약하는 중…');
  target.append(loader);
  let page;
  try {
    page = await api('/ai', { ...summaryQuery, offset });
  } finally {
    loader.remove();
  }
  if (!target.isConnected) return;
  target.innerHTML =
    `<small>${page.count}${uiLocale === 'ko' ? '개' : ''} · ${h(tr(summaryQuery.provider ? 'AI 요약' : '기본 요약'))}</small>` +
    page.items
      .map(
        (i) =>
          `<button class="result noteRow" ${action('source', i.source)}><b>${h(tr(i.group))}</b><div class="aiResult">${h(i.text)}</div><small>${tr('원문 보기')} ↗</small></button>`,
      )
      .join('') +
    (page.next ? cta('nextSummary', '다음 메시지 요약', page.next, '') : '') +
    cta('askRoom', '이 방에서 후속 질문', summaryQuery.room, 'subtle');
}
function webMenu() {
  modal(
    'AI 검색',
    `<p>${state.ai.localSearch ? '<b>Qwen3 · Wikipedia · Google News</b><br>' + h(tr('검색어만 외부 검색 서비스에 전송합니다.')) + ' ' + h(tr('회사 대화는 공유하지 않습니다.')) : state.ai.web ? h(tr('질문과 이 창의 최근 대화를')) + ' ' + h(state.ai.web) + ' ' + h(tr('에 전송합니다. 회사 채팅은 자동으로 읽지 않습니다.')) : '웹 검색 제공자가 연결되지 않았습니다. 관리자에게 연결 설정을 요청하세요.'}</p><div id="answerList"></div><small id="searchBusy" role="status"></small>` +
      (state.ai.web
        ? area('질문이나 링크를 입력하세요', 'question') + cta('newSearch', '새 대화', '', 'subtle')
        : ''),
    state.ai.web ? '보내기' : '',
    'web',
  );
  renderAnswers();
}
function sourceLinks(a) {
  const links = a.sources.map(
    (x, i) =>
      `<a href="${h(x.url)}" target="_blank" rel="noopener noreferrer">[${i + 1}] ${h(x.title)} ↗</a>`,
  );
  if (!a.query || links.length < 2) return links.join('<br>');
  const chosen = links.findIndex((_, i) => a.answer.includes('[' + (i + 1) + ']'));
  const primary = links.splice(Math.max(0, chosen), 1)[0];
  return (
    primary +
    `<details><summary>${h(tr('더 보기'))} · ${links.length}</summary>${links.join('<br>')}</details>`
  );
}
function renderAnswers() {
  const box = $('#answerList');
  if (!box) return;
  box.innerHTML = answers
    .map(
      (a) =>
        `<section class="aiResult"><b>${h(a.question)}</b><p class="msgtext">${a.query ? h(a.answer) : rich(a.answer)}</p>${sourceLinks(a)}</section>`,
    )
    .join('');
  box.scrollTop = box.scrollHeight;
}
async function assistantAction(a, id, el) {
  switch (a) {
    case 'language':
      languageMenu();
      break;
    case 'assistant':
      assistantMenu();
      break;
    case 'summary':
      summaryMenu();
      break;
    case 'webSearch':
      webMenu();
      break;
    case 'newSearch':
      turns = [];
      answers = [];
      webMenu();
      break;
    case 'nextSummary':
      await summarize(Number(id));
      break;
    case 'source':
      if (!message(id) && state.more) {
        await loadSource(id);
      }
      if (!message(id)) {
        toast('원문을 찾지 못했습니다.');
        break;
      }
      jump(id);
      break;
    case 'originalText': {
      const key = textKey(message(id));
      if (expanded.has(key)) expanded.delete(key);
      else expanded.add(key);
      render();
      break;
    }
    case 'retryTranslate':
      failed.delete(textKey(message(id)));
      render();
      break;
    default:
      return false;
  }
  return true;
}
async function assistantSubmit(kind, form, b) {
  if (kind === 'language') {
    const choice = { language: b.language };
    if (state.ai.chat) Object.assign(choice, { auto: !!b.auto, provider: state.ai.chat });
    await change('language', choice);
    closeModal();
    return true;
  }
  if (kind === 'digest') {
    let from = new Date(),
      end = new Date();
    from.setHours(0, 0, 0, 0);
    if (b.period === 'week') from.setDate(from.getDate() - 6);
    if (b.period === 'range') {
      from = new Date(b.from + 'T00:00:00');
      end = new Date(b.to + 'T23:59:59.999');
    }
    const unread = b.period === 'unread';
    summaryQuery = {
      kind: 'summary',
      room: current,
      from: unread ? (initialReads[current] || 0) + 1 : +from,
      to: unread ? enteredAt[current] : +end,
      boardFrom: unread ? (initialBoards[current] || 0) + 1 : null,
      unread,
      provider: b.external ? state.ai.chat : '',
    };
    await summarize(0);
    return true;
  }
  if (kind === 'web') {
    const list = [...turns.slice(-12), b.question.trim()];
    if (!list.at(-1) || form.dataset.working) return true;
    form.dataset.working = 'yes';
    const busy = form.querySelector('#searchBusy');
    busy.textContent = tr('검색 중…');
    form.elements.question.readOnly = true;
    try {
      const res = await api('/ai', { kind: 'search', turns: list, provider: state.ai.web });
      if (!form.isConnected) return true;
      turns = [...list, res.answer];
      answers.push({ ...res, question: b.question });
      form.elements.question.value = '';
      renderAnswers();
    } finally {
      delete form.dataset.working;
      form.elements.question.readOnly = false;
      busy.textContent = '';
    }
    return true;
  }
  return false;
}
const enteredAt = {},
  initialBoards = {};
function enterRoom(id) {
  initialReads[id] = state.prefs.reads[id] || 0;
  initialBoards[id] = state.prefs.boardReads[id] || 0;
  enteredAt[id] = Date.now();
}
