import { parseArgs } from 'node:util';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createInterface } from 'node:readline';
import { mkdir, appendFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { local } from './mcp.mjs';
import { prepareItems } from './todo-parse.mjs';
import { authenticated, chooseList, addItems } from './todo-service.mjs';

const help = `ToDo.exe — 加入 Microsoft To Do 項目

用法：
  ToDo.exe "10/13 二 21:00-30 專案討論" --list 範例清單
  ToDo.exe --title "整理文件" --due 2054-10-13 --remind "2054-10-12 20:00" --list 範例清單
  ToDo.exe --clipboard --list 範例清單 --create-list

參數：
  --account, -a EMAIL       帳號；省略時沿用上次成功帳號或目前登入帳號
  --list, -l NAME           清單名稱；省略時列出清單供選擇
  --create-list             指定清單不存在時自動建立；否則先詢問
  --title, -t TEXT          單筆完整標題（亦可直接傳一個位置參數）
  --clipboard, -c          從 Windows 剪貼簿讀入多行，忽略空白行
  --due DATE               M/d 或 YYYY-MM-DD；none 表示不設到期日
  --remind DATETIME        "M/d HH:mm" 或 "YYYY-MM-DD HH:mm"；none 表示不提醒
  --importance, -i VALUE   low / normal / high，預設 normal
  --note, -n TEXT          文字備註
  --dry-run                只顯示解析結果，不登入、不建立清單、不寫入
  --help, -h               顯示說明

日期與時間均採台北時間。無年份且月日早於今天，視為明年。
標題以日期開頭時會檢查星期；缺星期自動補入，其餘標題保留。
未指定 Remind 時使用有效 Due 的前一天、標題的起始時間（無時間則 21:00）。
標題無日期、也未明確指定 Due/Remind 時，不設定日期或提醒。
明確參數優先；剪貼簿模式的參數套用每一筆。星期檢查仍會執行。
全批先檢查格式。寫入中遇錯即停；已成功項目保留，重跑會再次新增。
`;

export function optionsFrom(args) {
  const parsed = parseArgs({ args, allowPositionals: true, strict: true, options: {
    account: { type: 'string', short: 'a' }, list: { type: 'string', short: 'l' },
    title: { type: 'string', short: 't' }, clipboard: { type: 'boolean', short: 'c' },
    'create-list': { type: 'boolean' }, due: { type: 'string' }, remind: { type: 'string' },
    importance: { type: 'string', short: 'i' }, note: { type: 'string', short: 'n' },
    'dry-run': { type: 'boolean' }, help: { type: 'boolean', short: 'h' }
  } });
  const options = parsed.values;
  if (options.help || !args.length) return { help: true };
  if (parsed.positionals.length > 1 || (options.title !== undefined && parsed.positionals.length)) throw new Error('只能提供一筆標題；含空格請用雙引號包住。多筆請用 --clipboard。');
  options.title ??= parsed.positionals[0];
  if (options.clipboard && options.title !== undefined) throw new Error('--clipboard 與單筆標題不能同時使用。');
  if (!options.clipboard && options.title === undefined) throw new Error('請提供標題，或使用 --clipboard。');
  if (options.account !== undefined && !/^[^\s@]+@[^\s@]+$/.test(options.account)) throw new Error('帳號必須是有效的登入電子郵件格式。');
  if (options.list !== undefined && !options.list.trim()) throw new Error('清單名稱不可為空。');
  if (options['create-list'] && options.list === undefined) throw new Error('--create-list 必須同時指定 --list 名稱。');
  return options;
}

async function clipboardText() {
  if (process.platform !== 'win32') throw new Error('剪貼簿模式目前只支援 Windows。');
  const script = "$ErrorActionPreference='Stop'; [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false); $todoText = Get-Clipboard -Raw; if ($null -ne $todoText) { [Console]::Write($todoText) }";
  const executable = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const { stdout } = await promisify(execFile)(executable, ['-NoProfile', '-NonInteractive', '-STA', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, timeout: 15000, maxBuffer: 16 * 1024 * 1024 });
  return stdout;
}

export async function run(args, deps = {}) {
  const options = optionsFrom(args);
  const print = deps.print ?? console.log;
  if (options.help) { print(help); return; }
  const text = options.clipboard ? await (deps.clipboardText ?? clipboardText)() : options.title;
  const items = prepareItems(text, options, deps.now ?? new Date());
  if (options['dry-run']) { print(JSON.stringify(items, null, 2)); return; }
  let reader;
  let iterator;
  const ask = deps.ask ?? (async question => {
    print(question);
    if (!reader) { reader = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false }); iterator = reader[Symbol.asyncIterator](); }
    const result = await iterator.next();
    if (result.done) throw new Error('需要互動輸入但標準輸入已結束；請提供 --list，或使用 --create-list。');
    return result.value.trim();
  });
  let connection;
  let journal;
  try {
    connection = await (deps.authenticated ?? authenticated)(options.account, ask);
    print(`帳號：${connection.account}`);
    const list = await chooseList(connection.call, options.list, options['create-list'], ask);
    print(`清單：${list.displayName}；準備加入 ${items.length} 筆。`);
    let record = deps.record;
    if (!record) {
      const directory = path.join(local, 'todo-runs');
      await mkdir(directory, { recursive: true });
      journal = path.join(directory, `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID()}.jsonl`);
      record = value => appendFile(journal, JSON.stringify({ at: new Date().toISOString(), account: connection.account, ...value }) + '\n', { mode: 0o600 });
    }
    await addItems(connection.call, list, items, record, print);
    print(`完成：成功加入 ${items.length} 筆。`);
  } finally {
    reader?.close();
    await connection?.client.close();
    if (journal) print(`本次紀錄：${journal}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).catch(error => { console.error(`錯誤：${error.message}`); process.exitCode = 1; });
}
