import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { buildItem, prepareItems } from '../src/todo-parse.mjs';
import { optionsFrom, run } from '../src/todo.mjs';
import { authenticated, chooseList, addItems } from '../src/todo-service.mjs';
import { root } from '../src/mcp.mjs';

const now = new Date('2054-09-15T12:00:00Z');
const item = (title, options = {}, date = now) => buildItem(title, options, date);

test('虛構日期範例：依執行日期決定年份、前一日提醒及原始標題', () => {
  const first = item('9/10 四 20:00 產品展示', {}, new Date('2054-09-08T00:00:00Z'));
  assert.equal(first.dueDateTime.dateTime, '2054-09-10T00:00:00');
  assert.equal(first.reminderDateTime.dateTime, '2054-09-09T20:00:00');
  assert.equal(first.title, '9/10 四 20:00 產品展示');
  const second = item('10/13 二 21:00-30 專案討論');
  assert.equal(second.dueDateTime.dateTime, '2054-10-13T00:00:00');
  assert.equal(second.reminderDateTime.dateTime, '2054-10-12T21:00:00');
  assert.equal(second.title, '10/13 二 21:00-30 專案討論');
  assert.throws(() => item('9/10 四 20:00 產品展示'), /2055-09-10 是星期五/);
});

test('缺星期補入、缺時間設 21:00、無日期不設定', () => {
  const result = item('10/13  專案討論');
  assert.equal(result.title, '10/13 二  專案討論');
  assert.equal(result.reminderDateTime.dateTime, '2054-10-12T21:00:00');
  assert.deepEqual(item('整理文件'), { title: '整理文件', importance: 'normal' });
});

test('各參數獨立優先，Due 改變時自動提醒仍取前一天', () => {
  const result = item('10/13 二 20:00 活動', { due: '2054-10-14', remind: '2054-10-11 19:15', importance: 'HIGH', note: '第一行\n第二行' });
  assert.equal(result.dueDateTime.dateTime, '2054-10-14T00:00:00');
  assert.equal(result.reminderDateTime.dateTime, '2054-10-11T19:15:00');
  assert.equal(result.importance, 'high');
  assert.equal(result.body.content, '第一行\n第二行');
  assert.equal(item('10/13 二 20:00 活動', { due: '2054-10-14' }).reminderDateTime.dateTime, '2054-10-13T20:00:00');
  assert.equal(item('無標題日期', { due: '10/14' }).reminderDateTime.dateTime, '2054-10-13T21:00:00');
  assert.equal(item('10/13 活動', { due: 'none' }).reminderDateTime, undefined);
  assert.equal(item('10/13 活動', { remind: 'none' }).isReminderOn, undefined);
  const onlyRemind = item('無日期', { remind: '10/12 19:00' });
  assert.equal(onlyRemind.dueDateTime, undefined);
  assert.equal(onlyRemind.reminderDateTime.dateTime, '2054-10-12T19:00:00');
});

test('跨年、今天不進位、月初前一天、閏日', () => {
  assert.equal(item('9/15 活動').dueDateTime.dateTime, '2054-09-15T00:00:00');
  assert.equal(item('9/14 活動').dueDateTime.dateTime, '2055-09-14T00:00:00');
  const jan = item('1/1 活動');
  assert.equal(jan.dueDateTime.dateTime, '2055-01-01T00:00:00');
  assert.equal(jan.reminderDateTime.dateTime, '2054-12-31T21:00:00');
  assert.equal(item('2/29 活動', {}, new Date('2055-12-31T12:00:00Z')).dueDateTime.dateTime, '2056-02-29T00:00:00');
  assert.throws(() => item('2/29 活動'), /不存在的日期/);
  assert.equal(item('9/15 活動', {}, new Date('2054-09-15T16:01:00Z')).dueDateTime.dateTime, '2055-09-15T00:00:00');
});

