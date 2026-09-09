import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTask, compareTask } from '../src/task.mjs';
import { decode } from '../src/mcp.mjs';
import { createOnce, findList } from '../src/workflow.mjs';

test('台北跨日與 Graph 回傳 UTC 時間仍正確核對', () => {
  const plan = makeTask(new Date('2054-09-15T18:00:00Z'));
  assert.equal(plan.display.dueDate, '2054-09-17');
  const actual = structuredClone(plan.body);
  actual.dueDateTime = { dateTime: '2054-09-16T16:00:00.0000000', timeZone: 'UTC' };
  actual.reminderDateTime = { dateTime: '2054-09-17T01:00:00.0000000', timeZone: 'UTC' };
  assert.equal(compareTask(plan.body, actual).passed, true);
  actual.isReminderOn = false;
  assert.equal(compareTask(plan.body, actual).passed, false);
});

test('錯誤或遺漏備註、重要性、日期都不能視為成功', () => {
  const { body } = makeTask();
  for (const key of ['body', 'importance', 'dueDateTime', 'reminderDateTime']) {
    const actual = structuredClone(body);
    delete actual[key];
    assert.equal(compareTask(body, actual).passed, false);
  }
});

test('Softeria 在文字內容中回報錯誤時拒絕誤判成功', () => {
  assert.throws(() => decode({ content: [{ type: 'text', text: '{"error":"invalid_grant"}' }] }));
  assert.throws(() => decode({ isError: true, content: [{ type: 'text', text: 'failed' }] }));
});

test('同名清單及未支援的分頁都停止', async () => {
  await assert.rejects(findList(async () => ({ value: [{ displayName: '範例清單' }, { displayName: '範例清單' }] }), '範例清單'));
  await assert.rejects(findList(async () => ({ value: [{ displayName: '範例清單' }], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/todo/lists?$skiptoken=abc' }), '範例清單'));
});

test('清單跨頁後才確認唯一目標', async () => {
  const result = await findList(async (_, args) => args.skip === 100
    ? { value: [{ id: 'target', displayName: '範例清單' }] }
    : { value: [], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/todo/lists?$skip=100' }, '範例清單');
  assert.equal(result.selected.id, 'target');
});

test('先保存寫入意圖；不確定結果及正常重跑皆不會重複 POST', async () => {
  const settings = { expectedUsername: 'a@example.com', listName: '範例清單' };
  const plan = makeTask();
  let receipt;
  let posts = 0;
  const persist = async value => { receipt = value; };
  const call = async name => {
    if (name === 'list-todo-task-lists') return { value: [{ id: 'list', displayName: '範例清單' }] };
    posts++;
    assert.equal(receipt.status, 'pending');
    throw new Error('Response lost after write');
  };
  await assert.rejects(createOnce({ call, settings, plan, persist }));
  await assert.rejects(createOnce({ call, settings, plan, persist, receipt }));
  assert.equal(posts, 1);
  receipt = { ...receipt, taskId: 'created-id', status: 'created' };
  assert.equal((await createOnce({ call, settings, plan, persist, receipt })).taskId, 'created-id');
  assert.equal(posts, 1);
  await assert.rejects(createOnce({ call, settings: { ...settings, expectedUsername: 'other@example.com' }, plan, persist, receipt }));
});
