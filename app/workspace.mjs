import { configureTranslation } from './translation.mjs';
import { isAdmin, manages } from './policy.mjs';
import { randomBytes, createHash } from 'node:crypto';
const unique = () => randomBytes(16).toString('hex');
const isTopic = (r) => r.kind === 'board' || r.kind === 'chat';
const access = (r, t, id) => isTopic(r) && manages(t, r, id);
const drop = (list, id) => list.filter((x) => x !== id);
export function mentions(m, t, r) {
  const text = (m.title || '') + ' ' + m.text;
  if (!text.includes('@')) {
    m.mentions = [];
    return;
  }
  const tags = new Set();
  const members = t.members.filter((u) => r.users.includes(u.id) && !u.blocked);
  const byName = new Map(members.map((u) => [u.name, u.id]));
  const departments = new Set(members.map((m) => m.department).filter(Boolean));
  const choices = [...byName.keys(), ...[...departments].map((d) => '부서:' + d), 'all']
    .sort((a, b) => b.length - a.length)
    .map((x) => RegExp.escape(x))
    .join('|');
  const pattern = new RegExp('(?<![\\p{L}\\p{N}_@])@(' + choices + ')(?![\\p{L}\\p{N}_])', 'gu');
  if (text.includes('@'))
    for (const match of text.matchAll(pattern)) {
      if (match[1] === 'all') for (const u of members) tags.add(u.id);
      else if (match[1].startsWith('부서:')) {
        for (const u of members) if (u.department === match[1].slice(3)) tags.add(u.id);
      } else tags.add(byName.get(match[1]));
    }
  tags.delete(m.author);
  m.mentions = [...tags];
}
export function canSeeMessage(m, p) {
  return !p.hidden.includes(m.id) && (!m.parent || !p.hidden.includes(m.parent));
}
export function safeMessage(m, me) {
  if (!m.poll) return m;
  const { votes, ...poll } = m.poll;
  const sets = Object.values(votes).filter((arr) => arr.length);
  const counts = poll.options.map((_, i) => sets.filter((arr) => arr.includes(i)).length);
  return {
    ...m,
    poll: {
      ...poll,
      closed: !!poll.closed || !!(poll.ends && poll.ends <= Date.now()),
      counts,
      participants: sets.length,
      votes: poll.anonymous ? { [me]: votes[me] || [] } : votes,
    },
  };
}
export function project(t, me, rooms, base, params) {
  const p = t.preferences[me];
  const favorites = new Set(rooms.flatMap((r) => r.pins));
  const alias = (r) => ({
    ...r,
    canManage: access(r, t, me),
    original: r.name,
    name: p.aliases[r.id] || r.name,
  });
  const invitations = t.invitations
    .filter((x) => x.to === me)
    .map((x) => ({ ...x, name: t.rooms.find((r) => r.id === x.room)?.name }));
  const visible = base.filter((m) => canSeeMessage(m, p));
  const ids = new Set(visible.filter((m) => !m.deleted).map((m) => m.id));
  const personal = p.personal.filter((a) => ids.has(a.source));
  const keep = new Set([...favorites, ...personal.map((a) => a.source), ...p.marks]);
  const focus = params.get('source');
  if (focus && ids.has(focus)) keep.add(focus);
  const participated = new Set(visible.filter((m) => m.author === me).map((m) => m.parent || m.id));
  const total = {},
    boardTotals = {},
    last = {},
    threads = [],
    alerts = [];
  const boards = new Set(rooms.filter((r) => r.kind === 'board').map((r) => r.id));
  for (const m of visible) {
    if (m.deleted) continue;
    last[m.room] = Math.max(last[m.room] || 0, m.time);
    if (m.author === me) continue;
    const onBoard = m.board ?? boards.has(m.room);
    if (m.time > ((onBoard ? p.boardReads : p.reads)[m.room] || 0)) {
      total[m.room] = (total[m.room] || 0) + 1;
      if (onBoard) boardTotals[m.room] = (boardTotals[m.room] || 0) + 1;
    }
    if (m.mentions?.includes(me) && !p.seen.includes(m.id)) {
      alerts.push(m.id);
      keep.add(m.id);
    }
    if (m.parent && participated.has(m.parent) && m.time > (p.threadRead[m.parent] || 0)) {
      threads.push(m.id);
      keep.add(m.id);
    }
  }
  let more = false;
  const depth = Number(params.get('depth'));
  if (depth > 0) {
    const sizes = {};
    for (const m of visible.slice().reverse()) {
      if (m.parent) continue;
      sizes[m.room] = (sizes[m.room] || 0) + 1;
      if (sizes[m.room] <= depth || m.task || m.approval || m.poll) keep.add(m.id);
    }
    for (const m of visible) if (m.parent && keep.has(m.id)) keep.add(m.parent);
  }
  const messages = visible
    .filter((m) => {
      if (!depth || keep.has(m.parent || m.id)) return true;
      more = true;
      return false;
    })
    .map((m) => safeMessage(m, me));
  const mailbox = t.notes
    .filter((m) => m.from === me || m.to.includes(me))
    .map((n) => ({ ...n, read: n.from === me ? n.read : n.read.filter((x) => x === me) }));
  const limit = Number(params.get('mail'));
  const notes =
    limit > 0
      ? mailbox.filter((n, i) => (n.to.includes(me) && !n.read.includes(me)) || i >= mailbox.length - limit)
      : mailbox;
  return {
    rooms: rooms.map(alias),
    messages,
    notes,
    olderNotes: notes.length < mailbox.length,
    invitations,
    outgoing: t.invitations.filter((i) => rooms.some((r) => r.id === i.room && access(r, t, me))),
    total,
    boardTotals,
    last,
    more,
    alerts,
    threads,
    prefs: { ...p, personal },
  };
}
// Cursors are ephemeral and bound to a specific authenticated identity.
const cursors = new Map();
export function incremental(result, s, token) {
  const owner = s.key + '-' + s.team;
  const prev = cursors.get(token);
  const fresh = new Map(),
    changed = [];
  for (const m of result.messages) {
    const sig = createHash('sha256').update(JSON.stringify(m)).digest('hex');
    fresh.set(m.id, sig);
    if (prev?.owner !== owner || prev.fresh.get(m.id) !== sig) changed.push(m);
  }
  if (prev?.owner === owner) {
    result.messages = changed;
    result.removed = [...prev.fresh.keys()].filter((id) => !fresh.has(id));
    cursors.delete(token);
  }
  result.cursor = unique();
  cursors.set(result.cursor, { owner, fresh });
  if (cursors.size > 128) cursors.delete(cursors.keys().next().value);
  return result;
}
export function workspaceAction({ ai, t, me, p, b, msg, getRoom, message, check, str, readFiles, member }) {
  const now = Date.now();
  function invite(r, id) {
    check(
      r.private && access(r, t, me) && member(id) && !r.users.includes(id),
      '초대 대상을 확인해 주세요.',
      400,
    );
    check(!t.invitations.some((i) => i.room === r.id && i.to === id), '이미 초대했습니다.', 409);
    t.invitations.push({ id: unique(), room: r.id, to: id, from: me, time: now });
  }
  function clean(r, ids) {
    r.managers = r.managers.filter((id) => !ids.includes(id));
    r.users = r.users.filter((id) => !ids.includes(id));
    t.scheduled = t.scheduled.filter((m) => m.room !== r.id || !ids.includes(m.author));
    for (const id of ids) {
      const prefs = t.preferences[id];
      if (!prefs) continue;
      prefs.stars = drop(prefs.stars, r.id);
      delete prefs.folders[r.id];
    }
  }
  switch (b.action) {
    case 'roomInvite':
      invite(getRoom(), b.id);
      break;
    case 'respond': {
      const i = t.invitations.find((i) => i.to === me && i.id === b.id);
      check(i, '이미 처리한 초대입니다.', 409);
      const r = t.rooms.find((r) => r.id === i.room && !r.closed && !r.archived);
      check(r && access(r, t, i.from) && r.users.includes(i.from) && member(i.from));
      t.invitations = t.invitations.filter((x) => x !== i);
      if (b.accept && !r.users.includes(me)) r.users.push(me);
      return { room: b.accept ? r.id : '' };
    }
    case 'manage': {
      const r = getRoom();
      check(access(r, t, me));
      if (b.operation === 'manager') {
        check(
          (r.owner === me || isAdmin(t, me)) &&
            r.users.includes(b.id) &&
            member(b.id) &&
            ![me, t.admin, r.owner].includes(b.id),
        );
        r.managers = r.managers.includes(b.id) ? drop(r.managers, b.id) : [...r.managers, b.id];
      } else if (b.operation === 'exclude') {
        check(r.private && r.users.includes(b.id) && !access(r, t, b.id) && b.id !== me);
        clean(r, [b.id]);
      } else if (b.operation === 'cancelInvite') {
        t.invitations = t.invitations.filter((i) => !(i.room === r.id && i.id === b.id));
      } else if (b.operation === 'close') {
        check(r.owner === me || isAdmin(t, me));
        r.closed = now;
        clean(r, [...r.users]);
      } else if (b.operation === 'visibility') {
        check(typeof b.private === 'boolean' && b.private !== r.private);
        if (b.private) {
          check(Array.isArray(b.users));
          const selected = new Set([me, r.owner, ...r.managers, ...b.users.filter(member)]);
          clean(
            r,
            r.users.filter((x) => !selected.has(x)),
          );
        } else r.users = t.members.filter((u) => !u.guest && !u.blocked).map((u) => u.id);
        r.private = b.private;
      } else check(false);
      t.invitations = t.invitations.filter(
        (i) =>
          i.room !== r.id || (!r.closed && r.private && access(r, t, i.from) && r.users.includes(i.from)),
      );
      break;
    }
    case 'alias': {
      const r = getRoom();
      check(isTopic(r));
      p.aliases[r.id] = str(b.name, 80, false);
      break;
    }
    case 'note': {
      check(Array.isArray(b.to));
      const to = [...new Set(b.to)];
      check(to.length && to.every((id) => member(id) && id !== me), '받는 직원을 확인해 주세요.', 400);
      const files = readFiles(b.files, true),
        text = str(b.text, 4000, false);
      check(files.length || text, '쪽지를 작성해 주세요.', 400);
      const n = { id: unique(), time: now, from: me, to, text, read: [], files };
      t.notes.push(n);
      return { id: n.id };
    }
    case 'readNote': {
      const n = t.notes.find((n) => n.id === b.id && n.to.includes(me));
      check(n);
      if (!n.read.includes(me)) n.read.push(me);
      break;
    }
    case 'hide':
      message();
      if (!p.hidden.includes(msg.id)) p.hidden.push(msg.id);
      break;
    case 'readMentions': {
      const visible = new Set(t.rooms.filter((r) => r.users.includes(me)).map((r) => r.id));
      for (const m of t.messages)
        if (
          visible.has(m.room) &&
          m.mentions?.includes(me) &&
          (b.id === m.id || (b.id === 'all' && m.time <= Number(b.through))) &&
          !p.seen.includes(m.id)
        )
          p.seen.push(m.id);
      break;
    }
    case 'readThread':
      message();
      p.threadRead[msg.id] = Math.max(p.threadRead[msg.id] || 0, Math.min(now, Number(b.time) || now));
      break;
    case 'personal': {
      message();
      check(canSeeMessage(msg, p));
      const remind = Number(b.remind) || 0;
      const old = p.personal.find((x) => x.source === msg.id);
      check(
        !remind || remind === old?.remind || (Number.isSafeInteger(remind) && remind > now),
        '알림 시각을 확인해 주세요.',
        400,
      );
      const task = {
        source: msg.id,
        title: str(b.title, 160),
        remind,
        done: old?.done || false,
        notified: old?.remind === remind && old?.notified,
      };
      if (old) Object.assign(old, task);
      else p.personal.push(task);
      break;
    }
    case 'personalToggle':
    case 'personalDelete':
    case 'reminded': {
      const x = p.personal.find((x) => x.source === b.id);
      check(x && msg && !msg.deleted && canSeeMessage(msg, p));
      message();
      if (b.action === 'personalDelete') p.personal = p.personal.filter((a) => a !== x);
      if (b.action === 'personalToggle') {
        x.done = !x.done;
        if (!x.done && x.remind <= now) x.remind = 0;
      }
      if (b.action === 'reminded') {
        if (x.notified || x.done || !p.notify || p.quiet > now || x.remind > now || !x.remind)
          return { notify: false };
        x.notified = true;
        return { notify: true };
      }
      break;
    }
    case 'roomMode': {
      const r = getRoom();
      check(['all', 'mentions', 'off', 'inherit'].includes(b.mode));
      if (b.mode === 'inherit') delete p.modes[r.id];
      else p.modes[r.id] = b.mode;
      p.muted = drop(p.muted, r.id);
      if (b.mode === 'off') p.muted.push(r.id);
      break;
    }
    case 'language':
      check(
        typeof b.language === 'string' &&
          /^(ko|en|vi|ru|fr|pl|ja|zh-CN|zh-TW|es|de|pt|th|id|uk|ar|it|tr|mn|uz|ne|hi|tl)$/.test(b.language),
      );
      configureTranslation(p, ai, b);
      break;
    default:
      check(false, '알 수 없는 요청입니다.', 400);
  }
  return {};
}
