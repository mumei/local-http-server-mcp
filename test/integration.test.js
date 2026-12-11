import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { loadConfig, usesNamedPipe } from '../src/config.js';
import { requestProof, requestProofHeader } from '../src/control-auth.js';
import { startDaemon } from '../src/daemon.js';

const projectDirectory = fileURLToPath(new URL('..', import.meta.url));

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server.address().port;
}

async function closeServer(server) {
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
}

async function fixture(t, { occupied = false, approve, authenticated = false } = {}) {
  const temporaryParent = usesNamedPipe ? process.env.LOCALAPPDATA : tmpdir();
  const temporary = await realpath(await mkdtemp(join(temporaryParent, 'local-http-mcp-test-')));
  const stateDirectory = join(temporary, 'state');
  await mkdir(stateDirectory, { mode: 0o700 });
  const blocker = createServer((_request, response) => response.end('occupied'));
  const port = await listen(blocker);
  if (!occupied) await closeServer(blocker);
  const env = { ...process.env, LOCAL_HTTP_MCP_STATE_DIR: stateDirectory, LOCAL_HTTP_MCP_PORT: String(port) };
  const config = await loadConfig(env);
  if (authenticated && !config.controlKey) config.controlKey = randomBytes(32).toString('hex');
  const clients = [];
  const approvals = [];
  let daemon;
  t.after(async () => {
    await Promise.allSettled(clients.map((client) => client.close()));
    await daemon?.close();
    if (occupied) await closeServer(blocker);
    if (!usesNamedPipe) await rm(dirname(config.socketPath), { recursive: true, force: true });
    await rm(temporary, { recursive: true, force: true });
  });
  const start = async () => {
    daemon = await startDaemon(config, {
      idleMs: 120_000,
      approve: async (directory) => {
        approvals.push(directory);
        return approve ? approve(directory) : true;
      },
    });
    return daemon;
  };
  await start();
  return {
    temporary, config, approvals, port,
    restart: async () => { await daemon.close(); await start(); },
    control: (method, path, body, proof) => new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const header = proof === null ? undefined : proof ?? (config.controlKey && requestProof(config.controlKey, method, path, payload));
      const headers = {
        ...(payload && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }),
        ...(header && { [requestProofHeader]: header }),
      };
      const connection = request({ socketPath: config.socketPath, method, path, headers }, (response) => {
        let data = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => { data += chunk; });
        response.on('end', () => {
          try { resolve({ status: response.statusCode, body: JSON.parse(data) }); }
          catch (error) { reject(new Error(`${method} ${path}: HTTP ${response.statusCode}, body ${JSON.stringify(data)}`, { cause: error })); }
        });
      });
      connection.on('error', reject);
      connection.end(payload);
    }),
    connect: async () => {
      const client = new Client({ name: 'integration-test', version: '1.0.0' });
      clients.push(client);
      const transport = new StdioClientTransport({
        command: process.execPath, args: ['index.js'], cwd: projectDirectory, env, stderr: 'pipe',
      });
      let errors = '';
      transport.stderr.on('data', (chunk) => { errors += chunk; });
      try { await client.connect(transport); }
      catch (error) { throw new Error(`MCP connection failed: ${errors}`, { cause: error }); }
      return client;
    },
  };
}

async function tool(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert.ok(!result.isError, JSON.stringify(result.content));
  assert.ok(result.structuredContent, `${name} must return structuredContent`);
  return result.structuredContent;
}

