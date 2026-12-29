import { useState } from 'react';
import { BOOK } from './config';
import { formatAse, formatOdds, parseAmount, payoutOf, pickName, MARKET_NAMES } from './format';
import { bettable } from './Matches';

/** The bet being built. One leg is a single, more are a parlay. */
export default function Slip({ book, slip, setSlip }) {
  const [input, setInput] = useState('');
  const { info } = book;
  // Each leg with the match and price as they are now.
  const legs = slip.map((leg) => {
    const match = book.matches.find((m) => m.id === leg.match);
    const offer = match?.markets[leg.market];
    const open = Boolean(offer) && bettable(match, info);
    const now = open ? offer.odds[leg.pick] : null;
    const moved = open && (now !== leg.odds || offer.line !== leg.line);
    return { ...leg, ...(match && { home: match.home, away: match.away, sport: match.sport }), open, moved, now, nowLine: offer?.line };
  });
  const stake = parseAmount(input);
  const total = legs.length ? Number(payoutOf(1000n, legs.map((l) => l.odds))) : 0;
  const pays = stake ? payoutOf(stake, legs.map((l) => l.odds)) : 0n;

  const maxProfit = (BigInt(info.bank) * BigInt(info.maxBetBps)) / 10_000n;
  const free = BigInt(info.bank) - BigInt(info.reserved);
  const limit = maxProfit < free ? maxProfit : free;
  let problem = '';
  if (info.paused) problem = 'Betting is paused.';
  else if (legs.some((l) => !l.open)) problem = 'A match in your slip has closed. Remove it.';
  else if (legs.some((l) => l.moved)) problem = 'Odds moved. Accept the new ones to continue.';
  else if (legs.length > 8) problem = 'A parlay can have 8 legs at most.';
  else if (total > 1_000_000) problem = 'Combined odds can be 1000 at most.';
  else if (stake !== null && stake < BigInt(info.minStake)) problem = `The smallest stake is ${formatAse(info.minStake)} ASE.`;
  else if (stake && pays - stake > limit) problem = `The house can only cover a win of ${formatAse(limit, 2)} ASE on this bet.`;
  else if (stake && book.connected && stake > book.ase) problem = 'Not enough ASE in your wallet.';

  const accept = () => setSlip(legs.filter((l) => l.open).map((l) => ({ match: l.match, market: l.market, pick: l.pick, odds: l.now, line: l.nowLine })));

  async function place() {
    const asked = legs.map(({ match, market, pick, odds, line }) => ({ match, market, pick, odds, line }));
    if (await book.send('Bet', BOOK, 'bet', [JSON.stringify(asked)], stake)) {
      setSlip([]);
      setInput('');
    }
  }

  return (
    <aside className="card slip">
      <div className="row">
        <b>{legs.length > 1 ? `Parlay, ${legs.length} legs` : 'Bet slip'}</b>
        {legs.length > 0 && <button className="link small" onClick={() => setSlip([])}>Clear</button>}
      </div>
      {!legs.length && <p className="muted small">Pick odds to start. Picks from two or more matches make a parlay.</p>}
      {legs.map((leg) => (
        <div key={leg.match} className="leg">
          <div>
            <b>{leg.home ? pickName(leg) : 'Closed match'}</b>
            <span className="muted small">{MARKET_NAMES[leg.market]} · {leg.home} v {leg.away}</span>
            {leg.moved && <span className="danger small">Now {pickName({ ...leg, line: leg.nowLine })} at {formatOdds(leg.now)}</span>}
          </div>
          <b>{formatOdds(leg.odds)}</b>
          <button className="close" aria-label="Remove" onClick={() => setSlip(slip.filter((l) => l.match !== leg.match))}>×</button>
        </div>
      ))}
      {legs.length > 0 && (
        <>
          <label className="field">
            <span className="muted small">Stake in test ASE{book.connected ? ` (you have ${formatAse(book.ase, 2)})` : ''}</span>
            <input inputMode="decimal" placeholder="0" value={input} onChange={(e) => setInput(e.target.value)} />
          </label>
          <div className="row"><span className="muted">Odds</span><b>{formatOdds(total)}</b></div>
          <div className="row"><span className="muted">Pays if it wins</span><b>{formatAse(pays)} ASE</b></div>
          {problem && <p className="danger small">{problem}</p>}
          {legs.some((l) => l.moved) ? (
            <button className="primary" onClick={accept}>Accept new odds</button>
          ) : !book.connected ? (
            <button className="primary" onClick={book.openConnect}>Connect wallet</button>
          ) : (
            <button className="primary" disabled={!stake || Boolean(problem) || book.status.busy} onClick={place}>Place bet</button>
          )}
        </>
      )}
    </aside>
  );
}
