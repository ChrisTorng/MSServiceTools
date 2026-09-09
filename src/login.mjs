import { spawn } from 'node:child_process';
import { serverOptions } from './mcp.mjs';
export async function login(settings) {
  const options = await serverOptions(settings);
  console.log(settings.expectedUsername ? `請使用 ${settings.expectedUsername} 完成 Microsoft 登入。` : '請完成 Microsoft 登入。');
  const child = spawn(options.command, [...options.args, '--login'], { cwd: options.cwd, env: options.env, stdio: 'inherit', windowsHide: true });
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
  if (code !== 0) throw new Error(`Microsoft 登入未完成（exit ${code}）。`);
}
