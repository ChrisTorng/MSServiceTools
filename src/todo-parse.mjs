const zone = 'Taipei Standard Time';
const weekdays = '日一二三四五六';
const pad = n => String(n).padStart(2, '0');

export function todayTaipei(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  return Object.fromEntries(parts.filter(x => x.type !== 'literal').map(x => [x.type, Number(x.value)]));
}

export function calendarDate(text, today) {
  const match = /^(?:(\d{4})[-/])?(\d{1,2})[-/](\d{1,2})$/.exec(text);
  if (!match) throw new Error(`日期格式錯誤「${text}」，請用 M/d 或 YYYY-MM-DD。`);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const year = match[1] ? Number(match[1]) : today.year + (month < today.month || (month === today.month && day < today.day) ? 1 : 0);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || year > 9999 || date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) {
    throw new Error(`不存在的日期「${text}」（推定年份 ${year}）。`);
  }
  return { year, month, day, iso: `${year}-${pad(month)}-${pad(day)}`, weekday: weekdays[date.getUTCDay()] };
}

function clock(text) {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || Number(match[3] ?? 0) > 59) throw new Error(`時間格式錯誤「${text}」。`);
  return `${pad(match[1])}:${match[2]}:${match[3] ?? '00'}`;
}

function reminder(text, today) {
  const match = /^((?:\d{4}[-/])?\d{1,2}[-/]\d{1,2})[T ](\d{1,2}:\d{2}(?::\d{2})?)$/.exec(text);
  if (!match) throw new Error(`提醒格式錯誤「${text}」，請用 "YYYY-MM-DD HH:mm" 或 "M/d HH:mm"（台北時間）。`);
  return { dateTime: `${calendarDate(match[1], today).iso}T${clock(match[2])}`, timeZone: zone };
}

export function parseTitle(title, today) {
  if (typeof title !== 'string' || !title.trim()) throw new Error('項目標題不可為空。');
  const match = /^(\s*)((?:\d{4}[-/])?\d{1,2}[-/]\d{1,2})(?=\s|$)/.exec(title);
  if (!match) {
    if (/^\s*\d+[-/]\d+/.test(title)) throw new Error(`標題日期格式錯誤「${title}」；日期後請加空格。`);
    return { title };
  }
  const date = calendarDate(match[2], today);
  const tail = title.slice(match[0].length);
  const weekday = /^\s+(?:(?:星期|[週周])?([一二三四五六日天]))(?=\s|$)/.exec(tail);
  if (!weekday && /^\s+(?:星期|[週周])/.test(tail)) throw new Error(`星期格式錯誤「${title}」。`);
  if (weekday && (weekday[1] === '天' ? '日' : weekday[1]) !== date.weekday) {
    throw new Error(`${date.iso} 是星期${date.weekday}，標題卻寫星期${weekday[1]}：「${title}」。`);
  }
  const timeTail = (weekday ? tail.slice(weekday[0].length) : tail).trimStart();
  const timeToken = /^\S+/.exec(timeTail)?.[0];
  let time = '21:00:00';
  if (timeToken && /^\d.*[:：]/.test(timeToken)) {
    const range = /^(\d{1,2}:\d{2})(?:[-–~](\d{2}|\d{1,2}:\d{2}))?$/.exec(timeToken);
    if (!range) throw new Error(`標題時間格式錯誤「${timeToken}」。`);
    time = clock(range[1]);
    if (range[2]) clock(range[2].includes(':') ? range[2] : `${time.slice(0, 2)}:${range[2]}`);
  }
  return { title: weekday ? title : title.slice(0, match[0].length) + ` ${date.weekday}` + tail, date, time };
}

export function buildItem(title, options = {}, now = new Date()) {
  const today = todayTaipei(now);
  const parsed = parseTitle(title, today);
  const due = options.due === undefined ? parsed.date : options.due.toLowerCase() === 'none' ? undefined : calendarDate(options.due, today);
  const body = { title: parsed.title, importance: (options.importance ?? 'normal').toLowerCase() };
  if (!['low', 'normal', 'high'].includes(body.importance)) throw new Error('Importance 必須是 low、normal 或 high。');
  if (options.note !== undefined) body.body = { contentType: 'text', content: options.note };
  if (due) body.dueDateTime = { dateTime: `${due.iso}T00:00:00`, timeZone: zone };
  if (options.remind !== undefined) {
    if (options.remind.toLowerCase() !== 'none') body.reminderDateTime = reminder(options.remind, today);
  } else if (due) {
    const previous = new Date(Date.UTC(due.year, due.month - 1, due.day - 1)).toISOString().slice(0, 10);
    body.reminderDateTime = { dateTime: `${previous}T${parsed.time ?? '21:00:00'}`, timeZone: zone };
  }
  if (body.reminderDateTime) body.isReminderOn = true;
  return body;
}

export function prepareItems(text, options, now = new Date()) {
  const lines = options.clipboard ? text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/) : [text];
  const items = [];
  for (let i = 0; i < lines.length; i++) {
    if (options.clipboard && !lines[i].trim()) continue;
    try { items.push({ line: i + 1, body: buildItem(lines[i], options, now) }); }
    catch (error) { throw new Error(`第 ${i + 1} 行：${error.message}`); }
  }
  if (!items.length) throw new Error('沒有可加入的項目（剪貼簿為空或只有空白行）。');
  return items;
}
