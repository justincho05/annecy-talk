import { createHash, randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
const providers = {
  google: {
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/drive.readonly',
  },
  dropbox: {
    auth: 'https://www.dropbox.com/oauth2/authorize',
    token: 'https://api.dropboxapi.com/oauth2/token',
    scope: 'files.metadata.read files.content.read',
  },
};
// No access tokens in browser storage, SQLite, logs or backups. Each grant belongs
// to the original device session AND team and is discarded on restart or timeout.
export function cloudPicker({ hosted, sessionFor, check, str, blobs }, config = {}, request = fetch) {
  const pending = new Map(),
    grants = new Map();
  const who = (s) => [s.key, s.user, s.team].join('/');
  const clean = () => {
    for (const m of [pending, grants]) for (const [k, v] of m) if (v.until <= Date.now()) m.delete(k);
  };
  setInterval(clean, 60000).unref();
  async function call(req, b) {
    clean();
    const s = sessionFor(req),
      key = who(s),
      p = b.provider;
    if (b.op === 'status')
      return {
        enabled: Object.keys(providers).filter((k) => hosted && config[k]?.id && config[k]?.secret),
        provider: grants.get(key)?.provider,
      };
    if (b.op === 'disconnect') {
      grants.delete(key);
      return {};
    }
    if (b.op === 'start') {
      check(hosted && Object.hasOwn(providers, p) && config[p]?.id && config[p].secret);
      const id = randomBytes(32).toString('hex'),
        verifier = randomBytes(48).toString('base64url');
      const args = new URLSearchParams({
        response_type: 'code',
        client_id: config[p].id,
        redirect_uri: hosted + '/cloud-return',
        state: id,
        scope: providers[p].scope,
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      });
      pending.set(id, { key, provider: p, verifier, until: Date.now() + 300000 });
      return { url: providers[p].auth + '?' + args };
    }
    if (b.op === 'callback') {
      const v = pending.get(b.state);
      check(v && v.key === key && b.code);
      pending.delete(b.state);
      const provider = v.provider,
        cfg = config[provider];
      const r = await request(providers[provider].token, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: b.code,
          code_verifier: v.verifier,
          redirect_uri: hosted + '/cloud-return',
          client_id: cfg.id,
          client_secret: cfg.secret,
        }),
      });
      check(r.ok, '외부 드라이브 인증에 실패했습니다.', 400);
      const result = await r.json();
      check(!!result.access_token && who(sessionFor(req)) === key);
      grants.set(key, {
        provider,
        token: result.access_token,
        until: Date.now() + Math.min(1800, Number(result.expires_in) || 1800) * 1000,
      });
      return {};
    }
    const grant = grants.get(key);
    check(grant, '드라이브를 다시 연결하세요.', 400);
    const google = grant.provider === 'google';
    const headers = { Authorization: 'Bearer ' + grant.token };
    if (b.op === 'list') {
      const query = str(b.query, 120, false);
      const url = new URL('https://www.googleapis.com/drive/v3/files');
      url.search = new URLSearchParams({
        q:
          "trashed = false and mimeType != 'application/vnd.google-apps.folder'" +
          (query ? " and name contains '" + query.replace(/['\\]/g, '\\$&') + "'" : ''),
        orderBy: 'modifiedTime desc',
        fields: 'files(id,name,size,mimeType)',
        pageSize: '100',
      });
      const path = query ? 'files/search_v2' : 'files/list_folder';
      const r = await request(google ? url : 'https://api.dropboxapi.com/2/' + path, {
        signal: AbortSignal.timeout(15000),
        redirect: 'error',
        ...(google
          ? { headers }
          : {
              method: 'POST',
              headers: { ...headers, 'Content-Type': 'application/json' },
              body: JSON.stringify(
                query ? { query, options: { max_results: 100 } } : { path: '', recursive: true, limit: 100 },
              ),
            }),
      });
      check(r.ok, '파일 목록을 읽을 수 없습니다.', 400);
      const data = await r.json();
      const rows = google ? data.files : query ? data.matches.map((v) => v.metadata.metadata) : data.entries;
      const list = rows.filter((v) => v && v.id && (google || v['.tag'] === 'file')).slice(0, 100);
      grant.files = list.map(({ id, name, size, mimeType }) => ({
        id,
        name,
        size: Number(size) || 0,
        export: /^application\/vnd\.google-apps\./.test(mimeType),
      }));
      check(who(sessionFor(req)) === key);
      return { files: grant.files };
    }
    const f = grant.files?.find((x) => x.id === b.id);
    check(b.op === 'download' && f && f.size <= 1024 ** 3, '목록에서 1GB 이하 파일을 선택하세요.', 400);
    const url =
      'https://www.googleapis.com/drive/v3/files/' +
      encodeURIComponent(f.id) +
      (f.export ? '/export?mimeType=application%2Fpdf' : '?alt=media');
    const r = await request(google ? url : 'https://content.dropboxapi.com/2/files/download', {
      signal: AbortSignal.timeout(3600000),
      ...(google
        ? { headers }
        : { method: 'POST', headers: { ...headers, 'Dropbox-API-Arg': JSON.stringify({ path: f.id }) } }),
    });
    check(r.ok && r.body && who(sessionFor(req)) === key, '파일을 내려받을 수 없습니다.', 400);
    const source = Readable.fromWeb(r.body);
    source.headers = Object.fromEntries(r.headers);
    try {
      return await blobs.upload(req, source, f.name + (f.export ? '.pdf' : ''));
    } finally {
      source.destroy();
    }
  }
  return call;
}
