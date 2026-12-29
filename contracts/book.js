// Touchline: a fixed-odds sportsbook for the Asentum testnet. The contract holds
// a house bank of ASE that takes the other side of every bet. A reporter posts
// matches, odds and final scores; this contract trusts the reporter for those.
//
// Money is always in one of three places:
//   bank     the house's own ASE
//   reserved the part of bank promised as profit to open bets (never more than bank)
//   stakes   what open bets paid in, held until they settle
// So every open bet can always be paid, and the owner can only take bank - reserved.
//
// Odds are integers in thousandths (1910 = 1.91). Lines are integers in tenths
// (25 = 2.5 goals, -55 = home gives 5.5 points). Times are Unix milliseconds.
// Amounts are decimal strings in wei.
const OWNER = '__OWNER__';
const ADMIN = '__ADMIN__';

const HOUR = 3600000n;
const DAY = 24n * HOUR;
// A result can be corrected for this long before any bet settles on it.
const DISPUTE = BigInt('__DISPUTE_MS__');
// A match with no result this long after kickoff is void and stakes go back.
const VOID_AFTER = BigInt('__VOID_MS__');
const MAX_ODDS = 101000;
const MIN_ODDS = 1010;
const MAX_TOTAL_ODDS = 1000000n; // 1000.000 for a whole parlay
const MAX_LEGS = 8;
const PAGE = 50;
const DEFAULTS = {
  minStake: '10000000000000000', // 0.01 ASE
  maxBetBps: '200', // most one bet can win: 2% of the bank
  maxMatchBps: '1000', // most all open bets on one match can win: 10% of the bank
  maxAge: String(36n * HOUR), // odds older than this take no bets
};
const MARKETS = { ml: true, tot: true, spr: true };
const SPORTS = ['soccer', 'basketball'];

function uint(value) {
  assert(typeof value === 'string' && /^[0-9]{1,40}$/.test(value), 'bad amount');
  return BigInt(value);
}
function addr(value) {
  assert(typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value), 'bad address');
  return value.toLowerCase();
}
function idOf(value) {
  assert(typeof value === 'string' && /^[a-z0-9-]{1,40}$/.test(value), 'bad match id');
  return value;
}
function text(value) {
  assert(typeof value === 'string' && value.length > 0 && value.length <= 48, 'bad name');
  return value;
}
const read = (key) => BigInt(storage.get(key) || '0');
const count = (key) => Number(storage.get(key) || '0');
const load = (key) => {
  const saved = storage.get(key);
  return saved ? JSON.parse(saved) : null;
};
const save = (key, value) => storage.set(key, JSON.stringify(value));
const setting = (name) => BigInt(storage.get('set:' + name) || DEFAULTS[name]);
const noValue = () => assert(msg.value === 0n, 'do not send ASE');
const isAdmin = () => msg.sender === OWNER || msg.sender === ADMIN;
const onlyAdmin = () => assert(isAdmin(), 'admin only');
const onlyReporter = () => assert(isAdmin() || storage.get('reporter') === msg.sender, 'reporter only');

function matchOf(id) {
  const match = load('match:' + idOf(id));
  assert(match, 'no such match');
  return match;
}

// 'final' once the score can no longer change, 'void' if stakes go back.
function stateOf(match) {
  if (match.voided) return 'void';
  if (match.score) return chain.blockTimestamp >= BigInt(match.reportedAt) + DISPUTE ? 'final' : 'reported';
  if (chain.blockTimestamp >= BigInt(match.start) + VOID_AFTER) return 'void';
  return chain.blockTimestamp >= BigInt(match.start) ? 'started' : 'open';
}

// Checks one market as posted: { odds: [...], line? }. The implied chances must
// add up to at least 100%, so that no price can be bet on every side for a profit.
function checkMarket(key, market, sport) {
  assert(MARKETS[key], 'no such market');
  const sides = key === 'ml' && sport === 'soccer' ? 3 : 2;
  assert(Array.isArray(market.odds) && market.odds.length === sides, 'wrong number of odds');
  let implied = 0;
  for (const odds of market.odds) {
    assert(Number.isInteger(odds) && odds >= MIN_ODDS && odds <= MAX_ODDS, 'bad odds');
    implied += 1000000 / odds;
  }
  assert(implied >= 1000, 'odds allow a sure profit');
  if (key === 'ml') return { odds: market.odds };
  // Whole and half lines only. A whole line can end level, which voids the leg.
  assert(Number.isInteger(market.line) && market.line % 5 === 0 && Math.abs(market.line) <= 5000, 'bad line');
  return { odds: market.odds, line: market.line };
}

