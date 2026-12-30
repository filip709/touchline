import { useCallback, useEffect, useState } from 'react';
import { toAse1 } from '@asentum/connect';
import { BOOK, TEAMS } from './config';

// The most wallets read, so that a crowd cannot stall the page.
const READ = 300;
const short = (wallet) => `${toAse1(wallet).slice(0, 8)}…${toAse1(wallet).slice(-4)}`;
const units = (n) => `${n > 0 ? '+' : ''}${(n / 1000).toFixed(2)}`;
const team = (address) => TEAMS.find((t) => t.address === address)?.symbol ?? '—';

/** Wallets that chose to be listed, and their token teams. */
export default function Leaderboard({ book }) {
  const { client, account } = book;
  const [rows, setRows] = useState(null);
  const [picked, setPicked] = useState('');

  const refresh = useCallback(async () => {
    try {
      const all = [];
      let total = 1;
      while (all.length < Math.min(total, READ)) {
        const page = await client.view(BOOK, 'leaderboard', [String(all.length)]);
        total = page.total;
        if (!page.list.length) break;
        all.push(...page.list);
      }
      setRows(all.sort((a, b) => b.units - a.units || b.wins - a.wins));
    } catch {
      // The next round tries again.
    }
  }, [client]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 30_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const mine = rows?.find((r) => r.wallet === account);
  const chosen = picked || mine?.team || TEAMS[0].address;
  const standings = TEAMS.map((t) => {
    const members = (rows ?? []).filter((r) => r.team === t.address);
    return { ...t, members: members.length, units: members.reduce((sum, r) => sum + r.units, 0) };
  }).sort((a, b) => b.units - a.units);

  const act = (label, method, args) => async () => {
    if (await book.send(label, BOOK, method, args)) await refresh();
  };

  return (
    <>
      <div className="card">
        <b>Teams</b>
        <table>
          <thead><tr><th scope="col">Team</th><th scope="col">Players</th><th scope="col">Units</th></tr></thead>
          <tbody>
            {standings.map((t) => <tr key={t.address}><th scope="row">{t.symbol}</th><td>{t.members}</td><td>{units(t.units)}</td></tr>)}
          </tbody>
        </table>
      </div>
      <div className="card">
        <b>Players</b>
        <table>
          <thead><tr><th scope="col">#</th><th scope="col">Wallet</th><th scope="col">Won–lost</th><th scope="col">Units</th><th scope="col">Team</th></tr></thead>
          <tbody>
            {rows?.slice(0, 25).map((r, i) => (
              <tr key={r.wallet} className={r.wallet === account ? 'mine' : ''}>
                <td>{i + 1}</td>
                <th scope="row">{r.wallet === account ? 'You' : short(r.wallet)}</th>
                <td>{r.wins}–{r.losses}</td>
                <td>{units(r.units)}</td>
                <td>{team(r.team)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows && !rows.length && <p className="muted">Nobody is listed yet.</p>}
        <p className="muted small">Units count every settled bet as a stake of 1, so the amount you bet never matters.</p>
        {!account ? <button className="primary" onClick={book.openConnect}>Connect wallet to join</button> : !book.bets.length ? (
          <p className="muted small">Place a bet and you can join.</p>
        ) : (
          <>
            <label className="row">
              <span>Your team</span>
              <select value={chosen} onChange={(e) => setPicked(e.target.value)}>
                {TEAMS.map((t) => <option key={t.address} value={t.address}>{t.symbol}</option>)}
              </select>
            </label>
            {!mine ? (
              <button className="primary" disabled={book.status.busy} onClick={act('Join leaderboard', 'join', [chosen])}>Show me on the leaderboard</button>
            ) : (
              <>
                {chosen !== mine.team && <button className="primary" disabled={book.status.busy} onClick={act('Change team', 'join', [chosen])}>Change team</button>}
                <button className="chip" disabled={book.status.busy} onClick={act('Leave leaderboard', 'leave', [])}>Leave the leaderboard</button>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}
