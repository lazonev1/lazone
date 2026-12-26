// Verification and payments are independent features (docs/provider-verification.md):
// removing payments must leave verification working. This check fails if either
// module's Cloud Functions import the other or name the other's collections.
// The only allowed link is payments calling verification's fee entry point,
// `verification/fees.js`. On the web page, verification's files and payments'
// files don't import each other either: App.tsx plugs the payment step in.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const functionsDir = fileURLToPath(new URL('../backend/main/src/functions/', import.meta.url));
const webDir = fileURLToPath(new URL('../../web/src/', import.meta.url));

function sourceFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sourceFiles(path);
    return /\.(c|m)?js$/.test(name) ? [path] : [];
  });
}

const rules = [
  {
    module: 'verification',
    forbidden: [
      [/require\(\s*['"]\.\.\/payments(\/|['"])/, 'imports payments'],
      [/['"](payments|fedapayEvents)['"]/, 'names a payment collection'],
      [/fedapay/i, 'mentions FedaPay'],
    ],
  },
  {
    module: 'payments',
    forbidden: [
      // Payments may call verification's fee entry point, and nothing else.
      [/require\(\s*['"]\.\.\/verification\/(?!fees['"])/, 'imports verification beyond its fee entry point'],
      [/require\(\s*['"]\.\.\/verification['"]/, 'imports verification beyond its fee entry point'],
      [/['"](verificationApplications|verificationEvents)['"]/, 'names a verification collection'],
    ],
  },
];

const webRules = [
  {
    files: ['Verification.tsx', 'verification.ts', 'Review.tsx', 'review.ts'],
    forbidden: [
      [/from\s+['"]\.\/(Payment|PaymentConfirmation|payments)['"]/, 'imports payments'],
      [/['"](payments|fedapayEvents)['"]/, 'names a payment collection'],
      [/startPayment|fedapay/i, 'calls payments'],
    ],
  },
  {
    files: ['Payment.tsx', 'PaymentConfirmation.tsx', 'payments.ts'],
    forbidden: [
      [/from\s+['"]\.\/(Verification|verification|Review|review)['"]/, 'imports verification'],
      [/['"](verificationApplications|verificationEvents)['"]/, 'names a verification collection'],
    ],
  },
];

let checked = 0;
const problems = [];
const check = (file, base, forbidden) => {
  checked += 1;
  const source = readFileSync(file, 'utf8');
  for (const [pattern, why] of forbidden) {
    if (pattern.test(source)) problems.push(`${relative(base, file)} ${why}`);
  }
};
for (const { module, forbidden } of rules) {
  const files = sourceFiles(join(functionsDir, module));
  assert.ok(files.length, `no source files found in ${module}/`);
  for (const file of files) check(file, functionsDir, forbidden);
}
for (const { files, forbidden } of webRules) {
  for (const name of files) check(join(webDir, name), webDir, forbidden);
}

assert.deepEqual(problems, [], `Feature boundaries broken:\n${problems.join('\n')}`);
console.log(`Feature boundaries passed: ${checked} files; verification and payments stay independent.`);
