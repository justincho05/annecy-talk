import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { canSeeMessage } from './workspace.mjs';
import { filePolicy, audit, person } from './policy.mjs';
export const LIMIT = 1024 ** 3;
const PAGE = 1024 ** 2;
export const inSpace = (a, id) => a.owner === id || a.open || a.users.includes(id);
export function lookupFile(t, s, id) {
  const allowed = (room) => t.rooms.some((r) => r.id === room && r.users.includes(s.user) && !r.closed);
  for (const m of t.messages)
    if (!m.deleted && allowed(m.room) && canSeeMessage(m, t.preferences[s.user])) {
      const f = m.files.find((f) => f.id === id);
      if (f) return f;
    }
  for (const n of t.notes)
    if (n.from === s.user || n.to.includes(s.user)) {
      const f = n.files.find((f) => f.id === id);
      if (f) return f;
    }
  if (!person(t, s.user)?.guest)
    for (const d of t.drives || [])
      if (inSpace(d, s.user)) {
        const f = d.files.find((f) => f.id === id);
        if (f) return f;
      }
  for (const a of t.albums || [])
    if (allowed(a.room)) {
      const f = a.files.find((f) => f.id === id);
      if (f) return f;
    }
}
export function storage({ db, root, samples, str, uid, check, sessionFor, state, save }) {
  db.exec('DELETE FROM chunks WHERE NOT EXISTS(SELECT 1 FROM files WHERE files.id=chunks.id)');
  const add = db.prepare('INSERT INTO chunks VALUES(?,?,?)');
  const part = db.prepare('SELECT body FROM chunks WHERE id=? AND seq=?');
  const meta = db.prepare('SELECT size FROM files WHERE id=? AND team=?');
  const legacy = db.prepare('SELECT body FROM files WHERE id=? AND team=?');
  const pending = new Map();
  async function upload(req, source = req, filename) {
    const s = sessionFor(req),
      id = uid();
    check(Number(source.headers['content-length'] || 0) <= LIMIT, '파일당 최대 1GB입니다.', 413);
    const name = str(filename || decodeURIComponent(req.headers['x-name'] || ''), 255).replace(
      /[\/\\\x00-\x1f]/g,
      '_',
    );
    check((pending.get(s.user) || 0) < 4, '진행 중인 업로드를 기다려 주세요.', 429);
    pending.set(s.user, (pending.get(s.user) || 0) + 1);
    let size = 0,
      seq = 0,
      page = Buffer.allocUnsafe(PAGE),
      used = 0,
      first;
    try {
      for await (const buf of source) {
        size += buf.length;
        check(size <= LIMIT, '파일당 최대 1GB입니다.', 413);
        let i = 0;
        while (i < buf.length) {
          const n = buf.copy(page, used, i, Math.min(buf.length, i + PAGE - used));
          i += n;
          used += n;
          if (used === PAGE) {
            first ??= Buffer.from(page.subarray(0, 16));
            add.run(id, seq++, page);
            used = 0;
          }
        }
      }
      const end = sessionFor(req);
      check(end.team === s.team && end.user === s.user);
      first ??= page.subarray(0, used);
      const raw = source.headers['content-type'] || '';
      const video =
        (['video/mp4', 'video/quicktime'].includes(raw) && first.toString('ascii', 4, 8) === 'ftyp') ||
        (raw === 'video/webm' && first.toString('hex', 0, 4) === '1a45dfa3');
      const type = video || /^image\/(png|jpeg|webp|gif)$/.test(raw) ? raw : 'application/octet-stream';
      if (used || size === 0) add.run(id, seq, page.subarray(0, used));
      db.prepare('INSERT INTO files(id,team,author,name,mime,body,size) VALUES(?,?,?,?,?,NULL,?)').run(
        id,
        s.team,
        s.user,
        name,
        type,
        size,
      );
      return { id, name, type, size };
    } catch (e) {
      db.prepare('DELETE FROM chunks WHERE id=?').run(id);
      throw e;
    } finally {
      pending.set(s.user, pending.get(s.user) - 1);
    }
  }
  function* slices(team, f, start = 0, end = f.size - 1) {
    if (Object.hasOwn(samples, f.id)) {
      yield readFileSync(join(root, 'media', samples[f.id])).subarray(start, end + 1);
      return;
    }
    const row = meta.get(f.id, team);
    check(row, '파일을 찾을 수 없습니다.', 404);
    if (row.size == null) {
      yield Buffer.from(legacy.get(f.id, team).body).subarray(start, end + 1);
      return;
    }
    for (let i = Math.floor(start / PAGE); i <= Math.floor(end / PAGE); i++) {
      const chunk = part.get(f.id, i);
      check(chunk, '파일 일부를 읽지 못했습니다.', 500);
      yield Buffer.from(chunk.body).subarray(
        Math.max(0, start - i * PAGE),
        Math.min(PAGE, end - i * PAGE + 1),
      );
    }
  }
  function log(t, s, f, preview) {
    filePolicy(t, s, preview, check);
    audit(t, s.user, preview ? '파일 열람' : '파일 다운로드', f.name, s.ip);
    save();
  }
  async function download(req, res, s, f, download = true, share = false) {
    const t = state().teams[s.team];
    check(f);
    const inline = !download && /^(image|video)\//.test(f.type);
    if (!share) log(t, s, f, inline);
    else {
      filePolicy(t, s, false, check);
      audit(t, s.user, '외부 링크 다운로드', f.name, s.ip);
      save();
    }
    const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    const start = match ? Number(match[1]) : 0,
      end = match && match[2] ? Math.min(f.size - 1, Number(match[2])) : f.size - 1;
    if (match && start > end) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + f.size });
      return res.end();
    }
    res.setHeader('Content-Type', inline ? f.type : 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      (inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(f.name),
    );
    res.setHeader('Content-Length', end - start + 1);
    res.setHeader('Accept-Ranges', 'bytes');
    if (match) res.writeHead(206, { 'Content-Range': 'bytes ' + start + '-' + end + '/' + f.size });
    if (req.method !== 'HEAD')
      for (const buf of slices(s.team, f, start, end)) {
        if (res.destroyed) return;
        if (!res.write(buf)) await once(res, 'drain', { signal: AbortSignal.timeout(60000) });
      }
    res.end();
  }
  function small(s, id, max = 32 * PAGE) {
    const t = state().teams[s.team],
      f = lookupFile(t, s, id);
    check(f);
    check(f.size <= max, '미리보기 크기를 초과했습니다.', 413);
    log(t, s, f, true);
    return { f, buf: Buffer.concat([...slices(s.team, f)]) };
  }
  return { upload, download, small };
}
