import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const tokens = readFileSync(new URL('../tokens.css', import.meta.url), 'utf8');
const style = `
/* Hallmark · pre-emit critique: P4 H5 E4 S5 R5 V4 */
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; overflow-x: clip; }
body { background: var(--color-paper); color: var(--color-ink); font: var(--text-body)/1.55 var(--font-body); }
a { color: inherit; }
h1, h2, p { margin: 0; min-width: 0; overflow-wrap: anywhere; }
h1, h2 { font-family: var(--font-display); font-style: normal; }
a:focus-visible { outline: 3px solid var(--color-focus); outline-offset: 2px; }
code { font-family: var(--font-mono); font-size: var(--text-xs); overflow-wrap: anywhere; }
.explorer { display: grid; grid-template-columns: minmax(15rem, 19rem) minmax(0, 1fr); min-block-size: 100vh; }
.sidebar { position: sticky; inset-block-start: 0; align-self: start; max-block-size: 100vh; min-block-size: 100vh; overflow: auto; background: var(--color-sidebar); color: var(--color-sidebar-ink); padding: var(--space-8) var(--space-5); }
.sidebar-head { padding: 0 var(--space-2) var(--space-6); border-block-end: 1px solid var(--color-sidebar-rule); }
.sidebar a:focus-visible { outline-color: var(--color-focus-on-dark); }
.brand { font: 650 1.15rem/1.3 var(--font-display); }
.server { display: flex; align-items: center; gap: var(--space-3); margin-block-start: var(--space-4); color: var(--color-sidebar-muted); font-size: var(--text-sm); }
.running { display: inline-flex; align-items: center; gap: var(--space-2); font-weight: 650; color: var(--color-signal); }
.running::before { content: ''; display: block; inline-size: .55rem; block-size: .55rem; background: currentColor; border-radius: 50%; }
.tree-label { margin: var(--space-6) var(--space-2) var(--space-3); color: var(--color-sidebar-muted); font-size: var(--text-sm); font-weight: 650; }
.tree, .tree ul, .file-list { list-style: none; padding: 0; margin: 0; }
.tree-link { display: flex; align-items: center; gap: var(--space-2); min-block-size: 2.5rem; margin: var(--space-1) 0; padding: var(--space-2); text-decoration: none; border-radius: var(--radius-control); color: var(--color-sidebar-ink); font-size: var(--text-sm); }
.tree-link:hover, .tree-link:active { background: var(--color-sidebar-hover); }
.tree-link[aria-current='page'] { background: var(--color-selected); font-weight: 700; }
.tree-link span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tree ul { margin-inline-start: var(--space-2); border-inline-start: 1px solid var(--color-sidebar-rule); padding-inline-start: var(--space-2); }
.tree .symbol { display: inline-block; flex: 0 0 1rem; text-align: center; color: var(--color-sidebar-muted); }
.details { min-width: 0; padding: clamp(var(--space-5), 5vw, var(--space-12)); max-inline-size: 76rem; inline-size: 100%; }
.detail-head { display: flex; gap: var(--space-4); justify-content: space-between; flex-wrap: wrap; align-items: start; margin-block: var(--space-4) var(--space-6); }
.detail-title { min-width: 0; }
.detail-title h1 { font-size: var(--text-title); line-height: 1.05; letter-spacing: -.033em; }
.path { display: block; margin-block-start: var(--space-3); color: var(--color-muted); }
.preview-button { display: inline-flex; gap: var(--space-2); align-items: center; padding: var(--space-2) var(--space-3); min-block-size: 2.5rem; white-space: nowrap; border-radius: var(--radius-control); background: var(--color-accent); color: var(--color-accent-ink); text-decoration: none; font-size: var(--text-sm); font-weight: 650; }
.preview-button:hover, .preview-button:active { background: var(--color-accent-strong); }
.breadcrumbs { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); color: var(--color-muted); font-size: var(--text-sm); }
.breadcrumbs a { max-inline-size: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-underline-offset: .16em; }
.note { border: 1px solid var(--color-rule); background: var(--color-wash); padding: var(--space-4) var(--space-5); margin-block-end: var(--space-8); }
.note h2, .files-heading h2 { font-size: var(--text-sm); letter-spacing: 0; font-weight: 700; }
.note p { margin-block-start: var(--space-1); max-inline-size: 72ch; white-space: pre-wrap; }
.muted { color: var(--color-muted); }
.files-heading { display: flex; gap: var(--space-3); align-items: baseline; justify-content: space-between; margin-block-end: var(--space-3); }
.item-count { font: var(--text-xs)/1.5 var(--font-mono); color: var(--color-muted); }
.file-list { border: 1px solid var(--color-rule); background: var(--color-surface); border-radius: var(--radius-control); }
.file-list li + li { border-block-start: 1px solid var(--color-rule); }
.file-link { display: flex; min-width: 0; align-items: center; gap: var(--space-3); min-block-size: 2.75rem; padding: var(--space-2) var(--space-4); text-decoration: none; }
.file-link:hover, .file-link:active { background: var(--color-wash); }
.file-link:focus-visible { outline-offset: -3px; }
.entry-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.entry-mark { color: var(--color-muted); font-family: var(--font-mono); margin-inline-start: auto; flex: none; }
.empty { border-block: 1px solid var(--color-rule); color: var(--color-muted); padding: var(--space-5) 0; }
.sidebar .empty { border: 0; color: var(--color-sidebar-muted); font-size: var(--text-sm); padding: 0 var(--space-2); }
.directory { width: min(100%, 60rem); margin-inline: auto; padding: var(--space-8) var(--space-5); }
.directory h1 { font-size: var(--text-title); margin: var(--space-4) 0 var(--space-6); }
@media (max-width: 42rem) {
  .explorer { grid-template-columns: minmax(0, 1fr); }
  .sidebar { position: static; min-block-size: auto; max-block-size: 19rem; padding: var(--space-5) var(--space-4); }
  .sidebar-head { padding-block-end: var(--space-4); }
  .tree-label { margin-block-start: var(--space-4); }
  .details { padding: var(--space-6) var(--space-4) var(--space-10); }
  .detail-head { display: grid; }
  .preview-button { justify-self: start; }
}
`;

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

