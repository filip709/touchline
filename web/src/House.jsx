import { useEffect, useState } from 'react';
import { toAse1 } from '@asentum/connect';
import { BOOK, OLD_BOOKS } from './config';
import { formatAse, parseAmount } from './format';

/** An earlier bank that still holds ASE, shown to the owner only. */
function OldBank({ book, address }) {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let current = true;
    const read = () => book.client.view(address, 'info').then((i) => current && setInfo(i)).catch(() => {});
    read();
    const timer = setInterval(read, 15_000);
    return () => { current = false; clearInterval(timer); };
  }, [book.client, address]);
  const free = info ? BigInt(info.bank) - BigInt(info.reserved) : 0n;
  if (!free || book.account !== info.owner) return null;
  return (
    <div className="card">
      <b>Earlier house bank</b>
      <p className="muted small">The site no longer takes bets there. This sends what is free to your wallet.</p>
      <button className="primary" disabled={book.status.busy} onClick={() => book.send('Withdraw from the earlier bank', address, 'withdraw', [String(free)])}>
        Withdraw {formatAse(free, 2)} ASE
      </button>
    </div>
  );
}

/** The house bank, with fund and withdraw for the owner. */
export default function House({ book }) {
  const [input, setInput] = useState('');
  const { info, account } = book;
  const amount = parseAmount(input);
  const free = BigInt(info.bank) - BigInt(info.reserved);
  const admin = account === info.owner || account === info.admin;
  const act = (label, method, args, value) => async () => {
    if (await book.send(label, BOOK, method, args, value)) setInput('');
  };
  return (
    <>
    <div className="card">
      <b>House bank</b>
      <p className="muted small">The bank takes the other side of every bet. Money promised to open bets cannot be withdrawn.</p>
      <div className="row"><span className="muted">Bank</span><b>{formatAse(info.bank, 2)} ASE</b></div>
      <div className="row"><span className="muted">Promised to open bets</span><b>{formatAse(info.reserved, 2)} ASE</b></div>
      <div className="row"><span className="muted">Open bets</span><b>{info.open}</b></div>
      <p className="muted small">Results are reported by {info.reporter ? toAse1(info.reporter) : 'nobody yet'}. That wallet and the admins are trusted to report them honestly. A score can be corrected for {Number(info.dispute) / 60000} minutes before it pays out.</p>
      {admin && (
        <>
          <label className="field">
            <span className="muted small">ASE to add or take out</span>
            <input inputMode="decimal" placeholder="0" value={input} onChange={(e) => setInput(e.target.value)} />
          </label>
          <button className="primary" disabled={!amount || book.status.busy} onClick={act('Fund the bank', 'fund', [], amount)}>Add to the bank</button>
          <button className="chip" disabled={!amount || amount > free || book.status.busy} onClick={act('Withdraw', 'withdraw', [String(amount)])}>Withdraw to the owner</button>
        </>
      )}
    </div>
    {OLD_BOOKS.map((address) => <OldBank key={address} book={book} address={address} />)}
    </>
  );
}
