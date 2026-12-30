// Badge NFTs. A wallet can claim each once, when the book's record says it was
// earned. They cannot be moved: there is no transfer or approve method.
// None of them depends on how much was staked.
const BOOK = '__BOOK__';
const BADGES = [
  { name: 'Kickoff', how: 'Place a bet', earned: (s) => s.bets >= 1 },
  { name: 'First win', how: 'Win a bet', earned: (s) => s.wins >= 1 },
  { name: 'Treble', how: 'Win a parlay with 3 or more legs', earned: (s) => s.bestParlay >= 3 },
  { name: 'Long shot', how: 'Win at combined odds of 5.00 or more', earned: (s) => s.bestOdds >= 5000 },
  { name: 'All-rounder', how: 'Bet on soccer and basketball', earned: (s) => s.sports.length >= 2 },
  { name: 'Regular', how: 'Bet on 7 different days', earned: (s) => s.days >= 7 },
];
const ZERO = '0x0000000000000000000000000000000000000000';

function addr(value) {
  assert(typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value), 'bad address');
  return value.toLowerCase();
}
function token(id) {
  const saved = storage.get('token:' + String(id));
  assert(saved, 'no such badge');
  return JSON.parse(saved);
}

({
  claim(kind) {
    assert(msg.value === 0n, 'do not send ASE');
    assert(typeof kind === 'string' && /^[0-5]$/.test(kind), 'no such badge');
    const k = Number(kind);
    assert(BADGES[k].earned(E(BOOK).stats(msg.sender)), 'not earned yet');
    const owned = 'owned:' + msg.sender + ':' + k;
    assert(!storage.has(owned), 'already claimed');
    const id = Number(storage.get('supply') || '0') + 1;
    const number = Number(storage.get('count:' + k) || '0') + 1;
    storage.set('supply', id);
    storage.set('count:' + k, number);
    storage.set('token:' + id, JSON.stringify({ owner: msg.sender, number, kind: k }));
    storage.set(owned, id);
    storage.set('held:' + msg.sender, Number(storage.get('held:' + msg.sender) || '0') + 1);
    emit('Transfer', { from: ZERO, to: msg.sender, tokenId: String(id) });
    return String(id);
  },
  // For each badge, the wallet's number ("Kickoff #14"), or 0.
  badgesOf(owner) {
    const who = addr(owner);
    return BADGES.map((_, k) => {
      const id = storage.get('owned:' + who + ':' + k);
      return id ? token(id).number : 0;
    });
  },
  name() {
    return 'Touchline Badges';
  },
  symbol() {
    return 'TOUCH';
  },
  totalSupply() {
    return storage.get('supply') || '0';
  },
  ownerOf(id) {
    return token(id).owner;
  },
  balanceOf(owner) {
    return storage.get('held:' + addr(owner)) || '0';
  },
  tokenURI(id) {
    const { kind, number } = token(id);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="16" fill="#0f2418"/><path d="M60 8V112" stroke="#e8f5d0" stroke-width="3"/><circle cx="60" cy="60" r="26" fill="none" stroke="#c6f24e" stroke-width="5"/></svg>';
    const json = { name: BADGES[kind].name + ' #' + number, description: BADGES[kind].how + '. Earned on Touchline. It cannot be transferred.', image: 'data:image/svg+xml,' + encodeURIComponent(svg) };
    return 'data:application/json,' + encodeURIComponent(JSON.stringify(json));
  },
})