test('approved publication and removal persist across daemon restarts', { timeout: 20_000 }, async (t) => {
  const f = await fixture(t, { authenticated: true });
  const directory = join(f.temporary, 'preview');
  await mkdir(directory);
  await writeFile(join(directory, 'index.html'), '<h1>persistent preview</h1>');
  assert.equal((await f.control('POST', '/folders', { directory }, null)).status, 403);
  assert.equal(f.approvals.length, 0);
  const proof = requestProof(f.config.controlKey, 'GET', '/folders');
  assert.equal((await f.control('GET', '/folders', undefined, proof)).status, 200);
  assert.equal((await f.control('GET', '/folders', undefined, proof)).status, 403);
  const published = await f.control('POST', '/folders', { directory, note: '  Release notes  ' });
  assert.equal(published.status, 200);
  const preview = published.body;
  assert.equal(preview.directory, directory);
  assert.equal(preview.note, 'Release notes');
  assert.match(preview.id, /^[a-f0-9]{32}$/);
  assert.deepEqual(f.approvals, [directory]);
  assert.equal(await (await fetch(preview.url)).text(), '<h1>persistent preview</h1>');
  const duplicate = await f.control('POST', '/folders', { directory });
  assert.deepEqual(duplicate.body, preview);
  assert.equal(f.approvals.length, 1);

  await f.restart();
  assert.deepEqual((await f.control('GET', '/folders')).body, { folders: [preview] });
  assert.equal(await (await fetch(preview.url)).text(), '<h1>persistent preview</h1>');
  assert.deepEqual((await f.control('DELETE', '/folders', { id: preview.id })).body,
    { id: preview.id, removed: true });
  assert.equal((await fetch(preview.url)).status, 404);
  await f.restart();
  assert.deepEqual((await f.control('GET', '/folders')).body, { folders: [] });
  assert.equal((await fetch(preview.url)).status, 404);
});

test('two MCP stdio clients share registration and collision fallback status', { timeout: 20_000 }, async (t) => {
  const f = await fixture(t, { occupied: true });
  const directory = join(f.temporary, 'shared');
  await mkdir(directory);
  await writeFile(join(directory, 'index.html'), 'shared server');
  const [first, second] = await Promise.all([f.connect(), f.connect()]);
  const firstStatus = await tool(first, 'get_server_status');
  const secondStatus = await tool(second, 'get_server_status');
  assert.deepEqual(secondStatus, firstStatus);
  assert.equal(firstStatus.requestedPort, f.port);
  assert.notEqual(firstStatus.port, f.port);
  assert.equal(firstStatus.baseUrl, `http://127.0.0.1:${firstStatus.port}`);
  assert.match(firstStatus.warning, new RegExp(String(f.port)));
  assert.match(firstStatus.warning, new RegExp(String(firstStatus.port)));
  assert.equal(await (await fetch(`http://127.0.0.1:${f.port}`)).text(), 'occupied');
  const preview = await tool(first, 'publish_folder', { directory, note: 'Shared status' });
  assert.equal(new URL(preview.url).port, String(firstStatus.port));
  assert.equal(await (await fetch(preview.url)).text(), 'shared server');
  assert.deepEqual(await tool(second, 'list_previews'), { folders: [preview] });
  const revised = await tool(second, 'update_preview_note', { id: preview.id, note: '  QA dashboard  ' });
  assert.deepEqual(revised, { ...preview, note: 'QA dashboard' });
  assert.deepEqual(await tool(first, 'list_previews'), { folders: [revised] });
  const { note, ...previewWithoutNote } = revised;
  assert.deepEqual(await tool(second, 'update_preview_note', { id: preview.id, note: null }), previewWithoutNote);
  assert.equal(f.approvals.length, 1);
  await first.close();
  assert.equal((await tool(second, 'get_server_status')).instanceId, firstStatus.instanceId);
  assert.deepEqual(await tool(second, 'unpublish_folder', { id: preview.id }),
    { id: preview.id, removed: true });
  assert.deepEqual(await tool(second, 'list_previews'), { folders: [] });
  assert.equal((await fetch(preview.url)).status, 404);
});

