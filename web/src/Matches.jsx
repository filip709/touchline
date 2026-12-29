import { useState } from 'react';
import { MARKET_NAMES, formatOdds, formatTime, pickName } from './format';

// Odds older than this take no bets, as in the contract.
export const bettable = (match, info) => match.state === 'open' && Date.now() < Number(match.start) && Date.now() - Number(match.updated) <= Number(info.maxAge);

function Market({ match, market, slip, toggle }) {
  const offer = match.markets[market];
  if (!offer) return null;
  // Home, draw, away reads better than the contract's order.
  const order = market === 'ml' && offer.odds.length === 3 ? [0, 2, 1] : offer.odds.map((_, i) => i);
  return (
    <div className="market">
      {order.map((pick) => {
        const chosen = slip.some((l) => l.match === match.id && l.market === market && l.pick === pick);
        return (
          <button key={pick} className={chosen ? 'odd on' : 'odd'} aria-pressed={chosen} onClick={() => toggle({ match: match.id, market, pick, odds: offer.odds[pick], line: offer.line })}>
            <span>{pickName({ ...match, market, pick, line: offer.line })}</span>
            <b>{formatOdds(offer.odds[pick])}</b>
          </button>
        );
      })}
    </div>
  );
}

export default function Matches({ book, slip, toggle }) {
  const [league, setLeague] = useState('All');
  const [opened, setOpened] = useState('');
  const open = book.matches.filter((m) => bettable(m, book.info)).sort((a, b) => Number(a.start) - Number(b.start));
  const leagues = ['All', ...new Set(open.map((m) => m.league))];
  const shown = open.filter((m) => league === 'All' || m.league === league);
  return (
    <>
      {leagues.length > 2 && (
        <div className="chips">
          {leagues.map((name) => (
            <button key={name} className={name === league ? 'chip on' : 'chip'} onClick={() => setLeague(name)}>{name}</button>
          ))}
        </div>
      )}
      {!open.length && <p className="card muted">No matches are open for betting right now.</p>}
      {shown.map((match) => (
        <article key={match.id} className="card match">
          <div className="row muted small">
            <span>{match.league}</span>
            <span>{formatTime(match.start)}</span>
          </div>
          <h2>{match.home} <span className="muted">v</span> {match.away}</h2>
          <Market match={match} market="ml" slip={slip} toggle={toggle} />
          {opened === match.id && ['tot', 'spr'].map((m) => match.markets[m] && (
            <div key={m}>
              <p className="muted small">{MARKET_NAMES[m]}</p>
              <Market match={match} market={m} slip={slip} toggle={toggle} />
            </div>
          ))}
          {(match.markets.tot || match.markets.spr) && (
            <button className="link small" onClick={() => setOpened(opened === match.id ? '' : match.id)}>{opened === match.id ? 'Fewer markets' : 'More markets'}</button>
          )}
        </article>
      ))}
    </>
  );
}
