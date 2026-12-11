import { execFile } from 'node:child_process';
import { win32 } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const script = `
on run argv
  try
    set folderPath to item 1 of argv
    set messageText to "Serve files in this folder to browsers on this Mac?" & linefeed & linefeed & folderPath & linefeed & linefeed & "The folder will stay registered until you remove it. Only approve a folder whose contents you intend to share."
    set choice to display dialog messageText with title "Local HTTP Server MCP" buttons {"Cancel", "Share Folder"} default button "Cancel" cancel button "Cancel" with icon caution giving up after 60
    if button returned of choice is "Share Folder" then return "approved"
    return "declined"
  on error number -128
    return "declined"
  end try
end run`;

// This script stays static. Folder names are decoded as data, never PowerShell code.
const windowsScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
if (-not [Environment]::UserInteractive) { exit 1 }
$folderPath = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:LOCAL_HTTP_MCP_APPROVAL_PATH))
$message = "Serve files in this folder to browsers on this computer?" + [Environment]::NewLine + [Environment]::NewLine + $folderPath + [Environment]::NewLine + [Environment]::NewLine + "The folder will stay registered until you remove it. Only approve a folder whose contents you intend to share."
$choice = [System.Windows.Forms.MessageBox]::Show($message, 'Local HTTP Server MCP', [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Warning, [System.Windows.Forms.MessageBoxDefaultButton]::Button2)
if ($choice -eq [System.Windows.Forms.DialogResult]::Yes) { [Console]::WriteLine('approved') }
else { [Console]::WriteLine('declined') }
`;

export async function approveFolder(directory, {
  platform = process.platform, env = process.env, runHelper = run,
} = {}) {
  if (platform === 'win32') {
    const systemRoot = env.SystemRoot ?? env.SYSTEMROOT;
    if (typeof systemRoot !== 'string' || !/^[a-z]:\\/i.test(systemRoot)) {
      throw new Error('Folder approval requires Windows PowerShell and a valid SystemRoot.');
    }
    const executable = win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    try {
      const { stdout } = await runHelper(executable, [
        '-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand',
        Buffer.from(windowsScript, 'utf16le').toString('base64'),
      ], {
        // MessageBox has no native deadline: terminating its process also closes it.
        timeout: 60000, windowsHide: true,
        env: { ...env, LOCAL_HTTP_MCP_APPROVAL_PATH: Buffer.from(directory, 'utf8').toString('base64') },
      });
      return stdout.trim() === 'approved';
    } catch {
      throw new Error('Could not show the Windows approval dialog. Run the MCP with Windows PowerShell in a logged-in desktop session.');
    }
  }
  if (platform === 'linux') {
    if (!env.DISPLAY && !env.WAYLAND_DISPLAY) {
      throw new Error('Folder approval requires a Linux desktop session with DISPLAY or WAYLAND_DISPLAY.');
    }
    const message = `Serve files in this folder to browsers on this computer?\n\n${directory}\n\nThe folder will stay registered until you remove it. Only approve a folder whose contents you intend to share.`;
    // Zenity permits environment overrides for its exit codes, including Cancel.
    const helperEnv = Object.fromEntries(Object.entries(env).filter(([key]) =>
      !/^(ZENITY|DIALOG)_(OK|CANCEL|ESC|EXTRA|ERROR|TIMEOUT)$/.test(key)));
    try {
      const { stdout } = await runHelper('zenity', [
        '--question', '--title=Local HTTP Server MCP', '--no-markup', '--default-cancel',
        '--ok-label=Share Folder', '--cancel-label=Cancel', '--timeout=60', `--text=${message}`,
      ], { timeout: 65000, env: helperEnv });
      return stdout === '';
    } catch (error) {
      if (error.code === 1 || error.code === 5) return false;
      if (error.code === 'ENOENT') {
        throw new Error('Folder approval on Linux requires Zenity. Install zenity and run the MCP in a logged-in desktop session.');
      }
      throw new Error('Could not show the Linux approval dialog. Run the MCP with Zenity in a logged-in desktop session.');
    }
  }
  if (platform !== 'darwin') throw new Error('Folder approval requires a macOS, Windows, or Linux desktop session.');
  try {
    const { stdout } = await runHelper('/usr/bin/osascript', ['-e', script, directory], { timeout: 65000 });
    return stdout.trim() === 'approved';
  } catch {
    throw new Error('Could not show the macOS approval dialog. Run the MCP in a logged-in desktop session.');
  }
}
