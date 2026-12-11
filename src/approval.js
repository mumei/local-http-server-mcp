import { execFile } from 'node:child_process';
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

export async function approveFolder(directory) {
  if (process.platform !== 'darwin') throw new Error('Folder approval requires a macOS desktop session.');
  try {
    const { stdout } = await run('/usr/bin/osascript', ['-e', script, directory], { timeout: 65000 });
    return stdout.trim() === 'approved';
  } catch {
    throw new Error('Could not show the macOS approval dialog. Run the MCP in a logged-in desktop session.');
  }
}
