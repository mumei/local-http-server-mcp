import { basename } from 'node:path';

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function page(title, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><style>
:root{font-family:system-ui,sans-serif;color:#20252c;background:#f7f8fa}body{max-width:960px;margin:48px auto;padding:0 24px}h1{font-size:1.8rem;margin-bottom:12px}p{line-height:1.6;color:#505967}a{color:#175bb5;text-underline-offset:3px}ul{list-style:none;padding:0;margin:28px 0}li{padding:16px 0;border-top:1px solid #dce1e8}li:last-child{border-bottom:1px solid #dce1e8}code{display:block;margin-top:8px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:.9rem;color:#505967}.status{color:#267042;font-weight:600}.empty{padding:24px 0}nav{margin-bottom:28px}h1,li a{overflow-wrap:anywhere}
</style></head><body>${body}</body></html>`;
}

export function dashboardPage(folders) {
  const entries = folders.map((folder) => `<li><a href="/p/${encodeURIComponent(folder.id)}/" target="_blank" rel="noopener noreferrer">${escapeHtml(basename(folder.directory))}</a><code>${escapeHtml(folder.directory)}</code></li>`).join('');
  return page('Local preview server', `<h1>Local preview server</h1><p class="status">Server is running</p><p>Open a registered folder to preview its files. Each folder opens in a new tab.</p>${entries ? `<ul>${entries}</ul>` : '<p class="empty">No available folders are registered. Register a preview folder to get started.</p>'}`);
}

export function directoryPage(folder, names, entries) {
  const base = '/p/' + encodeURIComponent(folder.id) + '/';
  const title = names.length ? names.join('/') + '/' : basename(folder.directory) + '/';
  const parent = names.length ? `<a href="${escapeHtml(base + names.slice(0, -1).map(encodeURIComponent).map((name) => name + '/').join(''))}">Parent folder</a> · ` : '';
  const links = entries.map((entry) => `<li><a href="${escapeHtml(base + [...names, entry.name].map(encodeURIComponent).join('/') + (entry.directory ? '/' : ''))}">${escapeHtml(entry.name)}${entry.directory ? '/' : ''}</a></li>`).join('');
  return page('Files: ' + title, `<nav>${parent}<a href="/">All preview folders</a></nav><h1>${escapeHtml(title)}</h1>${links ? `<ul>${links}</ul>` : '<p class="empty">This folder has no previewable files or subfolders.</p>'}`);
}
