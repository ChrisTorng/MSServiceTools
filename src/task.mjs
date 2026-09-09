import { randomUUID } from 'node:crypto';

export function makeTask(now = new Date()) {
  const tomorrow = new Date(now.getTime() + 86400000);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(tomorrow);
  const marker = `MSServiceTools:${randomUUID()}`;
  return {
    marker,
    display: { dueDate: date, reminder: `${date} 09:00（台北時間）` },
    body: {
      title: '範例待辦事項',
      body: { contentType: 'text', content: `這是一個由 MSServiceTools 透過 Softeria MCP 建立的測試項目。\n請確認：到期日、上午九點提醒、繁體中文備註，以及重要星號。\n此項目僅供功能驗證。\n\n${marker}` },
      dueDateTime: { dateTime: `${date}T00:00:00`, timeZone: 'Taipei Standard Time' },
      reminderDateTime: { dateTime: `${date}T09:00:00`, timeZone: 'Taipei Standard Time' },
      isReminderOn: true,
      importance: 'high'
    }
  };
}
export function instant(value) {
  if (!value?.dateTime) return NaN;
  const clean = value.dateTime.replace(/\.\d+/, '');
  if (/Z$|[+-]\d\d:\d\d$/.test(clean)) return Date.parse(clean);
  const offset = { UTC: 'Z', 'Etc/UTC': 'Z', 'Taipei Standard Time': '+08:00', 'Asia/Taipei': '+08:00' }[value.timeZone];
  return offset ? Date.parse(clean + offset) : NaN;
}
export function compareTask(expected, actual) {
  const checks = {
    title: actual.title === expected.title,
    note: actual.body?.contentType?.toLowerCase() === 'text' && actual.body?.content?.replace(/\r\n/g, '\n') === expected.body.content,
    importance: actual.importance === expected.importance,
    reminderEnabled: actual.isReminderOn === true,
    dueDate: Number.isFinite(instant(actual.dueDateTime)) && instant(actual.dueDateTime) === instant(expected.dueDateTime),
    reminderTime: Number.isFinite(instant(actual.reminderDateTime)) && instant(actual.reminderDateTime) === instant(expected.reminderDateTime)
  };
  return { passed: Object.values(checks).every(Boolean), checks };
}
