import support from './vendor/support.cjs';
import { randomBytes, createHash } from 'node:crypto';
const { otp, ip } = support;
const digest = (x) => createHash('sha256').update(x).digest('hex');
export const isAdmin = (t, id) => t.admin === id || !!t.admins?.includes(id);
export const person = (t, id) => t.members.find((m) => m.id === id);
export const manages = (t, r, id) => isAdmin(t, id) || r.owner === id || r.managers?.includes(id);
export const topicRoom = (r) => ['board', 'chat'].includes(r?.kind);
export const drop = (a, id) => a.filter((v) => v !== id);
export const flip = (a = [], id) => (a.includes(id) ? drop(a, id) : [...a, id]);
export const defaults = {
  network: '',
  except: [],
  mobileDownload: true,
  download: 'all',
  fileNetwork: '',
  preview: true,
  mark: false,
  edit: 0,
  remove: 5,
  requireOtp: false,
  expiry: 0,
  invite: 'admins',
  external: false,
  receipts: 'author',
};
export const rules = (t) => ({ ...defaults, ...t.policy });
export const isAway = (m) => m.away?.start <= Date.now() && Date.now() < m.away.end;
export function audit(t, user, event, detail = '', address = '') {
  t.audit = [{ user, event, time: Date.now(), detail, address }, ...(t.audit || [])].slice(0, 3000);
}
function allows(address, items) {
  if (!items) return true;
  if (!ip.isValid(address)) return false;
  const actual = ip.process(address);
  return items.split(',').some((v) => {
    const [network, bits] = v.includes('/') ? ip.parseCIDR(v) : [ip.parse(v)];
    return (
      network.kind() === actual.kind() &&
      actual.match(network, bits ?? (network.kind() === 'ipv4' ? 32 : 128))
    );
  });
}
function networks(s, check) {
  const list = String(s || '')
    .split(/[,\s]+/)
    .filter(Boolean);
  check(
    list.length < 65 && list.every((v) => ip.isValid(v) || ip.isValidCIDR(v)),
    'IP 또는 CIDR을 확인하세요.',
    400,
  );
  return list.join(',');
}
export function addressOf(req, hosted) {
  // The public gateway overwrites X-Real-IP. Never expose the backend port.
  return (hosted && req.headers['x-real-ip']) || req.socket.remoteAddress;
}
export function network(t, s, check) {
  check(
    s.owner || rules(t).except.includes(s.user) || allows(s.ip, rules(t).network),
    '허용되지 않은 네트워크입니다.',
  );
}
export function filePolicy(t, s, preview, check) {
  const p = rules(t);
  check(
    isAdmin(t, s.user) ||
      (preview
        ? p.preview
        : (p.mobileDownload || !/Android|iPhone|iPad|Mobile/i.test(s.device || '')) &&
          (p.download === 'all' || (p.download === 'staff' && !person(t, s.user).guest)) &&
          allows(s.ip, p.fileNetwork)),
    '팀의 파일 열람·다운로드 정책을 확인하세요.',
  );
}
export function security({ state, auth, check, str, db, revoke, hosted }) {
  const failures = new Map();
  const identity = (s) => (s.user === 'me' ? 'operator' : s.user);
  function info(s) {
    const key = identity(s);
    state().security ??= {};
    return (state().security[key] ??= { changed: Date.now() });
  }
  function verify(s, code) {
    const record = info(s);
    if (!record.secret) return;
    const key = identity(s),
      now = Date.now();
    const attempts = (failures.get(key) || []).filter((n) => n > now - 60000);
    check(attempts.length < 6, '인증을 잠시 후 다시 시도하세요.', 429);
    failures.set(key, [...attempts, now]);
    if (record.recovery?.includes(digest(String(code)))) {
      record.recovery = drop(record.recovery, digest(String(code)));
      return;
    }
    const step = new otp.TOTP({ secret: record.secret }).validate({ token: String(code || ''), window: 1 });
    const counter = Math.floor(now / 30000) + (step || 0);
    check(
      step !== null && counter > (record.last || 0),
      '인증 앱의 새 6자리 코드 또는 복구 코드를 입력하세요.',
      403,
    );
    record.last = counter;
    failures.delete(key);
  }
  function gate(s) {
    const p = rules(state().teams[s.team]),
      r = info(s);
    return {
      setup: p.requireOtp && !r.secret,
      expired: !!(p.expiry && r.changed + p.expiry * 86400000 < Date.now()),
      locked: !!s.locked,
      login: auth.current(s)?.login || '',
      otp: !!r.secret,
    };
  }
  function endOthers(s) {
    for (const [k, x] of Object.entries(state().sessions)) if (x.user === s.user && k !== s.key) revoke(k);
  }
  function settings(s, b) {
    const t = state().teams[s.team],
      r = info(s),
      cur = state().sessions[s.key];
    if (b.op === 'status')
      return {
        ...gate(s),
        sessions: Object.entries(state().sessions)
          .filter(([, x]) => x.user === s.user && x.expires > Date.now())
          .map(([k, x]) => ({ current: k === s.key, time: x.started, ip: x.ip, device: x.device })),
        history: (t.audit || []).filter((a) => a.user === s.user && a.event === '로그인').slice(0, 60),
      };
    check(auth.current(s), '먼저 직원 계정을 등록하세요.');
    if (b.op === 'lock') {
      cur.locked = true;
      return {};
    }
    if (b.op === 'others') {
      endOthers(s);
      return {};
    }
    check(!r.secret, '이미 인증을 설정했습니다.', 409);
    if (b.op === 'begin') {
      cur.pending = new otp.Secret({ size: 20 }).base32;
      cur.until = Date.now() + 600000;
      return { secret: cur.pending };
    }
    check(b.op === 'finish' && cur.pending && cur.until > Date.now());
    const step = new otp.TOTP({ secret: cur.pending }).validate({ token: String(b.code || ''), window: 1 });
    check(step !== null, '인증 번호를 확인하세요.', 400);
    r.secret = cur.pending;
    r.last = Math.floor(Date.now() / 30000) + step;
    const codes = Array.from({ length: 8 }, () => randomBytes(9).toString('hex'));
    r.recovery = codes.map(digest);
    delete cur.pending;
    endOthers(s);
    audit(t, s.user, '2단계 인증 등록');
    return { codes };
  }
  function adminData(s) {
    const t = state().teams[s.team];
    check(isAdmin(t, s.user));
    const usage = db
      .prepare(
        'SELECT author,COUNT(*) count, SUM(COALESCE(size,length(body))) bytes FROM files WHERE team=? GROUP BY author',
      )
      .all(s.team);
    return {
      usage,
      admin: t.admin,
      admins: t.admins || [],
      policy: rules(t),
      audit: t.audit || [],
      people: t.members
        .filter((m) => !m.sample)
        .map((m) => ({
          id: m.id,
          account: !!auth.current({ team: s.team, user: m.id }),
          otp: !!info({ user: m.id }).secret,
          posts: t.messages.filter((x) => x.author === m.id && !x.deleted).length,
        })),
    };
  }
  function change(s, b) {
    const t = state().teams[s.team],
      me = s.user,
      m = person(t, b.id),
      owner = t.admin === me;
    check(isAdmin(t, me));
    if (b.action === 'policy') {
      check(owner);
      const p = { ...rules(t) };
      for (const [k, allowed] of Object.entries({
        download: ['all', 'staff', 'admin'],
        invite: ['admins', 'staff', 'owner'],
        receipts: ['off', 'author', 'room'],
      })) {
        if (b[k] != null) {
          check(allowed.includes(b[k]));
          p[k] = b[k];
        }
      }
      for (const k of ['mark', 'requireOtp', 'preview', 'external', 'mobileDownload'])
        if (k in b) p[k] = !!b[k];
      for (const k of ['remove', 'edit', 'expiry'])
        if (k in b) {
          const n = Number(b[k]);
          check(Number.isSafeInteger(n) && n >= 0 && n <= 525600);
          p[k] = n;
        }
      for (const k of ['network', 'fileNetwork']) if (k in b) p[k] = networks(b[k], check);
      if ('except' in b) {
        check(Array.isArray(b.except));
        p.except = [...new Set(b.except.filter((k) => person(t, k) && !person(t, k).guest))];
      }
      check(s.owner || p.except.includes(me) || allows(s.ip, p.network), '현재 접속 IP를 포함하세요.', 400);
      check(!p.requireOtp || info(s).secret, '먼저 본인의 2단계 인증을 등록하세요.', 400);
      check(
        !(p.requireOtp || p.expiry) ||
          t.members.every((u) => u.sample || u.blocked || auth.current({ user: u.id, team: s.team })),
        '계정이 없는 직원의 계정 등록이 필요합니다.',
        400,
      );
      t.policy = p;
      if (!p.external) t.shares = [];
      audit(t, me, '정책 변경', JSON.stringify(p), s.ip);
      for (const [key, active] of Object.entries(state().sessions))
        if (
          active.team === s.team &&
          key !== s.key &&
          ((!active.owner && !p.except.includes(active.user) && !allows(active.ip, p.network)) ||
            (p.requireOtp && !info(active).secret))
        )
          revoke(key);
      return {};
    }
    check(
      m &&
        !m.sample &&
        m.id !== me &&
        !m.retired &&
        m.id !== t.admin &&
        m.id !== 'me' &&
        (owner || !isAdmin(t, m.id)),
    );
    const op = b.action === 'block' ? (m.blocked ? 'resume' : 'pause') : b.op;
    if (['pause', 'retire', 'resume'].includes(op)) {
      m.blocked = op !== 'resume';
      if (m.blocked) {
        if (op === 'retire') m.retired = true;
        for (const [key, x] of Object.entries(state().sessions))
          if (x.user === m.id && x.team === s.team) revoke(key);
        for (const [key, x] of Object.entries(state().invites))
          if (x.by === m.id) delete state().invites[key];
        t.scheduled = t.scheduled.filter((x) => x.author !== m.id);
        t.invitations = t.invitations.filter((x) => x.from !== m.id && x.to !== m.id);
        t.admins = drop(t.admins || [], m.id);
        t.shares = (t.shares || []).filter((x) => x.by !== m.id);
        t.hooks = (t.hooks || []).filter((x) => x.by !== m.id);
        for (const r of t.rooms)
          if (r.kind !== 'self' && r.users.includes(m.id)) {
            r.users = drop(r.users, m.id);
            r.managers = drop(r.managers, m.id);
            if (r.owner === m.id) r.owner = r.managers[0] || r.users[0] || t.admin;
          }
        for (const a of [...(t.drives || []), ...(t.projects || []), ...(t.calendars || [])]) {
          if (a.owner === m.id) a.owner = t.admin;
          a.users = drop(a.users || [], m.id);
        }
      }
    } else {
      check(owner && !m.blocked);
      if (op === 'staff') m.guest = false;
      else {
        check(!m.guest && auth.current({ user: m.id, team: s.team }), '직원 계정이 필요합니다.', 400);
        if (op === 'admin') {
          t.admins = flip(t.admins, m.id);
          if (!isAdmin(t, m.id)) t.hooks = (t.hooks || []).filter((x) => x.by !== m.id);
        } else {
          check(
            op === 'transfer' &&
              b.confirm === t.name &&
              (!rules(t).requireOtp || info({ user: m.id }).secret),
          );
          t.admins = drop(t.admins || [], m.id);
          t.admin = m.id;
        }
      }
    }
    audit(t, me, '인사 권한', m.name + ' · ' + op, s.ip);
    return {};
  }
  return { gate, info, verify, settings, change, adminData };
}
export function inviteInfo(t, s, b, check) {
  const guest = !!b.guest;
  const allowed = rules(t).invite;
  check(
    !person(t, s.user).guest &&
      (s.user === t.admin || allowed === 'staff' || (allowed === 'admins' && isAdmin(t, s.user))),
  );
  const rooms = [...new Set(Array.isArray(b.rooms) ? b.rooms : [])];
  check(!guest || rooms.length <= 5, '준회원은 최대 5개 토픽을 선택하세요.', 400);
  for (const id of rooms)
    check(
      t.rooms.some(
        (r) =>
          r.id === id &&
          topicRoom(r) &&
          !r.archived &&
          !r.closed &&
          r.users.includes(s.user) &&
          manages(t, r, s.user),
      ),
    );
  return { team: s.team, by: s.user, rooms, guest, until: Date.now() + 86400000 };
}
export function enforce(t, s, b, check) {
  const me = s.user,
    user = person(t, me),
    p = rules(t);
  const m = t.messages.find((x) => x.id === b.id);
  const r = t.rooms.find((x) => x.id === b.room);
  const mayWrite = (r) =>
    r && r.users.includes(me) && !r.closed && !r.archived && (!r.readonly || manages(t, r, me));
  if (
    [
      'post',
      'forward',
      'drivePost',
      'taskCreate',
      'event',
      'albumAdd',
      'projectPost',
      'hookPost',
      'shareStart',
    ].includes(b.action)
  )
    check(mayWrite(r), '이 방에는 작성할 수 없습니다.');
  if (
    [
      'edit',
      'delete',
      'pin',
      'vote',
      'closePoll',
      'review',
      'done',
      'react',
      'detach',
      'taskUpdate',
      'fileLink',
    ].includes(b.action) &&
    m
  ) {
    const origin = t.rooms.find((x) => x.id === m.room);
    check(origin?.users.includes(me) && !origin.archived);
    if (['pin', 'edit'].includes(b.action)) check(mayWrite(origin));
    const minutes = b.action === 'edit' ? p.edit : ['delete', 'detach'].includes(b.action) ? p.remove : 0;
    check(!minutes || Date.now() - m.time <= minutes * 60000, '허용 기간이 지났습니다.', 400);
  }
  if (user.guest) {
    check(
      ![
        'room',
        'join',
        'note',
        'manage',
        'admin',
        'policy',
        'block',
        'convert',
        'teamLink',
        'fileLink',
        'drive',
        'drivePost',
        'albumAdd',
        'teamBookmark',
        'hookCreate',
        'projectCreate',
        'calendarCreate',
        'roomInvite',
        'bulkInvite',
        'shareStart',
      ].includes(b.action),
      '준회원은 이 기능을 사용할 수 없습니다.',
    );
    if (b.action === 'respond' && b.accept)
      check(t.rooms.filter((x) => topicRoom(x) && x.users.includes(me)).length < 5);
  }
  if (b.action === 'manage' && b.operation === 'manager') check(!person(t, b.id)?.guest);
}