// What a leg came to on a final score: 'won', 'lost' or 'void'.
function legResult(leg, match) {
  const [home, away] = match.score;
  if (leg.market === 'ml') {
    // 0 home, 1 away, 2 draw
    const winner = home > away ? 0 : away > home ? 1 : 2;
    if (winner === 2 && match.sport !== 'soccer') return 'void';
    return leg.pick === winner ? 'won' : 'lost';
  }
  // 0 over / home side, 1 under / away side
  const edge = leg.market === 'tot' ? (home + away) * 10 - leg.line : (home - away) * 10 + leg.line;
  if (edge === 0) return 'void';
  return (edge > 0 ? 0 : 1) === leg.pick ? 'won' : 'lost';
}

function statsOf(wallet) {
  return load('stats:' + wallet) || { bets: 0, wins: 0, losses: 0, units: 0, days: 0, lastDay: 0, sports: [], bestParlay: 0, bestOdds: 0 };
}

// Every open bet id, with no holes, so that a script can settle them.
function openAdd(id) {
  const n = count('open');
  storage.set('open:' + n, id);
  storage.set('openAt:' + id, n);
  storage.set('open', n + 1);
}
function openRemove(id) {
  const at = count('openAt:' + id);
  const last = count('open') - 1;
  if (at !== last) {
    const moved = storage.get('open:' + last);
    storage.set('open:' + at, moved);
    storage.set('openAt:' + moved, at);
  }
  storage.delete('open:' + last);
  storage.delete('openAt:' + id);
  storage.set('open', last);
}

function betView(id) {
  const bet = load('bet:' + id);
  assert(bet, 'no such bet');
  return {
    id: String(id),
    ...bet,
    legs: bet.legs.map((leg) => {
      const match = load('match:' + leg.match);
      const state = stateOf(match);
      const result = state === 'void' ? 'void' : state === 'final' ? legResult(leg, match) : 'pending';
      return { ...leg, sport: match.sport, home: match.home, away: match.away, start: match.start, score: match.score || null, state, result };
    }),
  };
}

function page(total, start) {
  assert(typeof start === 'string' && /^[0-9]{1,9}$/.test(start), 'bad start');
  const list = [];
  for (let i = Number(start); i < total && list.length < PAGE; i++) list.push(i);
  return list;
}

