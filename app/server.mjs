import { lanAddress } from './lan.mjs';
import { connectors } from './connect.mjs';
import { workAction, visibleEvents } from './work.mjs';
import { teamAction, dataFor } from './team.mjs';
import { documents } from './documents.mjs';
import { live } from './live.mjs';
import {
  security,
  isAdmin,
  person,
  rules,
  enforce,
  network,
  addressOf,
  audit,
  inviteInfo,
  manages,
  topicRoom,
  filePolicy,
} from './policy.mjs';
import { storage, lookupFile } from './files.mjs';
import { maintain, preferences, appVersion } from './storage.mjs';
import { accounts } from './accounts.mjs';
import { project, mentions, workspaceAction, incremental, canSeeMessage } from './workspace.mjs';
import { aiRequest, aiStatus } from './assistant.mjs';
import http from 'node:http';
import { readFileSync, mkdirSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, extname } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { networkInterfaces, homedir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { teamData } from './seed.mjs';

const root = fileURLToPath(new URL('./public/', import.meta.url));
const hosted = process.env.ANNECY_ORIGIN || '';
if (hosted && (new URL(hosted).origin !== hosted || !hosted.startsWith('https://')))
  throw Error('HTTPS 주소를 확인하세요.');
const version = appVersion(fileURLToPath(new URL('.', import.meta.url)));
const data = process.env.ANNECY_DIR || join(homedir(), 'Library/Application Support/Annecy Talk');
mkdirSync(data, { recursive: true, mode: 0o700 });
process.umask(0o077);
const db = new DatabaseSync(join(data, 'talk.sqlite3'));
db.exec(
  'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, body TEXT); CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, team TEXT, author TEXT, name TEXT, mime TEXT, body BLOB)',
);
const uid = () => randomBytes(16).toString('hex');
const hash = (t) => createHash('sha256').update(t).digest('hex');
const maintenance = await maintain(db, data);
const auth = accounts(db, check);
const stored = db.prepare('SELECT body FROM state WHERE id=1').get();
let state = stored
  ? JSON.parse(stored.body)
  : { teams: { demo: teamData('아네시 스튜디오', true) }, sessions: {}, invites: {}, last: 'demo' };
const save = () => db.prepare('INSERT OR REPLACE INTO state VALUES (1,?)').run(JSON.stringify(state));
const samples = { lake: 'lake.jpg', canal: 'canal.jpg', guide: 'guide.pdf' };
if (!stored) {
  for (const msg of state.teams.demo.messages)
    for (const f of msg.files) f.size = statSync(join(root, 'media', samples[f.id])).size;
  save();
}
for (const t of Object.values(state.teams)) preferences(t, aiStatus());
if (!stored && hosted) {
  state.teams.demo = teamData('Annecy Talk');
  preferences(state.teams.demo, aiStatus());
}
save();
if (!maintenance.existing) await maintenance.saveCopy();
const services = {
  state: () => state,
  auth,
  check,
  str,
  db,
  revoke,
  hosted,
  save,
  hash,
  uid,
  root,
  samples,
  sessionFor,
  signal,
  readFiles,
};
const access = security(services),
  blobs = storage(services);
const realtime = live(
    {
      ...services,
      usingPC: (team, user) =>
        [...presence.values()].some(
          (x) =>
            x.user === user &&
            x.team === team &&
            x.active &&
            Date.now() - x.time < 60000 &&
            !/Mobile|Android/i.test(x.device || ''),
        ),
    },
    access,
  ),
  library = documents(services, blobs);
const connector = connectors({ ...services, change, blobs, realtime, data });
const presence = new Map();
function statusFor(team, user) {
  const now = Date.now();
  const list = [...presence.values()].filter(
    (x) => x.team === team && x.user === user && now - x.time < 90000,
  );
  const connected = online.has(team + ':' + user);
  const status = !connected
    ? 'offline'
    : !list.length || list.some((x) => x.active && now - x.time < 40000)
      ? 'online'
      : 'away';
  return {
    status,
    typing: connected
      ? list.filter((x) => x.active && now - x.time < 5500 && x.typing).map((x) => x.room)
      : [],
  };
}
function publish(s) {
  const t = state.teams[s.team];
  const status = statusFor(s.team, s.user);
  for (const [res, u] of sockets)
    if (u.team === s.team && !res.destroyed && !res.writableEnded) {
      const typing = status.typing.filter((id) =>
        t.rooms.some((r) => r.id === id && r.users.includes(u.user) && r.users.includes(s.user)),
      );
      res.write(
        'event: presence\ndata: ' + JSON.stringify({ id: s.user, status: status.status, typing }) + '\n\n',
      );
    }
}
function revoke(key) {
  delete state.sessions[key];
  for (const [res, other] of sockets)
    if (other.key === key) {
      res.write('event: revoke\ndata: logout\n\n');
      res.end();
    }
}
const sockets = new Map(),
  online = new Map();
function signal(team) {
  for (const [res, s] of sockets)
    if (s.team === team && !res.writableEnded && !res.destroyed) res.write('data: refresh\n\n');
}
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
function check(condition, message = '접근할 수 없습니다.', status = 403) {
  if (!condition) fail(message, status);
}
function str(value, max = 120, required = true) {
  const v = typeof value === 'string' ? value.trim() : '';
  check((!required || v) && v.length <= max, '내용과 글자 수를 확인해 주세요.', 400);
  return v;
}
function roomFor(t, user, id) {
  const r = t.rooms.find((r) => r.id === id);
  check(r?.users.includes(user), '참여 중인 대화방에서만 가능합니다.');
  return r;
}
function sessionFor(req, relaxed = false) {
  const cookie = req.headers.cookie?.match(/(?:^|; )annecy=([a-f0-9]+)/)?.[1];
  const key = hash(cookie || '');
  const session = state.sessions[key];
  check(
    session &&
      (!session.expires || session.expires > Date.now()) &&
      state.teams[session.team]?.members.some((m) => m.id === session.user) &&
      (!session.owner || hosted || req.socket.localPort === server.address().port) &&
      (!session.owner || hosted || req.socket.localAddress === '127.0.0.1') &&
      !state.teams[session.team]?.members.find((m) => m.id === session.user)?.blocked,
    '다시 접속해 주세요.',
    401,
  );
  const actor = {
    ...session,
    key,
    ip: addressOf(req, hosted),
    device: String(req.headers['user-agent'] || ''),
  };
  network(state.teams[actor.team], actor, check);
  if (!relaxed) {
    const g = access.gate(actor);
    check(!g.locked && !g.expired && !g.setup, '인증이 필요합니다.', 423);
  }
  return actor;
}
function issue(res, session) {
  const secret = uid() + uid();
  const address = addressOf(res.req, hosted);
  network(state.teams[session.team], { ...session, ip: address }, check);
  const device = String(res.req.headers['user-agent'] || '').slice(0, 160);
  audit(state.teams[session.team], session.user, '로그인', device, address);
  const previous = res.req.headers.cookie?.match(/(?:^|; )annecy=([a-f0-9]+)/)?.[1];
  if (previous) revoke(hash(previous));
  state.sessions[hash(secret)] = {
    ...session,
    ip: address,
    device,
    started: Date.now(),
    expires: Date.now() + 31536000000,
  };
  res.setHeader(
    'Set-Cookie',
    'annecy=' + secret + '; HttpOnly; Path=/; SameSite=Lax; Max-Age=31536000' + (hosted ? '; Secure' : ''),
  );
}
function snapshot(s, params = new URLSearchParams()) {
  const t = state.teams[s.team],
    me = s.user;
  const rooms = t.rooms.filter((r) => r.users.includes(me));
  const canSee = (id) => rooms.some((r) => r.id === id);
  const actor = person(t, me);
  const members = t.members
    .filter((m) => !actor.guest || rooms.some((r) => r.users.includes(m.id)))
    .map((m) => ({
      ...m,
      ...(m.id === me || rooms.some((r) => r.users.includes(m.id))
        ? {}
        : { phone: undefined, email: undefined }),
      statusLive:
        m.away?.start <= Date.now() && Date.now() < m.away.end
          ? 'away'
          : m.sample
            ? ['p0', 'p1', 'p3'].includes(m.id)
              ? 'online'
              : 'offline'
            : statusFor(s.team, m.id).status,
      online: m.sample ? ['p0', 'p1', 'p3'].includes(m.id) : online.has(s.team + ':' + m.id),
    }));
  const messages = t.messages.filter((m) => canSee(m.room));
  function receipts(board) {
    const mode = actor.guest ? 'off' : rules(t).receipts;
    const own = new Map();
    if (mode === 'author')
      for (const m of messages) {
        if (m.author !== me || m.deleted || !canSeeMessage(m, t.preferences[me])) continue;
        if ((m.board ?? t.rooms.find((r) => r.id === m.room)?.kind === 'board') !== board) continue;
        if (!own.has(m.room)) own.set(m.room, []);
        own.get(m.room).push(m.time);
      }
    return Object.fromEntries(
      rooms.map((r) => [
        r.id,
        Object.fromEntries(
          (mode === 'off' ? [] : r.users).map((u) => {
            const p = t.preferences[u];
            const time = (board ? p?.boardReads : p?.reads)?.[r.id] || 0;
            return [u, mode === 'author' ? own.get(r.id)?.findLast((n) => n <= time) || 0 : time];
          }),
        ),
      ]),
    );
  }
  return {
    me,
    team: s.team,
    name: t.name,
    demo: t.demo,
    admin: isAdmin(t, me),
    teamOwner: me === t.admin,
    adminId: t.admin,
    guest: !!actor.guest,
    policy: {
      receipts: rules(t).receipts,
      mark: rules(t).mark,
      invite: rules(t).invite,
      external: rules(t).external,
    },
    otp: !!access.info(s).secret,
    screens: realtime.list(s),
    pushKey: realtime.key,
    owner: s.owner || false,
    teams: s.owner ? Object.entries(state.teams).map(([id, g]) => ({ id, name: g.name })) : [],
    members,
    ...project(t, me, rooms, messages, params),
    ...dataFor(t, s),
    login: auth.current(s)?.login || '',
    hosted: !!hosted,
    ai: aiStatus(),
    publicRooms: t.rooms
      .filter((r) => !actor.guest && !r.closed && !r.private && !canSee(r.id))
      .map((r) => ({ name: r.name, id: r.id, description: r.description })),
    scheduled: t.scheduled.filter((m) => m.author === me && canSee(m.room)),
    events: visibleEvents(t, me),
    sharing: !!lan && s.owner,
    address: lan && s.owner ? 'http://' + lanIp + ':' + lan.address().port + '/' : '',
    phonePair:
      s.owner && phonePair?.team === s.team && phonePair.room
        ? { id: phonePair.id, room: phonePair.room }
        : null,
    boardReadBy: receipts(true),
    readBy: receipts(false),
  };
}
function readFiles(t, s, ids, bulk = false) {
  if (!Array.isArray(ids)) return [];
  check(ids.length <= (bulk ? 100 : 10), '첨부 수를 확인해 주세요.', 400);
  const files = ids.map((id) => {
    const source = t.messages.find(
      (m) =>
        canSeeMessage(m, t.preferences[s.user]) &&
        m.files.some((f) => f.id === id) &&
        t.rooms.some((r) => r.id === m.room && r.users.includes(s.user)),
    );
    if (source) {
      filePolicy(t, s, false, check);
      return source.files.find((f) => f.id === id);
    }
    const row = db
      .prepare(
        'SELECT id,name,mime AS type,coalesce(size,length(body)) AS size FROM files WHERE id=? AND team=? AND author=?',
      )
      .get(String(id), s.team, s.user);
    check(row, '파일을 다시 선택해 주세요.', 400);
    return row;
  });
  return files;
}
const toggle = (a, item) => (a.includes(item) ? a.filter((x) => x !== item) : [...a, item]);
function change(s, b) {
  const t = state.teams[s.team],
    me = s.user,
    p = t.preferences[me],
    user = t.members.find((x) => x.id === me),
    now = Date.now();
  const member = (id) => t.members.some((m) => m.id === id && !m.blocked);
  const people = (ids) => [...new Set([me, ...(Array.isArray(ids) ? ids : []).filter(member)])];
  const admin = () => check(isAdmin(t, me));
  enforce(t, s, b, check);
  const getRoom = () => roomFor(t, me, b.room);
  const msg = t.messages.find((m) => m.id === b.id);
  const message = () => {
    check(msg && !msg.deleted && canSeeMessage(msg, p), '메시지가 없습니다.', 404);
    return roomFor(t, me, msg.room);
  };
  function post(r, text, extra = {}) {
    const m = { id: uid(), room: r.id, author: me, text, time: now, files: [], reactions: {}, ...extra };
    mentions(m, t, r);
    t.messages.push(m);
    ((m.board ?? r.kind === 'board') ? p.boardReads : p.reads)[r.id] = now;
    return { id: m.id, room: r.id };
  }
  switch (b.action) {
    case 'newTeam':
    case 'switch': {
      check(s.owner);
      let id = b.id;
      if (b.action === 'newTeam') {
        id = uid();
        state.teams[id] = teamData(str(b.name, 40));
        preferences(state.teams[id], aiStatus());
        state.teams[id].members[0].name = user.name;
      }
      check(Object.hasOwn(state.teams, id));
      state.sessions[s.key].team = id;
      state.last = id;
      return { team: id };
    }
    case 'teamName':
      admin();
      t.name = str(b.name, 40);
      break;
    case 'userSettings': {
      const start = Number(b.from),
        end = Number(b.until);
      check(!b.away || (start > 0 && end > start && end < 8640000000000000), '부재 기간을 확인하세요.', 400);
      check(
        !b.hours ||
          (/^\d\d:\d\d$/.test(b.start) &&
            /^\d\d:\d\d$/.test(b.end) &&
            b.start < b.end &&
            Array.isArray(b.days) &&
            b.days.length),
        '알림 요일과 시간을 확인하세요.',
        400,
      );
      user.away = b.away ? { start, end, note: str(b.note, 100, false), silent: !!b.silent } : null;
      p.hours = b.hours
        ? {
            days: b.days,
            start: b.start,
            end: b.end,
            offset: Math.min(840, Math.max(-840, Number(b.offset) || 0)),
          }
        : null;
      p.sort = ['recent', 'abc', 'default'].includes(b.sort) ? b.sort : 'default';
      p.dark = !!b.dark;
      p.simultaneous = b.simultaneous !== false;
      p.lock = Number(b.lock) || 0;
      break;
    }
    case 'policy':
    case 'admin':
    case 'block':
      return access.change(s, b);
    case 'orgEdit': {
      admin();
      const m = person(t, b.id);
      check(m && !m.retired && (me === t.admin || m.id === me || !isAdmin(t, m.id)));
      m.department = str(b.department, 60, false);
      m.role = str(b.role, 30, false);
      audit(t, me, '소속과 직책', m.name, s.ip);
      return {};
    }
    case 'profile': {
      const name = str(b.name, 24);
      check(!t.members.some((m) => m.name === name && m.id !== me), '이미 사용 중인 이름입니다.', 400);
      const status = str(b.status, 50, false),
        role = str(b.role, 30, false),
        department = str(b.department, 60, false);
      if (b.photo)
        check(
          typeof b.photo === 'string' &&
            /^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(b.photo) &&
            b.photo.length < 85000,
          '작은 사진을 선택해 주세요.',
          400,
        );
      Object.assign(user, {
        name,
        status,
        role,
        department,
        email: str(b.email ?? user.email, 254, false),
        phone: str(b.phone ?? user.phone, 40, false),
      });
      if (Number.isInteger(b.color) && b.color >= 0 && b.color < 6) {
        user.color = b.color;
        user.avatar = '';
        delete user.photo;
      }
      if (b.photo) user.photo = b.photo;
      break;
    }
    case 'settings':
      if (['1', '8', '0'].includes(b.quiet)) p.quiet = b.quiet === '0' ? 0 : now + Number(b.quiet) * 3600000;
      p.sound = !!b.sound;
      p.onlyMentions = !!b.onlyMentions;
      p.notify = !!b.notify;
      p.compact = !!b.compact;
      p.enter = !!b.enter;
      break;
    case 'room': {
      const kind = b.kind;
      check(['chat', 'board', 'dm'].includes(kind));
      const dm = kind === 'dm',
        priv = dm || !!b.private;
      const users = people(b.users);
      if (dm) {
        check(users.length > 1 && users.length <= 10, '상대방을 1~9명 선택해 주세요.', 400);
        const found = t.rooms.find(
          (r) =>
            r.kind === 'dm' && r.users.length === users.length && users.every((u) => r.users.includes(u)),
        );
        if (found && !b.separate) return { room: found.id };
      }
      const name = dm ? str(b.name, 100, false) : str(b.name, 100);
      if (!dm) check(!t.rooms.some((r) => !r.closed && r.name === name), '같은 이름의 토픽이 있습니다.', 400);
      const r = {
        id: uid(),
        name,
        kind,
        private: priv,
        auto: b.auto !== false,
        description: str(b.description, 300, false),
        users: dm
          ? users
          : priv
            ? users.filter((id) => id === me || t.members.find((u) => u.id === id)?.sample)
            : b.auto === false
              ? [me]
              : t.members.filter((m) => !m.guest && !m.blocked).map((m) => m.id),
        owner: me,
        pin: '',
        managers: [],
        pins: [],
        created: now,
      };
      if (b.folder) p.folders[r.id] = str(b.folder, 30);
      t.rooms.push(r);
      if (!dm && priv)
        for (const id of users)
          if (!r.users.includes(id))
            t.invitations.push({ id: uid(), room: r.id, from: me, to: id, time: now });
      return { room: r.id };
    }
    case 'join': {
      const r = t.rooms.find((r) => r.id === b.room && !r.private && !r.closed);
      check(r);
      if (!r.users.includes(me)) r.users.push(me);
      return { room: r.id };
    }
    case 'editRoom': {
      const r = getRoom();
      check(topicRoom(r) && manages(t, r, me));
      const name = str(b.name, 100);
      check(
        !t.rooms.some((x) => !x.closed && x.id !== r.id && x.name === name),
        '같은 이름의 토픽이 있습니다.',
        400,
      );
      const description = str(b.description, 300, false);
      r.name = name;
      r.description = description;
      if (r.private && Array.isArray(b.users))
        for (const id of people(b.users)) {
          if (!r.users.includes(id) && !t.invitations.some((x) => x.room === r.id && x.to === id))
            t.invitations.push({ id: uid(), room: r.id, from: me, to: id, time: now });
        }
      break;
    }
    case 'leave': {
      const r = getRoom();
      check(r.kind !== 'self');
      r.users = r.users.filter((x) => x !== me);
      if (r.owner === me) r.owner = r.users[0] || me;
      r.managers = r.managers.filter((id) => id !== me);
      t.invitations = t.invitations.filter((i) => i.room !== r.id || i.from !== me);
      p.stars = p.stars.filter((x) => x !== r.id);
      t.scheduled = t.scheduled.filter((m) => m.author !== me || m.room !== r.id);
      break;
    }
    case 'folder':
      p.folders[getRoom().id] = str(b.name, 30, false);
      break;
    case 'star':
      p.stars = toggle(p.stars, getRoom().id);
      break;
    case 'mute':
      p.muted = toggle(p.muted, getRoom().id);
      delete p.modes[b.room];
      break;
    case 'read': {
      const r = getRoom(),
        reads = (b.board ?? r.kind === 'board') ? p.boardReads : p.reads;
      reads[r.id] = Math.max(reads[r.id] || 0, Math.min(now, Number(b.time) || now));
      break;
    }
    case 'drive': {
      const files = readFiles(t, s, b.files);
      const r = t.rooms.find((x) => x.kind === 'self' && x.users.includes(me));
      check(r && files.length);
      return post(r, '', { files });
    }
    case 'post': {
      const r = getRoom(),
        files = readFiles(
          t,
          s,
          b.files,
          ['chat', 'board'].includes(r.kind) && (b.board ?? r.kind === 'board'),
        ),
        text = str(b.text, 16000, false);
      const title = str(b.title, 160, false);
      check(text || files.length || title, '내용을 입력해 주세요.', 400);
      const board = ['chat', 'board'].includes(r.kind) && (b.board ?? r.kind === 'board');
      check(
        board || files.length <= 1 || !files.some((f) => f.type.startsWith('video/')),
        '동영상은 하나씩 전송해 주세요.',
        400,
      );
      const extra = { title, files, board: !!board };
      if (b.parent) {
        check(files.length <= 10, '댓글에 한 번에 10개까지 첨부할 수 있습니다.', 400);
        check(
          t.messages.some(
            (m) => m.room === r.id && m.id === b.parent && !m.parent && !m.deleted && canSeeMessage(m, p),
          ),
        );
        extra.parent = b.parent;
        extra.board = t.messages.find((m) => m.id === b.parent).board ?? r.kind === 'board';
      }
      if (b.task) {
        const a = b.task.assignee;
        check(r.users.includes(a), '대화방 멤버를 선택해 주세요.', 400);
        extra.task = { assignee: a, done: false, due: Number(b.task.due) || null };
      }
      if (b.poll) {
        const options = [...new Set(b.poll.options.map((x) => str(x, 120)))];
        check(options.length >= 2 && options.length <= 10, '서로 다른 선택지를 2~10개 입력해 주세요.', 400);
        const ends = Number(b.poll.ends) || 0;
        check(!ends || (ends > now && Number.isSafeInteger(ends)), '미래 마감 시각을 입력하세요.', 400);
        extra.poll = {
          options,
          votes: {},
          multiple: !!b.poll.multiple,
          closed: false,
          anonymous: !!b.poll.anonymous,
          ends,
        };
      }
      if (b.approval) {
        check(r.users.includes(b.approval));
        extra.approval = { reviewer: b.approval, status: 'pending' };
      }
      if (b.sendAt) {
        check(
          Number.isFinite(Number(b.sendAt)) && Number(b.sendAt) > now && Number(b.sendAt) < 8640000000000000,
          '미래 시간을 지정해 주세요.',
          400,
        );
        t.scheduled.push({ id: uid(), time: Number(b.sendAt), author: me, room: r.id, text, ...extra });
        return { scheduled: true };
      }
      const result = post(r, text, extra);
      if (b.pin) {
        r.pin = result.id;
        r.pins.unshift(result.id);
      }
      return result;
    }
    case 'cancel':
      t.scheduled = t.scheduled.filter((m) => m.id !== b.id || m.author !== me);
      break;
    case 'forward': {
      message();
      if (msg.files.length) filePolicy(t, s, false, check);
      const r = getRoom();
      return post(r, msg.text || msg.title || '공유한 파일', {
        board: ['chat', 'board'].includes(r.kind) && (b.board ?? r.kind === 'board'),
        files: msg.files,
        via: msg.author,
        title: msg.title || '',
      });
    }
    case 'edit':
      message();
      check(msg.author === me);
      msg.text = str(b.text, 16000);
      msg.edited = true;
      mentions(msg, t, message());
      break;
    case 'delete': {
      const r = message();
      check(msg.author === me);
      const { id, room, author, time, parent, board } = msg;
      t.messages[t.messages.indexOf(msg)] = {
        id,
        room,
        author,
        time,
        parent,
        board,
        deleted: true,
        text: '',
        files: [],
        reactions: {},
      };
      r.pins = r.pins.filter((id) => id !== msg.id);
      r.pin = r.pins[0] || '';
      break;
    }
    case 'react': {
      message();
      const emoji = str(b.emoji, 16);
      check(/^\p{Extended_Pictographic}/u.test(emoji));
      msg.reactions[emoji] = toggle(msg.reactions[emoji] || [], me);
      break;
    }
    case 'pin': {
      const r = message();
      check(!msg.parent);
      r.pins = r.pins.includes(msg.id) ? r.pins.filter((id) => id !== msg.id) : [msg.id, ...r.pins];
      r.pin = r.pins[0] || '';
      break;
    }
    case 'mark':
      message();
      p.marks = toggle(p.marks, msg.id);
      break;
    case 'done':
      message();
      check(msg.task && !msg.task.users);
      msg.task.done = !msg.task.done;
      break;
    case 'review':
      message();
      check(msg.approval?.reviewer === me && msg.approval.status === 'pending');
      msg.approval.status = b.accept ? 'accepted' : 'declined';
      break;
    case 'vote': {
      message();
      const poll = msg.poll;
      check(
        poll &&
          !poll.closed &&
          (!poll.ends || poll.ends > now) &&
          Number.isInteger(b.vote) &&
          poll.options[b.vote] !== undefined,
      );
      const votes = poll.votes[me] || [];
      poll.votes[me] = poll.multiple ? toggle(votes, b.vote) : votes.includes(b.vote) ? [] : [b.vote];
      break;
    }
    case 'closePoll':
      message();
      check(msg.poll && msg.author === me && (!msg.poll.ends || msg.poll.ends > now));
      msg.poll.closed = !msg.poll.closed;
      break;
    case 'event': {
      const r = getRoom();
      const time = Number(b.time);
      check(Number.isFinite(time) && time > 0, '날짜를 선택해 주세요.', 400);
      t.events.push({
        id: uid(),
        room: r.id,
        author: me,
        title: str(b.title),
        note: str(b.note, 600, false),
        time,
      });
      break;
    }
    case 'removeEvent':
      t.events = t.events.filter((e) => !(e.id === b.id && e.author === me));
      break;
    default:
      const context = { ...services, s, t, me, p, b, member, user, getRoom, message, msg, post, now };
      const result = teamAction(context) || workAction(context);
      if (result) return result;
      return workspaceAction({
        ai: aiStatus(),
        t,
        me,
        p,
        b,
        msg,
        getRoom,
        message,
        check,
        str,
        member,
        readFiles: (ids, bulk) => readFiles(t, s, ids, bulk),
      });
  }
  return {};
}
function dispatchDue() {
  for (const [id, t] of Object.entries(state.teams)) {
    const now = Date.now(),
      due = t.scheduled.filter((m) => m.time <= now);
    if (!due.length) continue;
    t.scheduled = t.scheduled.filter((m) => m.time > now);
    for (const m of due)
      if (
        t.rooms.some(
          (r) =>
            r.id === m.room &&
            r.users.includes(m.author) &&
            !r.archived &&
            (!r.readonly || manages(t, r, m.author)),
        )
      ) {
        const item = { ...m, time: now, reactions: {}, scheduled: true };
        mentions(
          item,
          t,
          t.rooms.find((r) => r.id === m.room),
        );
        t.messages.push(item);
        realtime.push(id, item);
        connector.deliver(id, item).catch(() => {});
      }
    save();
    signal(id);
  }
}
setInterval(dispatchDue, 2500);
dispatchDue();
setInterval(() => {
  for (const res of sockets.keys()) if (!res.writableEnded && !res.destroyed) res.write(': heartbeat\n\n');
}, 20000);
const mime = {
  '.webmanifest': 'application/manifest+json',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
const send = (res, obj, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
};
async function read(req, max) {
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    check(n <= max, '요청 크기를 줄여 주세요.', 413);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
let lan, lanIp, phonePair;
const launch = uid() + uid();
let unused = true;
async function handler(req, res) {
  try {
    const { pathname: p, searchParams: params } = new URL(req.url, 'http://localhost');
    const local =
      !hosted && req.socket.localAddress === '127.0.0.1' && req.socket.localPort === server.address().port;
    const host = hosted ? new URL(hosted).host : req.socket.localAddress + ':' + req.socket.localPort;
    check(req.headers.host === host);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    if (/^\/vendor\/(calendar\.js|pdf(\.worker)?\.min\.mjs)$/.test(p)) {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      return res.end(readFileSync(join(root, '..', p)));
    }
    if (/^\/shared\/[0-9a-f]{64}$/.test(p)) {
      const key = hash(p.slice(8));
      for (const [team, t] of Object.entries(state.teams)) {
        const v = t.shares?.find((x) => x.key === key && x.until > Date.now());
        if (!v || !rules(t).external || person(t, v.by)?.blocked) continue;
        const owner = {
          team,
          user: v.by,
          ip: addressOf(req, hosted),
          device: String(req.headers['user-agent'] || ''),
        };
        network(t, owner, check);
        return await blobs.download(req, res, owner, lookupFile(t, owner, v.file), true, true);
      }
      fail('링크가 만료되었습니다.', 404);
    }
    if (p === '/version') return send(res, version());
    if (local && unused && p === '/start/' + launch) {
      unused = false;
      for (const [k, s] of Object.entries(state.sessions)) if (s.owner) delete state.sessions[k];
      if (!auth.current({ user: 'me' })) issue(res, { owner: true, user: 'me', team: state.last });
      save();
      res.writeHead(303, { Location: '/' });
      res.end();
      return;
    }
    if (
      p === '/' ||
      /^\/(app\.js|mobile\.(js|css)|plus\.css|plus\.js|studio\.js|sw\.js|app\.webmanifest|icons\.js|suite\.js|i18n\.js|office\.js|tools\.js|suite\.css|locales\/[A-Za-z-]+\.json|style\.css|media\/(u[0-5]\.jpg|logo\.png|mobile-(192|512)\.png))$/.test(
        p,
      )
    ) {
      const file = p === '/' ? '/index.html' : p;
      res.setHeader('Content-Type', mime[extname(file)]);
      res.end(readFileSync(join(root, file)));
      return;
    }
    if(p==='/mcp' && req.method!=='POST') {
      res.writeHead(405,{Allow:'POST'});
      return res.end();
    }
    if (/^\/hooks\/[0-9a-f]{64}$/.test(p) && req.method === 'HEAD') {
      res.writeHead(200);
      return res.end();
    }
    if (req.method === 'POST' && (p === '/mcp' || /^\/hooks\/[0-9a-f]{64}$/.test(p))) {
      check(!req.headers.origin || req.headers.origin === (hosted || 'http://' + host));
      const b = JSON.parse((await read(req, 1000000)).toString());
      const result = p === '/mcp' ? connector.mcp(req, b) : connector.incoming(req, p.slice(7), b);
      if (!result) {
        res.writeHead(202);
        return res.end();
      }
      return send(res, result);
    }
    if (req.method === 'POST') {
      check(
        req.headers['x-annecy'] === '1' &&
          (!req.headers.origin || req.headers.origin === (hosted || 'http://' + host)),
      );
      if (p === '/display') {
        realtime.frame(req, await read(req, 2000000));
        return send(res, { ok: true });
      }
      if (p === '/file') return send(res, await blobs.upload(req));
      const body = JSON.parse((await read(req, 400000)).toString());
      if (p === '/login') {
        const login = await auth.credentials(req, body, true);
        const t = state.teams[login.team];
        check(
          t?.members.some((m) => m.id === login.user && !m.blocked),
          '로그인할 수 없습니다.',
          401,
        );
        login.owner = login.user === 'me' && !!(local || hosted);
        access.verify(login, body.otp);
        if (local && login.owner) state.last = login.team;
        issue(res, login);
        save();
        return send(res, { ok: true });
      }
      if (p === '/join' && hosted && !db.prepare('SELECT 1 FROM accounts LIMIT 1').get()) {
        const bootstrap = process.env.ANNECY_SETUP;
        check(bootstrap?.length >= 32 && hash(bootstrap) === hash(String(body.token)));
        const name = str(body.name, 24),
          record = await auth.credentials(req, body);
        check(!db.prepare('SELECT 1 FROM accounts LIMIT 1').get());
        const owner = { user: 'me', team: state.last, owner: true };
        auth.bind(owner, record);
        state.teams[state.last].members[0].name = name;
        issue(res, owner);
        save();
        return send(res, { ok: true });
      }
      if (p === '/join') {
        const key = hash(String(body.token));
        const phone = phonePair?.key === key;
        const inv = phone ? phonePair : state.invites[key];
        check(inv && inv.until > Date.now(), '초대 링크가 만료되었거나 사용되었습니다.');
        const t = state.teams[inv.team],
          id = uid();
        // A repeated scan in the same browser should reopen the existing conversation.
        function openPhoneChat(user) {
          const result = change({ team: inv.team, user }, { action: 'room', kind: 'dm', users: [t.admin] });
          phonePair = { id: inv.id, team: inv.team, room: result.room };
          save();
          signal(inv.team);
          return send(res, { ok: true, room: result.room, team: inv.team });
        }
        if (phone && req.headers.cookie) {
          let previous;
          try {
            previous = sessionFor(req);
          } catch (err) {
            if (err.status !== 401) throw err;
          }
          if (previous?.team === inv.team && !previous.owner) return openPhoneChat(previous.user);
        }
        let name = phone ? '내 휴대폰' : str(body.name, 24);
        if (phone) {
          let number = 1;
          while (t.members.some((m) => m.name === name)) name = '내 휴대폰 ' + ++number;
        }
        check(!t.members.some((m) => m.name === name), '이미 사용 중인 이름입니다.', 400);
        network(t, { ip: addressOf(req, hosted) }, check);
        if (body.login || body.password || hosted || rules(t).requireOtp || rules(t).expiry) {
          const record = await auth.credentials(req, body);
          check(
            state.invites[key] === inv && inv.until > Date.now() && !t.members.some((m) => m.name === name),
            '초대를 다시 확인하세요.',
            409,
          );
          auth.bind({ user: id, team: inv.team }, record);
        }
        t.members.push({
          id,
          name,
          guest: !!inv.guest,
          joined: Date.now(),
          role: inv.guest ? '준회원' : '멤버',
          department: '',
          status: '',
          avatar: '',
          color: t.members.length % 6,
        });
        t.preferences[id] = { stars: [], marks: [], muted: [], folders: {}, reads: {}, notify: true };
        for (const r of t.rooms)
          if (
            topicRoom(r) &&
            !r.closed &&
            !r.archived &&
            ((!inv.guest && !r.private && r.auto !== false) ||
              (inv.rooms?.includes(r.id) &&
                (!r.private || (r.users.includes(inv.by) && manages(t, r, inv.by)))))
          )
            r.users.push(id);
        t.rooms.push({
          name: '나와의 대화',
          kind: 'self',
          id: 'self-' + id,
          private: true,
          users: [id],
          owner: id,
          pin: '',
          description: '',
        });
        preferences(t, aiStatus());
        issue(res, { user: id, team: inv.team });
        if (phone) return openPhoneChat(id);
        delete state.invites[key];
        save();
        signal(inv.team);
        return send(res, { ok: true });
      }
      const s = sessionFor(req, ['/logout', '/security', '/account'].includes(p));
      if (p === '/picker') {
        check(!person(state.teams[s.team], s.user).guest && body.op !== 'callback');
        return send(res, await connector.picker(req, body));
      }
      if (p === '/hooks') return send(res, await connector.hooks(s, body));
      if (p === '/link' || p === '/cloud')
        return send(res, await connector.linked(req, s, body, p === '/cloud'));
      if (p === '/preview') {
        const v = await library.preview(s, body, res);
        if (v) return send(res, v);
        return;
      }
      if (p === '/index-pdf') return send(res, library.pdf(s, body));
      if (p === '/ask') return send(res, await library.ask(s, body, req));
      if (p === '/find') {
        const t = state.teams[s.team],
          me = s.user;
        const q = str(body.q, 200, false).toLowerCase();
        const allowed = new Map(
          t.rooms
            .filter(
              (r) =>
                !r.closed && (r.users.includes(me) || (!person(t, me).guest && !r.private && body.public)),
            )
            .map((r) => [r.id, r]),
        );
        const results = [];
        for (let i = t.messages.length - 1; i >= 0; i--) {
          const m = t.messages[i],
            r = allowed.get(m.room);
          if (
            !r ||
            m.deleted ||
            !canSeeMessage(m, t.preferences[me]) ||
            (body.room && m.room !== body.room) ||
            (body.author && m.author !== body.author) ||
            (body.from && m.time < body.from) ||
            (body.to && m.time >= body.to)
          )
            continue;
          if (
            (body.type === 'files' && !m.files.length) ||
            (body.type === 'board' && !m.board) ||
            (body.type === 'poll' && !m.poll)
          )
            continue;
          if (q && ![m.title, m.text, ...m.files.map((f) => f.name)].join(' ').toLowerCase().includes(q))
            continue;
          results.push({
            id: m.id,
            room: r.id,
            name: r.name,
            author: m.author,
            time: m.time,
            text: (m.title || m.text || m.files[0]?.name || '').slice(0, 500),
          });
          if (results.length >= 200) break;
        }
        return send(res, { results });
      }
      if (p === '/screen') return send(res, realtime.screen(s, body));
      if (p === '/push') return send(res, await realtime.subscribe(s, body));
      if (p === '/admin') return send(res, access.adminData(s));
      if (p === '/security') {
        const gate = access.gate(s);
        if (body.op === 'unlock') {
          const old = auth.current(s);
          check(old);
          const v = await auth.credentials(req, { login: old.login, password: body.password }, true);
          check(v.user === s.user);
          delete state.sessions[s.key].locked;
          save();
          return send(res, { ok: true });
        }
        check(
          body.op === 'status' ||
            (!gate.locked &&
              (!gate.expired || gate.setup) &&
              (!gate.setup || ['begin', 'finish'].includes(body.op))),
        );
        const result = access.settings(s, body);
        save();
        return send(res, result);
      }
      if (p === '/logout') {
        check(auth.current(s), '로그아웃 전에 직원 계정을 등록하세요.', 400);
        revoke(s.key);
        save();
        res.setHeader('Set-Cookie', 'annecy=; HttpOnly; Path=/; Max-Age=0' + (hosted ? '; Secure' : ''));
        return send(res, { ok: true });
      }
      if (p === '/account') {
        const old = auth.current(s);
        const details = await auth.credentials(req, body, false, old);
        const active = sessionFor(req, true);
        check(
          !active.locked && (!access.gate(s).expired || body.password !== body.previous),
          '새 비밀번호를 입력하세요.',
          400,
        );
        check(active.team === s.team);
        auth.bind(s, details, old);
        access.info(s).changed = Date.now();
        for (const [k, v] of Object.entries(state.sessions))
          if ((v.team === s.team || s.user === 'me') && v.user === s.user && k !== s.key) revoke(k);
        save();
        return send(res, { ok: true });
      }
      if (p === '/presence') {
        const ident = str(body.client, 64);
        const r = state.teams[s.team].rooms.find((r) => r.id === body.room && r.users.includes(s.user));
        const key = s.key + ident;
        presence.set(key, {
          ...s,
          time: Date.now(),
          room: r?.id,
          typing: !!(r && body.typing),
          active: !!body.active,
        });
        for (const [k, v] of presence) if (Date.now() - v.time > 90000) presence.delete(k);
        publish(s);
        return send(res, { ok: true });
      }
      if (p === '/backup') {
        check(s.owner);
        await maintenance.saveCopy();
        return send(res, { ok: true });
      }
      if (p === '/ai') {
        const t = state.teams[s.team];
        const eligible = () => {
          const actor = sessionFor(req);
          check(actor.team === s.team);
          check(state.teams[s.team] === t, '요청을 다시 시도하세요.', 409);
          return t.messages.filter(
            (m) =>
              m.room === body.room &&
              !m.deleted &&
              canSeeMessage(m, t.preferences[s.user]) &&
              t.rooms.some((r) => r.id === m.room && r.users.includes(s.user)),
          );
        };
        const result = await aiRequest(s, body, t, eligible, check, str);
        return send(res, result);
      }
      if (p === '/cancel-phone') {
        check(s.owner && local);
        if (phonePair?.team === s.team && phonePair.id === body.id && !phonePair.room) phonePair = null;
        return send(res, { ok: true });
      }
      if (p === '/invite' || p === '/open') {
        const invitation = inviteInfo(state.teams[s.team], s, body, check);
        check((s.owner && local) || (p === '/invite' && !body.phone && (hosted || lan)));
        check(
          !body.phone || !(rules(state.teams[s.team]).requireOtp || rules(state.teams[s.team]).expiry),
          '2단계 인증 팀은 직원 계정을 이용하세요.',
        );
        if (hosted) {
          check(p === '/invite' && !body.phone);
          const token = uid() + uid();
          state.invites[hash(token)] = invitation;
          save();
          return send(res, await connector.invite(hosted + '/#join=' + token, body.email));
        }
        if (!lan) {
          const ip = process.env.ANNECY_TEST ? '127.0.0.1' : lanAddress(networkInterfaces());
          check(ip, '같은 Wi-Fi에 연결한 뒤 다시 시도해 주세요.', 400);
          const srv = http.createServer({ requestTimeout: 3600000 }, handler);
          await new Promise((resolve, reject) => {
            srv.once('error', reject);
            srv.listen(process.env.ANNECY_TEST ? 0 : server.address().port, ip, resolve);
          });
          lan = srv;
          lanIp = ip;
        }
        if (p === '/open') return send(res, { ok: true });
        if (body.phone === true) {
          const token = uid();
          const id = uid();
          const until = Date.now() + 600000;
          phonePair = { key: hash(token), id, team: s.team, until };
          return send(res, {
            id,
            until,
            url: 'http://' + lanIp + ':' + lan.address().port + '/#phone=' + token,
          });
        }
        const token = uid() + uid();
        state.invites[hash(token)] = invitation;
        save();
        return send(
          res,
          await connector.invite(
            'http://' + lanIp + ':' + lan.address().port + '/#join=' + token,
            body.email,
          ),
        );
      }
      if (p === '/stop') {
        check(s.owner && local);
        phonePair = null;
        state.invites = {};
        save();
        if (lan) {
          for (const [out, who] of sockets) if (!who.owner) out.end();
          lan.close();
          lan.closeAllConnections();
          lan = null;
        }
        return send(res, { ok: true });
      }
      check(p === '/action');
      const nonce = body.nonce ? str(body.nonce, 96) : null;
      const sig = nonce ? hash(JSON.stringify(body)) : null;
      if (nonce) {
        const prior = db
          .prepare('SELECT signature,result FROM deliveries WHERE team=? AND member=? AND nonce=?')
          .get(s.team, s.user, nonce);
        if (prior) {
          check(prior.signature === sig, '같은 전송 번호의 내용이 다릅니다.', 409);
          return send(res, JSON.parse(prior.result));
        }
      }
      let result;
      db.exec('BEGIN IMMEDIATE');
      try {
        result = change(s, body);
        if (nonce)
          db.prepare('INSERT INTO deliveries VALUES(?,?,?,?,?,unixepoch())').run(
            s.team,
            s.user,
            nonce,
            sig,
            JSON.stringify(result),
          );
        save();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        state = JSON.parse(db.prepare('SELECT body FROM state WHERE id=1').get().body);
        throw e;
      }
      signal(s.team);
      const t = state.teams[s.team];
      if (result.id) {
        const item = t.messages.find((m) => m.id === result.id) || t.notes.find((m) => m.id === result.id);
        if (item) {
          realtime.push(s.team, item);
          connector.deliver(s.team, item).catch(() => {});
        }
      }
      return send(res, result);
    }
    const s = sessionFor(req);
    if (p === '/cloud-return') {
      check(!person(state.teams[s.team], s.user).guest);
      await connector.picker(req, { state: params.get('state'), code: params.get('code'), op: 'callback' });
      res.writeHead(303, { Location: '/#cloud' });
      return res.end();
    }
    if (p.startsWith('/screen/')) return realtime.view(s, p.slice(8), res);
    if (p === '/state') {
      const result = snapshot(s, params);
      return send(res, params.has('sync') ? incremental(result, s, params.get('sync')) : result);
    }
    if (p === '/live') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
      });
      sockets.set(res, s);
      const key = s.team + ':' + s.user;
      online.set(key, (online.get(key) || 0) + 1);
      signal(s.team);
      res.on('close', () => {
        sockets.delete(res);
        const n = (online.get(key) || 1) - 1;
        if (!n) online.delete(key);
        else online.set(key, n);
        signal(s.team);
      });
      return;
    }
    if (/^\/file\/[a-zA-Z0-9]+$/.test(p)) {
      const f = lookupFile(state.teams[s.team], s, p.slice(6));
      return await blobs.download(req, res, s, f, params.has('download'));
    }
    fail('찾을 수 없습니다.', 404);
  } catch (e) {
    if (!e.status) console.error(e.message);
    if (!res.headersSent)
      send(res, { error: e.status ? e.message : '요청을 처리할 수 없습니다.' }, e.status || 500);
    else res.end();
  }
}
const server = http.createServer({ requestTimeout: 3600000 }, handler);
const port = Number(process.env.ANNECY_PORT ?? 39172);
server.listen(port, hosted && !process.env.ANNECY_TEST ? '0.0.0.0' : '127.0.0.1', () =>
  hosted
    ? console.log('Annecy Talk ready ' + server.address().port)
    : process.stdout.write('http://127.0.0.1:' + server.address().port + '/start/' + launch + '\n'),
);
if (process.platform === 'win32' && process.env.ANNECY_PARENT) {
  // Windows keeps ppid unchanged after exit. The launcher owns the write end.
  process.stdin.on('end', () => process.exit(0)).on('error', () => process.exit(0)).resume();
} else if (process.env.ANNECY_PARENT) {
  setInterval(() => {
    if (process.ppid !== Number(process.env.ANNECY_PARENT)) process.exit(0);
  }, 2000);
}
