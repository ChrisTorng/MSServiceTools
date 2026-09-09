import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { connect, local, save } from './mcp.mjs';
import { login } from './login.mjs';

export async function rememberedAccount() {
  try { return JSON.parse(await readFile(path.join(local, 'todo-settings.json'), 'utf8')).account; }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
}

export async function authenticated(requested, ask, deps = {}) {
  const open = deps.connect ?? connect;
  const signIn = deps.login ?? login;
  const remember = deps.remember ?? (account => save('todo-settings.json', { account }));
  const stored = requested ?? await (deps.rememberedAccount ?? rememberedAccount)();
  let connection = await open({ orgMode: true }, { pin: false });
  let account = stored;
  try {
    const { accounts } = await connection.call('list-accounts');
    if (!Array.isArray(accounts)) throw new Error('Microsoft 帳號清單格式錯誤。');
    if (!account) {
      account = accounts.find(a => a.isDefault)?.email;
      if (!account && accounts.length === 1) account = accounts[0].email;
      if (!account && accounts.length > 1) {
        const answer = await ask(accounts.map((a, i) => `${i + 1}. ${a.email}`).join('\n') + '\n選擇帳號編號（或輸入另一個電子郵件）：');
        account = /^\d+$/.test(answer) ? accounts[Number(answer) - 1]?.email : answer;
        if (!account?.includes('@')) throw new Error('帳號選擇無效。');
      }
    }
    let verified = false;
    if (account && accounts.some(a => a.email.toLowerCase() === account.toLowerCase())) {
      await connection.call('select-account', { account });
      const status = await connection.call('verify-login');
      verified = status.success === true;
    }
    await connection.client.close();
    connection = undefined;
    if (!verified) {
      await signIn({ orgMode: true, expectedUsername: account });
      // Discover the successful identity when no account was supplied.
      if (!account) {
        connection = await open({ orgMode: true }, { pin: false });
        const status = await connection.call('verify-login');
        if (!status.success) throw new Error('Microsoft 登入未成功。');
        const result = await connection.call('list-accounts');
        account = result.accounts?.find(a => a.isDefault)?.email ?? (result.accounts?.length === 1 ? result.accounts[0].email : undefined);
        if (!account) throw new Error('無法確認剛登入的帳號。');
        await connection.client.close();
        connection = undefined;
      }
    }
    connection = await open({ orgMode: true, expectedUsername: account });
    const status = await connection.call('verify-login');
    if (!status.success) throw new Error(`帳號 ${account} 登入未完成或授權無效。`);
    await remember(account);
    return { ...connection, account };
  } catch (error) {
    await connection?.client.close();
    throw error;
  }
}

export async function allLists(call) {
  const lists = [];
  let skip;
  for (let page = 0; page < 100; page++) {
    const result = await call('list-todo-task-lists', { top: 100, ...(skip === undefined ? {} : { skip }) });
    if (!Array.isArray(result.value)) throw new Error('To Do 清單回傳格式錯誤。');
    lists.push(...result.value);
    if (!result['@odata.nextLink']) return lists;
    const next = new URL(result['@odata.nextLink']);
    const value = next.searchParams.get('$skip');
    if (value === null || !/^\d+$/.test(value) || Number(value) <= (skip ?? 0) || next.searchParams.has('$skiptoken')) throw new Error('無法完整讀取清單分頁，停止操作。');
    skip = Number(value);
  }
  throw new Error('清單超過分頁上限。');
}

export async function chooseList(call, name, autoCreate, ask) {
  const lists = await allLists(call);
  if (name === undefined) {
    if (!lists.length) throw new Error('沒有清單；請用 --list 名稱 --create-list 建立。');
    const answer = await ask(lists.map((l, i) => `${i + 1}. ${l.displayName}`).join('\n') + '\n選擇清單編號：');
    if (!/^\d+$/.test(answer) || !lists[Number(answer) - 1]) throw new Error('清單選擇無效。');
    return lists[Number(answer) - 1];
  }
  const matches = lists.filter(l => l.displayName === name);
  if (matches.length > 1) throw new Error(`有多個「${name}」清單，請不帶 --list 參數，以編號選擇。`);
  if (matches.length === 1) return matches[0];
  if (!autoCreate) {
    const answer = await ask(`清單「${name}」不存在，是否建立？[y/N] `);
    if (!/^(y|yes|是)$/i.test(answer)) throw new Error('已取消，未建立清單或加入項目。');
  }
  const created = await call('create-todo-task-list', { body: { displayName: name }, confirm: true });
  if (!created.id) throw new Error('建立清單的回應沒有 ID；結果不明，請在 To Do 核對，勿直接重試。');
  return created;
}

export async function addItems(call, list, items, record, announce) {
  const results = [];
  for (const item of items) {
    await record({ status: 'pending', line: item.line, title: item.body.title, listId: list.id });
    let result;
    try {
      result = await call('create-todo-task', { todoTaskListId: list.id, body: item.body, confirm: true });
      if (!result.id) throw new Error('回應沒有項目 ID');
    } catch (error) {
      throw new Error(`第 ${item.line} 行加入失敗：${error.message}\n已確認成功 ${results.length} 筆。此筆結果可能不明，請先在 To Do 核對，勿直接重跑整批。`);
    }
    results.push({ line: item.line, id: result.id, title: item.body.title });
    announce(`已加入 [第 ${item.line} 行] ${item.body.title}（ID: ${result.id}）`);
    await record({ status: 'created', ...results.at(-1), listId: list.id });
  }
  return results;
}