const labels = {
  en: {
    appTitle: 'Local preview server',
    emptyFiles: 'This folder has no previewable files or subfolders.', noFoldersTitle: 'No preview folders',
    publishHint: 'Publish a folder through MCP to see its files here.', folderPath: 'Folder path',
    openNewTab: 'Open in new tab', purpose: 'Purpose note', noPurpose: 'No purpose note added.',
    files: 'Files', item: 'item', items: 'items', unreadable: 'This folder could not be read.',
    serverRunning: 'Server is running', published: 'Published folders', noFolders: 'No folders published.',
    folderNavigation: 'Folder navigation', parent: 'Parent folder', allFolders: 'All preview folders',
  },
  ja: {
    appTitle: 'ローカルプレビューサーバー',
    emptyFiles: 'プレビューできるファイルやサブフォルダーはありません。', noFoldersTitle: 'プレビュー対象のフォルダーがありません',
    publishHint: 'MCP からフォルダーを公開すると、ここにファイルが表示されます。', folderPath: 'フォルダーのパス',
    openNewTab: '新しいタブで開く', purpose: '用途メモ', noPurpose: '用途メモはありません。',
    files: 'ファイル', item: '項目', items: '項目', unreadable: 'このフォルダーを読み取れませんでした。',
    serverRunning: 'サーバー稼働中', published: '公開中のフォルダー', noFolders: '公開中のフォルダーはありません。',
    folderNavigation: 'フォルダーの移動', parent: '親フォルダー', allFolders: 'すべてのプレビューフォルダー',
  },
};

function page(title, body, locale = 'en') {
  return `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><link rel="icon" href="data:,"><style>${tokens}${style}</style></head><body>${body}</body></html>`;
}

function previewUrl(folder, names = [], directory = true) {
  return '/p/' + encodeURIComponent(folder.id) + '/' + names.map(encodeURIComponent).join('/')
    + (directory && names.length ? '/' : '');
}

function dashboardUrl(folder, names = []) {
  const query = new URLSearchParams({ preview: folder.id });
  if (names.length) query.set('path', names.join('/'));
  return escapeHtml('/?' + query);
}

function treeLink(folder, name, names, current, expanded, expandable = true) {
  const mark = expanded ? '▾' : expandable ? '▸' : '·';
  return `<a class="tree-link" href="${dashboardUrl(folder, names)}" title="${escapeHtml(name)}"${current ? ' aria-current="page"' : ''}><span class="symbol" aria-hidden="true">${mark}</span><span>${escapeHtml(name)}</span></a>`;
}

function treeBranch(folder, selection, depth = 0) {
  const prefix = selection.names.slice(0, depth);
  const entries = selection.branches[depth] ?? [];
  if (!entries.length) return '';
  return '<ul>' + entries.map((name) => {
    const names = [...prefix, name];
    const selected = selection.names[depth] === name;
    return '<li>' + treeLink(folder, name, names, selected && names.length === selection.names.length,
      selected, selected ? Boolean(selection.branches[depth + 1]?.length) : true)
      + (selected ? treeBranch(folder, selection, depth + 1) : '') + '</li>';
  }).join('') + '</ul>';
}

