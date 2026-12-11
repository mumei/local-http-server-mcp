import assert from 'node:assert/strict';
import test from 'node:test';
import { approveFolder } from '../src/approval.js';

function helper(result = { stdout: '' }) {
  const calls = [];
  const runHelper = async (...args) => {
    calls.push(args);
    if (result instanceof Error) throw result;
    return result;
  };
  return { calls, runHelper };
}

test('approval retains the single-directory daemon interface', () => {
  assert.equal(approveFolder.length, 1);
});

test('macOS keeps its dialog, exact path argument, default Cancel, and bounded runtime', async () => {
  const directory = '/Users/example/日本語 "quoted" $(command)';
  const h = helper({ stdout: 'approved\n' });
  assert.equal(await approveFolder(directory, { platform: 'darwin', runHelper: h.runHelper }), true);
  const [executable, args, options] = h.calls[0];
  assert.equal(executable, '/usr/bin/osascript');
  assert.equal(args[2], directory);
  assert.match(args[1], /default button "Cancel"/);
  assert.match(args[1], /giving up after 60/);
  assert.equal(options.timeout, 65000);
});

test('Windows uses only builtin PowerShell and static code, with the exact path encoded as data', async () => {
  const directory = 'C:\\日本語\\<& "quote"\' `backtick` $(command)\\folder';
  const env = { SystemRoot: 'C:\\Windows', PATH: 'untrusted-search-directory' };
  const h = helper({ stdout: 'approved\r\n' });
  assert.equal(await approveFolder(directory, { platform: 'win32', env, runHelper: h.runHelper }), true);
  const [executable, args, options] = h.calls[0];
  assert.equal(executable, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.ok(args.includes('-NoProfile'));
  assert.ok(args.includes('-STA'));
  const script = Buffer.from(args[args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
  assert.ok(!script.includes(directory));
  assert.match(script, /MessageBoxButtons\]::YesNo/);
  assert.match(script, /MessageBoxDefaultButton\]::Button2/);
  assert.match(script, /DialogResult\]::Yes/);
  assert.equal(Buffer.from(options.env.LOCAL_HTTP_MCP_APPROVAL_PATH, 'base64').toString('utf8'), directory);
  assert.equal(options.timeout, 60000);
  assert.equal(options.windowsHide, true);
  assert.notEqual(options.shell, true);
  assert.deepEqual(env, { SystemRoot: 'C:\\Windows', PATH: 'untrusted-search-directory' });

  await approveFolder('C:\\different', { platform: 'win32', env, runHelper: h.runHelper });
  assert.deepEqual(h.calls[0][1], h.calls[1][1], 'folder data must not change executable code');
});

test('Windows fails closed without a usable SystemRoot rather than searching PATH', async () => {
  for (const env of [{}, { SystemRoot: 'relative' }, { SystemRoot: '\\\\remote\\Windows' }]) {
    const h = helper({ stdout: 'approved' });
    await assert.rejects(approveFolder('C:\\folder', { platform: 'win32', env, runHelper: h.runHelper }), /SystemRoot/);
    assert.equal(h.calls.length, 0);
  }
});

test('macOS and Windows approve only their exact affirmative result', async () => {
  for (const platform of ['darwin', 'win32']) {
    for (const stdout of ['', 'declined', 'yes', 'approved\ndeclined', 'unexpected approved']) {
      const h = helper({ stdout });
      assert.equal(await approveFolder('/folder', {
        platform, env: { SystemRoot: 'C:\\Windows' }, runHelper: h.runHelper,
      }), false, `${platform}: ${JSON.stringify(stdout)}`);
    }
  }
});

test('Linux shows the canonical path literally with markup disabled and Cancel focused', async () => {
  const directory = '/tmp/日本語/<b>& "quoted" $(command)\\n';
  const env = { WAYLAND_DISPLAY: 'wayland-0', ZENITY_CANCEL: '0', DIALOG_TIMEOUT: '0', ZENITY_ERROR: '0' };
  const h = helper();
  assert.equal(await approveFolder(directory, { platform: 'linux', env, runHelper: h.runHelper }), true);
  const [executable, args, options] = h.calls[0];
  assert.equal(executable, 'zenity');
  for (const flag of ['--question', '--no-markup', '--default-cancel', '--timeout=60', '--ok-label=Share Folder']) {
    assert.ok(args.includes(flag), flag);
  }
  assert.ok(args.find((arg) => arg.startsWith('--text=')).includes(`\n\n${directory}\n\n`));
  assert.deepEqual(options.env, { WAYLAND_DISPLAY: 'wayland-0' });
  assert.equal(env.ZENITY_CANCEL, '0', 'do not mutate the daemon environment');
  assert.equal(options.timeout, 65000);
  assert.notEqual(options.shell, true);
});

test('Linux declines Cancel and dialog timeout, and rejects unexpected successful output', async () => {
  for (const code of [1, 5]) {
    const h = helper(Object.assign(new Error('helper failed'), { code }));
    assert.equal(await approveFolder('/folder', {
      platform: 'linux', env: { DISPLAY: ':0' }, runHelper: h.runHelper,
    }), false);
  }
  const h = helper({ stdout: 'approved\n' });
  assert.equal(await approveFolder('/folder', {
    platform: 'linux', env: { DISPLAY: ':0' }, runHelper: h.runHelper,
  }), false);
});

test('Linux headless sessions and a missing Zenity dependency fail closed with actionable errors', async () => {
  const h = helper();
  await assert.rejects(approveFolder('/folder', { platform: 'linux', env: {}, runHelper: h.runHelper }), /Linux desktop session/);
  assert.equal(h.calls.length, 0);
  const missing = helper(Object.assign(new Error('sensitive helper error'), { code: 'ENOENT' }));
  await assert.rejects(approveFolder('/folder', {
    platform: 'linux', env: { DISPLAY: ':0' }, runHelper: missing.runHelper,
  }), /requires Zenity\. Install zenity/);
});

test('all platforms fail closed for helper launch failure or process deadline without leaking helper diagnostics', async () => {
  for (const platform of ['darwin', 'win32', 'linux']) {
    for (const failure of [new Error('private helper details'), Object.assign(new Error('private timeout details'), { killed: true, signal: 'SIGTERM' })]) {
      const h = helper(failure);
      await assert.rejects(approveFolder('/private-folder', {
        platform, env: { SystemRoot: 'C:\\Windows', DISPLAY: ':0' }, runHelper: h.runHelper,
      }), (error) => {
        assert.match(error.message, /Could not show.*approval dialog/);
        assert.doesNotMatch(error.message, /private/);
        return true;
      });
    }
  }
});

test('unsupported platforms cannot invoke an approval helper', async () => {
  const h = helper({ stdout: 'approved' });
  await assert.rejects(approveFolder('/folder', { platform: 'freebsd', runHelper: h.runHelper }), /desktop session/);
  assert.equal(h.calls.length, 0);
});
