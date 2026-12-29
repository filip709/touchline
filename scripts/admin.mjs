// Settings, sent from the deployer key.
//
//   node scripts/admin.mjs setReporter <0x address>
//   node scripts/admin.mjs setLimit maxBetBps 500
//   node scripts/admin.mjs setPaused 1
import { readFileSync } from 'node:fs';
import { toHexAddress } from '@asentum/sdk';
import { done, file, loadWallet } from './chain.mjs';

const { book } = JSON.parse(readFileSync(file('web/src/deployment.json')));
const [method, ...args] = process.argv.slice(2);
if (method === 'setReporter') args[0] = toHexAddress(args[0]);
const wallet = loadWallet('DEPLOYER_KEY', '.deployer.json');
await done(method, await wallet.sendCall({ to: book, method, args }));
