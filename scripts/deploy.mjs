// Deploys the sportsbook and badge contracts and writes their addresses into
// web/src/deployment.json. The deployer key stays in .deployer.json.
//
// OWNER=<address> is the wallet that may withdraw the house bank; it has every
// admin power too. BANK=<ASE> pays that much into the bank from the deployer.
import { readFileSync, writeFileSync } from 'node:fs';
import { formatAse, parseAse, toHexAddress } from '@asentum/sdk';
import { client, deploy, done, file, loadWallet } from './chain.mjs';

const wallet = loadWallet('DEPLOYER_KEY', '.deployer.json');
// Testnet nodes can be minutes apart, so a new balance may not show at once.
let balance = await wallet.getBalance();
for (let tries = 0; balance === 0n && tries < 10; tries++) {
  await new Promise((resolve) => setTimeout(resolve, 6000));
  balance = await wallet.getBalance();
}
console.log(`Deployer ${wallet.address} holds ${formatAse(balance)} ASE`);
if (balance === 0n) {
  console.log('Send it some test ASE, then run this again.');
  process.exit(1);
}

const saved = JSON.parse(readFileSync(file('web/src/deployment.json')));
const next = { ...saved };
const save = () => writeFileSync(file('web/src/deployment.json'), JSON.stringify(next, null, 2) + '\n');
const read = (name, replace) =>
  Object.entries(replace).reduce((source, [from, to]) => source.replace(from, to), readFileSync(file(`contracts/${name}.js`), 'utf8'));
// Anything already deployed from the same source is kept, so this can be re-run.
async function ensure(key, source) {
  if (next[key] && (await client.getContractSource(next[key])) === source) return;
  next[key] = toHexAddress(await deploy(wallet, key, source));
  save();
}

const admin = toHexAddress(wallet.address);
const owner = process.env.OWNER ? toHexAddress(process.env.OWNER) : (next.owner ?? admin);
next.owner = owner;
await ensure('book', read('book', {
  __OWNER__: owner,
  __ADMIN__: admin,
  __DISPUTE_MS__: process.env.DISPUTE_MS ?? String(60 * 60_000),
  __VOID_MS__: String(72 * 3_600_000),
}));
await ensure('badges', read('badges', { __BOOK__: next.book }));

if (process.env.BANK) {
  await done('fund', await wallet.sendCall({ to: next.book, method: 'fund', args: [], value: parseAse(process.env.BANK) }));
}
console.log('Saved addresses.');
