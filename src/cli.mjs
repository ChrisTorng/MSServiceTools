import { readFile, open, unlink } from 'node:fs/promises';
import path from 'node:path';
import { config, connect, local, save, toolNames } from './mcp.mjs';
import { login } from './login.mjs';
import { makeTask } from './task.mjs';
import { createOnce, findList, verifyReceipt } from './workflow.mjs';

const print = value => console.log(JSON.stringify(value, null, 2));
async function optional(name) {
  try { return JSON.parse(await readFile(path.join(local, name), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
async function main() {
  const command = process.argv[2];
  if (!['doctor', 'login', 'lists', 'preview', 'create-test', 'verify'].includes(command)) throw new Error('用法：npm run doctor | login | lists | preview | create-test | verify');
  const settings = await config();
  if (command === 'login') return login(settings);
  if (command === 'preview') {
    const plan = (await optional('receipt.json'))?.plan ?? await optional('plan.json') ?? makeTask();
    await save('plan.json', plan);
    return print({ account: settings.expectedUsername, list: settings.listName, ...plan });
  }
  // Discovery alone needs no cached identity; authenticated calls always use pinning.
  const { client, call } = await connect(settings, { pin: command !== 'doctor' });
  try {
    if (command === 'doctor') {
      const catalog = [];
      let cursor;
      do {
        const page = await client.listTools(cursor ? { cursor } : {});
        catalog.push(...page.tools);
        cursor = page.nextCursor;
      } while (cursor);
      const missing = toolNames.filter(name => !catalog.some(t => t.name === name));
      const result = { checkedAt: new Date().toISOString(), transport: 'stdio', orgMode: settings.orgMode,
        server: client.getServerVersion(), mcpHandshake: true, requiredTools: toolNames, missing,
        microsoft365: '尚未驗證；執行 login、lists、create-test', passed: missing.length === 0 };
      await save('doctor.json', result);
      print(result);
      if (missing.length) process.exitCode = 1;
      return;
    }
    const auth = await call('verify-login');
    if (!auth.success) throw new Error('Microsoft 授權尚未有效，請先執行 npm run login。');
    if (command === 'lists') {
      const result = await findList(call, settings.listName);
      await save('lists.json', { checkedAt: new Date().toISOString(), account: settings.expectedUsername, ...result });
      return print({ microsoft365Read: true, account: settings.expectedUsername, ...result });
    }
    const lockPath = path.join(local, 'write.lock');
    let lock;
    if (command === 'create-test') {
      try { lock = await open(lockPath, 'wx'); }
      catch (error) { if (error.code === 'EEXIST') throw new Error('另一次寫入執行中，或上次中斷留下 write.lock；請先確認前次程序已結束。'); throw error; }
    }
    try {
      let receipt = await optional('receipt.json');
      if (command === 'create-test') {
        const plan = receipt?.plan ?? await optional('plan.json') ?? makeTask();
        if (!receipt && Date.parse(plan.body.reminderDateTime.dateTime + '+08:00') <= Date.now()) throw new Error('預覽的提醒時間已過，請移除 .local/plan.json 後重新 preview。');
        receipt = await createOnce({ call, settings, plan, receipt, persist: value => save('receipt.json', value) });
      }
      if (!receipt?.taskId) throw new Error('尚無已確認的測試項目 ID。請先建立或人工核對未完成寫入。');
      if (receipt.account.toLowerCase() !== settings.expectedUsername.toLowerCase() || receipt.listName !== settings.listName) throw new Error('測試紀錄與目前設定的帳號／清單不同。');
      const report = await verifyReceipt(call, receipt);
      await save('verification.json', report);
      print(report);
      if (!report.passed) process.exitCode = 1;
    } finally {
      if (lock) { await lock.close(); await unlink(lockPath); }
    }
  } finally { await client.close(); }
}
main().catch(error => {
  console.error(`驗證未完成：${error.message}`);
  console.error('若 MCP 在啟動時關閉，請先執行 npm run login；更多原因見 .local/logs/error.log（請勿分享憑證快取）。');
  process.exitCode = 1;
});
