import { loadConfig } from './config.js';
import { startDaemon } from './daemon.js';

try {
  const daemon = await startDaemon(await loadConfig());
  process.once('SIGINT', () => void daemon.close());
  process.once('SIGTERM', () => void daemon.close());
} catch (error) {
  if (error.code !== 'ELOCKED') {
    console.error(error.message);
    process.exitCode = 1;
  }
}
