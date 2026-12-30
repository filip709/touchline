// Shared by the deploy and reporter scripts.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { AsentumClient, AsentumWallet } from '@asentum/sdk';

export const RPC = 'https://testnet.asentum.com';

// The testnet answers 502 now and then. Reads are asked again; a send is not,
// as the transaction may have arrived.
const plain = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const reading = (init?.method ?? 'GET') === 'GET' && String(input).startsWith(RPC);
  for (let tries = 1; ; tries++) {
    const res = await plain(input, init);
    if (!reading || tries === 8 || ![502, 503, 504].includes(res.status)) return res;
    await new Promise((resolve) => setTimeout(resolve, 3000 * tries));
  }
};
export const client = new AsentumClient(RPC);
export const file = (path) => new URL('../' + path, import.meta.url);
// The testnet can take well over a minute to include a transaction.
const TIMEOUT = 900_000;

// A key from an environment variable (JSON), or from a git-ignored file that is
// created on first use.
export function loadWallet(envName, path) {
  const saved = process.env[envName] ?? (existsSync(file(path)) ? readFileSync(file(path), 'utf8') : null);
  if (saved) {
    const key = JSON.parse(saved);
    return AsentumWallet.fromSecretKey(client, key.secretKey, key.publicKey);
  }
  const wallet = AsentumWallet.create(client);
  writeFileSync(file(path), JSON.stringify({ secretKey: wallet.secretKeyHex, publicKey: wallet.publicKeyHex }), { mode: 0o600 });
  return wallet;
}

// The testnet sometimes drops a transaction. It is sent again with the same
// nonce, so at most one copy can ever be included. Each copy has a slightly
// different gas limit: the node refuses an exact repeat as a duplicate.
const RESEND_AFTER = 120_000;

// Testnet nodes can be minutes apart, and one that is behind reports an old
// nonce: a transaction with it is never included. So the highest of a few
// answers is used, and never one this process has already used.
let next = 0n;
async function freshNonce(wallet) {
  let nonce = next;
  for (let i = 0; i < 4; i++) {
    const seen = await wallet.getNonce().catch(() => 0n);
    if (seen > nonce) nonce = seen;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return nonce;
}

export async function call(wallet, label, request) {
  let nonce = await freshNonce(wallet);
  const sent = [];
  let refused;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      sent.push(await wallet.sendCall({ ...request, nonce, gasLimit: 2_000_000n + BigInt(attempt) }));
    } catch (err) {
      // An earlier copy may have been included meanwhile.
      const behind = !sent.length && /stale nonce: account is at (\d+)/.exec(err.message);
      if (behind) {
        nonce = BigInt(behind[1]);
        continue;
      }
      if (!sent.length) throw err;
      refused = err;
    }
    const until = Date.now() + RESEND_AFTER;
    while (Date.now() < until) {
      for (const tx of sent) {
        const receipt = await client.getReceipt(tx.hash).catch(() => null);
        if (!receipt) continue;
        next = nonce + 1n;
        if (!receipt.success) throw new Error(`${label} failed: ${receipt.error}`);
        console.log(`${label}: ok`);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    console.log(`${label}: not in a block yet, sending again`);
  }
  throw refused ?? new Error(`${label}: not confirmed, check before trying again`);
}

export async function deploy(wallet, name, source) {
  const nonce = await freshNonce(wallet);
  const contract = await wallet.deploy({ source, nonce });
  await contract.waitForDeploy(TIMEOUT);
  next = nonce + 1n;
  console.log(`${name} deployed at ${contract.address}`);
  return contract.address;
}
