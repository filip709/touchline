import { BOOK } from './config';
import { formatAse, formatOdds, formatTime, pickName, MARKET_NAMES } from './format';

const LABEL = { won: 'Won', lost: 'Lost', void: 'Refunded' };

export default function MyBets({ book }) {
  if (!book.account) return <div className="card"><button className="primary" onClick={book.openConnect}>Connect wallet to see your bets</button></div>;
  if (!book.bets.length) return <p className="card muted">You have not placed a bet yet.</p>;
  return book.bets.map((bet) => {
    const ready = bet.status === 'open' && (bet.legs.some((l) => l.result === 'lost') || bet.legs.every((l) => l.result !== 'pending'));
    return (
      <article key={bet.id} className={`card bet ${bet.status}`}>
        <div className="row">
          <b>{bet.legs.length > 1 ? `Parlay, ${bet.legs.length} legs` : 'Single'} at {formatOdds(bet.odds)}</b>
          <span className="tag">{LABEL[bet.status] ?? (ready ? 'Ready to settle' : 'Open')}</span>
        </div>
        {bet.legs.map((leg) => (
          <div key={leg.match} className="leg">
            <div>
              <b>{pickName(leg)}</b>
              <span className="muted small">{MARKET_NAMES[leg.market]} · {leg.home} v {leg.away} · {leg.score ? leg.score.join('–') : formatTime(leg.start)}</span>
            </div>
            <span className={`small ${leg.result}`}>{leg.result === 'pending' ? formatOdds(leg.odds) : leg.result}</span>
          </div>
        ))}
        <div className="row muted small">
          <span>Staked {formatAse(bet.stake)} ASE</span>
          <span>{bet.status === 'open' ? `Pays ${formatAse(bet.payout)} ASE` : `Paid ${formatAse(bet.paid)} ASE`}</span>
        </div>
        {ready && <button className="primary" disabled={book.status.busy} onClick={() => book.send('Settle bet', BOOK, 'settle', [bet.id])}>Settle</button>}
      </article>
    );
  });
}
