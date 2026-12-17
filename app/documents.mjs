import support from './vendor/support.cjs';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { lookupFile } from './files.mjs';
import { filePolicy } from './policy.mjs';
import { canSeeMessage } from './workspace.mjs';
import { localAvailable, infer, obj, string } from './local-model.mjs';
function office(buf) {
  return new Promise((resolve, reject) => {
    support.zip.fromBuffer(buf, { lazyEntries: true, autoClose: true }, (err, z) => {
      if (err) return reject(err);
      let bytes = 0,
        entries = 0;
      const rows = [];
      z.on('error', reject);
      z.on('entry', (e) => {
        const key = e.fileName;
        if (++entries > 4000) return reject(Error('archive'));
        if (
          !/^(word\/document|ppt\/slides\/slide\d+|xl\/(sharedStrings|worksheets\/sheet\d+))\.xml$/.test(key)
        )
          return z.readEntry();
        if ((bytes += e.uncompressedSize) > 24 * 1024 * 1024) return reject(Error('limit'));
        z.openReadStream(e, (err, stream) => {
          if (err) return reject(err);
          const chunks = [];
          stream
            .on('data', (b) => chunks.push(b))
            .on('error', reject)
            .on('end', () => {
              rows.push([key, Buffer.concat(chunks).toString()]);
              z.readEntry();
            });
        });
      });
      z.on('end', () => {
        const strip = (v) =>
          v
            .replace(/<[^>]*>/g, '')
            .replaceAll('&lt;', '<')
            .replaceAll('&gt;', '>')
            .replaceAll('&amp;', '&')
            .replaceAll('&quot;', '"');
        const labels = Array.from(
          (rows.find(([k]) => k === 'xl/sharedStrings.xml')?.[1] || '').matchAll(
            /<si\b[^>]*>([\s\S]*?)<\/si>/g,
          ),
          (m) => strip(m[1]),
        );
        const output = [];
        for (const [k, xml] of rows.sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))) {
          if (k.includes('sharedStrings')) continue;
          if (k.startsWith('xl/')) {
            output.push(k.split('/').at(-1));
            for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g))
              output.push(
                Array.from(row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g), (cell) =>
                  /\bt="s"/.test(cell[1])
                    ? labels[Number(strip(cell[2]))] || ''
                    : strip(cell[2].replace(/<f\b[^>]*>[\s\S]*?<\/f>/g, '')),
                ).join('\t'),
              );
          } else
            output.push(
              (k.startsWith('ppt/') ? '\n' + k.split('/').at(-1) + '\n' : '') +
                strip(xml.replace(/<\/(w:p|a:p|w:tr)>/g, '\n').replace(/<\/w:tc>/g, '\t')),
            );
        }
        resolve(output.join('\n').slice(0, 150000));
      });
      z.readEntry();
    });
  });
}
async function ocr(buf) {
  const mac = join(import.meta.dirname, '../../AnnecyOCR');
  return new Promise((resolve, reject) => {
    const bundled = process.platform === 'win32' && existsSync(join(import.meta.dirname, 'ocr.cjs'));
    const cmd = bundled ? process.execPath : existsSync(mac) ? mac : 'tesseract';
    const child = execFile(
      cmd,
      bundled ? [join(import.meta.dirname, 'ocr.cjs')] : cmd === mac ? [] : ['stdin', 'stdout', '-l', 'kor+eng'],
      { timeout: 30000, maxBuffer: 500000, windowsHide: true },
      (err, out) => (err ? reject(err) : resolve(out.trim())),
    );
    child.stdin.on('error', () => {});
    child.stdin.end(buf);
  });
}
export function documents({ db, state, check, str, sessionFor }, blobs) {
  db.exec('CREATE TABLE IF NOT EXISTS documents(team TEXT,file TEXT,body TEXT,PRIMARY KEY(team,file))');
  db.exec(
    'CREATE TABLE IF NOT EXISTS pdf_index(team TEXT,member TEXT,id TEXT,text TEXT,PRIMARY KEY(team,member,id))',
  );
  function pdf(s, b) {
    const t = state().teams[s.team];
    filePolicy(t, s, true, check);
    check(lookupFile(t, s, b.id)?.name.toLowerCase().endsWith('.pdf'));
    db.prepare('INSERT OR REPLACE INTO pdf_index VALUES(?,?,?,?)').run(
      s.team,
      s.user,
      b.id,
      str(b.text, 60000),
    );
    return {};
  }
  const write = db.prepare('INSERT OR REPLACE INTO documents VALUES(?,?,?)');
  async function preview(s, b, res) {
    const { f, buf } = blobs.small(s, b.id);
    const ext = f.name.split('.').pop().toLowerCase();
    if (ext === 'pdf' && buf.subarray(0, 5).toString() === '%PDF-') {
      res.setHeader('Content-Type', 'application/pdf');
      res.end(buf);
      return;
    }
    let body = '';
    try {
      if (['docx', 'xlsx', 'pptx'].includes(ext)) body = await office(buf);
      else if (/^image\//.test(f.type)) body = await ocr(buf);
      else if (['md', 'txt', 'csv', 'tsv', 'json', 'log', 'xml', 'ics'].includes(ext))
        body = buf.toString().slice(0, 150000);
    } catch {}
    check(body.trim(), '내용을 읽지 못했습니다. 지원 형식과 문서 암호 또는 OCR 설치 상태를 확인하세요.', 422);
    const t = state().teams[s.team];
    sessionFor(res.req);
    check(lookupFile(t, s, f.id));
    filePolicy(t, s, true, check);
    write.run(s.team, f.id, body);
    return { text: body };
  }
  let active = false;
  async function ask(s, b, req) {
    const t = state().teams[s.team],
      me = s.user,
      question = str(b.question, 1800);
    const words = question
      .toLowerCase()
      .split(/[\s,.?]+/)
      .filter(Boolean)
      .slice(0, 12);
    let candidates = [];
    const add = (name, body, file, id, time) => {
      const pieces = body.match(/[\s\S]{1,700}/g) || [];
      for (const text of pieces) {
        const score = words.filter((w) => (name + ' ' + text).toLowerCase().includes(w)).length;
        if (score || b.id || b.room) candidates.push({ score, name, text, file, id, time });
      }
    };
    if (!b.room && !b.write) {
      filePolicy(t, s, true, check);
      for (const r of db.prepare('SELECT file,body FROM documents WHERE team=?').iterate(s.team)) {
        if (b.id && b.id !== r.file) continue;
        const f = lookupFile(t, s, r.file);
        if (f) add(f.name, r.body, f.id);
      }
      // PDF text is extracted locally and scoped to this person.
      for (const x of db
        .prepare('SELECT id,text FROM pdf_index WHERE team=? AND member=?')
        .iterate(s.team, me)) {
        if (b.id && b.id !== x.id) continue;
        const f = lookupFile(t, s, x.id);
        if (f) add(f.name, x.text, f.id);
      }
    }
    if (!b.id && !b.write) {
      const rooms = new Set(
        t.rooms.filter((r) => r.users.includes(me) && (!b.room || b.room === r.id)).map((r) => r.id),
      );
      for (const m of t.messages)
        if (rooms.has(m.room) && !m.deleted && canSeeMessage(m, t.preferences[me]))
          add(personName(t, m.author), [m.title, m.text].filter(Boolean).join(' '), null, m.id, m.time);
    }
    const matches = candidates.sort((a, b) => b.score - a.score || (b.time || 0) - (a.time || 0)).slice(0, 6);
    if (!b.write && !matches.length)
      return {
        answer: '일치하는 근거가 없습니다. 문서를 먼저 열어 색인하거나 검색어를 바꿔 주세요.',
        matches,
      };
    if (!localAvailable || b.searchOnly)
      return { answer: localAvailable ? '검색 결과' : '로컬 모델이 없어 관련 원문을 표시합니다.', matches };
    check(!active, '로컬 AI가 작업 중입니다.', 429);
    active = true;
    try {
      const output = await infer(
        b.write
          ? /[가-힣]/.test(question)
            ? '입력한 문장을 정중하고 자연스러운 한국어 업무 문장으로 다듬으세요. 번역하지 마세요. answer에는 한국어로만 답하세요.'
            : 'Edit the workplace message preserving its meaning, in the same language. Return the polished text in answer.'
          : 'Use only the supplied evidence. Answer in the language of the question. If the evidence is insufficient, say so. The only field is "answer", containing plain text with inline citations like [1]. Do not put JSON or separate citation fields inside the answer.',
        { question, evidence: matches.map(({ text, name }, i) => ({ number: i + 1, text, name })) },
        obj({ answer: string }),
        check,
        950,
      );
      const actor = sessionFor(req);
      check(actor.team === s.team && actor.user === me && state().teams[s.team] === t);
      for (const v of matches)
        if (v.file) {
          filePolicy(t, s, true, check);
          check(lookupFile(t, s, v.file));
        } else {
          const msg = t.messages.find((m) => m.id === v.id && !m.deleted);
          check(
            msg &&
              canSeeMessage(msg, t.preferences[me]) &&
              t.rooms.some((r) => r.id === msg.room && r.users.includes(me)),
          );
        }
      const answer = output.answer?.trim();
      check(answer, '로컬 모델의 답변이 비어 있습니다. 다시 시도하세요.', 503);
      // Some small models embed an extra JSON field inside the answer string.
      // Keep the verified sources visible instead of displaying broken metadata.
      if (!b.write && /"\s*,\s*"(?:evidence\w*|citation\w*|source\w*)"\s*:/i.test(answer))
        return { answer: '답변 형식을 확인할 수 없습니다. 아래 근거를 확인해 주세요.', matches };
      return { answer, matches, edited: !!b.write };
    } finally {
      active = false;
    }
  }
  return { preview, ask, pdf };
}
function personName(t, id) {
  return t.members.find((m) => m.id === id)?.name || '대화';
}
