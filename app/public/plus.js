'use strict';
// Keep dialogs in the existing overlay. Each form owns its submit callback.
const Plus = (() => {
  const forms = new WeakMap(),
    actions = new Map();
  const on = (name, fn) => actions.set(name, fn);
  function show(name, html, fn, save = '저장', wide = true) {
    modal(name, html, fn ? save : '', 'plus', wide);
    const f = $('#dialog');
    f.classList.add('extension');
    if (fn) forms.set(f, fn);
    return f;
  }
  async function submit(form) {
    const data = new FormData(form);
    await forms.get(form)?.(Object.fromEntries(data), (key) => data.getAll(key), form);
  }
  async function act(el) {
    const { do: a, id } = el.dataset;
    if (!actions.has(a)) return false;
    await actions.get(a)(id, el);
    return true;
  }
  const button = (key, label, id = '', cls = 'subtle') => cta(key, label, id, cls);
  const bits = (...rows) => '<div class="xrow">' + rows.join('') + '</div>';
  const list = (values, name, active = []) =>
    '<div class="xlist">' +
    values
      .map(
        ([key, label]) =>
          `<label class="check"><input type="checkbox" name="${name}" value="${h(key)}" ${active.includes(key) ? 'checked' : ''}>${h(label)}</label>`,
      )
      .join('') +
    '</div>';
  const people = (ids = state.members.map((m) => m.id)) =>
    ids.filter((id) => !named(id).blocked).map((id) => [id, named(id).name]);
  const rooms = (fn = () => true) => state.rooms.filter(fn).map((r) => [r.id, roomLabel(r)]);
  const time = (t) => (t ? new Date(t).toLocaleString(uiLocale) : '');
  const hint = (s) => '<p class="xhint">' + h(s) + '</p>';
  const notify = async (a, b = {}, next) => {
    const res = await change(a, b);
    if (next) await next(res);
    else closeModal();
    return res;
  };
  const ok = (msg) => window.confirm(tr(msg));
  const security = (op, b = {}) => api('/security', { op, ...b });
  const history = (rows) =>
    rows
      .map(
        (x) =>
          `<p>${h(time(x.time))} · ${h(named(x.user).name)} · ${h(x.event)}<br><small>${h(x.address)}　${h(x.detail)}</small></p>`,
      )
      .join('') || hint('기록이 없습니다.');
  function adminMenu() {
    return bits(
      button('dashboard', '사용 현황'),
      button('employees', '멤버와 권한'),
      state.teamOwner ? button('control', '보안 정책') : '',
      button('audit', '감사 기록'),
      button('hooks', '연동 관리'),
      button('supportDesk', '문의함'),
    );
  }
  on('dashboard', async () => {
    const { usage, people: members, admins } = await api('/admin', {});
    const n = members.filter((m) => !named(m.id).blocked);
    show(
      '관리자 메뉴',
      adminMenu() +
        `<div class="stats">${[
          ['활성 멤버', n.length],
          ['준회원', n.filter((m) => named(m.id).guest).length],
          ['팀 관리', admins.length + 1],
          ['첨부 용량', sizeText(usage.reduce((v, r) => v + r.bytes, 0))],
        ]
          .map(([label, val]) => '<div>' + label + '<b>' + val + '</b></div>')
          .join('')}</div>` +
        '<h3>멤버별 사용량</h3>' +
        members
          .map((m) => {
            const files = usage.find((x) => x.author === m.id);
            return bits(
              '<b>' + h(named(m.id).name) + '</b>',
              m.posts + (uiLocale === 'ko' ? '개 글' : ' ' + h(tr('개 글'))),
              (files?.count || 0) + (uiLocale === 'ko' ? '개 파일' : ' ' + h(tr('개 파일'))),
              sizeText(files?.bytes || 0),
              m.otp ? '2단계 인증' : '',
            );
          })
          .join('') +
        hint('파일 용량은 서버에 저장된 원본 기준입니다. 백업과 데이터베이스 여유 공간은 제외합니다.'),
    );
  });
  on('audit', async () => {
    const { audit } = await api('/admin', {});
    const f = show(
      '감사 기록',
      adminMenu() +
        field('멤버·작업·파일명', 'q', '', '검색', false) +
        button('csv', '현재 결과 CSV 저장') +
        '<div class="xlog"></div>',
    );
    function search() {
      const q = f.elements.q.value.trim().toLowerCase();
      f.rows = audit.filter((x) =>
        [named(x.user).name, x.event, x.detail, x.address].join(' ').toLowerCase().includes(q),
      );
      f.querySelector('.xlog').innerHTML = history(f.rows.slice(0, 200));
    }
    f.oninput = search;
    search();
  });
  function saveFile(name, body, type) {
    const url = URL.createObjectURL(new Blob([body], { type })),
      a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  on('csv', () => {
    const csv = [
      ['시각', '멤버', '작업', '내용', 'IP'],
      ...$('#dialog').rows.map((x) => [time(x.time), named(x.user).name, x.event, x.detail, x.address]),
    ];
    saveFile(
      'Annecy-audit.csv',
      '\ufeff' +
        csv
          .map((row) =>
            row
              .map(
                (v) =>
                  '"' +
                  String(v || '')
                    .replace(/^\s*[=+@-]/, "'$&")
                    .replace(/"/g, '""') +
                  '"',
              )
              .join(','),
          )
          .join('\r\n'),
      'text/csv',
    );
  });
  on('employees', async () => {
    const { people, admins, admin } = await api('/admin', {});
    show(
      '멤버와 권한',
      adminMenu() +
        button('teamInvite', '멤버 초대') +
        people
          .map(({ id, account, otp }) => {
            const m = named(id);
            const role = m.retired
              ? '퇴사'
              : m.blocked
                ? '휴직'
                : id === admin
                  ? '팀 소유자'
                  : admins.includes(id)
                    ? '관리자'
                    : m.guest
                      ? '준회원'
                      : '직원';
            return bits(
              '<b>' + h(m.name) + '</b>',
              role,
              account ? '계정 등록' : '계정 미등록',
              otp ? 'OTP' : '',
              !m.retired ? button('orgEdit', '소속·직책', id) : '',
              id !== 'me' && id !== admin && id !== state.me && !m.retired
                ? button('memberOps', '관리', id)
                : '',
            );
          })
          .join('') +
        hint('팀 소유권과 서버 운영 권한은 분리됩니다. 서버 운영 계정은 서버 백업과 네트워크를 관리합니다.'),
    );
  });
  on('memberOps', (id) => {
    const m = named(id);
    show(
      '멤버 관리 · ' + m.name,
      pick('처리', 'op', [
        ...(m.blocked ? [['resume', '복직']] : [['pause', '휴직 및 접근 차단']]),
        ['retire', '퇴사 처리'],
        ...(state.teamOwner && !m.blocked
          ? m.guest
            ? [['staff', '정회원 전환']]
            : [
                ['admin', '팀 관리자 지정 또는 해제'],
                ['transfer', '팀 소유권 이양'],
              ]
          : []),
      ]) +
        field('소유권 이양 시 팀 이름을 입력하세요', 'confirm', '', '', false) +
        hint(
          '휴직·퇴사 시 접속 및 예약이 취소되고 대화방에서 제외됩니다. 복직 후 방에 다시 초대하세요. 퇴사는 취소할 수 없습니다.',
        ),
      async (b) => {
        if (ok(m.name + ' 멤버의 권한을 변경할까요?'))
          await notify('admin', { ...b, id }, () =>
            state.admin ? actions.get('employees')() : closeModal(),
          );
      },
      '처리',
    );
  });
  on('control', async () => {
    const { policy: p } = await api('/admin', {});
    show(
      '보안 정책',
      adminMenu() +
        pick(
          '초대 권한',
          'invite',
          [
            ['owner', '팀 소유자'],
            ['admins', '관리자 이상'],
            ['staff', '정회원 이상'],
          ],
          p.invite,
        ) +
        pick(
          '수신 확인',
          'receipts',
          [
            ['off', '표시하지 않음'],
            ['author', '작성자만'],
            ['room', '대화방 참여자'],
          ],
          p.receipts,
        ) +
        bits(checkBox('requireOtp', '팀 2단계 인증 필수', p.requireOtp), button('security', '내 인증 관리')) +
        field('암호 만료 주기 (일, 0은 무제한)', 'expiry', p.expiry, '', true, 5, 'number') +
        field('로그인 허용 IP / CIDR (쉼표 구분, 빈 값은 전체)', 'network', p.network, '', false, 1800) +
        hint('로그인 IP 제한 예외 멤버') +
        list(
          people().filter(([k]) => !named(k).guest && !named(k).sample),
          'except',
          p.except,
        ) +
        bits(
          field('수정 허용 (분)', 'edit', p.edit, '', true, 6, 'number'),
          field('삭제 허용 (분)', 'remove', p.remove, '', true, 6, 'number'),
        ) +
        hint('수정·삭제 기간에 0을 입력하면 시간 제한을 해제합니다.') +
        pick(
          '파일 다운로드',
          'download',
          [
            ['all', '전체'],
            ['staff', '정회원 이상'],
            ['admin', '관리자만'],
          ],
          p.download,
        ) +
        field('다운로드 허용 IP / CIDR', 'fileNetwork', p.fileNetwork, '', false, 1800) +
        checkBox('mobileDownload', '모바일 브라우저에서 다운로드 허용', p.mobileDownload) +
        checkBox('preview', '일반 멤버 미리보기 허용', p.preview) +
        checkBox('mark', '화면에 사용자 워터마크 표시', p.mark) +
        checkBox('external', '만료되는 외부 파일 링크 허용', p.external) +
        hint('관리자는 파일 제한 예외입니다. 미리보기는 원본 복사를 완전히 차단하지 못합니다.'),
      (b, all) =>
        notify('policy', {
          ...b,
          except: all('except'),
          ...Object.fromEntries(
            ['mobileDownload', 'requireOtp', 'preview', 'mark', 'external'].map((k) => [k, !!b[k]]),
          ),
        }),
    );
  });
  on('teamInvite', () => {
    show(
      '멤버 초대',
      pick(
        '역할',
        'guest',
        [
          ['', '정회원'],
          ['1', '준회원 · 선택한 방에만 참여'],
        ],
        '',
      ) +
        hint('준회원은 최대 5개 토픽에 참여하며 먼저 대화를 시작할 수 없습니다.') +
        list(
          rooms((r) => r.canManage && !r.archived),
          'rooms',
        ) +
        field('메일로도 초대하기 (선택, SMTP 설정 필요)', 'email', '', '', false, 254, 'email'),
      async (b, all) => {
        const data = await api('/invite', { guest: !!b.guest, rooms: all('rooms'), email: b.email });
        show(
          '초대 링크',
          hint('24시간 동안 한 번 사용할 수 있습니다. ' + (data.mail || '')) +
            '<input readonly id="shareurl" value="' +
            h(data.url) +
            '">' +
            button('copyLink', '링크 복사'),
        );
      },
      '초대 링크 만들기',
    );
  });
  on('security', async () => {
    const x = await security('status');
    show(
      '내 계정과 접속 기기',
      bits(
        button('account', '직원 계정'),
        x.otp ? '2단계 인증 사용 중' : button('beginOTP', '2단계 인증 등록'),
        button('lock', '화면 잠금'),
        button('others', '다른 기기 로그아웃'),
      ) +
        x.sessions
          .map((a) =>
            hint(
              (a.current ? h(tr('현재 기기')) + ' · ' : '') +
                time(a.time) +
                ' · ' +
                (a.ip || '') +
                ' · ' +
                (a.device || ''),
            ),
          )
          .join('') +
        '<h3>로그인 기록</h3>' +
        history(x.history),
    );
  });
  on('others', async () => {
    if (ok('현재 기기를 제외하고 모두 로그아웃할까요?')) {
      await security('others');
      await actions.get('security')();
    }
  });
  on('lock', async () => {
    await security('lock');
    location.reload();
  });
  on('beginOTP', async () => {
    const x = await security('begin');
    show(
      '인증 앱 등록',
      hint(
        '인증 앱에서 시간 기반 계정을 만들고 아래 설정 키를 입력하세요. 이 키는 다른 사람에게 공유하지 마세요.',
      ) +
        '<code>' +
        h(x.secret) +
        '</code>' +
        field('인증 번호', 'code', '', '6자리', true, 6),
      async (b) => {
        const { codes } = await security('finish', b);
        show(
          '일회용 복구 코드',
          hint('분실에 대비해 별도의 안전한 장소에 보관하세요. 이 화면에서만 확인할 수 있습니다.') +
            codes.map((c) => '<code>' + h(c) + '</code>').join(' '),
          () => location.reload(),
          '보관 완료',
        );
      },
      '확인',
    );
  });
  async function gate() {
    stream?.close();
    $('#root').innerHTML = '';
    const x = await security('status');
    if (x.locked)
      show(
        '화면 잠금',
        field('비밀번호', 'password', '', '', true, 256, 'password'),
        async (b) => {
          await security('unlock', b);
          location.reload();
        },
        '잠금 해제',
      );
    else if (x.setup) await actions.get('beginOTP')();
    else if (x.expired)
      show(
        '비밀번호 변경',
        field('현재 비밀번호', 'previous', '', '', true, 256, 'password') +
          field('새 비밀번호', 'password', '', '8자 이상', true, 256, 'password'),
        async (b) => {
          await api('/account', { login: x.login, ...b });
          location.reload();
        },
      );
    else return location.reload();
    $('#dialog header button')?.remove();
  }
  on('receipts', (id) => {
    const m = message(id),
      r = room(m.room),
      reads = (boardMessage(m) ? state.boardReadBy : state.readBy)[r.id];
    const names = r.users.filter((k) => k !== m.author && !named(k).sample);
    show(
      '수신 확인',
      [false, true]
        .map((read) => {
          const ids = names.filter((k) => reads[k] >= m.time === read);
          return (
            '<h3>' +
            (read ? '읽음' : '미확인') +
            ' ' +
            ids.length +
            '</h3>' +
            ids.map((k) => bits(avatar(k, 26), h(named(k).name))).join('')
          );
        })
        .join(''),
    );
  });
  function receipt(m) {
    return state.guest ||
      state.policy.receipts === 'off' ||
      (state.policy.receipts === 'author' && m.author !== state.me)
      ? ''
      : line('receipts', 'Users', '수신 확인', m.id);
  }

  const away = (m) => m.away?.start <= Date.now() && Date.now() < m.away.end;
  function inHours(p) {
    const d = new Date(),
      x = p.hours,
      hm = isoLocal(d).slice(11);
    return (
      !(away(my()) && my().away.silent) &&
      (!x || (x.days.includes(String(d.getDay())) && hm >= x.start && hm < x.end))
    );
  }
  on('preferences', () => {
    const m = my(),
      a = m.away,
      p = state.prefs,
      x = p.hours;
    const prefsForm = show(
      '개인 설정',
      bits(
        checkBox('dark', '다크 모드', p.dark),
        pick(
          '토픽 정렬',
          'sort',
          [
            ['default', '기본'],
            ['recent', '최근 대화'],
            ['abc', '이름순'],
          ],
          p.sort,
        ),
        pick(
          '자동 잠금',
          'lock',
          [
            [0, '끄기'],
            [5, '5분'],
            [15, '15분'],
            [30, '30분'],
          ],
          p.lock,
        ),
      ) +
        bits(checkBox('away', '부재중 표시', !!a), checkBox('silent', '부재중 알림 끄기', a?.silent)) +
        bits(
          field(
            '시작',
            'from',
            a ? isoLocal(a.start) : isoLocal(Date.now()),
            '',
            false,
            24,
            'datetime-local',
          ),
          field(
            '종료',
            'until',
            a ? isoLocal(a.end) : isoLocal(Date.now() + 86400000),
            '',
            false,
            24,
            'datetime-local',
          ),
        ) +
        field('부재중 안내', 'note', a?.note, '대체 담당자 등', false) +
        checkBox('hours', '아래 요일과 시간에만 알림 받기', !!x) +
        list(
          weekdays().map((v, i) => [String(i), v]),
          'days',
          x?.days || ['1', '2', '3', '4', '5'],
        ) +
        bits(
          field('알림 시작', 'start', x?.start || '09:00', '', true, 5, 'time'),
          field('알림 종료', 'end', x?.end || '18:00', '', true, 5, 'time'),
        ) +
        checkBox('simultaneous', 'PC 사용 중에도 등록한 다른 기기에 푸시 보내기', p.simultaneous !== false) +
        bits(
          button('pushOn', '기기 푸시 등록'),
          button('pushTest', '이 기기 수신 확인'),
          button('pushOff', '푸시 해제'),
          nativeTalk?.startup
            ? button(
                'startup',
                window.annecyWindows ? 'Windows 로그인 시 자동 실행 켜짐' : 'Mac 자동 실행 켜기',
                'on',
              ) +
                button('startup', '끄기', 'off') +
                '<small id="startupState" aria-live="polite"></small>'
            : '',
        ) +
        hint(
          '푸시는 HTTPS의 지원 브라우저에서 등록할 수 있습니다. 자동 잠금은 직원 계정 등록 후 적용됩니다.',
        ),
      (b, all) =>
        notify('userSettings', {
          ...b,
          simultaneous: !!b.simultaneous,
          from: +new Date(b.from),
          until: +new Date(b.until),
          days: all('days'),
          offset: -new Date().getTimezoneOffset(),
        }),
    );
    const label = prefsForm.querySelector('#startupState');
    if (label)
      nativeTalk.startup
        .postMessage('status')
        .then((v) => {
          label.textContent = v;
        })
        .catch(report);
  });
  on('startup', async (id) => {
    const msg = await nativeTalk.startup.postMessage(id === 'on');
    if ($('#startupState')) $('#startupState').textContent = msg;
    toast(msg);
  });
  on('pushOn', async () => {
    if (!navigator.serviceWorker || !window.PushManager || !isSecureContext)
      throw Error('이 기기의 HTTPS 브라우저에서 등록하세요.');
    if ((await Notification.requestPermission()) !== 'granted') throw Error('알림 허용이 필요합니다.');
    await navigator.serviceWorker.register('/sw.js');
    const service = await navigator.serviceWorker.ready;
    const sub = await service.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: state.pushKey,
    });
    await api('/push', { sub });
    toast('기기 푸시 등록 완료');
  });
  on('pushTest', async (_, el) => {
    el.disabled = true;
    try {
      await api('/push', { op: 'test' });
      toast('테스트 푸시를 보냈습니다. 기기 응답을 기다립니다.');
      for (let i = 0; i < 15; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        if (!el.isConnected) return;
        if ((await api('/push', { op: 'status' })).received) {
          el.textContent = '수신 확인 완료';
          toast('이 기기에서 테스트 알림을 표시했습니다.');
          return;
        }
      }
      toast('기기의 수신 응답이 없습니다. 브라우저 알림 허용 상태를 확인하세요.');
    } finally {
      el.disabled = false;
    }
  });
  on('pushOff', async () => {
    await api('/push', {});
    const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription();
    await sub?.unsubscribe();
    toast('푸시를 해제했습니다.');
  });
  on('screen', ScreenShare.start);
  on('watchScreen', ScreenShare.watch);
  on('stopScreen', async (id) => {
    ScreenShare.stop();
    await api('/screen', { stop: id }).catch(() => {});
    await refresh();
  });
  function banner(r) {
    const screen = state.screens.find((x) => x.room === r.id);
    const a = r.kind === 'dm' ? r.users.map(named).find((m) => m.id !== state.me && away(m)) : null;
    return (
      (screen
        ? bits(
            h(named(screen.user).name) + ' 화면 공유 중',
            button('watchScreen', '보기', screen.id),
            screen.user === state.me ? button('stopScreen', '공유 종료', screen.id) : '',
          )
        : '') +
      (a ? hint(a.name + ' · ' + time(a.away.end) + '까지 부재중 ' + a.away.note) : '') +
      (r.archived ? hint('보관된 토픽입니다.') : r.readonly ? hint('관리자만 글을 작성할 수 있습니다.') : '')
    );
  }
  function apply() {
    document.documentElement.classList.toggle('night', !!state.prefs.dark);
    let wm = $('#watermark');
    if (!wm) {
      wm = document.createElement('div');
      wm.id = 'watermark';
      document.body.append(wm);
    }
    wm.hidden = !state.policy.mark;
    if (!wm.hidden)
      wm.textContent = (
        my().name +
        ' · ' +
        (state.login || state.me.slice(0, 6)) +
        ' · ' +
        ymd(Date.now()) +
        '　　　　 '
      ).repeat(100);
  }
  setInterval(() => {
    if (state?.login && state.prefs.lock && Date.now() - localActivity > state.prefs.lock * 60000)
      actions.get('lock')().catch(report);
  }, 15000);
  function settings() {
    return (
      line('preferences', 'Settings', '개인 설정 및 부재중') +
      line('security', 'LockKeyhole', '보안 및 기기 관리') +
      (state.admin ? line('dashboard', 'Users', '관리자 메뉴') : '') +
      line('helpDesk', 'FileText', '튜토리얼 및 문의')
    );
  }
  function menu() {
    return (
      line('home', 'Sparkles', '업무 홈') +
      line('extras', 'Folder', '업무 도구') +
      (state.admin ? line('dashboard', 'Users', '관리자 메뉴') : '')
    );
  }

  function messageMenu(m) {
    return (
      line('sharePost', 'Forward', '의견과 함께 공유', m.id) +
      line('addWork', 'SquareCheckBig', '프로젝트 업무로 등록', m.id) +
      (m.files.length ? line('mediaList', 'Folder', '파일 관리·미리보기', m.id) : '')
    );
  }
  function roomMenu(r) {
    return (
      line('roomExtra', 'Settings', '대화방 관리와 추가 기능', r.id) +
      line('advanced', 'Search', '기간 검색', r.id)
    );
  }
  on('roomExtra', (id) => {
    const r = room(id);
    show(
      roomLabel(r),
      bits(
        button('unread', state.prefs.unreadRooms?.includes(id) ? '다시 표시 해제' : '읽지 않음으로 표시', id),
        button('splitPick', '두 방 동시 보기'),
        button('screen', '화면 공유'),
        r.kind === 'dm' ? button('hideRoom', '채팅 숨기기', id) : '',
        r.kind === 'dm' && r.users.length >= 3 ? button('groupEdit', '그룹 이름·토픽 전환', id) : '',
      ) +
        (r.canManage
          ? checkBox('auto', '공개 시 신규 직원 자동 참여', r.auto !== false) +
            checkBox('readonly', '관리자만 작성', r.readonly) +
            checkBox('translate', '이 토픽의 메시지를 로컬 모델로 번역', r.translate) +
            checkBox('archived', '보관하고 예약 발송 취소', r.archived) +
            button('bulkInvite', '여러 토픽에 초대')
          : '') +
        hint('보관하거나 숨긴 방은 더보기 → 업무 도구에서 복원할 수 있습니다.'),
      r.canManage ? (b) => notify('roomPolicy', { ...b, room: id, auto: !!b.auto }) : null,
    );
  });
  for (const a of ['hideRoom', 'unread']) on(a, (id) => notify(a, { room: id }));
  on('groupEdit', (id) => {
    const r = room(id);
    show(
      '그룹 정보',
      field('그룹 이름', 'name', title(r)) +
        area('설명', 'description', r.description, false) +
        checkBox('convert', '기록을 유지한 채 비공개 토픽으로 전환'),
      (b) => {
        if (!b.convert || ok('전환한 토픽은 그룹 채팅으로 되돌릴 수 없습니다. 전환할까요?'))
          return notify(b.convert ? 'convert' : 'dmInfo', { ...b, room: id });
      },
    );
  });
  on('bulkInvite', () =>
    show(
      '여러 토픽에 초대',
      '<h3>대화방</h3>' +
        list(
          rooms((r) => r.canManage && !r.archived),
          'rooms',
          [current],
        ) +
        '<h3>직원</h3>' +
        list(
          people().filter(([k]) => k !== state.me),
          'users',
        ),
      (b, all) => notify('bulkInvite', { rooms: all('rooms'), users: all('users') }),
      '초대',
    ),
  );
  on('archives', () =>
    show(
      '보관 및 숨긴 방',
      state.rooms
        .filter((r) => r.archived || state.prefs.hiddenRooms?.includes(r.id))
        .map((r) =>
          bits(
            button('room', roomLabel(r), r.id),
            r.archived
              ? r.canManage
                ? button('roomExtra', '보관 설정', r.id)
                : '보관 중'
              : button('hideRoom', '복원', r.id),
          ),
        )
        .join('') || hint('보관한 방이 없습니다.'),
    ),
  );
  on('sharePost', (id) =>
    show(
      '메시지 공유',
      pick('보낼 대화방', 'room', rooms(), current) +
        hint(message(id).text || message(id).title) +
        area('덧붙일 의견', 'text', '', false) +
        hint('본문 일부가 대상 방에 복사됩니다. 원문은 권한이 있는 멤버만 열 수 있습니다.'),
      (b) => notify('sharePost', { ...b, id }),
      '공유',
    ),
  );
  async function source(id) {
    if (!message(id)) {
      focusedSource = id;
      await refresh();
      focusedSource = '';
    }
    if (!message(id)) throw Error('원문에 접근할 수 없습니다.');
    closeModal();
    jump(id);
  }
  on('origin', source);
  on('result', async (id, el) => {
    const rid = el.dataset.room;
    if (!room(rid)) {
      if (!ok('이 공개 토픽에 참여하고 원문을 열까요?')) return;
      await change('join', { room: rid });
    }
    await source(id);
  });
  on('advanced', (id) => {
    const f = show(
      '기록 전체 검색',
      field('검색어', 'q', '', '본문 또는 파일명', false, 200) +
        bits(
          pick('방', 'room', [['', '전체'], ...rooms()], id || ''),
          pick('작성자', 'author', [['', '전체'], ...people()], panel === 'mine' ? state.me : ''),
          pick(
            '범위',
            'type',
            [
              ['', '전체'],
              ['board', '게시판'],
              ['files', '파일'],
              ['poll', '투표'],
            ],
            panel === 'files' ? 'files' : '',
          ),
        ) +
        bits(
          field('시작일', 'from', '', '', false, 10, 'date'),
          field('마지막 날', 'to', '', '', false, 10, 'date'),
        ) +
        (!state.guest ? checkBox('public', '참여하지 않은 공개 토픽도 검색') : '') +
        '<div id="searchAll"></div>',
      async (b) => {
        const { results } = await api('/find', {
          ...b,
          from: b.from ? +new Date(b.from + 'T00:00:00') : 0,
          to: b.to ? +new Date(b.to + 'T23:59:59.999') + 1 : 0,
        });
        $('#searchAll').innerHTML =
          hint(results.length + '건 · 최근 200건까지') +
          results
            .map(
              (m) =>
                `<button type="button" class="result" ${action('result', m.id)} data-room="${m.room}"><b>${h(room(m.room) ? roomLabel(room(m.room)) : m.name)} · ${h(named(m.author).name)} · ${h(time(m.time))}</b><p>${h(m.text)}</p></button>`,
            )
            .join('');
      },
      '검색',
    );
  });
  let second = '',
    splitDraft = '';
  on('splitPick', () =>
    show(
      '두 방 동시 보기',
      pick(
        '오른쪽에 열 대화방',
        'room',
        rooms((r) => r.id !== current),
        '',
      ),
      (b) => {
        if (!room(b.room)) return;
        closeModal();
        second = b.room;
        splitDraft = '';
        openPanel('split');
      },
      '열기',
    ),
  );
  function split() {
    const r = room(second);
    if (!r) return hint('방을 다시 선택하세요.');
    return (
      '<h3>' +
      h(roomLabel(r)) +
      '</h3>' +
      state.messages
        .filter((m) => m.room === r.id && !m.deleted)
        .slice(-70)
        .reverse()
        .map(
          (m) =>
            `<div class="result"><small>${h(named(m.author).name)} · ${timeOf(m.time)}</small><div>${rich(m.text || m.title || m.files[0]?.name)}</div></div>`,
        )
        .join('')
    );
  }
  function splitBox() {
    return `<div class="replybox"><textarea id="secondText" rows="2" placeholder="두 번째 방에 메시지 보내기">${h(splitDraft)}</textarea>${button('sendSecond', '전송', second)}</div>`;
  }
  on('sendSecond', async (id) => {
    const text = $('#secondText').value.trim();
    if (!text) return;
    await change('post', { room: id, text, nonce: tokenId(), board: false });
    splitDraft = '';
    if ($('#secondText')) $('#secondText').value = '';
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'secondText') splitDraft = e.target.value;
  });
  on('favoritePerson', (id) => notify('favoritePerson', { id }));
  on('favoriteFile', (id) => notify('favoriteFile', { id }));
  on('library', () => {
    const x = state.prefs;
    const all = [...state.messages, ...state.notes, ...state.drives, ...state.albums].flatMap((a) => a.files);
    show(
      '팀 링크와 즐겨찾기',
      (state.admin ? button('editBookmark', '팀 링크 등록') : '') +
        state.bookmarks
          .map((a, i) =>
            bits(
              `<a href="${h(a.url)}" target="_blank" rel="noreferrer">${h(a.name)}</a>`,
              state.admin
                ? button('editBookmark', '수정', a.id) +
                    button('removeMark', '삭제', a.id) +
                    (i ? button('upMark', '위로', a.id) : '')
                : '',
            ),
          )
          .join('') +
        '<h3>즐겨찾는 사람</h3>' +
        bits(
          ...(x.contacts || []).filter((id) => named(id).id).map((id) => button('user', named(id).name, id)),
        ) +
        '<h3>즐겨찾는 파일</h3>' +
        (x.starFiles || [])
          .map((id) => all.find((a) => a.id === id))
          .filter(Boolean)
          .map((f) => tile(f))
          .join(''),
    );
  });
  on('editBookmark', (id) => {
    const a = by(state.bookmarks, id);
    show(
      '팀 링크',
      field('표시 이름', 'name', a?.name) + field('주소', 'url', a?.url, 'https://', true, 2500, 'url'),
      (b) => notify('teamBookmark', { ...b, id }, actions.get('library')),
    );
  });
  on('upMark', (id) => notify('teamBookmark', { id, up: true }, actions.get('library')));
  on(
    'removeMark',
    (id) =>
      ok('공용 링크를 삭제할까요?') && notify('teamBookmark', { id, delete: true }, actions.get('library')),
  );
  on('replyFile', (id) => {
    show(
      '파일로 답글 쓰기',
      area('댓글', 'text', replyDrafts[id] || '', false) + uploads(true),
      async (b, all) => {
        const m = message(id);
        const files = await uploadFiles(all('uploads'));
        await sendRecord(m.room, b.text, id, files);
        closeModal();
        await refresh();
        openPanel('thread', {}, id);
      },
      '보내기',
    );
  });
  function uploads(required = false, accept = '') {
    return `<label>파일 선택 · 파일당 1GB<input type="file" name="uploads" multiple ${required ? 'required' : ''} accept="${accept}"></label>`;
  }
  const upload = async (all, bulk = true) =>
    (
      await uploadFiles(
        all('uploads').filter((f) => f.name),
        bulk,
      )
    ).map((f) => f.id);
  function favorites(r) {
    return !r.archived && !state.prefs.hiddenRooms?.includes(r.id);
  }
  function ordered(rs) {
    if (state.prefs.sort === 'abc') rs.sort((a, b) => roomLabel(a).localeCompare(roomLabel(b), uiLocale));
    if (state.prefs.sort === 'recent') rs.sort((a, b) => lastTime(b.id) - lastTime(a.id));
    return rs;
  }
  document.addEventListener('dragstart', (e) => {
    const r = e.target.closest('.room');
    if (r && topic(room(r.dataset.id))) e.dataTransfer.setData('application/x-annecy', r.dataset.id);
  });
  document.addEventListener('dragover', (e) => {
    if (e.target.closest('[data-folder]')) e.preventDefault();
  });
  document.addEventListener('drop', (e) => {
    const folder = e.target.closest('[data-folder]'),
      id = e.dataTransfer.getData('application/x-annecy');
    if (folder && id) {
      e.preventDefault();
      change('folder', { room: id, name: folder.dataset.folder }).catch(report);
    }
  });
  document.addEventListener('paste', (e) => {
    if (e.target.id !== 'text' || e.clipboardData.files.length) return;
    const value = e.clipboardData.getData('text/plain').trim();
    if (
      !value.includes('\t') ||
      !value.includes('\n') ||
      value.length > 50000 ||
      !ok('복사한 표를 이미지로 붙여 넣을까요?')
    )
      return;
    const rows = value.split(/\r?\n/).map((a) => a.split('\t')),
      cols = Math.max(...rows.map((a) => a.length));
    if (rows.length > 120 || cols > 30) return;
    e.preventDefault();
    const canvas = document.createElement('canvas');
    canvas.width = cols * 204;
    canvas.height = rows.length * 40;
    const ctx = canvas.getContext('2d');
    ctx.font = '16px sans-serif';
    rows.forEach((row, i) =>
      row.forEach((v, j) => {
        ctx.fillStyle = i ? 'white' : '#e6eefb';
        ctx.fillRect(j * 204, i * 40, 204, 40);
        ctx.strokeStyle = '#b2c0d4';
        ctx.strokeRect(j * 204, i * 40, 204, 40);
        ctx.fillStyle = '#132d54';
        ctx.fillText(v, j * 204 + 9, i * 40 + 26, 186);
      }),
    );
    canvas.toBlob((b) => queueFiles([new File([b], '표.png', { type: 'image/png' })]).catch(report));
  });

  on('mediaList', (id) => {
    const m = message(id);
    show(
      '파일 관리',
      m.files
        .map((f) =>
          bits(
            tile(f),
            button('preview', '미리보기', f.id),
            button(
              'favoriteFile',
              state.prefs.starFiles?.includes(f.id) ? '즐겨찾기 해제' : '즐겨찾기',
              f.id,
            ),
            state.policy.external ? button('fileLink', '외부 공유', f.id) : '',
            state.admin || state.me === m.author
              ? button('detachPosted', '첨부만 제거', id + '/' + f.id, 'danger')
              : '',
          ),
        )
        .join(''),
    );
  });
  on('detachPosted', (key) => {
    const [id, file] = key.split('/');
    if (ok('이 글에서 첨부만 제거할까요? 댓글과 이미 공유한 다른 사본은 유지됩니다.'))
      return notify('detach', { id, file });
  });
  on('fileLink', async (id) => {
    if (!ok('링크를 가진 사람이 1시간 동안 이 파일을 내려받을 수 있습니다. 만들까요?')) return;
    const x = await change('fileLink', { id });
    show(
      '외부 공유 링크',
      hint('이 주소에 접속 가능한 사람에게만 전달하세요. Mac 로컬 주소는 다른 기기에서 열리지 않습니다.') +
        `<input readonly id="shareurl" value="${h((state.address || location.origin).replace(/\/$/, '') + '/shared/' + x.token)}">` +
        button('copyLink', '복사'),
    );
  });
  on('linksOut', () =>
    show(
      '외부 파일 공유 관리',
      state.shares.map((s) => bits(h(s.name), time(s.until), button('revokeLink', '폐기', s.id))).join('') ||
        hint('공유 중인 파일이 없습니다.'),
    ),
  );
  on('revokeLink', (id) => notify('cancelLink', { id }, actions.get('linksOut')));
  on('preview', async (id) => {
    const f = show(
      '문서 미리보기',
      hint('본문은 검색용으로 서버에 색인됩니다. 표와 이미지 인식 결과는 원본과 대조해 주세요.') +
        '<div class="docview"></div>',
    );
    const box = f.querySelector('.docview');
    const response = await fetch('/preview', {
      method: 'POST',
      headers: { 'X-Annecy': '1' },
      body: JSON.stringify({ id }),
    });
    if (!response.ok) {
      box.textContent = (await response.json()).error;
      return;
    }
    if (response.headers.get('Content-Type') === 'application/pdf') {
      const pdfjs = await import('/vendor/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs';
      const doc = await pdfjs.getDocument({
        data: await response.arrayBuffer(),
        isEvalSupported: false,
        disableFontFace: false,
      }).promise;
      let page = 1;
      const draw = async () => {
        const p = await doc.getPage(page),
          canvas = document.createElement('canvas'),
          viewport = p.getViewport({ scale: Math.min(1.65, 1800 / Math.max(...p.view.map(Math.abs), 1)) });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await p.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        const next = document.createElement('button'),
          prev = document.createElement('button');
        prev.type = next.type = 'button';
        prev.className = next.className = 'button';
        prev.textContent = '이전';
        next.textContent = '다음';
        prev.disabled = page === 1;
        next.disabled = page === doc.numPages;
        prev.onclick = () => {
          page--;
          draw().catch(report);
        };
        next.onclick = () => {
          page++;
          draw().catch(report);
        };
        box.replaceChildren(prev, ' ' + page + ' / ' + doc.numPages + ' ', next, canvas);
      };
      await draw();
      let text = '';
      for (let i = 1; i <= Math.min(200, doc.numPages) && text.length < 60000 && f.isConnected; i++) {
        const p = await doc.getPage(i);
        text += (await p.getTextContent()).items.map((x) => x.str).join(' ') + '\n';
      }
      if (text.trim()) await api('/index-pdf', { id, text: text.slice(0, 60000) });
    } else {
      const pre = document.createElement('pre');
      pre.textContent = (await response.json()).text;
      box.replaceChildren(pre);
    }
    box.insertAdjacentHTML('beforebegin', bits(button('askDoc', '이 파일에 질문', id)));
  });
  const spaceTitle = { drives: '드라이브', projects: '프로젝트', calendars: '캘린더' };
  function space(kind, id) {
    const d = by(state[kind], id);
    const name = spaceTitle[kind];
    const fn = actions.get(kind);
    show(
      name + (d ? ' 편집' : ' 만들기'),
      field('이름', 'name', d?.name) +
        checkBox('open', '정회원 전체에게 공개', d?.open) +
        hint('공개를 해제하면 소유자와 선택한 멤버만 사용합니다.') +
        list(
          people().filter(([id]) => !named(id).guest && id !== state.me),
          'users',
          d?.users,
        ) +
        (!d && kind === 'projects'
          ? pick('템플릿', 'template', [['', '기본'], ...state.templates.map((t) => [t.id, t.name])], '')
          : ''),
      (b, all) =>
        notify(d ? 'spaceEdit' : kind.slice(0, -1) + 'Create', { ...b, kind, id, users: all('users') }, () =>
          fn(),
        ),
    );
  }
  on('space', (key) => space(...key.split('/')));
  const driveNav = (d) => d.folders.map((f) => [f.id, '　'.repeat(f.depth - 1) + f.name]);
  on('drives', () =>
    show(
      '팀 드라이브',
      bits(
        button('space', '새 드라이브', 'drives'),
        button('linksOut', '공유 링크 관리'),
        button('cloud', '외부 드라이브'),
      ) +
        state.drives
          .map((d) =>
            bits(
              button('driveView', d.name, d.id),
              d.files.length + '개',
              d.open ? '공개' : '선택 공개',
              d.owner === state.me ? button('space', '권한 편집', 'drives/' + d.id) : '',
            ),
          )
          .join('') +
        hint('내 드라이브는 기존처럼 나와의 대화에서 관리됩니다.'),
    ),
  );
  on('driveView', (key) => {
    const [id, folder = ''] = key.split('/'),
      d = by(state.drives, id),
      path = by(d.folders, folder);
    show(
      '팀 드라이브 · ' + d.name,
      bits(
        button('drives', '목록'),
        path ? button('driveView', '상위 폴더', id + '/' + path.parent) : '',
        button('driveFolder', '새 폴더', key),
        button('driveUpload', '업로드', key),
      ) +
        '<h3>' +
        h(path?.name || d.name) +
        '</h3>' +
        d.folders
          .filter((f) => f.parent === folder)
          .map((f) => line('driveView', 'Folder', f.name, id + '/' + f.id))
          .join('') +
        d.files
          .filter((f) => f.folder === folder)
          .map((f) =>
            bits(
              tile(f),
              button('preview', '열기·색인', f.id),
              button('driveSend', '대화방에 공유', id + '/' + f.entry),
              f.by === state.me || d.owner === state.me
                ? button('driveEdit', '이동·제거', id + '/' + f.entry)
                : '',
            ),
          )
          .join(''),
    );
  });
  for (const a of ['driveFolder', 'driveUpload', 'driveEdit', 'driveSend'])
    on(a, (key) => {
      const [id, sub = ''] = key.split('/'),
        d = by(state.drives, id);
      const edit = a === 'driveEdit',
        send = a === 'driveSend';
      show(
        d.name,
        edit
          ? pick('이동할 폴더', 'folder', [['', '최상위'], ...driveNav(d)], '') +
              checkBox('remove', '이동 대신 드라이브에서 제거')
          : send
            ? pick('대상 대화방', 'room', rooms(), current)
            : a === 'driveFolder'
              ? field('폴더명', 'name')
              : uploads(true),
        async (b, all) => {
          if (b.remove && !ok('드라이브에서 제거할까요?')) return;
          return notify(
            edit ? (b.remove ? 'driveRemove' : 'driveMove') : send ? 'drivePost' : a,
            {
              ...b,
              id,
              folder: edit ? b.folder : send ? '' : sub,
              entry: sub,
              files: a === 'driveUpload' ? await upload(all) : [],
            },
            () => actions.get('driveView')(edit || send ? id : key),
          );
        },
      );
    });
  on('albums', () =>
    show(
      '공동 앨범',
      button('albumEdit', '앨범 만들기') +
        state.albums
          .map((a) =>
            bits(button('albumEdit', a.name, a.id), h(roomLabel(room(a.room))), a.files.length + '개'),
          )
          .join(''),
    ),
  );
  on('albumEdit', (id) => {
    const a = by(state.albums, id);
    show(
      a?.name || '앨범 만들기',
      (a
        ? hint(a.note) + gallery(a.files)
        : pick('대화방', 'room', rooms(), current) +
          field('제목', 'name') +
          area('설명', 'note', '', false)) + uploads(true, 'image/*,video/*'),
      async (b, all) =>
        notify(
          'albumAdd',
          {
            ...b,
            id,
            room: a?.room || b.room,
            board: isBoard(room(a?.room || b.room)),
            files: await upload(all),
          },
          actions.get('albums'),
        ),
      a ? '사진·동영상 추가' : '만들기',
    );
  });
  on('noticeFeed', () =>
    show(
      '알림센터',
      '<h3>로그인</h3>' +
        history(state.logins.slice(0, 5)) +
        '<h3>게시판 활동</h3>' +
        state.messages
          .filter((m) => boardMessage(m) && m.author !== state.me && !m.deleted)
          .slice(-50)
          .reverse()
          .map((m) =>
            line(
              'origin',
              'MessageCircle',
              named(m.author).name + ' · ' + (m.title || m.text || '첨부'),
              m.id,
            ),
          )
          .join(''),
    ),
  );
  on('helpDesk', () =>
    show(
      '사용 가이드 및 문의',
      button('shortcuts', '단축키 목록') +
        hint(
          '대화방은 ⌘J, 전체 검색은 ⌘K, 현재 방 검색은 ⌘F로 엽니다. ⌘/는 단축키 목록, ⌘U는 첨부, ⌘⇧L은 화면 잠금입니다. Windows에서는 Ctrl을 사용하세요.',
        ) +
        [
          '새 직원은 어떻게 초대하나요?|멤버 초대에서 역할을 선택하세요. 협력사는 준회원으로 초대하고 필요한 토픽만 지정하세요.',
          '대화가 많을 때는?|더보기의 업무 홈에서 오늘 일정과 놓친 멘션을 확인하세요. 전체 검색에서 기록 전체 검색을 열어 날짜로 찾을 수 있습니다.',
          '파일을 같이 쓰려면?|더보기 → 업무 도구 → 팀 드라이브를 열고 멤버를 선택한 후 자료를 올리세요.',
          '알림이 오지 않나요?|환경설정의 알림 테스트, 개인 설정의 수신 시간과 부재중을 확인하세요.',
        ]
          .map((s) => {
            const [q, a] = s.split('|');
            return '<details><summary>' + q + '</summary>' + a + '</details>';
          })
          .join('') +
        (state.admin ? hint('관리자 메뉴에서 권한과 파일 정책, 감사 기록을 확인하세요.') : '') +
        button('supportDesk', '팀 관리자에게 문의'),
    ),
  );
  on('supportDesk', () =>
    show(
      '팀 문의함',
      state.issues
        .map((x) =>
          bits(
            h(named(x.user).name),
            h(x.text),
            x.answer ? h(x.answer) : state.admin ? button('answerIssue', '답변', x.id) : '답변 대기',
          ),
        )
        .join('') + area('새 문의 · 팀 관리자에게 전달됩니다', 'text'),
      (b) => notify('issue', b),
      '문의 등록',
    ),
  );
  on('answerIssue', (id) =>
    show('문의 답변', area('답변', 'text'), (b) => notify('answerIssue', { id, ...b })),
  );
  document.addEventListener('keydown', (e) => {
    if (!state || e.isComposing || !(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === '/') {
      e.preventDefault();
      actions.get('shortcuts')();
    }
    if (k === 'm' && e.shiftKey && $('#text') && !$('#dialog')) {
      e.preventDefault();
      $('[data-do=mention]')?.click();
    }
    if (k === 'l' && e.shiftKey) {
      e.preventDefault();
      actions.get('lock')().catch(report);
    }
    if (k === 'u' && $('#text') && !$('#dialog')) {
      e.preventDefault();
      $('#upload').click();
    }
  });

  const spacePeople = (d) =>
    people().filter(([id]) => !named(id).guest && (d.open || d.owner === id || d.users.includes(id)));
  on('assignTask', () =>
    show(
      '담당자별 할 일',
      field('제목', 'title') +
        area('업무 설명', 'text') +
        list(people(currentRoom().users), 'users', [state.me]) +
        dates() +
        uploads(),
      async (b, all) =>
        notify('assignTask', {
          ...b,
          room: current,
          users: all('users'),
          start: +new Date(b.start + 'T00:00'),
          due: +new Date(b.due + 'T23:59'),
          files: await upload(all, false),
        }),
      '등록',
    ),
  );
  function dates(item) {
    return bits(
      field('시작일', 'start', ymd(item?.start || Date.now()), '', true, 10, 'date'),
      field('마감일', 'due', ymd(item?.due || Date.now()), '', true, 10, 'date'),
    );
  }
  function taskRow(m) {
    const t = m.task;
    return bits(
      ...t.users.map(
        (id) =>
          '<span>' + h(named(id).name) + ' · ' + (t.completed.includes(id) ? '완료' : '진행 중') + '</span>',
      ),
      t.users.includes(state.me)
        ? button('taskUpdate', t.completed.includes(state.me) ? '재개' : '내 업무 완료', m.id)
        : '',
      shortDate(t.start) + ' – ' + shortDate(t.due),
    );
  }
  on('taskUpdate', (id) => change('taskUpdate', { id }));
  on('projects', () =>
    show(
      '프로젝트',
      button('space', '새 프로젝트', 'projects') +
        state.projects
          .map((d) =>
            bits(
              button('boardView', d.name, d.id),
              d.tasks.filter((t) => t.step === d.steps.length - 1).length + ' / ' + d.tasks.length + ' 완료',
              d.owner === state.me ? button('space', '권한', 'projects/' + d.id) : '',
            ),
          )
          .join('') +
        '<h3>내 프로젝트 업무</h3>' +
        state.projects
          .flatMap((d) =>
            d.tasks
              .filter((t) => t.users.includes(state.me))
              .map((t) =>
                line(
                  'editWork',
                  'SquareCheckBig',
                  d.name + ' · ' + t.name + ' · ' + d.steps[t.step],
                  d.id + '/' + t.id,
                ),
              ),
          )
          .join(''),
    ),
  );
  const project = (id) => by(state.projects, id);
  const projectNav = (d) =>
    bits(
      button('projects', '전체'),
      button('boardView', '칸반', d.id),
      button('timeline', '간트', d.id),
      button('editWork', '새 업무', d.id),
      button('notes', '노트', d.id),
      button('template', '템플릿 저장', d.id),
      d.owner === state.me ? button('rules', '자동화', d.id) : '',
    );
  const membersOf = (x) => x.users.map((id) => named(id).name).join(', ');
  const view = (id) => () => actions.get('boardView')(id);
  on('boardView', (id) => {
    const d = project(id);
    const f = show(
      d.name,
      projectNav(d) +
        bits(
          ...spacePeople(d).map(([k, name]) => {
            const tasks = d.tasks.filter((x) => x.users.includes(k));
            return tasks.length
              ? h(name) + ' ' + tasks.filter((x) => x.step === 3).length + '/' + tasks.length
              : '';
          }),
        ) +
        '<div class="kanban">' +
        d.steps
          .map(
            (label, i) =>
              `<section data-step="${i}"><b>${h(label)} · ${d.tasks.filter((t) => t.step === i).length}</b>${d.tasks
                .filter((t) => t.step === i)
                .map(
                  (t) =>
                    `<button type="button" class="ktask" draggable="true" ${action('editWork', id + '/' + t.id)}><b>${h(t.name)}</b><small>${h(membersOf(t))}<br>${shortDate(t.due)}까지</small></button>`,
                )
                .join('')}</section>`,
          )
          .join('') +
        '</div>',
    );
    f.ondragstart = (e) => {
      const x = e.target.closest('.ktask');
      if (x) e.dataTransfer.setData('text/plain', x.dataset.id);
    };
    f.ondragover = (e) => e.preventDefault();
    f.ondrop = (e) => {
      const section = e.target.closest('section');
      if (!section) return;
      e.preventDefault();
      const [key, task] = e.dataTransfer.getData('text/plain').split('/');
      if (key === id)
        notify('move', { project: id, id: task, step: +section.dataset.step }, view(id)).catch(report);
    };
  });
  on('timeline', (id) => {
    const d = project(id),
      a = d.tasks;
    const start = Math.min(...a.map((t) => t.start)),
      end = Math.max(...a.map((t) => t.due)),
      scale = 100 / Math.max(1, end - start);
    show(
      d.name + ' · 간트차트',
      projectNav(d) +
        (a.length
          ? bits(ymd(start), '→', ymd(end)) +
            [...a]
              .sort((x, y) => x.start - y.start)
              .map(
                (t) =>
                  `<button class="xbar" type="button" ${action('editWork', id + '/' + t.id)}><b>${h(t.name)}</b> · ${h(membersOf(t))} · ${shortDate(t.start)} – ${shortDate(t.due)}<div><i style="margin-left:${(t.start - start) * scale}%;width:${(t.due - t.start) * scale}%;background:${t.step === 3 ? '#148765' : '#3477ec'}"></i></div></button>`,
              )
              .join('')
          : hint('먼저 업무를 등록하세요.')),
    );
  });
  on('addWork', (source) => {
    if (!state.projects.length) return actions.get('projects')();
    show(
      '프로젝트 선택',
      pick(
        '프로젝트',
        'project',
        state.projects.map((d) => [d.id, d.name]),
        '',
      ),
      (b) => editWork(b.project, '', source),
      '계속',
    );
  });
  const steps = (d) => d.steps.map((n, i) => [String(i), n]);
  on('editWork', (key) => editWork(...key.split('/')));
  function editWork(key, id = '', sourceId = '') {
    const d = project(key),
      x = by(d.tasks, id),
      m = message(sourceId);
    show(
      '프로젝트 업무',
      field('업무명', 'name', x?.name || m?.title || m?.text.slice(0, 100)) +
        area('상세 내용', 'detail', x?.detail || m?.text, false) +
        dates(x) +
        pick('상태', 'step', steps(d), String(x?.step || 0)) +
        list(spacePeople(d), 'users', x?.users || [state.me]) +
        (x?.source ? button('origin', '원문 열기', x.source) : '') +
        (x && d.owner === state.me ? button('removeWork', '삭제', key + '/' + id, 'danger') : ''),
      (b, all) =>
        notify(
          'work',
          {
            ...b,
            id,
            project: key,
            step: +b.step,
            users: all('users'),
            start: +new Date(b.start + 'T00:00'),
            due: +new Date(b.due + 'T23:59'),
            source: sourceId,
          },
          view(key),
        ),
    );
  }
  for (const name of ['removeRule', 'removeWork'])
    on(name, (key) => {
      const [project, id] = key.split('/');
      if (ok('삭제할까요?')) return notify(name, { project, id }, view(project));
    });
  on('rules', (id) => {
    const d = project(id);
    show(
      '자동화 규칙',
      projectNav(d) +
        d.rules
          .map((x) =>
            bits(
              x.when === 'create' ? '생성' : x.when === 'edit' ? '내용 수정' : '상태 변경',
              d.steps[x.step],
              '→',
              d.steps[x.next] || '상태 유지',
              h(named(x.assignee).name),
              x.days + '일',
              h(x.follow || ''),
              button('removeRule', '삭제', id + '/' + x.id),
            ),
          )
          .join('') +
        bits(
          pick('실행 시점', 'when', [
            ['create', '업무 생성'],
            ['move', '상태 변경'],
            ['edit', '업무 정보 수정'],
          ]),
          pick('해당 상태일 때', 'step', steps(d)),
        ) +
        bits(
          pick('이동할 상태', 'next', [['-1', '그대로'], ...steps(d)]),
          pick('담당자 변경', 'assignee', [['', '그대로'], ...spacePeople(d)]),
          field('마감까지 일수 (0은 유지)', 'days', 0, '', true, 3, 'number'),
        ) +
        field('생성할 후속 업무 (선택)', 'follow', '', '조건을 처음 충족할 때 한 번 등록', false, 160),
      (b) => notify('workRule', { ...b, project: id, days: +b.days, step: +b.step, next: +b.next }, view(id)),
      '규칙 추가',
    );
  });
  on('template', (id) =>
    show(
      '템플릿 저장',
      hint('단계와 업무 제목을 새 프로젝트에서 재사용합니다.') +
        field('템플릿 이름', 'name', project(id).name),
      (b) => notify('workTemplate', { ...b, project: id }, actions.get('projects')),
    ),
  );
  on('notes', (key) => {
    const [projectId, id] = key.split('/'),
      d = project(projectId),
      x = by(d.notes, id);
    show(
      '프로젝트 노트',
      projectNav(d) +
        d.notes.map((n) => line('notes', 'FileText', n.name, projectId + '/' + n.id)).join('') +
        field('제목', 'name', x?.name) +
        area('내용', 'text', x?.text) +
        pick('연결 업무', 'task', [['', '없음'], ...d.tasks.map((v) => [v.id, v.name])], x?.task) +
        (x?.task ? button('editWork', '연결 업무 열기', projectId + '/' + x.task) : '') +
        button('notes', '새 노트', projectId),
      (b) => notify('workNote', { ...b, id, project: projectId }, view(projectId)),
    );
  });

  const calendarName = (e) =>
    e.calendar ? by(state.calendars, e.calendar)?.name : room(e.room) && roomLabel(room(e.room));
  const subscribed = (e) =>
    !e.calendar ||
    by(state.calendars, e.calendar)?.subscribers.includes(state.me) ||
    e.users?.includes(state.me);
  function occurrences(left, right) {
    const items = [];
    for (const e of state.events.filter(subscribed)) {
      const start = new Date(e.time),
        at = new Date(e.time);
      for (let n = 1; +at <= right; n++) {
        if (+at >= left) items.push({ ...e, time: +at, initial: e.time });
        if (!e.repeat) break;
        if (e.repeat === 'yearly') at.setFullYear(start.getFullYear() + n, start.getMonth(), start.getDate());
        else if (e.repeat === 'monthly') {
          at.setDate(1);
          at.setFullYear(start.getFullYear(), start.getMonth() + n, 1);
          const month = at.getMonth();
          at.setDate(start.getDate());
          if (month !== at.getMonth()) at.setDate(0);
        } else {
          at.setTime(+start);
          at.setDate(start.getDate() + n * (e.repeat === 'daily' ? 1 : 7));
        }
        if (+at > e.until || n >= 20000) break;
      }
    }
    return items.sort((a, b) => a.time - b.time);
  }
  const destinations = () => [
    ...rooms().map(([id, n]) => ['r' + id, n]),
    ...state.calendars.map((c) => ['c' + c.id, '달력 · ' + c.name]),
  ];
  const target = (k) => (k[0] === 'r' ? { room: k.slice(1) } : { calendar: k.slice(1) });
  on('calendars', () => {
    const form = show(
      '캘린더 관리',
      bits(
        button('space', '새 캘린더', 'calendars'),
        button('meeting', '새 일정'),
        button('icalImport', 'ICS 가져오기'),
        button('icalExport', 'ICS 내보내기'),
      ) +
        state.calendars
          .map((c) =>
            bits(
              '<b>' + h(c.name) + '</b>',
              button('subscribe', c.subscribers.includes(state.me) ? '구독 해제' : '구독', c.id),
              c.owner === state.me ? button('space', '권한', 'calendars/' + c.id) : '',
            ),
          )
          .join('') +
        field('일정 검색', 'q', '', '제목 · 장소 · 참석자', false) +
        '<div id="allEvents"></div>',
    );
    function search() {
      const q = form.elements.q.value.trim().toLowerCase();
      $('#allEvents').innerHTML = state.events
        .filter((e) =>
          [e.title, e.place, ...(e.users || []).map((k) => named(k).name)]
            .join(' ')
            .toLowerCase()
            .includes(q),
        )
        .sort((a, b) => a.time - b.time)
        .map((e) =>
          line('meeting', 'CalendarDays', time(e.time) + ' · ' + e.title + ' · ' + calendarName(e), e.id),
        )
        .join('');
    }
    form.oninput = search;
    search();
  });
  on('subscribe', (id) => notify('subscribe', { id }, actions.get('calendars')));
  on('meeting', (id) => {
    const e = by(state.events, id);
    const start = e?.time || +new Date(activeDate + 'T10:00:00');
    const invited = e?.users?.includes(state.me);
    const responses =
      e?.users?.map((k) => bits(h(named(k).name), h(e.answers?.[k] || '미응답'))).join('') || '';
    if (e && e.author !== state.me)
      return show(
        e.title,
        hint([time(e.time), e.place, e.note].filter(Boolean).join(' · ')) +
          responses +
          (invited ? bits(button('attend', '참석', id), button('declineEvent', '불참', id)) : ''),
      );
    const f = show(
      e ? '일정 수정' : '새 일정',
      field('제목', 'title', e?.title) +
        pick(
          '대화방 또는 달력',
          'where',
          destinations(),
          e?.calendar ? 'c' + e.calendar : 'r' + (e?.room || current),
        ) +
        bits(
          field('시작', 'when', isoLocal(start), '', true, 24, 'datetime-local'),
          field('종료', 'end', isoLocal(e?.end || start + 3600000), '', true, 24, 'datetime-local'),
        ) +
        bits(
          pick(
            '반복',
            'repeat',
            [
              ['', '없음'],
              ['daily', '매일'],
              ['weekly', '매주'],
              ['monthly', '매월'],
              ['yearly', '매년'],
            ],
            e?.repeat,
          ),
          field('반복 종료일', 'until', ymd(e?.until || start + 86400000 * 90), '', false, 10, 'date'),
        ) +
        field('장소', 'place', e?.place, '', false) +
        area('메모', 'note', e?.note, false) +
        checkBox('restricted', '참석자에게만 공개', e?.restricted) +
        '<b>참석자 초대</b><div id="attendees"></div>' +
        responses +
        (e ? button('deleteMeeting', '일정 삭제', e.id, 'danger') : ''),
      (b, all) =>
        notify('meeting', {
          ...b,
          ...target(b.where),
          id,
          users: all('users'),
          time: +new Date(b.when),
          end: +new Date(b.end),
          until: +new Date(b.until + 'T23:59'),
        }),
    );
    const update = () => {
      const v = target(f.elements.where.value);
      $('#attendees').innerHTML = list(
        (v.room ? people(room(v.room).users) : spacePeople(by(state.calendars, v.calendar))).filter(
          ([k]) => k !== state.me,
        ),
        'users',
        e?.users,
      );
    };
    f.elements.where.onchange = update;
    update();
  });
  on('deleteMeeting', (id) => ok('반복 일정을 포함해 삭제할까요?') && notify('removeEvent', { id }));
  for (const a of ['attend', 'declineEvent']) on(a, (id) => notify('rsvp', { id, accept: a === 'attend' }));
  on('icalImport', () =>
    show(
      '캘린더 가져오기',
      pick('대상', 'where', destinations(), 'r' + current) +
        uploads(true, '.ics') +
        hint('첫 번째 파일의 일정 최대 300개를 가져옵니다. 반복 규칙은 첫 일정만 가져옵니다.'),
      async (b) => {
        if (b.uploads.size > 10000000) throw Error('10MB 이하의 ICS를 선택하세요.');
        const I = AnnecyICAL.default,
          cal = new I.Component(I.parse(await b.uploads.text()));
        const rows = cal.getAllSubcomponents('vevent').map((c) => {
          const x = new I.Event(c);
          return {
            ...target(b.where),
            title: x.summary || '일정',
            place: x.location,
            note: x.description,
            time: +x.startDate.toJSDate(),
            end: +x.endDate.toJSDate(),
          };
        });
        if (ok(rows.length + '개 일정을 추가할까요?'))
          await notify('importEvents', { rows }, actions.get('calendars'));
      },
      '가져오기',
    ),
  );
  on('icalExport', () => {
    const I = AnnecyICAL.default,
      c = new I.Component('vcalendar');
    c.updatePropertyWithValue('version', '2.0');
    c.updatePropertyWithValue('prodid', '-//Annecy//Talk//KO');
    for (const x of state.events.filter(subscribed)) {
      const v = new I.Component('vevent'),
        e = new I.Event(v);
      e.uid = x.id + '@annecy';
      e.summary = x.title;
      e.location = x.place || '';
      e.description = x.note || '';
      e.startDate = I.Time.fromJSDate(new Date(x.time), true);
      e.endDate = I.Time.fromJSDate(new Date(x.end || x.time + 3600000), true);
      if (x.repeat)
        v.updatePropertyWithValue(
          'rrule',
          I.Recur.fromString(
            'FREQ=' +
              x.repeat.toUpperCase() +
              ';UNTIL=' +
              I.Time.fromJSDate(new Date(x.until), true).toICALString(),
          ),
        );
      c.addSubcomponent(v);
    }
    saveFile('Annecy.ics', c.toString(), 'text/calendar');
  });
  document.addEventListener('dragstart', (e) => {
    if (e.target.dataset.event) e.dataTransfer.setData('application/x-ann-event', e.target.dataset.event);
  });
  document.addEventListener('dragover', (e) => {
    if (e.target.closest('.calendar button')) e.preventDefault();
  });
  document.addEventListener('drop', (e) => {
    const day = e.target.closest('.calendar button')?.dataset.id;
    if (!day) return;
    const x = by(state.events, e.dataTransfer.getData('application/x-ann-event'));
    if (!x || x.author !== state.me || x.repeat) return;
    const stamp = +new Date(day + 'T' + isoLocal(x.time).slice(-5));
    activeDate = day;
    change('meeting', { ...x, time: stamp, end: stamp + (x.end ? x.end - x.time : 3600000) }).catch(report);
  });
  on('home', () => {
    const d = ymd(Date.now());
    show(
      '업무 홈',
      bits(
        button('mentions', '내 멘션 ' + state.alerts.length),
        button('threads', '답글 ' + state.threads.length),
        button('personalList', '내 할 일'),
        button('summary', '현재 방 요약'),
      ) +
        '<h3>오늘 일정</h3>' +
        (occurrences(+new Date(d + 'T00:00'), +new Date(d + 'T23:59:59'))
          .map((x) => line('meeting', 'CalendarDays', timeOf(x.time) + ' ' + x.title, x.id))
          .join('') || hint('오늘 일정이 없습니다.')) +
        '<h3>미완료 업무</h3>' +
        state.messages
          .filter((x) => x.task && !x.task.done && (x.task.users || [x.task.assignee]).includes(state.me))
          .map((x) => line('origin', 'SquareCheckBig', x.text, x.id))
          .join('') +
        state.projects
          .flatMap((d) =>
            d.tasks
              .filter((t) => t.users.includes(state.me) && t.step !== 3)
              .map((t) => line('editWork', 'SquareCheckBig', d.name + ' · ' + t.name, d.id + '/' + t.id)),
          )
          .join('') +
        '<h3>읽지 않은 대화</h3>' +
        state.rooms
          .filter(unread)
          .map((r) =>
            bits(
              button('room', roomLabel(r) + ' · ' + unread(r), r.id),
              button('roomDigest', '안 읽은 글 요약', r.id),
            ),
          )
          .join('') +
        button('askRoom', '현재 대화에 질문'),
    );
  });

  on('extras', () =>
    show(
      '업무 도구',
      [
        [
          '대화와 검색',
          [
            ['advanced', '기록 전체 검색'],
            ['archives', '보관·숨긴 방'],
            ['library', '즐겨찾기와 북마크'],
            ['splitPick', '두 방 동시 보기'],
            ['screen', '화면 공유'],
            ['noticeFeed', '알림센터'],
          ],
        ],
        [
          '업무와 파일',
          [
            ['assignTask', '담당자별 할 일'],
            ['calendars', '캘린더 관리'],
            ['albums', '공동 앨범'],
            ...(state.guest
              ? []
              : [
                  ['projects', '프로젝트'],
                  ['drives', '팀 드라이브'],
                  ['cloud', '외부 드라이브'],
                ]),
          ],
        ],
        [
          '로컬 도우미',
          [
            ['askDocs', '사내 자료 검색·질문'],
            ['askRoom', '이 대화에 질문'],
            ['polish', '글 다듬기'],
          ],
        ],
        [
          '팀과 설정',
          [
            ...(state.guest
              ? []
              : [
                  ['bulkInvite', '여러 토픽에 초대'],
                  ['teamInvite', '멤버 초대'],
                ]),
            ['teamLogin', '다른 계정으로 팀 전환'],
            ['preferences', '개인 설정'],
            ['security', '보안 및 접속 기기'],
            ['helpDesk', '도움말과 문의'],
          ],
        ],
      ]
        .map(([t, rows]) => '<h3>' + t + '</h3>' + bits(...rows.map(([a, n]) => button(a, n))))
        .join(''),
    ),
  );
  on('teamLogin', (id) =>
    show(
      '다른 팀 계정으로 전환',
      bits(
        ...remembered().map((x) => button('teamLogin', x.name + ' · ' + x.login, x.login)),
        state.login ? button('rememberTeam', '현재 계정을 기본으로 저장') : '',
        button('clearTeams', '이 기기의 팀 목록 지우기'),
      ) +
        hint('참여한 팀의 직원 계정으로 로그인합니다. 작성 중인 글은 먼저 저장해 주세요.') +
        field('아이디', 'login', id || '') +
        field('비밀번호', 'password', '', '', true, 256, 'password') +
        field('2단계 인증 또는 복구 코드', 'otp', '', '등록한 경우', false),
      async (b) => {
        stream?.close();
        try {
          await api('/login', b);
          location.replace('/');
        } catch (e) {
          setTimeout(() => location.reload(), 2200);
          throw e;
        }
      },
      '로그인',
    ),
  );
  function panelTools(key) {
    const item = {
      search: ['advanced', '기록 전체 검색'],
      mine: ['advanced', '기간과 작성자로 찾기'],
      files: ['advanced', '기간·작성자·방 검색'],
      album: ['albums', '공동 앨범'],
      drive: ['drives', '팀 드라이브'],
      projects: ['projects', '프로젝트 관리'],
      calendar: ['calendars', '캘린더 관리와 검색'],
      marks: ['library', '즐겨찾기와 북마크'],
    }[key];
    return item ? line(item[0], 'Folder', item[1]) : '';
  }
  on('newEvent', () => actions.get('meeting')(''));
  on('newAlbum', () => actions.get('albumEdit')(''));
  for (const op of ['askDocs', 'askDoc', 'askRoom', 'polish'])
    on(op, (id) => {
      const write = op === 'polish',
        rid = op === 'askRoom' ? id || current : '';
      const f = show(
        write
          ? '로컬 글 다듬기'
          : rid
            ? '이 방의 대화에 질문'
            : id
              ? '이 파일에 질문'
              : '사내 자료 검색과 질문',
        hint(
          write
            ? '서버에 설치된 로컬 모델을 사용합니다. 결과를 검토한 뒤 사용하세요.'
            : '권한이 있는 대화와 미리보기로 읽은 문서에서 근거를 찾습니다. 답변은 로컬 모델 설정 시 생성됩니다.',
        ) +
          area(write ? '초안' : '질문 또는 검색어', 'question', write ? $('#text')?.value : '') +
          (write ? '' : checkBox('searchOnly', '원문만 검색')) +
          '<div class="answer"></div>',
        async (b) => {
          const out = f.querySelector('.answer');
          out.textContent = '처리 중…';
          try {
            const x = await api('/ask', { ...b, id: op === 'askDoc' ? id : '', write, room: rid });
            out.innerHTML =
              '<p>' +
              h(x.answer) +
              '</p>' +
              (write && x.edited ? button('useText', '입력창에 복사') : '') +
              x.matches
                .map(
                  (m, i) =>
                    '<div class="result">' +
                    button(m.file ? 'preview' : 'origin', i + 1 + '. ' + m.name, m.file || m.id) +
                    '<p>' +
                    h(m.text) +
                    '</p></div>',
                )
                .join('');
            f.answer = x.answer;
          } catch (e) {
            out.textContent = e.message;
          }
        },
        write ? '다듬기' : '찾기',
      );
    });
  on('useText', () => {
    const el = $('#text');
    if (!el) throw Error('대화 입력창에서 사용하세요.');
    el.value = $('#dialog').answer;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    closeModal();
    el.focus();
  });
  function linkCard(m) {
    const url = m.text?.match(/https:\/\/[^\s<>"'()]+/i)?.[0]?.replace(/[.,!?]+$/, '');
    return url && url.length < 2048 ? button('visitCard', '링크 미리보기', url) : '';
  }
  on('visitCard', async (url) => {
    const a = new URL(url);
    if (!ok(a.hostname + '에 서버에서 접속해 제목과 설명, 미리보기 이미지를 가져올까요?')) return;
    const x = await api('/link', { url });
    show(
      a.hostname,
      (x.image ? '<img class="fullimg" alt="링크 미리보기" src="' + h(x.image) + '">' : '') +
        '<h3>' +
        h(x.title || a.hostname) +
        '</h3>' +
        hint(x.description) +
        '<a target="_blank" rel="noopener noreferrer" href="' +
        h(a.href) +
        '">' +
        h(a.href) +
        '</a>',
    );
  });
  on('cloudLink', () =>
    show(
      '외부 드라이브에서 가져오기',
      hint(
        '공유 링크를 열 수 있는 Google Drive 또는 Dropbox 파일을 이 방으로 가져옵니다. 파일별 최대 1GB입니다.',
      ) +
        field('공유 주소', 'url', '', 'https://', true, 2048, 'url') +
        field('저장할 파일명 (확장자 포함)', 'name'),
      async (b) => {
        const f = await api('/cloud', b);
        await notify('post', {
          room: current,
          text: '',
          files: [f.id],
          board: isBoard(currentRoom()),
          title: b.name,
        });
      },
      '가져와 전송',
    ),
  );
  on('hooks', async () => {
    const { items, targets, targetKinds, smtp, providers } = await api('/hooks', {});
    const form = show(
      '외부 서비스 연동',
      bits(
        hint(smtp ? 'SMTP 설정됨' : 'SMTP 미설정 · 초대 링크 사용 가능'),
        smtp && state.teamOwner ? button('checkMail', '메일 서버 접속 확인') : '',
        hint(
          providers.length
            ? '로그인 설정 · ' + h(providers.join(', '))
            : '외부 드라이브 · 공유 주소 사용 가능',
        ),
      ) +
        items
          .map((v) =>
            bits(
              h(v.name),
              h(v.room),
              h(v.kind),
              h(v.status),
              ['rss', 'ical'].includes(v.kind) ? button('syncFeed', '지금 확인', v.id) : '',
              button('unhook', '해제', v.id),
            ),
          )
          .join('') +
        hint(
          '연동마다 토픽을 지정하세요. 비밀 주소와 토큰은 한 번만 표시됩니다. RSS와 ICS는 5분마다 확인하며 연결 후 바로 확인할 수도 있습니다.',
        ) +
        field('연결 이름', 'name') +
        pick(
          '대상 토픽',
          'room',
          rooms((r) => r.canManage && !r.archived),
          current,
        ) +
        pick('작업', 'kind', [
          ['in', '수신 웹훅 · GitHub / Jira / Trello / 일반'],
          ['mcp', 'MCP · 대화 검색 및 선택한 프로젝트'],
          ['out', '발신 웹훅 · 새 글 본문 전달'],
          ['rss', 'RSS 새 글 수신'],
          ['ical', 'Google 등 ICS 일정 시작 알림'],
        ]) +
        pick('발신 또는 피드 대상', 'target', [['', '없음'], ...targets.map((x) => [x, x])]) +
        pick('MCP 프로젝트 범위', 'project', [
          ['', '없음'],
          ...state.projects.filter((d) => d.owner === state.me).map((d) => [d.id, d.name]),
        ]) +
        checkBox('write', 'MCP에서 선택한 프로젝트 업무 단계 변경 허용'),
      async (b) => {
        if (b.kind === 'out' && !ok('선택한 토픽의 새 글 본문을 외부 서비스로 보낼까요?')) return;
        const x = await api('/hooks', { ...b, op: 'create' });
        if (!x.key) return actions.get('hooks')();
        const base = (state.address || location.origin).replace(/\/$/, '');
        show(
          '연결 정보',
          hint(
            b.kind === 'mcp'
              ? base + '/mcp 에 아래 Bearer 토큰으로 연결하세요.'
              : '외부 서비스의 POST JSON 수신 주소로 등록하세요.',
          ) +
            '<input readonly id="shareurl" value="' +
            h(b.kind === 'mcp' ? x.key : base + '/hooks/' + x.key) +
            '">' +
            button('copyLink', '복사'),
        );
      },
      '연결',
    );
    const kind = form.elements.kind,
      target = form.elements.target;
    function syncTargets() {
      target.value = '';
      target.disabled = !['rss', 'ical', 'out'].includes(kind.value);
      for (const opt of target.options) if (opt.value) opt.hidden = targetKinds[opt.value] !== kind.value;
      target.options[0].textContent = target.disabled
        ? '해당 없음'
        : targets.some((key) => targetKinds[key] === kind.value)
          ? '대상을 선택하세요'
          : '서버 운영자의 대상 등록 필요';
      target.required = !target.disabled;
    }
    kind.onchange = syncTargets;
    syncTargets();
  });
  on('checkMail', async () => {
    await api('/hooks', { op: 'smtp' });
    toast('메일 서버에 연결했습니다.');
  });
  on('syncFeed', async (id, el) => {
    el.disabled = true;
    el.textContent = '확인 중…';
    try {
      const x = await api('/hooks', { op: 'refresh', id });
      if (el.isConnected) {
        await actions.get('hooks')();
        toast(x.status);
      }
    } finally {
      el.disabled = false;
      el.textContent = '지금 확인';
    }
  });
  on('unhook', async (id) => {
    if (ok('연결을 해제할까요?')) {
      await api('/hooks', { op: 'remove', id });
      await actions.get('hooks')();
    }
  });

  const picker = (b) => api('/picker', b);
  on('cloud', async () => {
    const status = await picker({ op: 'status' });
    const labels = { google: 'Google Drive', dropbox: 'Dropbox' };
    if (status.provider) return actions.get('cloudList')();
    show(
      '외부 드라이브',
      button('cloudLink', '공유 주소에서 가져오기') +
        (status.enabled.length
          ? hint(
              '현재 탭에서 로그인합니다. 작성 중인 메시지는 먼저 저장하세요. 연결은 이 기기에서 최대 30분 동안 유지됩니다.',
            ) + bits(...status.enabled.map((k) => button('cloudConnect', labels[k] + ' 로그인', k)))
          : hint('계정에서 직접 파일을 선택하려면 HTTPS 서버에 Google 또는 Dropbox 앱을 등록하세요.')),
    );
  });
  on('cloudConnect', async (provider) => {
    const x = await picker({ op: 'start', provider });
    location.assign(x.url);
  });
  on('cloudEnd', async () => {
    await picker({ op: 'disconnect' });
    closeModal();
  });
  on('cloudList', async () => {
    const f = show(
      '드라이브 파일 선택',
      bits(button('cloudLink', '공유 주소 사용'), button('cloudEnd', '계정 연결 해제')) +
        field('파일명', 'query', '', '최근 100개', false) +
        hint('가져온 파일은 현재 대화방에 전송됩니다. Google 문서는 PDF로 변환합니다.') +
        '<div class="cloudFiles"></div>',
      (b) => search(b.query),
      '검색',
    );
    async function search(query) {
      const { files } = await picker({ op: 'list', query });
      f.querySelector('.cloudFiles').innerHTML =
        files.map((v) => line('cloudSend', 'FileText', v.name + ' · ' + sizeText(v.size), v.id)).join('') ||
        hint('표시할 파일이 없습니다.');
    }
    await search('');
  });
  on('cloudSend', async (id) => {
    const room = current,
      board = isBoard(currentRoom());
    if (!ok(roomLabel(currentRoom()) + '에 이 파일을 전송할까요?')) return;
    const f = await picker({ op: 'download', id });
    await notify('post', { room, board, title: board ? f.name : '', text: '', files: [f.id] });
  });
  on('formatLink', () =>
    show('링크 삽입', field('링크 주소', 'url', '', 'https://', true, 2048, 'url'), (b) => {
      if (!linkParts(b.url)) throw Error('웹 주소를 확인하세요.');
      closeModal();
      insert(b.url);
    }),
  );
  on('shortcuts', () =>
    show(
      '단축키',
      hint('Windows에서는 ⌘ 대신 Ctrl을 사용합니다.') +
        [
          ['⌘ J', '방 전환'],
          ['⌘ K', '전체 검색'],
          ['⌘ F', '이 방 검색'],
          ['⌘ U', '파일 첨부'],
          ['⌘ ⇧ M', '멤버 멘션'],
          ['⌘ ⇧ L', '화면 잠금'],
          ['⌘ /', '단축키 목록'],
          ['Shift Enter', '줄바꿈'],
          ['Esc', '닫기'],
        ]
          .map(([k, n]) => bits('<kbd>' + k + '</kbd>', n))
          .join(''),
    ),
  );
  on('orgEdit', (id) => {
    const m = named(id);
    show(
      '소속과 직책 · ' + m.name,
      field('부서', 'department', m.department, '본부 / 부서 / 팀', false, 60) +
        field('직책', 'role', m.role, '', false, 30),
      (b) => notify('orgEdit', { id, ...b }, actions.get('employees')),
    );
  });

  function remembered() {
    try {
      return JSON.parse(localStorage.getItem('rememberedTeams') || '[]');
    } catch {
      return [];
    }
  }
  on('rememberTeam', () => {
    const next = [
      { login: state.login, name: state.name },
      ...remembered().filter((t) => t.login !== state.login),
    ];
    localStorage.setItem('rememberedTeams', JSON.stringify(next.slice(0, 15)));
    toast('다음 로그인에 사용할 기본 아이디를 저장했습니다.');
    actions.get('teamLogin')(state.login);
  });
  on('clearTeams', () => {
    localStorage.removeItem('rememberedTeams');
    actions.get('teamLogin')('');
  });

  on('roomDigest', async (id) => {
    show(roomLabel(room(id)) + ' · 미확인 대화', button('home', '업무 홈') + '<div id="digest"></div>');
    summaryQuery = {
      kind: 'summary',
      room: id,
      from: (state.prefs.reads[id] || 0) + 1,
      boardFrom: (state.prefs.boardReads[id] || 0) + 1,
      to: Date.now(),
      unread: true,
      provider: state.ai.localChat ? state.ai.chat : '',
    };
    await summarize(0);
  });

  return {
    act,
    submit,
    gate,
    remembered,
    apply,
    away,
    menu,
    settings,
    roomMenu,
    receipt,
    messageMenu,
    inHours,
    split,
    splitBox,
    favorites,
    ordered,
    panelTools,
    linkCard,
    taskRow,
    occurrences,
    banner,
    calendarName,
  };
})();
