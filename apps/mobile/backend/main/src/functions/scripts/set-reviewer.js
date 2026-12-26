/**
 * Gives or removes the `reviewer` claim on a LaZone account, which opens the
 * reviewer pages (/review). Dry-run by default; --apply is required to write.
 * Uses Application Default Credentials.
 * Example: node scripts/set-reviewer.js --project=PROJECT_ID --uid=UID --apply
 *          node scripts/set-reviewer.js --project=PROJECT_ID --uid=UID --remove --apply
 *
 * A removed claim keeps working until the current ID token expires (an hour at
 * most); signing out everywhere is forced so no new one is issued before that.
 */
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

async function run() {
  const args = process.argv.slice(2);
  const value = name => (args.find(arg => arg.startsWith(`--${name}=`)) || '').split('=')[1];
  const projectId = value('project');
  const uid = value('uid');
  if (!projectId || !uid) throw new Error('Pass --project=PROJECT_ID and --uid=UID.');
  const remove = args.includes('--remove');
  const apply = args.includes('--apply');

  const auth = getAuth(initializeApp({ projectId, credential: applicationDefault() }));
  const user = await auth.getUser(uid);
  const claims = { ...user.customClaims };
  if (remove) delete claims.reviewer;
  else claims.reviewer = true;
  console.log(`${projectId}: ${uid} is ${user.customClaims?.reviewer === true ? '' : 'not '}a reviewer; will ${remove ? 'remove' : 'give'} the claim.`);
  if (!apply) {
    console.log('No writes made. Add --apply to write.');
    return;
  }
  await auth.setCustomUserClaims(uid, claims); // replaces all claims, so the others are kept above
  if (remove) await auth.revokeRefreshTokens(uid);
  console.log('Done.');
}

run().catch(error => {
  console.error(error.message);
  process.exit(1);
});
