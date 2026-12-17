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
for (const t of Object.values(state.teams)) preferences(t);
if (!stored && hosted) {
  state.teams.demo = teamData('Annecy Talk');
  preferences(state.teams.demo);
}
save();
if (!maintenance.existing) await maintenance.saveCopy();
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
function sessionFor(req) {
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
  return { key, ...session };
}
function issue(res, session) {
  const secret = uid() + uid();
  state.sessions[hash(secret)] = { ...session, expires: Date.now() + 31536000000 };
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
  const members = t.members.map((m) => ({
    ...m,
    ...(m.id === me || rooms.some((r) => r.users.includes(m.id))
      ? {}
      : { phone: undefined, email: undefined }),
    statusLive: m.sample
      ? ['p0', 'p1', 'p3'].includes(m.id)
        ? 'online'
        : 'offline'
      : statusFor(s.team, m.id).status,
    online: m.sample ? ['p0', 'p1', 'p3'].includes(m.id) : online.has(s.team + ':' + m.id),
  }));
  const messages = t.messages.filter((m) => canSee(m.room));
  return {
    me,
    team: s.team,
    name: t.name,
    demo: t.demo,
    admin: me === t.admin,
    owner: s.owner || false,
    teams: s.owner ? Object.entries(state.teams).map(([id, g]) => ({ id, name: g.name })) : [],
    members,
    ...project(t, me, rooms, messages, params),
    login: auth.current(s)?.login || '',
    hosted: !!hosted,
    ai: aiStatus(),
    publicRooms: t.rooms
      .filter((r) => !r.closed && !r.private && !canSee(r.id))
      .map((r) => ({ name: r.name, id: r.id, description: r.description })),
    scheduled: t.scheduled.filter((m) => m.author === me && canSee(m.room)),
    events: t.events.filter((e) => canSee(e.room)),
    sharing: !!lan && s.owner,
    address: lan && s.owner ? 'http://' + lanIp + ':' + lan.address().port + '/' : '',
    phonePair:
      s.owner && phonePair?.team === s.team && phonePair.room
        ? { id: phonePair.id, room: phonePair.room }
        : null,
    boardReadBy: Object.fromEntries(
      rooms.map((r) => [
        r.id,
        Object.fromEntries(r.users.map((u) => [u, t.preferences[u]?.boardReads?.[r.id] || 0])),
      ]),
    ),
    readBy: Object.fromEntries(
      rooms.map((r) => [
        r.id,
        Object.fromEntries(r.users.map((u) => [u, t.preferences[u]?.reads[r.id] || 0])),
      ]),
    ),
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
    if (source) return source.files.find((f) => f.id === id);
    const row = db
      .prepare(
        'SELECT id,name,mime AS type,length(body) AS size FROM files WHERE id=? AND team=? AND author=?',
      )
      .get(String(id), s.team, s.user);
    check(row, '파일을 다시 선택해 주세요.', 400);
    return row;
  });
  check(
    !bulk || files.reduce((v, f) => v + f.size, 0) <= 100 * 1024 * 1024,
    '첨부 합계는 100MB까지입니다.',
    400,
  );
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
  const admin = () => check(t.admin === me);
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
        preferences(state.teams[id]);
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
    case 'block': {
      admin();
      const target = t.members.find((m) => m.id === b.id);
      check(target && target.id !== me && !target.sample);
      target.blocked = !target.blocked;
      if (target.blocked) {
        for (const [res, session] of sockets)
          if (session.user === target.id && session.team === s.team) {
            res.write('event: revoke\ndata: blocked\n\n');
            res.end();
          }
        t.scheduled = t.scheduled.filter((m) => m.author !== target.id);
      }
      break;
    }
    case 'profile': {
      const name = str(b.name, 24);
      check(!t.members.some((m) => m.name === name && m.id !== me), '이미 사용 중인 이름입니다.', 400);
      const status = str(b.status, 50, false),
        role = str(b.role, 30, false),
        department = str(b.department, 30, false);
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
        if (found) return { room: found.id };
      }
      const name = dm ? '' : str(b.name, 100);
      if (!dm) check(!t.rooms.some((r) => !r.closed && r.name === name), '같은 이름의 토픽이 있습니다.', 400);
      const r = {
        id: uid(),
        name,
        kind,
        private: priv,
        description: str(b.description, 300, false),
        users: dm
          ? users
          : priv
            ? users.filter((id) => id === me || t.members.find((u) => u.id === id)?.sample)
            : t.members.map((m) => m.id),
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
      check(!['self', 'dm'].includes(r.kind) && (me === r.owner || me === t.admin));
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
      check(now - msg.time <= 300000, '모두에게서 삭제는 5분 이내에 가능합니다.', 400);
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
      check(msg.task);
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
      return workspaceAction({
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
      if (t.rooms.some((r) => r.id === m.room && r.users.includes(m.author))) {
        const item = { ...m, time: now, reactions: {}, scheduled: true };
        mentions(
          item,
          t,
          t.rooms.find((r) => r.id === m.room),
        );
        t.messages.push(item);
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
    check(n <= max, '파일은 30MB 이하만 첨부할 수 있습니다.', 413);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
function address() {
  const all = Object.entries(networkInterfaces()).flatMap(([k, v]) => v.map((i) => ({ ...i, k })));
  return all.find(
    (i) =>
      i.family === 'IPv4' &&
      !i.internal &&
      /^en\d+$/.test(i.k) &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address),
  )?.address;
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
      /^\/(app\.js|icons\.js|suite\.js|i18n\.js|office\.js|tools\.js|suite\.css|locales\/[A-Za-z-]+\.json|style\.css|media\/(u[0-5]\.jpg|logo\.png))$/.test(
        p,
      )
    ) {
      const file = p === '/' ? '/index.html' : p;
      res.setHeader('Content-Type', mime[extname(file)]);
      res.end(readFileSync(join(root, file)));
      return;
    }
    if (req.method === 'POST') {
      check(
        req.headers['x-annecy'] === '1' &&
          (!req.headers.origin || req.headers.origin === (hosted || 'http://' + host)),
      );
      if (p === '/file') {
        const s = sessionFor(req),
          id = uid(),
          body = await read(req, 30 * 1024 * 1024);
        const name = str(decodeURIComponent(req.headers['x-name'] || ''), 255).replace(/[\/\\\r\n]/g, '_');
        sessionFor(req);
        const raw = req.headers['content-type'] || '';
        const video =
          (['video/mp4', 'video/quicktime'].includes(raw) && body.toString('ascii', 4, 8) === 'ftyp') ||
          (raw === 'video/webm' && body.toString('hex', 0, 4) === '1a45dfa3');
        const type =
          video || /^image\/(png|jpeg|webp|gif)$/.test(raw)
            ? req.headers['content-type']
            : 'application/octet-stream';
        db.prepare('INSERT INTO files VALUES(?,?,?,?,?,?)').run(id, s.team, s.user, name, type, body);
        return send(res, { id, name, type, size: body.length });
      }
      const body = JSON.parse((await read(req, 100000)).toString());
      if (p === '/login') {
        const login = await auth.credentials(req, body, true);
        const t = state.teams[login.team];
        check(
          t?.members.some((m) => m.id === login.user && !m.blocked),
          '로그인할 수 없습니다.',
          401,
        );
        login.owner = login.user === t.admin && !!(local || hosted);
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
        if (body.login || body.password || hosted) {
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
          role: '멤버',
          department: '',
          status: '',
          avatar: '',
          color: t.members.length % 6,
        });
        t.preferences[id] = { stars: [], marks: [], muted: [], folders: {}, reads: {}, notify: true };
        for (const r of t.rooms) if (!r.private && !r.closed) r.users.push(id);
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
        preferences(t);
        issue(res, { user: id, team: inv.team });
        if (phone) return openPhoneChat(id);
        delete state.invites[key];
        save();
        signal(inv.team);
        return send(res, { ok: true });
      }
      const s = sessionFor(req);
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
        const active = sessionFor(req);
        check(active.team === s.team);
        auth.bind(s, details, old);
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
        check(s.owner && (local || hosted));
        if (hosted) {
          check(p === '/invite' && !body.phone);
          const token = uid() + uid();
          state.invites[hash(token)] = { team: s.team, until: Date.now() + 86400000 };
          save();
          return send(res, { url: hosted + '/#join=' + token });
        }
        if (!lan) {
          const ip = process.env.ANNECY_TEST ? '127.0.0.1' : address();
          check(ip, '같은 Wi-Fi에 연결한 뒤 다시 시도해 주세요.', 400);
          const srv = http.createServer(handler);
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
        state.invites[hash(token)] = { team: s.team, until: Date.now() + 86400000 };
        save();
        return send(res, { url: 'http://' + lanIp + ':' + lan.address().port + '/#join=' + token });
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
      return send(res, result);
    }
    const s = sessionFor(req);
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
      const id = p.slice(6);
      const t = state.teams[s.team];
      const found = t.messages.find(
        (m) =>
          canSeeMessage(m, t.preferences[s.user]) &&
          m.files.some((f) => f.id === id) &&
          t.rooms.some((r) => r.id === m.room && r.users.includes(s.user)),
      );
      const note = t.notes.find(
        (n) => (n.from === s.user || n.to.includes(s.user)) && n.files.some((f) => f.id === id),
      );
      check(found || note);
      const f = (found || note).files.find((f) => f.id === id);
      const data = Object.hasOwn(samples, id)
        ? readFileSync(join(root, 'media', samples[id]))
        : db.prepare('SELECT body FROM files WHERE id=? AND team=?').get(id, s.team)?.body;
      check(data, '파일을 찾을 수 없습니다.', 404);
      const inline = /^(image|video)\//.test(f.type) && !req.url.includes('download');
      res.setHeader('Content-Type', inline ? f.type : 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        (inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(f.name),
      );
      if (inline && f.type.startsWith('video/')) {
        res.setHeader('Accept-Ranges', 'bytes');
        const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
        if (match) {
          const from = +match[1],
            to = match[2] ? Math.min(data.length - 1, +match[2]) : data.length - 1;
          if (from > to) {
            res.writeHead(416, { 'Content-Range': 'bytes */' + data.length });
            return res.end();
          }
          res.writeHead(206, {
            'Content-Range': 'bytes ' + from + '-' + to + '/' + data.length,
            'Content-Length': to - from + 1,
          });
          return res.end(data.subarray(from, to + 1));
        }
      }
      res.end(data);
      return;
    }
    fail('찾을 수 없습니다.', 404);
  } catch (e) {
    if (!e.status) console.error(e.message);
    if (!res.headersSent)
      send(res, { error: e.status ? e.message : '요청을 처리할 수 없습니다.' }, e.status || 500);
    else res.end();
  }
}
const server = http.createServer(handler);
const port = Number(process.env.ANNECY_PORT ?? 39172);
server.listen(port, hosted && !process.env.ANNECY_TEST ? '0.0.0.0' : '127.0.0.1', () =>
  hosted
    ? console.log('Annecy Talk ready ' + server.address().port)
    : process.stdout.write('http://127.0.0.1:' + server.address().port + '/start/' + launch + '\n'),
);
if (process.env.ANNECY_PARENT) {
  setInterval(() => {
    if (process.ppid !== Number(process.env.ANNECY_PARENT)) process.exit(0);
  }, 2000);
}
