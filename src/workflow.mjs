import { compareTask } from './task.mjs';

export async function findList(call, name) {
  const all = [];
  let skip;
  for (let page = 0; page < 100; page++) {
    const result = await call('list-todo-task-lists', { top: 100, ...(skip === undefined ? {} : { skip }) });
    if (!Array.isArray(result.value)) throw new Error('To Do 清單回傳格式不正確。');
    all.push(...result.value);
    if (!result['@odata.nextLink']) {
      const matches = all.filter(list => list.displayName === name);
      if (matches.length !== 1) throw new Error(`必須找到唯一名稱完全相符的「${name}」清單，目前找到 ${matches.length} 個。`);
      return { selected: matches[0], lists: all.map(({ id, displayName }) => ({ id, displayName })) };
    }
    const next = new URL(result['@odata.nextLink']);
    const nextSkip = next.searchParams.get('$skip');
    if (nextSkip === null || !/^\d+$/.test(nextSkip) || Number(nextSkip) <= (skip ?? 0) || next.searchParams.has('$skiptoken')) {
      throw new Error('清單需要不支援的分頁方式；停止以免選錯清單。');
    }
    skip = Number(nextSkip);
  }
  throw new Error('清單超過分頁上限；尚未確認唯一目標。');
}

export async function verifyReceipt(call, receipt) {
  const actual = await call('get-todo-task', { todoTaskListId: receipt.listId, todoTaskId: receipt.taskId });
  return { verifiedAt: new Date().toISOString(), account: receipt.account, listName: receipt.listName,
    listId: receipt.listId, taskId: receipt.taskId, expected: receipt.plan.body, actual,
    ...compareTask(receipt.plan.body, actual) };
}

export async function createOnce({ call, settings, plan, receipt, persist }) {
  if (receipt) {
    if (receipt.account.toLowerCase() !== settings.expectedUsername.toLowerCase() || receipt.listName !== settings.listName) {
      throw new Error('現有測試紀錄屬於不同帳號或清單；不會新增項目。');
    }
    if (!receipt.taskId) throw new Error('先前寫入結果未確認。請用備註中的 MSServiceTools 識別碼核對指定清單；不要刪除紀錄後重試，以免重複建立。');
    return receipt;
  }
  const { selected } = await findList(call, settings.listName);
  const pending = { account: settings.expectedUsername, listName: settings.listName, listId: selected.id,
    plan, status: 'pending', startedAt: new Date().toISOString() };
  // Persist intent before the network write. An ambiguous timeout must never auto-retry.
  await persist(pending);
  const actual = await call('create-todo-task', { todoTaskListId: selected.id, body: plan.body, confirm: true });
  if (!actual.id) throw new Error('新增回應未包含 ID；請人工核對，不會自動重送。');
  const created = { ...pending, taskId: actual.id, status: 'created' };
  await persist(created);
  return created;
}