test('日期、星期、時間與 Importance 錯誤必須停止', () => {
  for (const title of ['13/1 活動', '9/31 活動', '10/13 三 活動', '10/13 二 25:00 活動', '10/13 二 21:90 活動', '10/13 二 21:00-99 活動', '10/13 星期八 活動', '10/13二 活動']) assert.throws(() => item(title), title);
  assert.throws(() => item('活動', { importance: 'urgent' }));
  assert.throws(() => item('活動', { due: '2054-02-30' }));
  assert.throws(() => item('活動', { remind: '10/12 24:00' }));
  assert.throws(() => item('10/13 三 活動', { due: '2054-10-13', remind: 'none' }), /星期/);
});

test('剪貼簿：CRLF、空白行、逐行原文、行號錯誤', () => {
  const items = prepareItems('\uFEFF10/13 21:00 活動\r\n\r\n無日期 中文', { clipboard: true, note: '共同備註' }, now);
  assert.equal(items.length, 2);
  assert.equal(items[0].body.title, '10/13 二 21:00 活動');
  assert.equal(items[1].line, 3);
  assert.equal(items[1].body.body.content, '共同備註');
  assert.throws(() => prepareItems('10/13 二 活動\n10/7 二 活動', { clipboard: true }, now), /第 2 行/);
  assert.throws(() => prepareItems(' \r\n', { clipboard: true }, now));
});

test('命令列拒絕衝突、錯字、多個位置參數', () => {
  assert.equal(optionsFrom(['--title', '中文標題', '--list', '範例清單']).title, '中文標題');
  for (const args of [['a', 'b'], ['--clipboard', 'a'], ['--clipboard', '--title', 'a'], ['a', '--create-list'], ['a', '--list', ''], ['a', '--account', 'wrong'], ['a', '--du', '10/13']]) assert.throws(() => optionsFrom(args));
});

test('整批預檢錯誤時不會登入或写入；dry-run 也不登入', async () => {
  let authCalls = 0;
  const deps = { now, print: () => {}, authenticated: async () => { authCalls++; throw new Error('不應登入'); }, clipboardText: async () => '10/13 二 正確\n10/7 二 錯誤' };
  await assert.rejects(run(['--clipboard'], deps), /第 2 行/);
  await run(['10/13 二 活動', '--dry-run'], deps);
  assert.equal(authCalls, 0);
});

test('清單選擇、詢問取消／建立、自動建立與同名清單', async () => {
  const calls = [];
  const call = async (name, args) => {
    calls.push({ name, args });
    return name === 'list-todo-task-lists' ? { value: [{ id: '1', displayName: '範例清單' }] } : { id: '2', displayName: args.body.displayName };
  };
  assert.equal((await chooseList(call, undefined, false, async () => '1')).id, '1');
  await assert.rejects(chooseList(call, undefined, false, async () => '0'));
  await assert.rejects(chooseList(call, 'New', false, async () => 'n'), /取消/);
  assert.equal(calls.filter(c => c.name === 'create-todo-task-list').length, 0);
  assert.equal((await chooseList(call, 'New', false, async () => 'y')).id, '2');
  assert.equal((await chooseList(call, 'New2', true, async () => { throw new Error('不应詢問'); })).displayName, 'New2');
  await assert.rejects(chooseList(async () => ({ value: [{ displayName: '範例清單' }, { displayName: '範例清單' }] }), '範例清單', false, async () => 'y'), /多個/);
});

test('已登入帳號沿用及記憶；指定另一個未登入帳號才啟動登入', async () => {
  const events = [];
  const deps = {
    rememberedAccount: async () => undefined,
    remember: async account => events.push(['remember', account]),
    login: async settings => events.push(['login', settings.expectedUsername]),
    connect: async settings => {
      events.push(['connect', settings.expectedUsername]);
      return { client: { close: async () => {} }, call: async (name, args) => {
        if (name === 'list-accounts') return { accounts: [{ email: 'cached@example.com', isDefault: true }] };
        if (name === 'select-account') { events.push(['select', args.account]); return {}; }
        if (name === 'verify-login') return { success: true };
        throw new Error(name);
      } };
    }
  };
  const first = await authenticated(undefined, async () => '', deps);
  assert.equal(first.account, 'cached@example.com');
  assert.equal(events.some(e => e[0] === 'login'), false);
  assert.ok(events.some(e => e[0] === 'connect' && e[1] === 'cached@example.com'));
  const second = await authenticated('new@example.com', async () => '', deps);
  assert.equal(second.account, 'new@example.com');
  assert.ok(events.some(e => e[0] === 'login' && e[1] === 'new@example.com'));
  assert.ok(events.some(e => e[0] === 'remember' && e[1] === 'new@example.com'));
});