function files(entries, linkFor, openFilesInNewTab = false, locale = 'en') {
  if (!entries.length) return `<p class="empty">${labels[locale].emptyFiles}</p>`;
  return '<ul class="file-list">' + entries.map((entry) => {
    const href = linkFor(entry);
    const newTab = openFilesInNewTab && !entry.directory;
    return `<li><a class="file-link" href="${href}" title="${escapeHtml(entry.name)}"${newTab ? ' target="_blank" rel="noopener noreferrer"' : ''}><span class="entry-name">${escapeHtml(entry.name)}${entry.directory ? '/' : ''}</span><span class="entry-mark" aria-hidden="true">${entry.directory ? '→' : newTab ? '↗' : ''}</span></a></li>`;
  }).join('') + '</ul>';
}

function details(selection, locale) {
  const text = labels[locale];
  if (!selection) {
    return `<main class="details"><h1>${text.noFoldersTitle}</h1><p class="empty">${text.publishHint}</p></main>`;
  }
  const { folder, names, entries } = selection;
  const rootName = basename(folder.directory);
  const name = names.at(-1) ?? rootName;
  const crumbs = names.map((part, index) => {
    const label = index === 0 ? rootName : names[index - 1];
    return `<a href="${dashboardUrl(folder, names.slice(0, index))}">${escapeHtml(label)}</a><span aria-hidden="true">/</span>`;
  }).join('');
  const note = folder.note?.trim();
  return `<main class="details">
    ${crumbs ? `<nav class="breadcrumbs" aria-label="${text.folderPath}">` + crumbs + '</nav>' : ''}
    <header class="detail-head"><div class="detail-title"><h1>${escapeHtml(name)}</h1><code class="path">${escapeHtml(join(folder.directory, ...names))}</code></div>
    <a class="preview-button" href="${escapeHtml(previewUrl(folder, names))}" target="_blank" rel="noopener noreferrer">${text.openNewTab}<span aria-hidden="true">↗</span></a></header>
    <section class="note" aria-labelledby="note-label"><h2 id="note-label">${text.purpose}</h2><p${note ? '' : ' class="muted"'}>${escapeHtml(note || text.noPurpose)}</p></section>
    <section aria-labelledby="files-label"><div class="files-heading"><h2 id="files-label">${text.files}</h2><span class="item-count">${new Intl.NumberFormat(locale).format(entries.length)} ${entries.length === 1 ? text.item : text.items}</span></div>
    ${selection.unavailable ? `<p class="empty">${text.unreadable}</p>` : files(entries, (entry) => entry.directory ? dashboardUrl(folder, [...names, entry.name]) : escapeHtml(previewUrl(folder, [...names, entry.name], false)), true, locale)}</section>
  </main>`;
}

export function dashboardPage(folders, selection, port, locale = 'en') {
  locale = labels[locale] ? locale : 'en';
  const text = labels[locale];
  const entries = folders.map((folder) => {
    const active = selection?.folder === folder;
    return '<li>' + treeLink(folder, basename(folder.directory), [], active && selection.names.length === 0, active,
      active ? Boolean(selection.branches[0]?.length) : true) + (active ? treeBranch(folder, selection) : '') + '</li>';
  }).join('');
  return page(text.appTitle, `<div class="explorer"><aside class="sidebar">
    <header class="sidebar-head"><p class="brand">${text.appTitle}</p><div class="server"><span class="running">${text.serverRunning}</span><code>${escapeHtml(port)}</code></div></header>
    <nav aria-labelledby="tree-label"><h2 id="tree-label" class="tree-label">${text.published}</h2>${entries ? '<ul class="tree">' + entries + '</ul>' : `<p class="empty">${text.noFolders}</p>`}</nav>
    </aside>${details(selection, locale)}</div>`, locale);
}

export function directoryPage(folder, names, entries, locale = 'en') {
  locale = labels[locale] ? locale : 'en';
  const text = labels[locale];
  const title = names.length ? names.join('/') + '/' : basename(folder.directory) + '/';
  const parent = names.length ? `<a href="${escapeHtml(previewUrl(folder, names.slice(0, -1)))}">${text.parent}</a> <span aria-hidden="true">/</span> ` : '';
  return page(text.files + ': ' + title, `<main class="directory"><nav class="breadcrumbs" aria-label="${text.folderNavigation}">${parent}<a href="/">${text.allFolders}</a></nav><h1>${escapeHtml(title)}</h1>
    ${files(entries, (entry) => escapeHtml(previewUrl(folder, [...names, entry.name], entry.directory)), false, locale)}</main>`, locale);
}
