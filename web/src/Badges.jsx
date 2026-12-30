import { useEffect, useState } from 'react';
import { BOOK, BADGE_CONTRACT } from './config';

// The same list and rules as contracts/badges.js.
const BADGES = [
  { name: 'Kickoff', how: 'Place a bet', earned: (s) => s.bets >= 1 },
  { name: 'First win', how: 'Win a bet', earned: (s) => s.wins >= 1 },
  { name: 'Treble', how: 'Win a parlay with 3 or more legs', earned: (s) => s.bestParlay >= 3 },
  { name: 'Long shot', how: 'Win at combined odds of 5.00 or more', earned: (s) => s.bestOdds >= 5000 },
  { name: 'All-rounder', how: 'Bet on soccer and basketball', earned: (s) => s.sports.length >= 2 },
  { name: 'Regular', how: 'Bet on 7 different days', earned: (s) => s.days >= 7 },
];

export default function Badges({ book }) {
  const [mine, setMine] = useState(null);
  const { client, account } = book;

  useEffect(() => {
    setMine(null);
    if (!account) return;
    let current = true;
    Promise.all([client.view(BOOK, 'stats', [account]), client.view(BADGE_CONTRACT, 'badgesOf', [account])])
      .then(([stats, numbers]) => current && setMine({ stats, numbers }))
      .catch(() => {});
    return () => { current = false; };
  }, [client, account, book.bets]);

  return (
    <div className="card">
      {mine && (
        <p className="muted">{mine.stats.wins} won, {mine.stats.losses} lost, on {mine.stats.days} {mine.stats.days === 1 ? 'day' : 'days'}.</p>
      )}
      <div className="badges">
        {BADGES.map((badge, k) => {
          const number = mine?.numbers[k];
          const ready = mine && !number && badge.earned(mine.stats);
          return (
            <div key={badge.name} className={number ? 'badge on' : 'badge'}>
              <b>{badge.name}</b>
              <span className="muted small">{badge.how}</span>
              {number ? <span className="small">Yours, #{number}</span> : ready ? (
                <button className="chip on" disabled={book.status.busy} onClick={() => book.send(`Claim ${badge.name}`, BADGE_CONTRACT, 'claim', [String(k)])}>Claim</button>
              ) : <span className="muted small">Locked</span>}
            </div>
          );
        })}
      </div>
      <p className="muted small">Badges are NFTs that cannot be sent or sold. None depends on how much you stake.</p>
      {!account && <button className="primary" onClick={book.openConnect}>Connect wallet</button>}
    </div>
  );
}
