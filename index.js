#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createDaemonClient } from './src/client.js';
import { loadConfig } from './src/config.js';

const server = new McpServer({ name: 'local-http-server-mcp', version: '0.1.0' });
const daemon = createDaemonClient(await loadConfig());
const readOnly = { readOnlyHint: true, openWorldHint: false };

function tool(name, description, inputSchema, annotations, run) {
  server.registerTool(name, { description, inputSchema, annotations }, async (input) => {
    try {
      const result = await run(input);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: error.message }] };
    }
  });
}

tool('get_server_status',
  'Return the shared local HTTP server address, requested port, actual port, and any port conflict warning.',
  z.object({}), readOnly, () => daemon.status());

tool('list_previews',
  'List the folders currently served by the shared local HTTP server and their browser URLs.',
  z.object({}), readOnly, () => daemon.invoke('/folders'));

tool('publish_folder',
  'Start serving a folder on this Mac. New folders require the user to approve the resolved path in a macOS dialog.',
  z.object({ directory: z.string().min(1).max(4096).describe('Absolute path to the folder to serve') }),
  { destructiveHint: false, idempotentHint: true, openWorldHint: false },
  (data) => daemon.invoke('/folders', { method: 'POST', data, timeout: 70000 }));

tool('unpublish_folder',
  'Remove the folder from the shared preview list and disable its URL. The local files are kept.',
  z.object({ id: z.string().regex(/^[a-f0-9]{32}$/).describe('ID returned by publish_folder or list_previews') }),
  { destructiveHint: true, idempotentHint: true, openWorldHint: false },
  (data) => daemon.invoke('/folders', { method: 'DELETE', data }));

server.server.onclose = () => daemon.stop();
async function shutdown() {
  daemon.stop();
  await server.close();
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
process.stdin.once('end', () => void shutdown());

await server.connect(new StdioServerTransport());
void daemon.hold();
