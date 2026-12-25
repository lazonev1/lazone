// Runs a command with fake FedaPay secrets for the Functions emulator, which
// reads secrets from backend/main/src/functions/.secret.local. An existing
// .secret.local (a developer's own) is set aside and restored afterwards.
import { spawn } from 'node:child_process';
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(new URL('../backend/main/src/functions/.secret.local', import.meta.url));
const backup = `${file}.bak`;
const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Usage: node scripts/withFedapayTestSecrets.mjs <command> [args...]');
  process.exit(2);
}

const hadOwn = existsSync(file);
if (hadOwn) renameSync(file, backup);
writeFileSync(file, 'FEDAPAY_SECRET_KEY=sk_sandbox_emulator\nFEDAPAY_WEBHOOK_SECRET=wh_sandbox_emulator\n');
let restored = false;
const restore = () => {
  if (restored) return;
  restored = true;
  rmSync(file, { force: true });
  if (hadOwn) renameSync(backup, file);
};
// Stopped with Ctrl+C or a kill: put things back before exiting.
const child = spawn(command, args, { stdio: 'inherit', shell: false });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => { child.kill(signal); });
}
child.on('error', error => { console.error(error.message); restore(); process.exit(1); });
child.on('exit', (code, signal) => { restore(); process.exit(code ?? (signal ? 1 : 0)); });
