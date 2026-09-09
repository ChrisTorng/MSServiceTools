import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const local = path.join(root, '.local');
export const toolNames = ['get-current-user', 'list-todo-task-lists', 'create-todo-task-list', 'list-todo-tasks', 'create-todo-task', 'get-todo-task'];
export async function config() {
  const value = JSON.parse(await readFile(path.join(root, 'config.local.json'), 'utf8'));
  if (!value.expectedUsername?.includes('@') || !value.listName?.trim() || typeof value.orgMode !== 'boolean') {
    throw new Error('config.local.json 必須設定 expectedUsername、listName 與 orgMode。');
  }
  return value;
}
export async function save(name, value) {
  await mkdir(local, { recursive: true });
  await writeFile(path.join(local, name), JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
}
export function decode(result) {
  const raw = result.content?.filter(c => c.type === 'text').map(c => c.text).join('\n') || '';
  let value;
  try { value = JSON.parse(raw); } catch { value = { message: raw }; }
  if (result.isError || value.error) throw new Error(JSON.stringify(value));
  return value;
}
export async function serverOptions(settings, { pin = true } = {}) {
  await mkdir(local, { recursive: true });
  const env = { ...process.env,
    MS365_MCP_LOG_DIR: path.join(local, 'logs'),
    MS365_MCP_TOKEN_CACHE_PATH: path.join(local, '.token-cache.json'),
    MS365_MCP_SELECTED_ACCOUNT_PATH: path.join(local, '.selected-account.json'),
    MS365_MCP_OUTPUT_FORMAT: 'json'
  };
  // Use the OS credential store when available; Softeria encrypts fallback files.
  // External bearer tokens would bypass expected-account pinning.
  delete env.MS365_MCP_OAUTH_TOKEN;
  delete env.MS365_MCP_EXPECTED_USERNAME;
  delete env.MS365_MCP_EXPECTED_HOME_ACCOUNT_ID;
  const args = [path.join(root, 'node_modules/@softeria/ms-365-mcp-server/dist/index.js'),
    ...(settings.orgMode ? ['--org-mode'] : []),
    '--enabled-tools', `^(${toolNames.join('|')})$`,
    '--allowed-scopes', 'User.Read Tasks.ReadWrite',
    ...(pin && settings.expectedUsername ? ['--expected-username', settings.expectedUsername] : [])];
  return { command: process.execPath, args, cwd: root, env };
}
export async function connect(settings, options) {
  const transport = new StdioClientTransport({ ...await serverOptions(settings, options), stderr: 'pipe' });
  const client = new Client({ name: 'MSServiceTools', version: '0.1.0' });
  // Do not echo upstream logs: they can contain private account information.
  transport.stderr?.on('data', () => {});
  try { await client.connect(transport); } catch (error) { await transport.close(); throw error; }
  return { client, call: async (name, args = {}) => decode(await client.callTool({ name, arguments: args }, undefined, { timeout: 60000 })) };
}
