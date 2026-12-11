import { constants } from 'node:fs';
import { open, readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, isAbsolute, join, parse } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { hostname, usesNamedPipe } from './config.js';
import { preferredLocale } from './locale.js';
import { dashboardPage, directoryPage } from './pages.js';

const mime = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.pdf': 'application/pdf',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
};

function identity(info) {
  return { device: String(info.dev), inode: String(info.ino) };
}

function matches(info, expected) {
  const actual = identity(info);
  return actual.device === expected.device && actual.inode === expected.inode;
}

export async function inspectFolder(directory) {
  if (typeof directory !== 'string' || !isAbsolute(directory) || /[\p{Cc}\p{Cf}]/u.test(directory)) {
    throw new Error('Specify an absolute folder path without control characters.');
  }
  const canonical = await realpath(directory);
  if (/[\p{Cc}\p{Cf}]/u.test(canonical) || canonical === parse(canonical).root || canonical === await realpath(homedir())) {
    throw new Error('Select a specific preview folder rather than a filesystem root or the home folder.');
  }
  const info = await stat(canonical, { bigint: true });
  if (!info.isDirectory()) throw new Error('The selected path is not a folder.');
  return { directory: canonical, ...identity(info) };
}

export async function folderExists(folder) {
  try {
    const info = await stat(folder.directory, { bigint: true });
    return info.isDirectory() && matches(info, folder) && await realpath(folder.directory) === folder.directory;
  } catch {
    return false;
  }
}

function previewPath(target) {
  const path = target.split('?', 1)[0];
  const match = /^\/p\/([a-f0-9]{32})(\/.*)?$/.exec(path);
  if (!match) return null;
  const suffix = match[2];
  const segments = suffix?.slice(1).split('/') ?? [];
  if (segments.at(-1) === '') segments.pop();
  const names = segments.map((piece) => decodeURIComponent(piece));
  if (names.some((name) => !safeName(name))) return null;
  return { id: match[1], names, trailingSlash: suffix?.endsWith('/') ?? false };
}

function safeName(name) {
  if (!name || name.startsWith('.') || /[/\\\p{Cc}\p{Cf}]/u.test(name)) return false;
  if (!usesNamedPipe) return true;
  return !/[<>:"|?*]|[. ]$/u.test(name)
    && !/^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(name);
}

function sendPage(request, response, html, locale) {
  response.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html),
    'Content-Language': locale,
    Vary: 'Accept-Language',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  response.end(request.method === 'HEAD' ? undefined : html);
}

async function directoryEntries(path) {
  const entries = [];
  for (const name of (await readdir(path)).sort()) {
    if (!safeName(name)) continue;
    const entryPath = join(path, name);
    let file;
    try {
      if (await realpath(entryPath) !== entryPath) continue;
      const info = await stat(entryPath);
      if (info.isDirectory()) {
        // A directory link is useful only if its listing can actually be read.
        await readdir(entryPath);
        entries.push({ name, directory: true });
      } else if (info.isFile()) {
        file = await openFile(entryPath);
        if (file) entries.push({ name, directory: false });
      }
    } catch {
      // Entries that disappear or cannot be served are omitted from the page.
    } finally {
      await file?.handle.close().catch(() => {});
    }
  }
  return entries;
}

