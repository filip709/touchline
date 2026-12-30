// Makes a new reporter key. The key goes to stdout, so that it can be piped
// straight into a secret without being shown; the address goes to stderr.
//
//   node scripts/keygen.mjs | gh secret set REPORTER_KEY
import { AsentumWallet } from '@asentum/sdk';
import { client } from './chain.mjs';

const wallet = AsentumWallet.create(client);
process.stdout.write(JSON.stringify({ secretKey: wallet.secretKeyHex, publicKey: wallet.publicKeyHex }));
console.error(`\nReporter address: ${wallet.address}`);
