import { randomBytes, randomUUID } from 'node:crypto';
import { lstat, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import lockfile from 'proper-lockfile';
import { approveFolder } from './approval.js';
import { hostname, usesNamedPipe } from './config.js';
import { createControlVerifier, requestProofHeader, responseProofHeader } from './control-auth.js';
import { folderExists, inspectFolder, servePreviews } from './files.js';

const folderSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{32}$/),
  directory: z.string().refine(isAbsolute),
  device: z.string().regex(/^\d+$/),
  inode: z.string().regex(/^\d+$/),
  note: z.string().trim().min(1).max(500).optional(),
});
const noteSchema = z.string().trim().max(500).nullable();
const portSchema = z.number().int().min(1024).max(65535);
const stateSchema = z.object({
  version: z.literal(1),
  requestedPort: portSchema,
  port: portSchema,
  folders: z.array(folderSchema),
});

async function loadState(path) {
  try {
    const info = await lstat(path);
    if (!info.isFile() || (!usesNamedPipe && (info.uid !== process.getuid() || (info.mode & 0o077) !== 0))) {
      throw new Error('The state file must be a private regular file owned by your user.');
    }
    return stateSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function storeState(path, state) {
  const temporaryPath = path + '.' + randomUUID();
  try {
    await writeFile(temporaryPath, JSON.stringify(state, null, 2) + '\n', { flag: 'wx', mode: 0o600, flush: true });
    await rename(temporaryPath, path);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

function listen(server, options) {
  return new Promise((resolve, reject) => {
    function failed(error) {
      server.off('listening', listening);
      reject(error);
    }
    function listening() {
      server.off('error', failed);
      resolve();
    }
    server.once('error', failed);
    server.once('listening', listening);
    server.listen(options);
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
}

async function listenWithFallback(server, requested, previous) {
  const candidates = [...new Set([requested, previous, 0])].filter((port) => port !== undefined);
  for (const port of candidates) {
    try {
      await listen(server, { host: hostname, port, exclusive: true });
      return server.address().port;
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || port === 0) throw error;
    }
  }
  throw new Error('No HTTP port is available.');
}

function json(response, status, document) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(document));
}

async function readBody(request) {
  if (request.headers['content-type'] !== 'application/json') throw new Error('Expected a JSON request.');
  let bytes = 0;
  const pieces = [];
  for await (const piece of request) {
    bytes += piece.length;
    if (bytes > 8192) throw new Error('The request is too large.');
    pieces.push(piece);
  }
  return Buffer.concat(pieces).toString('utf8');
}

export async function startDaemon(config, { approve = approveFolder, idleMs = 60000 } = {}) {
  const release = await lockfile.lock(config.stateDirectory, {
    lockfilePath: join(config.stateDirectory, 'daemon.lock'),
    stale: 5000,
  });
  const stateFile = join(config.stateDirectory, 'state.json');
  const instanceId = randomUUID();
  const pending = new Map();
  let state;
  let idle;
  let stopping;
  let leases = 0;
  let tail = Promise.resolve();

  const http = createServer(servePreviews(
    (id) => state?.folders.find((folder) => folder.id === id),
    () => state?.folders ?? [],
  ));
  const control = createServer(handleControl);
  const verifyControl = config.controlKey && createControlVerifier(config.controlKey);
  const preview = (folder) => ({
    id: folder.id, directory: folder.directory, url: `http://${hostname}:${state.port}/p/${folder.id}/`,
    ...(folder.note && { note: folder.note }),
  });

  async function transaction(change) {
    const operation = tail.then(async () => {
      const folders = await change(state.folders);
      if (folders === state.folders) return;
      const next = { ...state, folders };
      await storeState(stateFile, next);
      state = next;
    });
    tail = operation.catch(() => {});
    await operation;
  }

  async function updateNote(id, note) {
    let updated;
    await transaction(async (folders) => {
      const folder = folders.find((entry) => entry.id === id);
      if (!folder) throw new Error('The preview is not registered.');
      if (!(await folderExists(folder))) throw new Error('The preview folder is unavailable or has changed.');
      const { note: previousNote, ...identity } = folder;
      updated = { ...identity, ...(note && { note }) };
      return previousNote === updated.note ? folders : folders.map((entry) => entry.id === id ? updated : entry);
    });
    return preview(updated);
  }

  async function add(directory, note) {
    const selected = await inspectFolder(directory);
    const existing = state.folders.find((folder) => folder.directory === selected.directory);
    if (existing && await folderExists(existing)) {
      return note === undefined ? preview(existing) : updateNote(existing.id, note);
    }
    let approval = pending.get(selected.directory);
    if (!approval) {
      approval = (async () => {
        if (!(await approve(selected.directory))) throw new Error('The user did not approve this folder.');
        const folder = { ...selected, id: randomBytes(16).toString('hex') };
        if (stopping) throw new Error('The server is shutting down.');
        if (!(await folderExists(folder))) throw new Error('The folder changed while approval was open.');
        await transaction((folders) => {
          const previous = folders.find((entry) => entry.directory === folder.directory);
          if (previous?.note) folder.note = previous.note;
          return [...folders.filter((entry) => entry.directory !== folder.directory), folder];
        });
        return folder;
      })().finally(() => pending.delete(selected.directory));
      pending.set(selected.directory, approval);
    }
    const folder = await approval;
    return note === undefined ? preview(folder) : updateNote(folder.id, note);
  }

  function scheduleShutdown() {
    clearTimeout(idle);
    if (!leases && !stopping) idle = setTimeout(() => void close(), idleMs);
  }

  async function handleControl(request, response) {
    try {
      const hasBody = ['POST', 'PATCH', 'DELETE'].includes(request.method);
      const body = hasBody ? await readBody(request) : '';
      if (verifyControl) {
        const proof = verifyControl(request.headers[requestProofHeader], request.method, request.url, body);
        if (!proof) return json(response, 403, { error: 'Invalid control request proof.' });
        response.setHeader(responseProofHeader, proof);
      }
      if (stopping) return json(response, 503, { error: 'The server is shutting down.' });
      if (request.method === 'GET' && request.url === '/lease') {
        leases++;
        scheduleShutdown();
        response.writeHead(200, { 'Content-Type': 'text/plain' });
        response.flushHeaders();
        response.once('close', () => {
          leases--;
          scheduleShutdown();
        });
        return;
      }
      if (request.method === 'GET' && request.url === '/status') {
        const warning = state.port === state.requestedPort ? undefined :
          `TCP port ${state.requestedPort} is in use. Previews are served on ${state.port}.`;
        return json(response, 200, {
          instanceId, requestedPort: state.requestedPort, port: state.port,
          baseUrl: `http://${hostname}:${state.port}`, ...(warning && { warning }),
        });
      }
      if (request.method === 'GET' && request.url === '/folders') {
        const entries = await Promise.all(state.folders.map(async (folder) => (await folderExists(folder)) ? preview(folder) : null));
        return json(response, 200, { folders: entries.filter(Boolean) });
      }
      if (request.method === 'POST' && request.url === '/folders') {
        const { directory, note } = z.object({
          directory: z.string().min(1).max(4096), note: noteSchema.optional(),
        }).parse(JSON.parse(body));
        return json(response, 200, await add(directory, note));
      }
      if (request.method === 'PATCH' && request.url === '/folders/note') {
        const { id, note } = z.object({
          id: z.string().regex(/^[a-f0-9]{32}$/), note: noteSchema,
        }).parse(JSON.parse(body));
        return json(response, 200, await updateNote(id, note));
      }
      if (request.method === 'DELETE' && request.url === '/folders') {
        const id = z.string().regex(/^[a-f0-9]{32}$/).parse(JSON.parse(body).id);
        await transaction((folders) => folders.some((folder) => folder.id === id) ? folders.filter((folder) => folder.id !== id) : folders);
        return json(response, 200, { id, removed: true });
      }
      return json(response, 404, { error: 'Unknown operation.' });
    } catch (error) {
      return json(response, 400, { error: error.message });
    }
  }

  function close() {
    if (!stopping) {
      stopping = (async () => {
        clearTimeout(idle);
        await Promise.all([closeServer(control), closeServer(http), tail]);
        await release();
      })();
    }
    return stopping;
  }

  try {
    const previous = await loadState(stateFile);
    const fallback = previous?.requestedPort === config.requestedPort ? previous.port : undefined;
    const port = await listenWithFallback(http, config.requestedPort, fallback);
    state = { version: 1, requestedPort: config.requestedPort, port, folders: previous?.folders ?? [] };
    await storeState(stateFile, state);
    if (!usesNamedPipe) {
      const stale = await lstat(config.socketPath).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (stale) {
        if (!stale.isSocket()) throw new Error('The control socket path is occupied by a different file.');
        await unlink(config.socketPath);
      }
    }
    await listen(control, { path: config.socketPath });
    scheduleShutdown();
    return { close, port };
  } catch (error) {
    await close();
    throw error;
  }
}
