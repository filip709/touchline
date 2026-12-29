import { useCallback, useEffect, useRef, useState } from 'react';
import { useAsentum, useWallet, ase1ToHex } from '@asentum/connect';
import { BOOK } from './config';

// Testnet blocks can be slow; the library's one-minute default gives up too early.
const WAIT_MS = 5 * 60_000;
const IDLE = { kind: '', title: '', text: '', hash: '', busy: false };
// The most matches read, newest first: older ones are long finished.
const READ = 200;

async function pages(client, method, args, total, from = 0) {
  const all = [];
  for (let start = from; start < total; start += 50) all.push(...(await client.view(BOOK, method, [...args, String(start)])));
  return all;
}

/** Reads the book and the wallet's bets, and sends transactions. */
export function useBook() {
  const client = useAsentum();
  const { address, connected, openConnect } = useWallet();
  const account = address ? (ase1ToHex(address) ?? address.toLowerCase()) : null;
  const [data, setData] = useState({ info: null, matches: [], bets: [], ase: 0n, account: null });
  const [status, setStatus] = useState(IDLE);
  const [readError, setReadError] = useState('');
  // The testnet server now and then fails a read that works on the next try.
  const misses = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const info = await client.view(BOOK, 'info');
      const matches = await pages(client, 'matches', [], info.matches, Math.max(0, info.matches - READ));
      let bets = [];
      let ase = 0n;
      if (account) {
        const count = await client.view(BOOK, 'betCount', [account]);
        bets = (await pages(client, 'betsOf', [account], count, Math.max(0, count - 100))).reverse();
        ase = BigInt(await client.balanceOf(account));
      }
      setData({ info, matches, bets, ase, account });
      misses.current = 0;
      setReadError('');
    } catch (err) {
      misses.current += 1;
      if (misses.current >= 3) setReadError('The testnet is not answering properly, retrying: ' + err.message);
    }
  }, [client, account]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 15_000);
    return () => clearInterval(timer);
  }, [refresh]);

  /** Sends one transaction and reports on it. Resolves true when it succeeded. */
  async function send(label, to, method, args = [], value = 0n) {
    if (!connected) {
      openConnect();
      return false;
    }
    let hash = '';
    try {
      setStatus({ kind: 'wait', title: label, text: 'Confirm in your wallet.', hash, busy: true });
      hash = await client.call(to, method, args, String(value));
      setStatus({ kind: 'wait', title: label, text: 'Sent. Waiting for a block, which can take a few minutes.', hash, busy: true });
      let receipt;
      try {
        receipt = await client.waitReceipt(hash, WAIT_MS);
      } catch {
        // Not a failure: the transaction is out and can still land.
        setStatus({ kind: 'error', title: `${label}: not confirmed yet`, text: 'It may still go through, so check before you try again.', hash, busy: false });
        return false;
      }
      if (!receipt.success) throw new Error(receipt.error || 'The transaction was reverted.');
      setStatus({ kind: 'ok', title: `${label}: done`, text: '', hash, busy: false });
      await refresh();
      return true;
    } catch (err) {
      setStatus({ kind: 'error', title: `${label} failed`, text: err.message, hash, busy: false });
      await refresh();
      return false;
    }
  }

  // Hides the message. A running transaction stays busy.
  const dismiss = useCallback(() => setStatus((last) => ({ ...IDLE, busy: last.busy })), []);
  // A wallet's bets are never shown under another wallet.
  const mine = data.account === account ? data : { ...data, bets: [], ase: 0n };

  return { client, account, connected, openConnect, ...mine, status, readError, send, dismiss };
}
