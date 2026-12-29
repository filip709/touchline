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

export async function done(label, tx) {
  const receipt = await tx.wait(TIMEOUT);
  if (!receipt.success) throw new Error(`${label} failed: ${receipt.error}`);
  console.log(`${label}: ok`);
}

export async function deploy(wallet, name, source) {
  const contract = await wallet.deploy(source);
  await contract.waitForDeploy(TIMEOUT);
  console.log(`${name} deployed at ${contract.address}`);
  return contract.address;
}