async function isDirectory(path) {
  try {
    return await realpath(path) === path && (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

async function selectDashboardFolder(folders, target) {
  const query = new URLSearchParams(target.split('?').slice(1).join('?'));
  const requestedFolder = folders.find((folder) => folder.id === query.get('preview'));
  const folder = requestedFolder ?? folders[0];
  if (!folder) return null;

  const relativePath = requestedFolder && query.get('path');
  let names = relativePath ? relativePath.split('/') : [];
  let path = join(folder.directory, ...names);
  if (!names.every(safeName) || !(await isDirectory(path))) {
    names = [];
    path = folder.directory;
  }

  try {
    const entries = await directoryEntries(path);
    entries.sort((a, b) => Number(b.directory) - Number(a.directory));
    const branches = [];
    for (let depth = 0; depth < names.length; depth++) {
      const parent = join(folder.directory, ...names.slice(0, depth));
      if (!(await isDirectory(parent))) break;
      const children = await readdir(parent, { withFileTypes: true });
      const visible = [];
      for (const entry of children) {
        if (entry.isDirectory() && safeName(entry.name) && await isDirectory(join(parent, entry.name))) visible.push(entry.name);
      }
      branches.push(visible.sort());
    }
    branches.push(entries.filter((entry) => entry.directory).map((entry) => entry.name));
    return { folder, names, entries, branches };
  } catch {
    return { folder, names, entries: [], branches: [], unavailable: true };
  }
}

async function openFile(path) {
  if (await realpath(path) !== path) return null;
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const handle = await open(path, flags);
  try {
    const info = await handle.stat({ bigint: true });
    if (info.isFile() && await realpath(path) === path && matches(await stat(path, { bigint: true }), identity(info))) {
      return { handle, size: String(info.size) };
    }
  } catch (error) {
    await handle.close();
    throw error;
  }
  await handle.close();
  return null;
}

export function servePreviews(findFolder, listFolders = () => []) {
  return async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    if (request.headers.host !== `${hostname}:${request.socket.localPort}`) {
      response.writeHead(403).end();
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    let file;
    try {
      const locale = preferredLocale(request.headers['accept-language']);
      if (request.url.split('?', 1)[0] === '/') {
        const folders = [];
        for (const folder of listFolders()) {
          if (/^[a-f0-9]{32}$/.test(folder.id) && findFolder(folder.id) === folder && await folderExists(folder)) folders.push(folder);
        }
        folders.sort((a, b) => a.directory < b.directory ? -1 : a.directory > b.directory ? 1 : 0);
        let selection = await selectDashboardFolder(folders, request.url);
        if (selection && (findFolder(selection.folder.id) !== selection.folder || !(await folderExists(selection.folder)))) {
          selection = null;
        }
        const available = folders.filter((folder) => findFolder(folder.id) === folder);
        sendPage(request, response, dashboardPage(available, selection, request.socket.localPort, locale), locale);
        return;
      }
      const target = previewPath(request.url);
      const folder = target && findFolder(target.id);
      if (!folder || !(await folderExists(folder))) {
        response.writeHead(404).end();
        return;
      }
      let path = join(folder.directory, ...target.names);
      if (await realpath(path) !== path) {
        response.writeHead(404).end();
        return;
      }
      if ((await stat(path)).isDirectory()) {
        if (!target.trailingSlash) {
          const location = '/p/' + folder.id + '/' + target.names.map(encodeURIComponent).join('/');
          response.writeHead(308, { Location: location.replace(/\/?$/, '/') }).end();
          return;
        }
        const indexPath = join(path, 'index.html');
        try {
          file = await openFile(indexPath);
        } catch {
          // Missing, unreadable, or unsafe indexes fall back to a directory page.
        }
        if (file) path = indexPath;
        else {
          const entries = await directoryEntries(path);
          if (findFolder(target.id) !== folder || !(await folderExists(folder)) || await realpath(path) !== path) {
            response.writeHead(404).end();
            return;
          }
          sendPage(request, response, directoryPage(folder, target.names, entries, locale), locale);
          return;
        }
      } else if (target.trailingSlash) {
        response.writeHead(404).end();
        return;
      }
      file ??= await openFile(path);
      if (!file || findFolder(target.id) !== folder || !(await folderExists(folder))) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, {
        'Content-Type': mime[extname(path).toLowerCase()] ?? 'application/octet-stream',
        'Content-Length': file.size,
      });
      if (request.method === 'HEAD') response.end();
      else await pipeline(file.handle.createReadStream({ autoClose: false }), response);
    } catch {
      if (!response.headersSent) response.writeHead(404).end();
      else response.destroy();
    } finally {
      await file?.handle.close().catch(() => {});
    }
  };
}
