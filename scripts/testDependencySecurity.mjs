import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { once } from 'node:events';

// Resolve through the actual consumers: a passing root-level import alone would
// not prove that Firebase/Metro received the patched transitive packages.
const mobile = createRequire(new URL('../apps/mobile/package.json', import.meta.url));
const firebase = createRequire(mobile.resolve('firebase/app'));
const database = createRequire(firebase.resolve('@firebase/database'));
const faye = createRequire(database.resolve('faye-websocket'));
const native = createRequire(mobile.resolve('react-native/package.json'));
const expo = createRequire(mobile.resolve('expo/package.json'));
const cli = createRequire(expo.resolve('@expo/cli/package.json'));
const spawn = createRequire(cli.resolve('@expo/spawn-async'));
const glob = createRequire(cli.resolve('glob'));

function patched(version, major, minor, patch) {
  const [a, b, c] = version.split('.').map(Number);
  assert.equal(a, major, 'do not silently change a consumer to a different major');
  assert.ok(b > minor || (b === minor && c >= patch), `${version} is below the patched release`);
}
patched(spawn('cross-spawn/package.json').version, 7, 1, 1);
patched(glob('minimatch/package.json').version, 11, 0, 7);
patched(faye('websocket-driver/package.json').version, 0, 8, 3);
patched(native('ws/package.json').version, 7, 5, 14);
patched(cli('ws/package.json').version, 8, 23, 0);

const args = ['argument with spaces', 'quote"value', 'literal&value', 'literal;value'];
const child = spawn('cross-spawn').sync(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(process.argv.slice(1)))', ...args], { encoding: 'utf8', shell: false });
assert.equal(child.status, 0, child.stderr);
assert.deepEqual(JSON.parse(child.stdout), args);
const { minimatch } = glob('minimatch');
assert.equal(minimatch('src/provider.ts', 'src/**/*.ts'), true);
assert.equal(minimatch('src/.private.ts', 'src/**/*.ts'), false);

// Both supported ws release lines must interoperate with Firebase's faye client
// and websocket-driver 0.8 (RFC 6455; obsolete draft protocols are not used).
for (const consumer of [native, cli]) {
  const WS = consumer('ws');
  const server = new WS.Server({ host: '127.0.0.1', port: 0 });
  const listening = once(server, 'listening');
  await listening;
  let client;
  let timer;
  try {
    await new Promise((resolve, reject) => {
      let text = false, binary = false, pong = false;
      const finish = () => { if (text && binary && pong) client.close(1000, 'verified'); };
      timer = setTimeout(() => reject(new Error('WebSocket compatibility timeout')), 15000);
      server.on('error', reject);
      server.on('connection', socket => {
        socket.on('error', reject);
        socket.on('message', (data, isBinary) => socket.send(data, { binary: isBinary ?? Buffer.isBuffer(data) }));
        socket.on('pong', () => { pong = true; finish(); });
        socket.ping('health');
      });
      client = new (database('faye-websocket').Client)(`ws://127.0.0.1:${server.address().port}`);
      client.on('open', () => {
        client.send('LaZone — bonjour');
        client.send(Buffer.from([0, 1, 127, 255]));
      });
      client.on('message', event => {
        try {
          if (typeof event.data === 'string') { assert.equal(event.data, 'LaZone — bonjour'); text = true; }
          else { assert.deepEqual(Buffer.from(event.data), Buffer.from([0, 1, 127, 255])); binary = true; }
          finish();
        } catch (error) { reject(error); }
      });
      client.on('error', reject);
      client.on('close', event => {
        try { assert.ok(text && binary && pong); assert.equal(event.code, 1000); resolve(); }
        catch (error) { reject(error); }
      });
    });
  } finally {
    clearTimeout(timer);
    client?.close();
    for (const socket of server.clients) socket.terminate();
    await new Promise(resolve => server.close(resolve));
  }
}
console.log('Patched dependency checks passed: consumer resolution, spawn arguments, glob matching, Firebase WebSocket text/binary/ping/close against ws 7 and 8.');
