import { configureTranslation } from './translation.mjs';
import { backup, DatabaseSync } from 'node:sqlite';
import { mkdirSync, renameSync, readdirSync, unlinkSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';

export async function maintain(db, dir) {
  const root = join(dir, 'backups');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  let running = false;
  async function saveCopy() {
    if (running) return;
    running = true;
    const dest = join(
      root,
      'talk-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID() + '.sqlite3',
    );
    const tmp = dest + '.tmp';
    try {
      await backup(db, tmp);
      const test = new DatabaseSync(tmp, { readOnly: true });
      try {
        if (test.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw Error('백업 검사 실패');
      } finally {
        test.close();
      }
      renameSync(tmp, dest);
      const entries = readdirSync(root)
        .filter((n) => /^talk-\d{4}-\d{2}-\d{2}T[\d-]+Z-[a-f\d-]{36}\.sqlite3$/.test(n))
        .sort()
        .reverse();
      for (const old of entries.slice(7)) unlinkSync(join(root, old));
    } finally {
      running = false;
      for (const filename of [tmp, tmp + '-shm', tmp + '-wal'])
        if (existsSync(filename)) unlinkSync(filename);
    }
  }
  // Copy a v1 database before introducing new tables or updating its state.
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > 3) throw Error('더 최신 버전에서 저장한 데이터입니다.');
  const existing = !!db.prepare('SELECT 1 FROM state WHERE id=1').get();
  if (existing) await saveCopy();
  if (version < 2)
    db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS accounts (login TEXT PRIMARY KEY,team TEXT NOT NULL,member TEXT NOT NULL,salt TEXT NOT NULL,digest TEXT NOT NULL,UNIQUE(team,member));
    CREATE TABLE IF NOT EXISTS deliveries (team TEXT,member TEXT,nonce TEXT,signature TEXT,result TEXT,created INTEGER,PRIMARY KEY(team,member,nonce));
    CREATE TABLE IF NOT EXISTS changes (version INTEGER PRIMARY KEY,applied INTEGER);
    INSERT OR IGNORE INTO changes VALUES(2,unixepoch());
    PRAGMA user_version=2; COMMIT;`);
  if (version < 3) {
    db.exec('BEGIN IMMEDIATE');
    if (
      !db
        .prepare('pragma table_info(files)')
        .all()
        .some((c) => c.name === 'size')
    )
      db.exec('ALTER TABLE files ADD COLUMN size INTEGER');
    db.exec(
      'CREATE TABLE IF NOT EXISTS chunks(id TEXT,seq INTEGER,body BLOB NOT NULL,PRIMARY KEY(id,seq)) WITHOUT ROWID;INSERT OR IGNORE INTO changes VALUES(3,unixepoch()); PRAGMA user_version=3; COMMIT;',
    );
  }
  db.exec('DELETE FROM deliveries WHERE created < unixepoch() - 90*86400');
  setInterval(() => saveCopy().catch(() => console.error('정기 백업 실패')), 86400000).unref();
  return { saveCopy, existing };
}
export function appVersion(root) {
  const files = ['', 'public', 'public/locales'].flatMap((dir) =>
    readdirSync(join(root, dir))
      .filter((x) => /\.(m?js|html|css|json)$/.test(x))
      .map((x) => join(root, dir, x)),
  );
  const digest = () =>
    createHash('sha256')
      .update(files.map((f) => (existsSync(f) ? statSync(f).mtimeMs : 0)).join('-'))
      .digest('hex')
      .slice(0, 14);
  const running = digest();
  return () => ({ running, changed: running !== digest() });
}
export function preferences(t, ai = {}) {
  t.notes ??= [];
  t.invitations ??= [];
  for (const r of t.rooms) {
    r.managers ??= [];
    r.pins ??= r.pin ? [r.pin] : [];
  }
  for (const p of Object.values(t.preferences)) {
    p.boardReads ??= { ...p.reads };
    p.aliases ??= {};
    p.hidden ??= [];
    p.personal ??= [];
    p.threadRead ??= {};
    p.seen ??= [];
    p.modes ??= {};
    p.language ??= 'ko';
    configureTranslation(p, ai);
    p.quiet ??= 0;
  }
}
