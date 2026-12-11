import { createHash } from 'node:crypto';
import { lstat, mkdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

export const hostname = '127.0.0.1';
const defaultPort = 5555;

async function privateDirectory(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0) {
    throw new Error('The MCP state and socket directories must be private directories owned by your user.');
  }
  return realpath(directory);
}

export async function loadConfig(env = process.env) {
  const directory = env.LOCAL_HTTP_MCP_STATE_DIR ?? join(homedir(), '.local-http-server-mcp');
  if (!isAbsolute(directory)) throw new Error('LOCAL_HTTP_MCP_STATE_DIR must be an absolute path.');

  const portSetting = env.LOCAL_HTTP_MCP_PORT;
  const requestedPort = portSetting === undefined ? defaultPort : Number(portSetting);
  if ((portSetting !== undefined && !/^\d+$/.test(portSetting)) || requestedPort < 1024 || requestedPort > 65535) {
    throw new Error('LOCAL_HTTP_MCP_PORT must be an integer from 1024 to 65535.');
  }

  const stateDirectory = await privateDirectory(directory);
  const id = createHash('sha256').update(stateDirectory).digest('hex').slice(0, 20);
  const runtimeDirectory = await privateDirectory(join('/tmp', `local-http-mcp-${process.getuid()}-${id}`));
  return {
    stateDirectory,
    socketPath: join(runtimeDirectory, 'control.sock'),
    requestedPort,
    explicitPort: portSetting !== undefined,
  };
}
