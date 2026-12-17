import { person, flip, drop, manages } from './policy.mjs';
import { inSpace } from './files.mjs';
import { canSeeMessage } from './workspace.mjs';
export function workAction({
  s,
  t,
  b,
  me,
  user,
  getRoom,
  message,
  msg,
  uid,
  check,
  str,
  now,
  post,
  readFiles,
}) {
  const time = (n) => {
    check(Number.isSafeInteger(n) && n > 0 && n < 8640000000000000, '날짜를 확인하세요.', 400);
    return n;
  };
  function users(ids, box) {
    const selected = [...new Set(Array.isArray(ids) ? ids : [])];
    check(
      selected.every(
        (k) =>
          person(t, k) &&
          !person(t, k).blocked &&
          (box?.kind ? box.users.includes(k) : !person(t, k).guest && (!box || inSpace(box, k))),
      ),
    );
    return selected;
  }
  const project = t.projects?.find((d) => d.id === b.project);
  if (
    ['work', 'move', 'workNote', 'workRule', 'workTemplate', 'removeWork', 'removeRule'].includes(b.action)
  ) {
    const d = project;
    check(d && !user.guest && inSpace(d, me));
    const item = d.tasks.find((a) => a.id === b.id);
    const names = () => str(b.name, 180);
    const step = (value) => {
      check(Number.isInteger(value) && d.steps[value]);
      return value;
    };
    const run = (trigger, task) => {
      for (const rule of d.rules)
        if (rule.when === trigger && rule.step === task.step) {
          if (rule.assignee && inSpace(d, rule.assignee) && !person(t, rule.assignee)?.blocked)
            task.users = [rule.assignee];
          if (rule.next >= 0) task.step = rule.next;
          if (rule.days) task.due = Math.max(task.start, Date.now() + rule.days * 86400000);
          if (rule.follow && !(task.triggered || []).includes(rule.id)) {
            (task.triggered ??= []).push(rule.id);
            const start = Date.now();
            d.tasks.push({
              id: uid(),
              name: rule.follow,
              detail: '선행 업무 · ' + task.name,
              users: [...task.users],
              step: 0,
              start,
              due: start + (rule.days || 1) * 86400000,
              creator: me,
              updated: start,
            });
          }
          task.updated = Date.now();
        }
    };
    if (b.action === 'work') {
      const owners = users(b.users, d);
      const start = time(b.start),
        due = time(b.due);
      check(due >= start, '종료일을 확인하세요.', 400);
      const values = {
        name: names(),
        detail: str(b.detail, 6000, false),
        users: owners.length ? owners : [me],
        step: step(b.step),
        start,
        due,
        updated: now,
      };
      if (b.source)
        check(
          t.messages.some(
            (m) =>
              m.id === b.source &&
              !m.deleted &&
              canSeeMessage(m, t.preferences[me]) &&
              t.rooms.some((r) => r.id === m.room && r.users.includes(me)),
          ),
        );
      if (b.id) {
        check(item);
        const prev = item.step;
        Object.assign(item, values);
        run(item.step !== prev ? 'move' : 'edit', item);
      } else {
        const task = { id: uid(), ...values, creator: me, source: b.source || '' };
        run('create', task);
        d.tasks.push(task);
      }
    } else if (b.action === 'move') {
      check(item);
      item.step = step(b.step);
      item.updated = now;
      run('move', item);
    } else if (b.action === 'workNote') {
      const note = d.notes.find((v) => v.id === b.id);
      if (b.task) check(d.tasks.some((t) => t.id === b.task));
      const fields = { name: names(), text: str(b.text, 16000), time: now, author: me, task: b.task || '' };
      if (note) Object.assign(note, fields);
      else d.notes.unshift({ ...fields, id: uid() });
    } else if (b.action === 'workTemplate') {
      const items = d.tasks.map((x) => x.name);
      (t.templates ??= []).push({ owner: me, id: uid(), name: names(), steps: d.steps, items });
    } else {
      check(d.owner === me);
      if (b.action === 'removeRule') d.rules = d.rules.filter((x) => x.id !== b.id);
      if (b.action === 'removeWork') d.tasks = d.tasks.filter((x) => x !== item);
      if (b.action === 'workRule') {
        check(
          ['create', 'move', 'edit'].includes(b.when) &&
            Number.isInteger(b.days) &&
            b.days >= 0 &&
            b.days <= 365,
        );
        if (b.assignee) users([b.assignee], d);
        d.rules.push({
          id: uid(),
          when: b.when,
          follow: str(b.follow, 160, false),
          step: step(b.step),
          next: b.next === -1 ? -1 : step(b.next),
          days: b.days,
          assignee: b.assignee || '',
        });
      }
    }
    return {};
  }
  switch (b.action) {
    case 'assignTask': {
      const r = getRoom();
      check(!r.archived && (!r.readonly || manages(t, r, me)));
      const selected = users(b.users, r);
      check(selected.length && time(b.start) <= time(b.due), '담당자와 날짜를 확인하세요.', 400);
      return post(r, str(b.text, 2000), {
        title: str(b.title, 160),
        files: readFiles(t, s, b.files, false),
        task: {
          assignee: selected[0],
          users: selected,
          completed: [],
          start: b.start,
          due: b.due,
          done: false,
        },
      });
    }
    case 'taskUpdate': {
      message();
      check(msg.task?.users?.includes(me));
      msg.task.completed = flip(msg.task.completed, me);
      msg.task.done = msg.task.users.every((id) => msg.task.completed.includes(id));
      return {};
    }
    case 'subscribe': {
      const c = t.calendars?.find((x) => x.id === b.id);
      check(c && inSpace(c, me));
      c.subscribers = flip(c.subscribers, me);
      return {};
    }
    case 'meeting':
    case 'importEvents': {
      const rows = b.action === 'meeting' ? [b] : b.rows;
      check(Array.isArray(rows) && rows.length && rows.length <= 300, '최대 300개 일정을 선택하세요.', 400);
      for (const v of rows) {
        const r = t.rooms.find((x) => x.id === v.room);
        const calendar = t.calendars?.find((x) => x.id === v.calendar);
        if (v.calendar) check(calendar && inSpace(calendar, me) && !user.guest);
        else check(r?.users.includes(me) && !r.archived && (!r.readonly || manages(t, r, me)));
        const start = time(v.time),
          end = time(v.end);
        check(
          end >= start && ['', 'daily', 'weekly', 'monthly', 'yearly'].includes(v.repeat || ''),
          '일정 종료 시각을 확인하세요.',
          400,
        );
        const guests = users(v.users, calendar || r);
        const values = {
          time: start,
          end,
          room: calendar ? '' : r.id,
          calendar: calendar?.id || '',
          users: guests,
          place: str(v.place, 120, false),
          title: str(v.title, 150),
          note: str(v.note, 2000, false),
          repeat: v.repeat || '',
          until: v.repeat ? time(v.until) : 0,
          restricted: !!v.restricted,
        };
        if (v.repeat) check(values.until >= start, '반복 종료일을 확인하세요.', 400);
        if (v.id) {
          const x = t.events.find((e) => e.author === me && e.id === v.id);
          check(x);
          Object.assign(x, values);
        } else t.events.push({ ...values, id: uid(), author: me, answers: {} });
      }
      return {};
    }
    case 'rsvp': {
      const e = t.events.find((e) => e.id === b.id);
      check(e?.users?.includes(me));
      (e.answers ??= {})[me] = b.accept ? '참석' : '불참';
      return {};
    }
    default:
      return null;
  }
}
export function visibleEvents(t, me) {
  return t.events.filter((e) => {
    const calendar = e.calendar && t.calendars?.find((c) => c.id === e.calendar);
    const visible = calendar
      ? !person(t, me).guest && inSpace(calendar, me)
      : t.rooms.some((r) => r.id === e.room && r.users.includes(me));
    return visible && (!e.restricted || e.author === me || e.users.includes(me));
  });
}