test('帳號快取已失效時重新登入，登入失敗不記憶帳號', async () => {
  let loggedIn = false;
  let remembered;
  const deps = {
    rememberedAccount: async () => 'saved@example.com',
    remember: async value => { remembered = value; },
    login: async () => { loggedIn = true; },
    connect: async () => ({ client: { close: async () => {} }, call: async name => name === 'list-accounts' ? { accounts: [{ email: 'saved@example.com' }] } : name === 'verify-login' ? { success: loggedIn } : {} })
  };
  assert.equal((await authenticated(undefined, async () => '', deps)).account, 'saved@example.com');
  assert.equal(remembered, 'saved@example.com');
  loggedIn = false;
  remembered = undefined;
  await assert.rejects(authenticated(undefined, async () => '', { ...deps, login: async () => { throw new Error('登入錯誤帳號'); } }));
  assert.equal(remembered, undefined);
});

test('第二筆網路錯誤立刻停止，不送第三筆；寫入前記錄 pending', async () => {
  const records = [];
  let calls = 0;
  const call = async () => {
    calls++;
    assert.equal(records.at(-1).status, 'pending');
    if (calls === 2) throw new Error('網路中斷');
    return { id: 'one' };
  };
  await assert.rejects(addItems(call, { id: 'list' }, [1, 2, 3].map(line => ({ line, body: { title: `項目${line}` } })), async r => records.push(r), () => {}), /已確認成功 1 筆/);
  assert.equal(calls, 2);
  assert.deepEqual(records.map(r => r.status), ['pending', 'created', 'pending']);
});

test('整體批次流程使用選定帳號清單，完整保留每行文字及指定欄位', async () => {
  const bodies = [];
  let closed = false;
  await run(['--clipboard', '--list', '範例清單', '--importance', 'high', '--note', '中文\n備註'], {
    now, print: () => {}, record: async () => {}, clipboardText: async () => '10/13 20:00 聚會\r\n補充文具',
    authenticated: async () => ({ account: 'a@example.com', client: { close: async () => { closed = true; } }, call: async (name, args) => {
      if (name === 'list-todo-task-lists') return { value: [{ id: 'test', displayName: '範例清單' }] };
      assert.equal(args.todoTaskListId, 'test');
      bodies.push(args.body);
      return { id: `task-${bodies.length}` };
    } })
  });
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0].title, '10/13 二 20:00 聚會');
  assert.equal(bodies[1].dueDateTime, undefined);
  assert.ok(bodies.every(b => b.importance === 'high' && b.body.content === '中文\n備註'));
  assert.equal(closed, true);
});

test('Windows ToDo.exe 實際保留中文、引號、換行、尾端反斜線，並傳回失敗碼', { skip: process.platform !== 'win32' || !existsSync(path.join(root, 'ToDo.exe')) }, async () => {
  const note = '繁體中文 "引號"\nC:\\尾端\\';
  const { stdout } = await promisify(execFile)(path.join(root, 'ToDo.exe'), ['一般標題', '--note', note, '--dry-run'], { encoding: 'utf8' });
  assert.equal(JSON.parse(stdout)[0].body.body.content, note);
  await assert.rejects(promisify(execFile)(path.join(root, 'ToDo.exe'), ['2054-09-31 錯誤', '--dry-run']), error => error.code === 1 && /不存在的日期/.test(error.stderr));
});
