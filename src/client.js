import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { matchesProof, requestProof, requestProofHeader, responseProof, responseProofHeader } from './control-auth.js';

class DaemonError extends Error {}

function call({ socketPath, controlKey }, path, { method = 'GET', data, timeout = 2000, signal } = {}) {
  return new Promise((resolve, reject) => {
    const body = data === undefined ? undefined : JSON.stringify(data);
    const proof = controlKey && requestProof(controlKey, method, path, body);
    const connection = request({
      socketPath, path, method, signal, agent: false,
      headers: {
        ...(proof && { [requestProofHeader]: proof }),
        ...(body !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }),
      },
    }, async (response) => {
      try {
        if (proof && !matchesProof(response.headers[responseProofHeader], responseProof(controlKey, proof))) {
          response.resume();
          throw new DaemonError('Could not verify the shared HTTP server.');
        }
        const chunks = [];
        let bytes = 0;
        for await (const chunk of response) {
          bytes += chunk.length;
          if (bytes > 1024 * 1024) throw new Error('The daemon response is too large.');
          chunks.push(chunk);
        }
        const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (response.statusCode !== 200) throw new DaemonError(result.error ?? 'The daemon refused the request.');
        resolve(result);
      } catch (error) {
        reject(error);
      }
    });
    connection.once('error', reject);
    connection.setTimeout(timeout, () => connection.destroy(new Error('The shared HTTP server did not respond.')));
    connection.end(body);
  });
}

function lease({ socketPath, controlKey }, signal) {
  return new Promise((resolve, reject) => {
    const path = '/lease';
    const proof = controlKey && requestProof(controlKey, 'GET', path);
    const headers = proof ? { [requestProofHeader]: proof } : undefined;
    const connection = request({ socketPath, path, agent: false, signal, headers }, (response) => {
      response.resume();
      if (response.statusCode !== 200 || (proof && !matchesProof(response.headers[responseProofHeader], responseProof(controlKey, proof)))) {
        response.destroy();
        reject(new Error('The shared HTTP server could not keep this MCP connection open.'));
        return;
      }
      response.once('close', resolve);
      response.once('error', reject);
    });
    connection.once('error', reject);
    connection.end();
  });
}

export function createDaemonClient(config, { notify = console.error } = {}) {
  let start;
  let lastNotice;
  const controller = new AbortController();
  const signal = controller.signal;

  async function ready() {
    signal.throwIfAborted();
    if (!start) {
      start = connect().finally(() => { start = undefined; });
    }
    return start;
  }

  async function connect() {
    const options = { timeout: 800, signal };
    try {
      return await call(config, '/status', options);
    } catch (error) {
      if (error instanceof DaemonError || signal.aborted) throw error;
    }

    const child = spawn(process.execPath, [fileURLToPath(new URL('./daemon-entry.js', import.meta.url))], {
      detached: true, stdio: 'ignore', windowsHide: true,
      env: {
        ...process.env,
        LOCAL_HTTP_MCP_STATE_DIR: config.stateDirectory,
        LOCAL_HTTP_MCP_PORT: String(config.requestedPort),
      },
    });
    let spawnError;
    child.once('error', (error) => { spawnError = error; });
    child.unref();

    const deadline = Date.now() + 8500;
    while (Date.now() < deadline) {
      if (spawnError) throw spawnError;
      await sleep(75, undefined, { signal });
      try {
        return await call(config, '/status', options);
      } catch (error) {
        if (error instanceof DaemonError || signal.aborted) throw error;
      }
    }
    throw new Error('Could not start the shared local HTTP server. Check the state directory and restart the MCP.');
  }

  function withClientPreference(status) {
    if (!config.explicitPort || status.requestedPort === config.requestedPort) return status;
    const warning = `The shared server is already using a different port setting. This MCP requested ${config.requestedPort}; the server is listening on ${status.port}. Restart all MCP clients to change the setting.`;
    return { ...status, warning: [status.warning, warning].filter(Boolean).join(' ') };
  }

  async function hold() {
    while (!signal.aborted) {
      try {
        const status = withClientPreference(await ready());
        if (status.warning && status.warning !== lastNotice) notify(status.warning);
        lastNotice = status.warning;
        await lease(config, signal);
      } catch (error) {
        if (!signal.aborted && error.message !== lastNotice) {
          lastNotice = error.message;
          notify(error.message);
        }
      }
      if (!signal.aborted) await sleep(1000, undefined, { ref: false, signal }).catch(() => {});
    }
  }

  return {
    hold,
    stop: () => controller.abort(),
    status: async () => withClientPreference(await ready()),
    async invoke(path, options) {
      await ready();
      return call(config, path, { signal, ...options });
    },
  };
}
