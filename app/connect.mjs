import { cloudPicker } from './cloud.mjs';
import { request } from 'node:https';
import { lookup } from 'node:dns/promises';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { audit, person, topicRoom, isAdmin, network, addressOf } from './policy.mjs';
import { canSeeMessage } from './workspace.mjs';
import { webUrl } from './team.mjs';
import support from './vendor/support.cjs';
import { createHmac } from 'node:crypto';

// User-provided links always require a public IPv4 address. A server operator
// can separately pin a loopback relay by URL and CA in integrations.json.
// Never forward caller headers or cookies. Redirects are revalidated independently.
async function remote(
  value,
  check,
  { payload, sign, cloud = false, hops = 0, image = false, relayCA, feed = false } = {},
) {
  const url = new URL(webUrl(value, check));
  check(
    relayCA
      ? url.hostname === '127.0.0.1' && Number(url.port) >= 1024
      : !url.port &&
          url.hostname.includes('.') &&
          !url.hostname.includes(':') &&
          !url.hostname.endsWith('.local'),
    '외부 HTTPS 주소를 확인하세요.',
    400,
  );
  if (cloud)
    check(
      /(^|\.)(dropbox\.com|dropboxusercontent\.com|drive\.google\.com|drive\.usercontent\.google\.com|googleusercontent\.com)$/.test(
        url.hostname,
      ),
    );
  const { address } = relayCA ? { address: '127.0.0.1' } : await lookup(url.hostname, { family: 4 });
  check(
    relayCA || support.ip.process(address).range() === 'unicast',
    '내부 주소는 미리보기에 쓸 수 없습니다.',
    400,
  );
  const headers = { 'User-Agent': 'AnnecyTalk/3.0', 'Accept-Encoding': 'identity' };
  if (payload) {
    headers['Content-Type'] = 'application/json';
    if (sign)
      headers['X-Annecy-Signature'] = 'sha256=' + createHmac('sha256', sign).update(payload).digest('hex');
  }
  const response = await new Promise((resolve, reject) => {
    const r = request(
      url,
      {
        headers,
        ...(relayCA ? { ca: relayCA, rejectUnauthorized: true } : {}),
        method: payload ? 'POST' : 'GET',
        family: 4,
        agent: false,
        lookup: (_host, _opts, cb) => cb(null, address, 4),
        signal: AbortSignal.timeout(cloud ? 3600000 : 9000),
      },
      resolve,
    );
    r.on('error', reject);
    r.end(payload);
  });
  const status = response.statusCode;
  if (!relayCA && !payload && status >= 300 && status < 400 && hops < 3 && response.headers.location) {
    response.destroy();
    return remote(new URL(response.headers.location, url).href, check, {
      cloud,
      hops: hops + 1,
      image,
      feed,
    });
  }
  if (status < 200 || status >= 300) {
    response.destroy();
    check(false, '외부 서비스가 요청을 거절했습니다.', 502);
  }
  if (cloud) {
    if (/text\/html/i.test(response.headers['content-type'])) {
      response.destroy();
      check(false, '직접 다운로드가 허용된 공유 파일만 가져올 수 있습니다.', 400);
    }
    return response;
  }
  const parts = [];
  let total = 0;
  for await (const chunk of response) {
    total += chunk.length;
    if (total > (feed ? 4194304 : 512000)) {
      check(!feed, '피드가 4MB를 초과합니다.', 413);
      if (image) return '';
      break;
    }
    parts.push(chunk);
  }
  if (image) {
    const type = response.headers['content-type']?.split(';')[0];
    if (!/^image\/(png|jpeg|webp|gif)$/.test(type)) return '';
    return 'data:' + type + ';base64,' + Buffer.concat(parts).toString('base64');
  }
  return Buffer.concat(parts).toString();
}
const clean = (s) =>
  String(s || '')
    .replace(/<[^>]{1,1000}>/g, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
export function metadata(html) {
  const meta = {};
  for (const [tag] of html.matchAll(/<meta\s[^>]{1,4096}>/gi)) {
    const k = tag.match(
      /(?:name|property)\s*=\s*["'](og:title|description|og:description|og:image)["']/i,
    )?.[1];
    if (k)
      meta[k.toLowerCase()] = clean(
        tag
          .match(/content\s*=\s*(?:"([^"]*)"|'([^']*)')/i)
          ?.slice(1)
          .find(Boolean),
      );
  }
  return {
    image: meta['og:image'],
    title: meta['og:title'] || clean(html.match(/<title[^>]*>([^<]*)/i)?.[1]),
    description: meta['og:description'] || meta.description || '',
  };
}
export function eventText(b) {
  return [
    b.repository?.full_name,
    b.issue?.key,
    b.action?.type || b.action?.data?.board?.name || (typeof b.action === 'string' ? b.action : ''),
    b.issue?.fields?.summary ||
      b.issue?.title ||
      b.pull_request?.title ||
      b.head_commit?.message ||
      b.action?.data?.card?.name ||
      b.text ||
      b.content?.text ||
      b.message,
    b.issue?.html_url || b.pull_request?.html_url || b.compare || b.url,
  ]
    .filter((x) => typeof x === 'string' && x.trim())
    .join(' · ')
    .slice(0, 3500);
}
export function connectors({
  data,
  state,
  check,
  str,
  uid,
  hash,
  signal,
  save,
  sessionFor,
  hosted,
  change,
  blobs,
  realtime,
}) {
  const path = join(data, 'integrations.json');
  const config = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  // Only offered in the picker. No traffic until an administrator connects a topic.
  const targets = config.targets || {
    'GitHub 블로그 · RSS': { kind: 'rss', url: 'https://github.blog/feed/' },
    '한국 공휴일 · ICS': { kind: 'ical', url: 'https://www.officeholidays.com/ics/south-korea' },
  };
  const relay = (target) => {
    if (!target.localCA) return {};
    check(typeof target.localCA === 'string' && target.localCA.startsWith('-----BEGIN CERTIFICATE-----'));
    return { relayCA: target.localCA };
  };
  const flight = new Map();
  const picker = cloudPicker({ hosted, sessionFor, check, str, blobs }, config.cloud);
  const allowed = (t, x) =>
    isAdmin(t, x.by) &&
    !person(t, x.by)?.blocked &&
    t.rooms.some(
      (r) => r.id === x.room && topicRoom(r) && !r.archived && !r.closed && r.users.includes(x.by),
    );
  async function invite(url, email) {
    if (!email) return { url };
    if (!config.smtp) return { url, mail: '메일 서버 미설정 · 링크를 직접 전달하세요.' };
    check(
      typeof email === 'string' &&
        /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) &&
        email.length <= 254,
      '이메일을 확인하세요.',
      400,
    );
    try {
      const { from, ...smtp } = config.smtp;
      await support.mail
        .createTransport({ connectionTimeout: 10000, socketTimeout: 15000, requireTLS: true, ...smtp })
        .sendMail({
          from,
          to: email,
          subject: 'Annecy Talk 팀 초대',
          text: '초대 링크를 열어 가입하세요.\n' + url,
          disableFileAccess: true,
          disableUrlAccess: true,
        });
      return { url, mail: '메일 서버에 전달했습니다.' };
    } catch {
      return { url, mail: '발송 실패 · 메일 설정을 확인하세요.' };
    }
  }
  async function linked(req, s, b, cloud) {
    const t = state().teams[s.team];
    check(!person(t, s.user).guest);
    let url = new URL(webUrl(b.url, check));
    if (!cloud) {
      const card = metadata(await remote(url.href, check));
      let preview = '';
      if (card.image)
        try {
          const src = new URL(card.image, url);
          if (
            src.origin === url.origin ||
            (/(^|\.)youtube\.com$|^youtu\.be$/.test(url.hostname) && src.hostname === 'i.ytimg.com')
          )
            preview = await remote(src.href, check, { image: true });
        } catch {}
      return { ...card, image: preview };
    }
    if (url.hostname === 'drive.google.com') {
      const id = url.pathname.match(/\/file\/d\/([\w-]+)/)?.[1] || url.searchParams.get('id');
      check(id && /^[\w-]+$/.test(id));
      const resourceKey = url.searchParams.get('resourcekey');
      url = new URL('https://drive.google.com/uc?export=download&id=' + id);
      if (resourceKey && /^[\w-]+$/.test(resourceKey)) url.searchParams.set('resourcekey', resourceKey);
    } else {
      check(
        ['www.dropbox.com', 'dropbox.com'].includes(url.hostname) && /^\/(s|scl\/fi)\//.test(url.pathname),
        'Google Drive 또는 Dropbox 파일 공유 링크를 확인하세요.',
        400,
      );
      url.searchParams.delete('raw');
      url.searchParams.set('dl', '1');
    }
    const name = str(b.name, 255);
    const res = await remote(url.href, check, { cloud: true });
    try {
      return await blobs.upload(req, res, name);
    } finally {
      res.destroy();
    }
  }
  async function hooks(s, b) {
    const t = state().teams[s.team];
    check(isAdmin(t, s.user));
    const items = (t.hooks ??= []);
    if (!b.op)
      return {
        items: items.map(({ kind, id, name, room, status }) => ({
          kind,
          id,
          name,
          status,
          room: t.rooms.find((r) => r.id === room && r.users.includes(s.user))?.name || '비공개',
        })),
        targets: Object.keys(targets),
        targetKinds: Object.fromEntries(Object.entries(targets).map(([k, v]) => [k, v.kind])),
        smtp: !!config.smtp,
        providers: ['google', 'dropbox'].filter(
          (k) => hosted && config.cloud?.[k]?.id && config.cloud[k].secret,
        ),
      };
    if (b.op === 'refresh') {
      const item = items.find((v) => v.id === b.id);
      check(
        item &&
          ['rss', 'ical'].includes(item.kind) &&
          allowed(t, item) &&
          (item.by === s.user || t.admin === s.user),
      );
      await sync(s.team, item);
      check(allowed(t, item) && items.includes(item));
      return { status: item.status };
    }
    if (b.op === 'smtp') {
      check(config.smtp && s.user === t.admin, 'SMTP 설정과 팀 소유자 권한이 필요합니다.');
      const { from, ...smtp } = config.smtp;
      try {
        await support.mail
          .createTransport({
            connectionTimeout: 9000,
            greetingTimeout: 9000,
            socketTimeout: 10000,
            requireTLS: true,
            ...smtp,
          })
          .verify();
      } catch {
        check(false, 'SMTP 접속에 실패했습니다. 서버 주소와 TLS, 계정 설정을 확인하세요.', 502);
      }
      return { ok: true };
    }
    if (b.op === 'remove') {
      const x = items.find((v) => v.id === b.id);
      check(x && (x.by === s.user || t.admin === s.user));
      t.hooks = items.filter((v) => v !== x);
      audit(t, s.user, '연동 삭제', x.name, s.ip);
      save();
      return {};
    }
    const x = { kind: b.kind, name: str(b.name, 50), by: s.user, room: b.room, id: uid(), status: '대기' };
    check(items.length < 100 && allowed(t, x) && ['in', 'out', 'mcp', 'rss', 'ical'].includes(x.kind));
    let key;
    if (['in', 'mcp'].includes(x.kind)) {
      key = uid() + uid();
      x.key = hash(key);
      if (x.kind === 'mcp' && b.project) {
        check(t.projects?.some((d) => d.owner === s.user && d.id === b.project));
        x.project = b.project;
        x.write = !!b.write;
      }
    } else {
      check(
        Object.hasOwn(targets, b.target) && targets[b.target].kind === x.kind,
        '같은 종류의 서버 연동 대상을 선택하세요.',
        400,
      );
      x.target = b.target;
    }
    items.push(x);
    audit(t, s.user, '연동 생성', x.name + ' ' + x.kind, s.ip);
    save();
    return { key };
  }
  function find(req, token, kind) {
    const key = hash(token);
    for (const [team, t] of Object.entries(state().teams)) {
      const x = t.hooks?.find((x) => x.key === key && x.kind === kind);
      if (!x) continue;
      const s = { team, user: x.by, ip: addressOf(req, hosted) };
      network(t, s, check);
      check(allowed(t, x));
      return { team, t, x, s };
    }
    check(false, '등록되지 않은 연결입니다.', 401);
  }
  function publish(team, x, text) {
    const t = state().teams[team];
    check(t.hooks.includes(x) && allowed(t, x));
    const msg = {
      id: uid(),
      room: x.room,
      author: x.by,
      integration: x.name,
      text: '[외부 알림 · ' + x.name + '] ' + str(text, 4000),
      files: [],
      reactions: {},
      time: Date.now(),
      board: false,
    };
    t.messages.push(msg);
    x.status = '수신 성공';
    save();
    signal(team);
    realtime.push(team, msg);
  }
  function incoming(req, token, b) {
    const { team, x } = find(req, token, 'in');
    if (b.zen) return { ok: true };
    publish(team, x, eventText(b));
    return { ok: true };
  }
  async function deliver(team, m) {
    if (!m.room || m.integration || m.deleted) return;
    const t = state().teams[team];
    for (const x of t.hooks || [])
      if (x.kind === 'out' && m.room === x.room && allowed(t, x)) {
        try {
          const cfg = targets[x.target];
          check(cfg.kind === 'out');
          const payload = JSON.stringify({
            id: m.id,
            room: m.room,
            author: m.author,
            text: m.text,
            title: m.title || '',
            time: m.time,
          });
          await remote(cfg.url, check, { payload, sign: cfg.secret, ...relay(cfg) });
          x.status = '전달 성공';
        } catch {
          x.status = '전달 실패';
        }
        save();
      }
  }

  function sync(team, x) {
    if (!flight.has(x))
      flight.set(
        x,
        fetchFeed(team, x).finally(() => flight.delete(x)),
      );
    return flight.get(x);
  }
  async function fetchFeed(team, x) {
    try {
      const target = targets[x.target];
      check(target.kind === x.kind);
      const feed = await remote(target.url, check, { feed: true, ...relay(target) });
      const teamNow = state().teams[team];
      if (!teamNow.hooks?.includes(x) || !allowed(teamNow, x)) return;
      if (x.kind === 'rss') check(/<(rss|feed|rdf:RDF)(?:\s|>)/i.test(feed));
      else check(/BEGIN:VCALENDAR/i.test(feed));
      let count = 0;
      if (x.kind === 'rss') {
        const rows = [...feed.matchAll(/<(?:item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/(?:item|entry)>/gi)]
          .slice(0, 30)
          .map(([, raw]) => {
            const item = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
            return [
              clean(item.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]),
              clean(item.match(/<link>(.*?)<\/link>/i)?.[1] || item.match(/<link[^>]*href="([^"]*)"/i)?.[1]),
            ]
              .join(' ')
              .trim();
          })
          .filter(Boolean);
        const recent = rows.filter((s) => !x.seen?.includes(hash(s))).slice(0, x.seen ? 5 : 1);
        count = rows.length;
        x.seen = rows.map(hash);
        for (const row of recent.reverse()) publish(team, x, row);
      } else {
        const I = support.ical,
          calendar = new I.Component(I.parse(feed));
        const now = Date.now();
        x.seen = (x.seen || []).filter((v) => v.time > now - 86400000);
        for (const c of calendar.getAllSubcomponents('vevent').slice(0, 1000)) {
          count++;
          const e = new I.Event(c),
            time = +e.startDate.toJSDate(),
            key = hash(e.uid + ' ' + time);
          if (
            time < now ||
            time > now + 900000 ||
            x.seen.some((v) => v.key === key) ||
            c.getFirstPropertyValue('status') === 'CANCELLED'
          )
            continue;
          publish(team, x, '15분 이내 시작 · ' + clean(e.summary));
          x.seen.push({ key, time });
        }
      }
      x.status = (x.kind === 'rss' ? '게시물 ' : '일정 ') + count + '건 확인 · ' + new Date().toISOString();
    } catch {
      x.status = '가져오기 실패 · 주소, 형식과 연결 상태를 확인하세요.';
    }
    save();
  }
  setInterval(() => {
    for (const [team, t] of Object.entries(state().teams))
      for (const x of t.hooks || [])
        if (['rss', 'ical'].includes(x.kind) && allowed(t, x)) sync(team, x).catch(() => {});
  }, 300000).unref();
  function mcp(req, b) {
    const token = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    check(token, '인증이 필요합니다.', 401);
    const { team, t, x, s } = find(req, token, 'mcp');
    const project = t.projects?.find((p) => p.id === x.project && p.owner === x.by);
    const rpc = { id: b.id, jsonrpc: '2.0' };
    if (b.method === 'initialize')
      return {
        ...rpc,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'Annecy Talk', version: '3.0' },
        },
      };
    if (b.method?.startsWith?.('notifications/') && b.id === undefined) return null;
    if (b.method === 'ping') return { ...rpc, result: {} };
    const tool = (name, description, properties = {}, required = []) => ({
      name,
      description,
      inputSchema: { type: 'object', properties, required, additionalProperties: false },
    });
    const tools = [
      tool('search_messages', '지정된 토픽에서 최근 대화 20건 검색', { query: { type: 'string' } }),
    ];
    if (project) {
      tools.push(tool('list_tasks', '프로젝트 업무 조회'));
      if (x.write)
        tools.push(
          tool(
            'move_task',
            'list_tasks로 업무와 현재 단계를 먼저 확인하세요. step은 0부터 시작합니다. ' +
              project.steps.map((name, index) => index + ' = ' + name).join(', ') +
              '. stepName에 목표 이름을 함께 보내면 번호를 대조합니다.',
            {
              id: { type: 'string' },
              step: { type: 'integer', minimum: 0, maximum: project.steps.length - 1 },
              stepName: { type: 'string', enum: project.steps },
              expectedStep: {
                type: 'integer',
                description: '조회 당시 단계 번호. 이미 바뀌었으면 변경을 중단합니다.',
              },
            },
            ['id', 'step'],
          ),
        );
    }
    if (b.method === 'tools/list') return { ...rpc, result: { tools } };
    if (b.method !== 'tools/call' || !tools.some((v) => v.name === b.params?.name))
      return { ...rpc, error: { code: -32601, message: '허용되지 않은 작업' } };
    const { name, arguments: args = {} } = b.params;
    let value;
    if (name === 'search_messages') {
      const q = str(args.query, 120, false).toLowerCase();
      value = t.messages
        .filter(
          (m) =>
            m.room === x.room &&
            !m.deleted &&
            canSeeMessage(m, t.preferences[x.by]) &&
            m.text?.toLowerCase().includes(q),
        )
        .slice(-20)
        .map(({ id, text, time }) => ({ id, text, time }));
    } else if (name === 'list_tasks')
      value = {
        steps: project.steps,
        tasks: project.tasks.map(({ id, name, due, step }) => ({ id, name, due, step })),
      };
    else {
      const item = project.tasks.find((v) => v.id === args.id);
      if (
        !item ||
        !Number.isInteger(args.step) ||
        !project.steps[args.step] ||
        (args.stepName !== undefined && args.stepName !== project.steps[args.step]) ||
        (args.expectedStep !== undefined && args.expectedStep !== item.step)
      )
        return { ...rpc, error: { code: -32602, message: '업무와 단계 번호를 다시 조회하세요.' } };
      change(s, { action: 'move', project: project.id, id: args.id, step: args.step });
      signal(team);
      value = { id: args.id, step: project.tasks.find((a) => a.id === args.id).step };
    }
    audit(t, x.by, 'MCP', x.name + ' ' + name, s.ip);
    save();
    return { ...rpc, result: { content: [{ type: 'text', text: JSON.stringify(value) }] } };
  }
  return { hooks, invite, linked, deliver, incoming, mcp, picker };
}