({
  // ---- house bank ----
  fund() {
    onlyAdmin();
    assert(msg.value > 0n, 'send ASE');
    storage.set('bank', read('bank') + msg.value);
    emit('Fund', { from: msg.sender, amount: String(msg.value) });
  },
  // Only what no open bet is counting on, and only to the owner.
  withdraw(amount) {
    noValue();
    onlyAdmin();
    const value = uint(amount);
    assert(value <= read('bank') - read('reserved'), 'that money is promised to open bets');
    storage.set('bank', read('bank') - value);
    transfer(OWNER, value);
    emit('Withdraw', { to: OWNER, amount: String(value) });
  },

  // ---- settings ----
  setReporter(wallet) {
    noValue();
    onlyAdmin();
    storage.set('reporter', addr(wallet));
  },
  setLimit(name, value) {
    noValue();
    onlyAdmin();
    assert(Object.hasOwn(DEFAULTS, name), 'no such limit');
    storage.set('set:' + name, uint(value));
  },
  setPaused(paused) {
    noValue();
    onlyAdmin();
    storage.set('paused', paused === '1' ? '1' : '0');
  },

  // ---- reporter ----
  // Adds or re-prices matches. Takes JSON: [{ id, sport, league, home, away,
  // start, markets: { ml: { odds }, tot: { line, odds }, spr: { line, odds } } }]
  // A match that has started or has a score is left alone.
  post(json) {
    noValue();
    onlyReporter();
    const list = JSON.parse(json);
    assert(Array.isArray(list) && list.length <= 20, 'at most 20 matches at once');
    for (const item of list) {
      const id = idOf(item.id);
      const before = load('match:' + id);
      if (before && stateOf(before) !== 'open') continue;
      assert(SPORTS.includes(item.sport), 'no such sport');
      assert(!before || before.sport === item.sport, 'the sport cannot change');
      const start = uint(item.start);
      if (start <= chain.blockTimestamp) {
        // Kickoff moved to now or earlier: stop taking bets.
        if (before) save('match:' + id, { ...before, start: String(chain.blockTimestamp) });
        continue;
      }
      const markets = {};
      for (const [key, market] of Object.entries(item.markets || {})) markets[key] = checkMarket(key, market, item.sport);
      save('match:' + id, {
        id,
        sport: item.sport,
        league: text(item.league),
        home: text(item.home),
        away: text(item.away),
        start: String(start),
        updated: String(chain.blockTimestamp),
        markets,
      });
      if (!before) {
        const n = count('matches');
        storage.set('at:' + n, id);
        storage.set('matches', n + 1);
      }
    }
  },
  // Moves kickoff without touching the odds or their age. A time that has
  // passed closes betting at once.
  reschedule(id, start) {
    noValue();
    onlyReporter();
    const match = matchOf(id);
    assert(stateOf(match) === 'open', 'the match has started');
    const at = uint(start);
    save('match:' + id, { ...match, start: String(at > chain.blockTimestamp ? at : chain.blockTimestamp) });
  },
  // The final score (after 90 minutes for soccer). Can be sent again to correct
  // it until the dispute window closes.
  report(id, home, away) {
    noValue();
    onlyReporter();
    const match = matchOf(id);
    const state = stateOf(match);
    assert(state === 'started' || state === 'reported', 'not waiting for a result');
    const score = [home, away].map((v) => {
      assert(typeof v === 'string' && /^[0-9]{1,3}$/.test(v), 'bad score');
      return Number(v);
    });
    save('match:' + id, { ...match, score, reportedAt: String(chain.blockTimestamp) });
    emit('Result', { id, home: score[0], away: score[1] });
  },
  // Postponed or cancelled.
  cancel(id) {
    noValue();
    onlyReporter();
    const match = matchOf(id);
    assert(stateOf(match) !== 'final', 'already final');
    save('match:' + id, { ...match, voided: true });
    emit('Void', { id });
  },

  // ---- betting ----
  // legs is JSON: [{ match, market, pick, odds, line? }] with the odds and line
  // the caller saw. Better odds are taken; worse odds or a moved line revert.
  // One leg is a single bet, more are a parlay, one leg per match.
  bet(legsJson) {
    assert(storage.get('paused') !== '1', 'betting is paused');
    const stake = msg.value;
    assert(stake >= setting('minStake'), 'stake is below the minimum');
    const asked = JSON.parse(legsJson);
    assert(Array.isArray(asked) && asked.length >= 1 && asked.length <= MAX_LEGS, 'a bet has 1 to 8 legs');
    const legs = [];
    const sports = [];
    let total = 1000n;
    let payout = stake;
    for (const want of asked) {
      const match = matchOf(want.match);
      assert(!legs.some((leg) => leg.match === match.id), 'only one pick per match');
      assert(stateOf(match) === 'open', 'betting on a match is closed');
      assert(chain.blockTimestamp - BigInt(match.updated) <= setting('maxAge'), 'the odds are out of date');
      assert(Object.hasOwn(match.markets, want.market), 'market not offered');
      const market = match.markets[want.market];
      assert(Number.isInteger(want.pick) && want.pick >= 0 && want.pick < market.odds.length, 'no such pick');
      assert(market.line === want.line, 'the line moved');
      const odds = market.odds[want.pick];
      assert(Number.isInteger(want.odds) && odds >= want.odds, 'the odds moved');
      legs.push({ match: match.id, market: want.market, pick: want.pick, odds, line: market.line });
      sports.push(match.sport);
      total = (total * BigInt(odds)) / 1000n;
      payout = (payout * BigInt(odds)) / 1000n;
    }
    assert(total <= MAX_TOTAL_ODDS, 'combined odds are too high');
    const profit = payout - stake;
    const bank = read('bank');
    const reserved = read('reserved') + profit;
    assert(profit <= (bank * setting('maxBetBps')) / 10000n, 'stake too high for the house bank');
    assert(reserved <= bank, 'the house bank cannot cover this');
    for (const leg of legs) {
      const risk = read('risk:' + leg.match) + profit;
      assert(risk <= (bank * setting('maxMatchBps')) / 10000n, 'the house has reached its limit on a match');
      storage.set('risk:' + leg.match, risk);
    }
    storage.set('reserved', reserved);

    const id = String(count('bets') + 1);
    storage.set('bets', id);
    save('bet:' + id, { owner: msg.sender, stake: String(stake), payout: String(payout), odds: Number(total), placed: String(chain.blockTimestamp), status: 'open', legs });
    openAdd(id);
    const mine = count('mine:' + msg.sender);
    storage.set('mine:' + msg.sender + ':' + mine, id);
    storage.set('mine:' + msg.sender, mine + 1);

    const stats = statsOf(msg.sender);
    const day = Number(chain.blockTimestamp / DAY);
    stats.bets += 1;
    if (stats.lastDay !== day) stats.days += 1;
    stats.lastDay = day;
    for (const sport of sports) if (!stats.sports.includes(sport)) stats.sports.push(sport);
    save('stats:' + msg.sender, stats);
    emit('Bet', { id, owner: msg.sender, stake: String(stake), payout: String(payout) });
    return id;
  },
  // Pays out or closes a bet. Anyone can call it; the money always goes to the
  // bet's owner. A parlay is lost as soon as one leg is, and a void leg counts
  // as odds of 1.
  settle(id) {
    noValue();
    const view = betView(id);
    assert(view.status === 'open', 'already settled');
    const stake = BigInt(view.stake);
    const lost = view.legs.some((leg) => leg.result === 'lost');
    assert(lost || view.legs.every((leg) => leg.result !== 'pending'), 'still waiting for a result');
    const won = view.legs.filter((leg) => leg.result === 'won');
    let pays = 0n;
    let odds = 1000;
    if (!lost) {
      pays = won.reduce((value, leg) => (value * BigInt(leg.odds)) / 1000n, stake);
      odds = Number(won.reduce((value, leg) => (value * BigInt(leg.odds)) / 1000n, 1000n));
    }
    const status = lost ? 'lost' : won.length ? 'won' : 'void';

    const profit = BigInt(view.payout) - stake;
    storage.set('reserved', read('reserved') - profit);
    for (const leg of view.legs) storage.set('risk:' + leg.match, read('risk:' + leg.match) - profit);
    storage.set('bank', read('bank') + stake - pays);
    const bet = load('bet:' + id);
    save('bet:' + id, { ...bet, status, paid: String(pays) });
    openRemove(String(id));

    // The record counts every bet as one unit, so the size of a stake never matters.
    const stats = statsOf(view.owner);
    if (status === 'lost') {
      stats.losses += 1;
      stats.units -= 1000;
    } else if (status === 'won') {
      stats.wins += 1;
      stats.units += odds - 1000;
      stats.bestOdds = Math.max(stats.bestOdds, odds);
      stats.bestParlay = Math.max(stats.bestParlay, won.length);
    }
    save('stats:' + view.owner, stats);
    if (pays > 0n) transfer(view.owner, pays);
    emit('Settle', { id: String(id), status, paid: String(pays) });
    return status;
  },

  // ---- leaderboard and teams ----
  // Optional. A wallet shows on the board only after it joins, under a team
  // token it picks, and can leave at any time.
  join(team) {
    noValue();
    assert(statsOf(msg.sender).bets > 0, 'place a bet first');
    const listed = storage.has('index:' + msg.sender);
    storage.set('team:' + msg.sender, addr(team));
    if (listed) return;
    const n = count('members');
    storage.set('member:' + n, msg.sender);
    storage.set('index:' + msg.sender, n);
    storage.set('members', n + 1);
  },
  leave() {
    noValue();
    assert(storage.has('index:' + msg.sender), 'not on the leaderboard');
    const at = count('index:' + msg.sender);
    const last = count('members') - 1;
    if (at !== last) {
      const moved = storage.get('member:' + last);
      storage.set('member:' + at, moved);
      storage.set('index:' + moved, at);
    }
    storage.delete('member:' + last);
    storage.delete('index:' + msg.sender);
    storage.delete('team:' + msg.sender);
    storage.set('members', last);
  },

  // ---- reads ----
  info() {
    return {
      owner: OWNER,
      admin: ADMIN,
      reporter: storage.get('reporter') || null,
      paused: storage.get('paused') === '1',
      bank: String(read('bank')),
      reserved: String(read('reserved')),
      matches: count('matches'),
      bets: count('bets'),
      open: count('open'),
      minStake: String(setting('minStake')),
      maxBetBps: String(setting('maxBetBps')),
      maxMatchBps: String(setting('maxMatchBps')),
      maxAge: String(setting('maxAge')),
      dispute: String(DISPUTE),
    };
  },
  match(id) {
    const match = matchOf(id);
    return { ...match, state: stateOf(match) };
  },
  // Matches in the order they were first posted, 50 at a time.
  matches(start) {
    return page(count('matches'), start).map((i) => {
      const match = load('match:' + storage.get('at:' + i));
      return { ...match, state: stateOf(match) };
    });
  },
  getBet(id) {
    return betView(id);
  },
  openBets(start) {
    return page(count('open'), start).map((i) => betView(storage.get('open:' + i)));
  },
  // A wallet's bets, oldest first.
  betCount(wallet) {
    return count('mine:' + addr(wallet));
  },
  betsOf(wallet, start) {
    const who = addr(wallet);
    return page(count('mine:' + who), start).map((i) => betView(storage.get('mine:' + who + ':' + i)));
  },
  stats(wallet) {
    const who = addr(wallet);
    return { ...statsOf(who), team: storage.get('team:' + who) || null };
  },
  leaderboard(start) {
    const total = count('members');
    const list = page(total, start).map((i) => {
      const wallet = storage.get('member:' + i);
      return { wallet, team: storage.get('team:' + wallet), ...statsOf(wallet) };
    });
    return { total, list };
  },
})
