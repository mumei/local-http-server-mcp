import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import lockfile from 'proper-lockfile';

export const hostname = '127.0.0.1';
const defaultPort = 5555;
export const usesNamedPipe = process.platform === 'win32';

async function privateDirectory(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await lstat(directory);
  if (!stat.isDirectory() || (!usesNamedPipe && (stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0))) {
    throw new Error('The MCP state and socket directories must be private directories owned by your user.');
  }
  return realpath(directory);
}

function isInside(parent, candidate) {
  const path = relative(parent, candidate);
  return path && !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

async function windowsControlKey(directory) {
  const path = join(directory, 'control.key');
  const release = await lockfile.lock(directory, {
    lockfilePath: join(directory, 'control-key.lock'),
    stale: 5000,
    retries: { retries: 15, minTimeout: 70, maxTimeout: 600 },
  });
  try {
    try {
      if (!(await lstat(path)).isFile()) throw new Error('The control key must be a regular file.');
      const key = await readFile(path, 'utf8');
      if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('The control key is invalid.');
      return key;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const key = randomBytes(32).toString('hex');
    const temporary = path + '.' + randomUUID();
    try {
      await writeFile(temporary, key, { flag: 'wx', flush: true });
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true });
    }
    return key;
  } finally {
    await release();
  }
}

export async function loadConfig(env = process.env) {
  const appData = usesNamedPipe ? env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local') : undefined;
  const directory = env.LOCAL_HTTP_MCP_STATE_DIR ?? (appData ? join(appData, 'LocalHttpServerMCP') : join(homedir(), '.local-http-server-mcp'));
  if (!isAbsolute(directory)) throw new Error('LOCAL_HTTP_MCP_STATE_DIR must be an absolute path.');
  if (appData && !isInside(appData, directory)) {
    throw new Error('On Windows, LOCAL_HTTP_MCP_STATE_DIR must be inside your local application data directory.');
  }

  const portSetting = env.LOCAL_HTTP_MCP_PORT;
  const requestedPort = portSetting === undefined ? defaultPort : Number(portSetting);
  if ((portSetting !== undefined && !/^\d+$/.test(portSetting)) || requestedPort < 1024 || requestedPort > 65535) {
    throw new Error('LOCAL_HTTP_MCP_PORT must be an integer from 1024 to 65535.');
  }

  const stateDirectory = await privateDirectory(directory);
  if (appData) {
    if (!isInside(await realpath(appData), stateDirectory)) {
      throw new Error('The Windows state directory resolves outside your local application data directory.');
    }
    const controlKey = await windowsControlKey(stateDirectory);
    const pipeId = createHash('sha256').update(controlKey).digest('hex').slice(0, 32);
    return {
      stateDirectory, socketPath: `\\\\.\\pipe\\local-http-mcp-${pipeId}`,
      controlKey, requestedPort, explicitPort: portSetting !== undefined,
    };
  }
  const id = createHash('sha256').update(stateDirectory).digest('hex').slice(0, 20);
  const runtimeDirectory = await privateDirectory(join('/tmp', `local-http-mcp-${process.getuid()}-${id}`));
  return {
    stateDirectory,
    socketPath: join(runtimeDirectory, 'control.sock'),
    requestedPort,
    explicitPort: portSetting !== undefined,
  };
}
