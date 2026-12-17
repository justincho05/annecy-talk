import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt);
const hashPassword = (password, salt) =>
  derive(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 });
export function accounts(db, check) {
  const find = db.prepare('SELECT * FROM accounts WHERE login=?');
  const get = db.prepare('SELECT * FROM accounts WHERE team=? AND member=?');
  const attempts = new Map();
  let jobs = 0;
  const adminAccount = db.prepare("SELECT * FROM accounts WHERE member='me' LIMIT 1");
  const current = (s) => (s.user === 'me' ? adminAccount.get() : get.get(s.team, s.user));
  async function credentials(req, b, verify = false, old = null) {
    const login = (typeof b.login === 'string' ? b.login : '').normalize('NFKC').trim().toLowerCase();
    check(
      /^[\p{L}\p{N}._@+-]{2,64}$/u.test(login) &&
        typeof b.password === 'string' &&
        b.password.length >= 8 &&
        b.password.length <= 256,
      '아이디는 2~64자, 비밀번호는 8~256자로 입력해 주세요.',
      400,
    );
    const key = req.socket.remoteAddress + '|' + login;
    const now = Date.now();
    for (const [k, v] of attempts) if (now > v.until) attempts.delete(k);
    const bucket = attempts.get(key) || { n: 0, until: now + 60000 };
    check(jobs < 3 && bucket.n < 8 && attempts.size < 5000, '잠시 뒤 다시 시도해 주세요.', 429);
    bucket.n++;
    attempts.set(key, bucket);
    const found = find.get(login);
    jobs++;
    try {
      if (old) {
        check(
          typeof b.previous === 'string' &&
            b.previous.length <= 256 &&
            timingSafeEqual(await hashPassword(b.previous, old.salt), Buffer.from(old.digest, 'hex')),
          '현재 비밀번호를 확인해 주세요.',
          400,
        );
      }
      const salt = verify && found ? found.salt : randomBytes(32).toString('hex');
      const digest = await hashPassword(b.password, salt);
      if (verify) {
        check(
          found &&
            timingSafeEqual(digest, Buffer.from(found.digest, 'hex')) &&
            find.get(login)?.digest === found.digest,
          '아이디 또는 비밀번호를 확인해 주세요.',
          401,
        );
        attempts.delete(key);
        return { team: found.team, user: found.member };
      }
      check(!find.get(login) || old?.login === login, '이미 등록된 아이디입니다.', 409);
      attempts.delete(key);
      return { login, salt, digest: digest.toString('hex') };
    } finally {
      jobs--;
    }
  }
  function bind(s, details, previous) {
    const found = current(s);
    check(found?.digest === previous?.digest, '계정 정보가 변경되었습니다. 다시 시도해 주세요.', 409);
    db.prepare(
      'INSERT INTO accounts VALUES(?,?,?,?,?) ON CONFLICT(team,member) DO UPDATE SET login=excluded.login,salt=excluded.salt,digest=excluded.digest',
    ).run(details.login, previous?.team || s.team, s.user, details.salt, details.digest);
  }
  return { credentials, current, bind };
}
