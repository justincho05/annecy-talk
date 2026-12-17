import { person, isAdmin, manages, topicRoom, flip, drop, rules, filePolicy, audit } from './policy.mjs';
import { inSpace, lookupFile } from './files.mjs';
import { canSeeMessage } from './workspace.mjs';
export const webUrl = (v, check) => {
  let url;
  try {
    url = new URL(v);
  } catch {}
  check(
    url?.protocol === 'https:' && !url.username && !url.password && url.href.length < 2500,
    'HTTPS 링크를 입력하세요.',
    400,
  );
  return url.href;
};
function active(source, t, me) {
  return source.room
    ? t.rooms.some((r) => r.id === source.room && r.users.includes(me))
    : inSpace(source, me);
}
export function dataFor(t, s) {
  const me = s.user,
    g = person(t, me).guest;
  return {
    bookmarks: g ? [] : t.bookmarks || [],
    drives: g ? [] : (t.drives || []).filter((d) => inSpace(d, me)),
    albums: (t.albums || []).filter((a) => active(a, t, me)),
    shares: (t.shares || []).filter((x) => x.by === me && x.until > Date.now()).map(({ key, ...x }) => x),
    issues: (t.issues || []).filter((x) => x.user === me || isAdmin(t, me)),
    logins: (t.audit || []).filter((x) => x.user === me && x.event === '로그인').slice(0, 20),
    projects: g ? [] : (t.projects || []).filter((d) => inSpace(d, me)),
    calendars: g ? [] : (t.calendars || []).filter((d) => inSpace(d, me)),
    templates: g ? [] : (t.templates || []).filter((x) => x.owner === me),
    connections: (t.hooks || []).filter((x) => isAdmin(t, me)).map(({ key, url, ...x }) => x),
  };
}
export function teamAction({
  s,
  t,
  me,
  p,
  b,
  member,
  user,
  getRoom,
  message,
  msg,
  check,
  str,
  post,
  readFiles,
  uid,
  hash,
  now,
}) {
  const own = () => check(isAdmin(t, me));
  const staff = () => check(!user.guest);
  const choose = (name = 'users') => [...new Set((Array.isArray(b[name]) ? b[name] : []).filter(member))];
  const blobList = () => readFiles(t, s, b.files, true);
  const text = () => str(b.name, 100);
  const target = (arr) => arr?.find((x) => x.id === b.id);
  switch (b.action) {
    case 'roomPolicy': {
      const r = getRoom();
      check(topicRoom(r) && manages(t, r, me));
      r.readonly = !!b.readonly;
      r.auto = !!b.auto;
      r.translate = !!b.translate;
      if (b.archived && !r.archived) t.scheduled = t.scheduled.filter((x) => x.room !== r.id);
      r.archived = !!b.archived;
      break;
    }
    case 'bulkInvite': {
      const ids = choose();
      check(ids.length > 0 && Array.isArray(b.rooms) && b.rooms.length);
      for (const r of t.rooms.filter((r) => b.rooms.includes(r.id))) {
        check(!r.archived && topicRoom(r) && r.users.includes(me) && manages(t, r, me));
        for (const id of ids)
          if (!r.users.includes(id) && !t.invitations.some((i) => i.room === r.id && i.to === id)) {
            if (!r.private && !person(t, id).guest) r.users.push(id);
            else t.invitations.push({ id: uid(), room: r.id, from: me, to: id, time: now });
          }
      }
      break;
    }
    case 'dmInfo':
    case 'convert': {
      const r = getRoom();
      check(r.kind === 'dm' && r.users.length >= 3);
      if (b.action === 'convert') {
        check(
          r.users.every(
            (k) =>
              !person(t, k).guest || t.rooms.filter((x) => topicRoom(x) && x.users.includes(k)).length < 5,
          ),
          '준회원의 참여 한도를 초과합니다.',
          400,
        );
        check(r.owner === me || isAdmin(t, me));
        r.name = text();
        check(!t.rooms.some((a) => a.id !== r.id && a.name === r.name && !a.closed));
        r.kind = 'chat';
        r.private = true;
      } else r.name = text();
      r.description = str(b.description, 300, false);
      break;
    }
    case 'hideRoom':
    case 'unread': {
      const r = getRoom();
      if (b.action === 'hideRoom') check(r.kind === 'dm');
      const k = b.action === 'hideRoom' ? 'hiddenRooms' : 'unreadRooms';
      p[k] = flip(p[k], r.id);
      break;
    }
    case 'favoritePerson':
      check(member(b.id));
      p.contacts = flip(p.contacts, b.id);
      break;
    case 'favoriteFile':
      check(lookupFile(t, s, b.id));
      p.starFiles = flip(p.starFiles, b.id);
      break;
    case 'teamBookmark': {
      own();
      t.bookmarks ??= [];
      const item = target(t.bookmarks);
      if (b.delete) {
        check(item);
        t.bookmarks = t.bookmarks.filter((a) => a !== item);
      } else if (b.up) {
        const i = t.bookmarks.indexOf(item);
        check(i > 0);
        t.bookmarks.splice(i, 1);
        t.bookmarks.splice(i - 1, 0, item);
      } else {
        const next = { name: text(), url: webUrl(b.url, check) };
        if (item) Object.assign(item, next);
        else t.bookmarks.push({ id: uid(), ...next });
      }
      break;
    }
    case 'sharePost': {
      const source = message(),
        r = getRoom();
      check(!r.archived && (!r.readonly || manages(t, r, me)));
      if (msg.files.length) filePolicy(t, s, false, check);
      return post(r, str(b.text, 2000, false), {
        via: msg.author,
        source: msg.id,
        excerpt: (msg.title || msg.text || msg.files[0]?.name || '').slice(0, 500),
      });
    }
    case 'detach': {
      message();
      check(msg.author === me || isAdmin(t, me));
      check(msg.files.some((f) => f.id === b.file));
      msg.files = msg.files.filter((f) => f.id !== b.file);
      if (!msg.files.length && !msg.text && !msg.title) msg.text = '첨부 삭제됨';
      t.shares = (t.shares || []).filter((x) => x.file !== b.file);
      audit(t, me, '첨부 제거', b.file, s.ip);
      break;
    }
    case 'fileLink': {
      staff();
      filePolicy(t, s, false, check);
      const f = lookupFile(t, s, b.id);
      check(rules(t).external && f);
      const key = uid() + uid(),
        until = now + 3600000;
      (t.shares ??= []).push({ id: uid(), key: hash(key), file: f.id, by: me, name: f.name, until });
      audit(t, me, '외부 링크 생성', f.name, s.ip);
      return { token: key };
    }
    case 'cancelLink': {
      check(target(t.shares)?.by === me);
      t.shares = t.shares.filter((x) => x.id !== b.id);
      break;
    }
    case 'driveCreate':
    case 'calendarCreate':
    case 'projectCreate': {
      staff();
      const kind = b.action.replace('Create', '') + 's';
      const list = (t[kind] ??= []);
      const record = {
        id: uid(),
        name: text(),
        open: !!b.open,
        users: choose().filter((id) => !person(t, id).guest),
        owner: me,
      };
      if (kind === 'drives') Object.assign(record, { folders: [], files: [] });
      if (kind === 'calendars') Object.assign(record, { subscribers: [me] });
      if (kind === 'projects') {
        const base = t.templates?.find((x) => x.owner === me && x.id === b.template);
        Object.assign(record, {
          steps: base?.steps || ['예정', '진행', '검토', '완료'],
          tasks: [],
          notes: [],
          rules: [],
        });
        if (base)
          record.tasks = base.items.map((name) => ({
            id: uid(),
            name,
            users: [me],
            step: 0,
            start: now,
            due: now,
            detail: '',
          }));
      }
      list.push(record);
      return { space: record.id };
    }
    case 'spaceEdit': {
      staff();
      check(['drives', 'projects', 'calendars'].includes(b.kind));
      const d = target(t[b.kind]);
      check(d?.owner === me);
      d.name = text();
      d.users = choose().filter((id) => !person(t, id).guest);
      d.open = !!b.open;
      break;
    }
    case 'driveFolder':
    case 'driveUpload':
    case 'driveRemove':
    case 'driveMove':
    case 'drivePost': {
      staff();
      const d = target(t.drives);
      check(d && inSpace(d, me));
      const folder = d.folders.find((a) => a.id === b.folder);
      check(!b.folder || folder);
      if (b.action === 'driveFolder') {
        const depth = (folder?.depth || 0) + 1;
        check(depth <= 7, '폴더는 7단계까지 만들 수 있습니다.', 400);
        d.folders.push({ id: uid(), name: text(), parent: folder?.id || '', depth });
      } else if (b.action === 'driveUpload') {
        const files = blobList();
        check(files.length);
        d.files.push(...files.map((f) => ({ ...f, entry: uid(), by: me, folder: folder?.id || '' })));
      } else {
        const f = d.files.find((f) => f.entry === b.entry);
        check(f);
        if (b.action === 'drivePost') {
          filePolicy(t, s, false, check);
          const { id, name, type, size } = f;
          return post(getRoom(), '', { files: [{ id, name, type, size }] });
        }
        check(d.owner === me || f.by === me);
        if (b.action === 'driveRemove') d.files = d.files.filter((a) => a !== f);
        else f.folder = folder?.id || '';
      }
      break;
    }
    case 'albumAdd': {
      const r = getRoom(),
        files = blobList();
      check(
        files.length && files.every((f) => /^(video|image)\//.test(f.type)),
        '사진 또는 동영상만 넣어주세요.',
        400,
      );
      let a = target(t.albums);
      if (!a) {
        a = { id: uid(), room: r.id, owner: me, name: text(), files: [], note: str(b.note, 500, false) };
        (t.albums ??= []).push(a);
      }
      check(a.room === r.id);
      a.files.push(...files);
      return post(r, a.name, { title: a.name, album: a.id, files, board: !!b.board });
    }
    case 'issue': {
      const item = { id: uid(), text: str(b.text, 3000), user: me, time: now };
      (t.issues ??= []).push(item);
      break;
    }
    case 'answerIssue': {
      own();
      const x = target(t.issues);
      check(x);
      x.answer = str(b.text, 3000);
      break;
    }
    default:
      return null;
  }
  return {};
}
