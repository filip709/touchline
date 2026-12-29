import { useState } from 'react';
import { ConnectButton } from '@asentum/connect';
import { BRAND, BOOK } from './config';
import { useBook } from './useBook';
import Matches from './Matches';
import Slip from './Slip';
import MyBets from './MyBets';
import Badges from './Badges';
import Leaderboard from './Leaderboard';
import House from './House';
import Toast from './Toast';

const TABS = ['Matches', 'My bets', 'Badges', 'Leaderboard', 'House'];

function Book() {
  const book = useBook();
  const [tab, setTab] = useState('Matches');
  const [slip, setSlip] = useState([]);
  // Tapping the chosen pick removes it; another pick on the match replaces it.
  const toggle = (leg) => setSlip((now) => {
    const same = now.find((l) => l.match === leg.match);
    const others = now.filter((l) => l.match !== leg.match);
    return same && same.market === leg.market && same.pick === leg.pick ? others : [...others, leg];
  });

  return (
    <>
      <nav>
        {TABS.map((name) => <button key={name} className={name === tab ? 'tab on' : 'tab'} onClick={() => setTab(name)}>{name}</button>)}
      </nav>
      {book.readError && <p className="danger">{book.readError}</p>}
      {!book.info ? <p className="card muted">Loading…</p> : (
        <div className={tab === 'Matches' ? 'columns' : ''}>
          <section>
            {tab === 'Matches' && <Matches book={book} slip={slip} toggle={toggle} />}
            {tab === 'My bets' && <MyBets book={book} />}
            {tab === 'Badges' && <Badges book={book} />}
            {tab === 'Leaderboard' && <Leaderboard book={book} />}
            {tab === 'House' && <House book={book} />}
          </section>
          {tab === 'Matches' && <Slip book={book} slip={slip} setSlip={setSlip} />}
        </div>
      )}
      <Toast status={book.status} onClose={book.dismiss} />
    </>
  );
}

// The logo: a pitch corner.
function Mark() {
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
      <path d="M6 4V34H36" stroke="var(--text)" strokeWidth="3" fill="none" />
      <path d="M6 18A16 16 0 0 1 22 34" stroke="var(--accent)" strokeWidth="3" fill="none" />
      <circle cx="27" cy="13" r="5" fill="var(--accent)" />
    </svg>
  );
}

export default function App() {
  return (
    <main>
      <header>
        <div className="brand">
          <Mark />
          <div>
            <h1>{BRAND.name}</h1>
            <span className="muted">{BRAND.tagline}</span>
          </div>
        </div>
        <ConnectButton bg={BRAND.colors.accent} color={BRAND.colors.onAccent} radius={999} />
      </header>
      {BOOK ? <Book /> : <p className="card">The contracts are not deployed yet.</p>}
      <p className="muted small center">Testnet only. Test ASE has no value, and nothing here is real-money betting.</p>
    </main>
  );
}
