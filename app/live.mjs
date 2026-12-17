import support from './vendor/support.cjs';
import { isAway, person, enforce, network } from './policy.mjs';
export function live({ state, hash, uid, check, signal, hosted, save, sessionFor, usingPC }, access) {
  const broadcasts = new Map();
  const keys = (state().vapid ??= support.push.generateVAPIDKeys());
  function active(v) {
    const s = state().sessions[v.key],
      t = state().teams[v.team];
    if (
      !s ||
      s.locked ||
      s.team !== v.team ||
      s.user !== v.user ||
      s.expires < Date.now() ||
      person(t, s.user)?.blocked
    )
      return false;
    try {
      network(t, s, check);
      enforce(t, s, { action: 'shareStart', room: v.room }, check);
      return true;
    } catch {
      return false;
    }
  }
  function remove(v) {
    broadcasts.delete(v.code);
    signal(v.team);
  }
  setInterval(() => {
    for (const v of broadcasts.values()) if (!active(v) || Date.now() > v.until) remove(v);
  }, 3000).unref();
  function list(s) {
    const rows = [];
    for (const v of broadcasts.values())
      if (
        v.team === s.team &&
        v.image &&
        active(v) &&
        state().teams[v.team].rooms.some((r) => r.id === v.room && r.users.includes(s.user))
      )
        rows.push({ room: v.room, user: v.user, id: v.id });
    return rows;
  }
  function screen(s, b) {
    if (b.stop) {
      const v = [...broadcasts.values()].find((x) => x.id === b.stop);
      check(v?.team === s.team && v.user === s.user);
      remove(v);
      return {};
    }
    enforce(state().teams[s.team], s, { action: 'shareStart', room: b.room }, check);
    for (const v of broadcasts.values()) if (v.team === s.team && v.user === s.user) remove(v);
    const token = uid() + uid(),
      code = hash(token),
      id = uid();
    broadcasts.set(code, {
      code,
      id,
      key: s.key,
      team: s.team,
      user: s.user,
      room: b.room,
      until: Date.now() + 90000,
    });
    return { token, id };
  }
  function frame(req, buf) {
    const v = broadcasts.get(hash(String(req.headers['x-display'])));
    check(v && active(v) && v.until > Date.now(), '공유가 끝났습니다.', 403);
    if (!buf.length) {
      remove(v);
      return;
    }
    check(buf[0] === 255 && buf[1] === 216 && buf[2] === 255);
    const first = !v.image;
    v.image = buf;
    v.until = Date.now() + 10000;
    if (first) signal(v.team);
  }
  function view(s, id, res) {
    check(list(s).some((v) => v.id === id));
    res.setHeader('Content-Type', 'image/jpeg');
    res.end([...broadcasts.values()].find((v) => v.id === id).image);
  }
  const probes = new Map();
  function sendPush(subscription, text, proof) {
    return support.push.sendNotification(
      subscription,
      JSON.stringify({ title: 'Annecy Talk', text, proof }),
      {
        TTL: proof ? 60 : 1200,
        timeout: 9000,
        vapidDetails: { ...keys, subject: hosted || 'mailto:admin@localhost.invalid' },
      },
    );
  }
  async function subscribe(s, b) {
    const cur = state().sessions[s.key],
      probe = probes.get(s.key);
    if (b.op === 'received') {
      check(probe && probe.code === b.proof && probe.expires > Date.now());
      probe.received = true;
      return {};
    }
    if (b.op === 'status')
      return { enabled: !!cur.subscription, received: !!probe?.received && probe.expires > Date.now() };
    if (b.op === 'test') {
      check(cur.subscription, '먼저 기기 푸시를 등록하세요.', 400);
      check(!probe || probe.expires - Date.now() < 50000, '10초 후 다시 시도하세요.', 429);
      const next = { code: uid(), expires: Date.now() + 60000 };
      probes.set(s.key, next);
      setTimeout(() => {
        if (probes.get(s.key) === next) probes.delete(s.key);
      }, 61000).unref();
      const sub = cur.subscription;
      try {
        await sendPush(sub, '기기 푸시 수신 테스트입니다.', next.code);
      } catch (e) {
        if ([404, 410].includes(e.statusCode) && sub === cur.subscription) {
          delete cur.subscription;
          save();
        }
        check(false, '푸시 발송에 실패했습니다. 알림 권한과 네트워크를 확인한 뒤 다시 등록하세요.', 502);
      }
      return { sent: true };
    }
    probes.delete(s.key);
    if (!b.sub) {
      delete cur.subscription;
      save();
      return {};
    }
    const { endpoint, keys } = b.sub;
    const url = new URL(endpoint);
    check(
      url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        !url.port &&
        /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(
          url.hostname,
        ),
      '지원하지 않는 푸시 서버입니다.',
    );
    check(typeof keys?.auth === 'string' && typeof keys.p256dh === 'string');
    for (const session of Object.values(state().sessions)) {
      if (
        session.subscription?.endpoint === endpoint &&
        session.subscription?.keys?.auth === keys.auth &&
        session.subscription?.keys?.p256dh === keys.p256dh
      )
        delete session.subscription;
    }
    cur.subscription = { endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh } };
    save();
    return {};
  }
  function push(team, m) {
    const t = state().teams[team];
    for (const s of Object.values(state().sessions)) {
      if (
        s.team !== team ||
        !s.subscription ||
        s.user === m.author ||
        s.expires < Date.now() ||
        person(t, s.user)?.blocked
      )
        continue;
      if (m.room ? !t.rooms.find((r) => r.id === m.room)?.users.includes(s.user) : !m.to?.includes(s.user))
        continue;
      const p = t.preferences[s.user],
        mode = p.modes[m.room],
        a = person(t, s.user);
      if (p.simultaneous === false && usingPC(team, s.user)) continue;
      if (
        mode === 'off' ||
        !p.notify ||
        p.quiet > Date.now() ||
        p.muted.includes(m.room) ||
        (isAway(a) && a.away.silent)
      )
        continue;
      if ((mode === 'mentions' || (mode !== 'all' && p.onlyMentions)) && !m.mentions?.includes(s.user))
        continue;
      if (p.hours) {
        const now = new Date(Date.now() + p.hours.offset * 60000),
          time = now.toISOString().slice(11, 16);
        if (!p.hours.days.includes(String(now.getUTCDay())) || time < p.hours.start || time >= p.hours.end)
          continue;
      }
      const sub = s.subscription;
      sendPush(sub, '새 업무 알림이 있습니다.').catch((e) => {
        if ([404, 410].includes(e.statusCode) && s.subscription === sub) {
          delete s.subscription;
          save();
        }
      });
    }
  }
  return { screen, frame, list, view, subscribe, push, key: keys.publicKey };
}
