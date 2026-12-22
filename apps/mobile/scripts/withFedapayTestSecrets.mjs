// Runs a command with fake FedaPay secrets for the Functions emulator, which
// reads secrets from backend/main/src/functions/.secret.local. An existing
// .secret.local (a developer's own) is set aside and restored afterwards.
import { spawnSync } from 'node:child_process';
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
let status = 1;
try {
  status = spawnSync(command, args, { stdio: 'inherit', shell: false }).status ?? 1;
} finally {
  rmSync(file, { force: true });
  if (hadOwn) renameSync(backup, file);
}
process.exit(status);