test('directory links open a new tab, index files resolve, and hidden or symlink paths stay private',
  { timeout: 20_000 }, async (t) => {
    const f = await fixture(t);
    const directory = join(f.temporary, 'listing');
    await mkdir(join(directory, 'nested'), { recursive: true });
    await mkdir(join(directory, '.private'));
    await writeFile(join(directory, 'hello world.html'), '<h1>public</h1>');
    await writeFile(join(directory, 'nested', 'index.html'), '<h1>nested index</h1>');
    await writeFile(join(directory, '.hidden.txt'), 'hidden secret');
    await writeFile(join(directory, '.private', 'secret.txt'), 'private secret');
    await writeFile(join(f.temporary, 'outside.txt'), 'outside secret');
    if (usesNamedPipe) {
      await symlink(f.temporary, join(directory, 'escape'), 'junction');
      await symlink(join(directory, 'nested'), join(directory, 'alias'), 'junction');
    } else {
      await symlink(join(f.temporary, 'outside.txt'), join(directory, 'escape.txt'));
      await symlink(join(directory, 'hello world.html'), join(directory, 'alias.html'));
    }
    const { body: preview } = await f.control('POST', '/folders', { directory, note: '<b>Mockup</b>' });
    const response = await fetch(preview.url);
    assert.equal(response.status, 200);
    const html = await response.text();
    const links = html.match(/<a\b[^>]*>/gi) ?? [];
    const fileLink = links.find((link) => /href=["'][^"']*hello%20world\.html["']/i.test(link));
    assert.ok(fileLink, 'directory listing must link to the public file');
    const dashboard = await fetch(new URL('/', preview.url));
    assert.equal(dashboard.status, 200);
    const japanese = await fetch(new URL('/', preview.url), { headers: { 'Accept-Language': 'ja-JP, en;q=0.7' } });
    assert.equal(japanese.headers.get('content-language'), 'ja');
    assert.match(japanese.headers.get('vary'), /accept-language/i);
    assert.match(await japanese.text(), /<html lang="ja">/);
    const listingInJapanese = await fetch(preview.url, { headers: { 'Accept-Language': 'de, ja;q=0.9' } });
    assert.match(await listingInJapanese.text(), /<html lang="ja">/);
    const unsupported = await fetch(preview.url, { headers: { 'Accept-Language': 'de' } });
    assert.equal(unsupported.headers.get('content-language'), 'en');
    const dashboardHtml = await dashboard.text();
    const dashboardLinks = dashboardHtml.match(/<a\b[^>]*>/gi) ?? [];
    assert.match(dashboardHtml, /&lt;b&gt;Mockup&lt;\/b&gt;/);
    assert.doesNotMatch(dashboardHtml, /<b>Mockup<\/b>|hidden\.txt|\.private|escape\.txt|alias\.html/);
    const rootLink = dashboardLinks.find((link) => link.includes(`/p/${preview.id}/`));
    assert.ok(rootLink, 'dashboard must link to the registered preview');
    assert.match(rootLink, /target=["']_blank["']/i);
    assert.match(rootLink, /rel=["'][^"']*noopener[^"']*["']/i);
    const nestedDashboard = new URL('/', preview.url);
    nestedDashboard.search = new URLSearchParams({ preview: preview.id, path: 'nested' });
    const nestedHtml = await (await fetch(nestedDashboard)).text();
    assert.match(nestedHtml, /<h1>nested<\/h1>/);
    assert.ok(nestedHtml.includes(`/p/${preview.id}/nested/`));
    nestedDashboard.searchParams.set('path', '../');
    assert.match(await (await fetch(nestedDashboard)).text(), /<h1>listing<\/h1>/);
    assert.doesNotMatch(html, /hidden\.txt|\.private|escape\.txt|alias\.html/);
    assert.equal(await (await fetch(preview.url + 'hello%20world.html')).text(), '<h1>public</h1>');
    assert.equal(await (await fetch(preview.url + 'nested/')).text(), '<h1>nested index</h1>');
    assert.equal((await fetch(preview.url + 'nested', { redirect: 'manual' })).status, 308);
    const unsafeLinks = usesNamedPipe ? ['escape/outside.txt', 'alias/index.html', 'hello%20world.html%3Ahidden'] : ['escape.txt', 'alias.html'];
    for (const suffix of ['.hidden.txt', '%2ehidden.txt', '.private/secret.txt', ...unsafeLinks]) {
      assert.equal((await fetch(preview.url + suffix)).status, 404, suffix);
    }
  });

test('declined approval leaves no registered or durable folder', { timeout: 10_000 }, async (t) => {
  const f = await fixture(t, { approve: async () => false });
  const directory = join(f.temporary, 'declined');
  await mkdir(directory);
  assert.equal((await f.control('POST', '/folders', { directory })).status, 400);
  assert.deepEqual((await f.control('GET', '/folders')).body, { folders: [] });
  await f.restart();
  assert.deepEqual((await f.control('GET', '/folders')).body, { folders: [] });
});
