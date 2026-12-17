export function teamData(name, demo = false) {
  const now = Date.now();
  const at = (minutes) => now - minutes * 60000;
  const members = [
    {
      id: 'me',
      name: '정우진',
      role: '팀 관리자',
      avatar: demo ? 'u0' : '',
      status: '',
      department: '',
      joined: now,
    },
  ];
  const rooms = [],
    messages = [];
  const preferences = { me: { stars: [], marks: [], muted: [], reads: {}, folders: {}, notify: true } };
  const team = {
    name,
    demo,
    members,
    rooms,
    messages,
    preferences,
    scheduled: [],
    events: [],
    admin: 'me',
  };
  function room(id, name, kind = 'chat', description = '', users = members.map((m) => m.id), priv = false) {
    rooms.push({ id, name, kind, description, users, private: priv, owner: 'me', pin: '', created: now });
  }
  function say(id, room, author, minutes, text, extra = {}) {
    messages.push({ id, room, author, time: at(minutes), text, reactions: {}, files: [], ...extra });
  }
  if (demo) {
    for (const [i, [n, d, r]] of [
      ['김서윤', '디자인', '브랜드 디자이너'],
      ['박도현', '마케팅', '마케터'],
      ['이유진', '디자인', '아트 디렉터'],
      ['최준호', '개발', '프론트엔드 개발자'],
      ['한지민', '기획', '프로젝트 매니저'],
    ].entries())
      members.push({
        id: 'p' + i,
        name: n,
        department: d,
        role: r,
        avatar: 'u' + (i + 1),
        sample: true,
        status: '',
      });
    room('brand', '브랜드 디자인', 'chat', '캠페인 시안과 디자인 피드백을 나누는 공간');
    room('news', '공지사항', 'board', '팀 전체 공지를 공유합니다.');
    room('general', '팀 라운지');
    room('marketing', '마케팅');
    room('project', '웹사이트 리뉴얼');
    room('notes', '회의록', 'board');
    room('mgmt', '운영진', 'chat', '', ['me', 'p2', 'p4'], true);
    preferences.me.stars = ['brand', 'news'];
    for (const i of [0, 1, 2, 3, 4]) room('dm' + i, '', 'dm', '', ['me', 'p' + i], true);
    const old = '여름 캠페인 최종 시안은 금요일 오후 3시까지 공유해 주세요.';
    say('notice', 'brand', 'p4', 1441, old, { noticeOnly: true });
    rooms[0].pin = 'notice';
    say(
      'one',
      'brand',
      'p0',
      52,
      '다들 좋은 아침이에요! ☀️  여름 캠페인 메인 비주얼 후보 두 장 공유드려요.\n시원한 호수와 따뜻한 구시가지 중 어떤 분위기가 더 좋을까요?',
      {
        files: [
          { id: 'lake', name: 'Annecy_Lake.jpg', type: 'image/jpeg' },
          { id: 'canal', name: 'Annecy_Canal.jpg', type: 'image/jpeg' },
        ],
        reactions: { '👍': ['p1', 'p3', 'me', 'p4'], '❤️': ['p2', 'p4'] },
      },
    );
    say('two', 'brand', 'p1', 47, '첫 번째 사진에 한 표요! 파란색이 우리 브랜드 컬러랑 잘 맞아요. 🙌', {
      parent: 'one',
    });
    say('three', 'brand', 'p2', 43, '저도 호수 쪽이 좋아요. 타이틀은 왼쪽 위에 넣어볼까요?', {
      parent: 'one',
    });
    say('four', 'brand', 'p0', 41, '좋아요! 두 가지 배치로 작업해 볼게요.', { parent: 'one' });
    say(
      'five',
      'brand',
      'me',
      31,
      '@김서윤 호수 사진으로 진행해 주세요. 구시가지 컷은 서브 배너에 써도 좋겠어요!',
      { reactions: { '👌': ['p0', 'p2'] } },
    );
    say('six', 'brand', 'p0', 12, '네, 반영할게요! 업데이트한 가이드도 확인 부탁드려요.', {
      files: [{ id: 'guide', type: 'application/pdf', name: '여름 캠페인 디자인 가이드.pdf' }],
    });
    say(
      'board1',
      'news',
      'p4',
      70,
      '이번 주 금요일 오후 3시에 팀 전체 리뷰를 진행합니다. 각자 작업한 시안을 준비해 주세요.',
      { title: '금요일 디자인 리뷰 안내' },
    );
    say('board2', 'news', 'me', 2880, '외부 미팅 전에는 팀 캘린더에 일정을 등록해 주세요.', {
      title: '팀 캘린더 사용 안내',
    });
    say('general1', 'general', 'p4', 80, '금요일 점심 메뉴를 골라 주세요!', {
      poll: {
        options: ['파스타', '샤브샤브', '비빔밥'],
        votes: { p0: [0], p1: [1], p3: [0] },
        multiple: false,
      },
    });
    say('general2', 'general', 'p3', 13, '이번에는 파스타 어때요?');
    say('mark1', 'marketing', 'p1', 190, '여름 캠페인 채널별 문구 초안', {
      task: { done: false, assignee: 'p1', due: now + 86400000 },
    });
    say('site1', 'project', 'p3', 241, '이번 주에는 반응형 화면을 정리할 예정입니다.');
    say(
      'call1',
      'notes',
      'p4',
      1540,
      '메인 비주얼을 먼저 정한 뒤 채널별 이미지와 카피를 확정하기로 했습니다.',
      { title: '캠페인 킥오프 회의' },
    );
    say('admin1', 'mgmt', 'p2', 221, '다음 리뷰 시간에 제작 일정도 함께 확인해요.');
    say('dm01', 'dm0', 'p0', 8, '가이드 확인하시면 의견 부탁드려요 😊');
    say('dm11', 'dm1', 'p1', 31, '캠페인 문구 정리해서 보내드릴게요.');
    say('dm21', 'dm2', 'p2', 45, '내일 회의에서 뵐게요!');
    say('dm31', 'dm3', 'p3', 119, '웹 작업 일정 확인했습니다.');
    say('dm41', 'dm4', 'p4', 145, '캘린더에 리뷰 일정 추가했어요.');
    team.events.push({
      id: 'review',
      title: '디자인 리뷰',
      room: 'brand',
      time: now + 86400000,
      author: 'me',
      note: '메인 비주얼 및 배너 확인',
    });
    preferences.me.marks = ['six'];
    for (const r of rooms) preferences.me.reads[r.id] = now;
    preferences.me.reads.general = preferences.me.reads.dm0 = 0;
  } else {
    room('general', '일반', 'chat', '팀원들과 자유롭게 이야기해 보세요.');
    room('news', '공지사항', 'board');
    preferences.me.stars = ['general', 'news'];
  }
  room('self-me', '나와의 대화', 'self', '', ['me'], true);
  return team;
}
