import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChain } from './chain.mjs';

const E18 = 10n ** 18n;
const HOUR = 3_600_000n;
const id = (n) => '0x' + String(n).padStart(40, '0');
const [owner, admin, reporter, bob, eve, BOOK, BADGES, TEAM] = [1, 2, 3, 4, 5, 200, 300, 400].map(id);
const s = String;
const file = (path) => new URL(path, import.meta.url);

function setup({ bank = 1000n * E18 } = {}) {
  const chain = createChain();
  chain.deploy(BOOK, file('../contracts/book.js'), { __OWNER__: owner, __ADMIN__: admin, __DISPUTE_MS__: s(HOUR), __VOID_MS__: s(72n * HOUR) });
  chain.deploy(BADGES, file('../contracts/badges.js'), { __BOOK__: BOOK });
  chain.fund(admin, bank);
  for (const who of [bob, eve]) chain.fund(who, 1000n * E18);
  chain.send(admin, BOOK, 'fund', [], bank);
  chain.send(admin, BOOK, 'setReporter', [reporter]);
  let now = 1_000_000n;
  const advance = (ms) => {
    now += ms;
    chain.advance(ms);
  };
  const match = (mid, extra = {}) => ({
    id: mid,
    sport: 'soccer',
    league: 'EPL',
    home: 'Home',
    away: 'Away',
    start: s(now + 10n * HOUR),
    markets: { ml: { odds: [2000, 3500, 3200] }, tot: { line: 25, odds: [1900, 1900] }, spr: { line: -10, odds: [1900, 1900] } },
    ...extra,
  });
  const post = (...list) => chain.send(reporter, BOOK, 'post', [JSON.stringify(list)]);
  const leg = (mid, pick = 0, market = 'ml', odds, line) => {
    const m = chain.view(bob, BOOK, 'match', [mid]).markets[market];
    return { match: mid, market, pick, odds: odds ?? m.odds[pick], line: line ?? m.line };
  };
  const bet = (legs, stake = E18, who = bob) => chain.send(who, BOOK, 'bet', [JSON.stringify(legs)], stake);
  // Kicks off, reports the scores and lets the dispute window pass.
  const finish = (scores) => {
    advance(11n * HOUR);
    for (const [mid, [h, a]] of Object.entries(scores)) chain.send(reporter, BOOK, 'report', [mid, s(h), s(a)]);
    advance(HOUR);
  };
  const info = () => chain.view(bob, BOOK, 'info');
  const settle = (betId, who = eve) => chain.send(who, BOOK, 'settle', [betId]);
  // The contract holds exactly the bank plus the stakes of open bets.
  const balanced = () => {
    const stakes = chain.view(bob, BOOK, 'openBets', ['0']).reduce((sum, b) => sum + BigInt(b.stake), 0n);
    assert.equal(chain.balance(BOOK), BigInt(info().bank) + stakes);
    assert.ok(BigInt(info().reserved) <= BigInt(info().bank));
  };
  return { chain, advance, match, post, leg, bet, finish, info, settle, balanced };
}

test('a winning single pays stake times odds to its owner, whoever settles', () => {
  const t = setup();
  t.post(t.match('a'));
  const before = t.chain.balance(bob);
  const betId = t.bet([t.leg('a')]);
  assert.equal(t.info().reserved, s(E18));
  t.balanced();
  t.finish({ a: [2, 0] });
  assert.equal(t.settle(betId), 'won');
  assert.equal(t.chain.balance(bob), before + E18);
  assert.equal(t.info().bank, s(999n * E18));
  assert.equal(t.info().reserved, '0');
  t.balanced();
  assert.throws(() => t.settle(betId), /already settled/);
});

test('a losing bet goes to the bank', () => {
  const t = setup();
  t.post(t.match('a'));
  const betId = t.bet([t.leg('a', 1)]);
  t.finish({ a: [2, 0] });
  assert.equal(t.settle(betId), 'lost');
  assert.equal(t.info().bank, s(1001n * E18));
  t.balanced();
});

test('every market is read correctly from the score', () => {
  const cases = [
    ['ml', 0, [1, 0], 'won'], ['ml', 2, [1, 1], 'won'], ['ml', 0, [1, 1], 'lost'], ['ml', 1, [0, 3], 'won'],
    ['tot', 0, [2, 1], 'won'], ['tot', 1, [2, 1], 'lost'], ['tot', 1, [1, 1], 'won'],
    ['spr', 0, [2, 0], 'won'], ['spr', 0, [1, 0], 'void'], ['spr', 1, [0, 0], 'won'],
  ];
  for (const [market, pick, score, want] of cases) {
    const t = setup();
    t.post(t.match('a'));
    const betId = t.bet([t.leg('a', pick, market)]);
    t.finish({ a: score });
    assert.equal(t.settle(betId), want, `${market} ${pick} ${score}`);
    t.balanced();
  }
});

test('a parlay multiplies the odds, and a void leg counts as 1', () => {
  const t = setup();
  t.post(t.match('a'), t.match('b'), t.match('c'));
  const betId = t.bet([t.leg('a'), t.leg('b'), t.leg('c', 0, 'spr')]);
  assert.equal(t.chain.view(bob, BOOK, 'getBet', [betId]).payout, s((E18 * 76n) / 10n));
  const before = t.chain.balance(bob);
  t.finish({ a: [1, 0], b: [1, 0], c: [1, 0] });
  t.settle(betId);
  assert.equal(t.chain.balance(bob), before + 4n * E18);
  t.balanced();
});

test('a parlay is lost as soon as one leg is', () => {
  const t = setup();
  t.post(t.match('a'), t.match('b', { start: s(1_000_000n + 100n * HOUR) }));
  const betId = t.bet([t.leg('a'), t.leg('b')]);
  t.finish({ a: [0, 1] });
  assert.equal(t.settle(betId), 'lost');
  t.balanced();
});

test('two picks from one match cannot be combined', () => {
  const t = setup();
  t.post(t.match('a'));
  assert.throws(() => t.bet([t.leg('a'), t.leg('a', 0, 'tot')]), /one pick per match/);
});

test('no bets after kickoff, on old odds, on moved odds or a moved line', () => {
  const t = setup();
  t.post(t.match('a'), t.match('b', { start: s(1_000_000n + 100n * HOUR) }));
  assert.throws(() => t.bet([t.leg('a', 0, 'ml', 2001)]), /odds moved/);
  assert.throws(() => t.bet([t.leg('a', 0, 'tot', undefined, 35)]), /line moved/);
  t.advance(10n * HOUR);
  assert.throws(() => t.bet([t.leg('a')]), /closed/);
  t.advance(27n * HOUR);
  assert.throws(() => t.bet([t.leg('b')]), /out of date/);
});

test('the limits keep every open bet payable', () => {
  const t = setup({ bank: 100n * E18 });
  t.post(t.match('a'));
  assert.throws(() => t.bet([t.leg('a')], 3n * E18), /too high for the house bank/);
  for (let i = 0; i < 5; i++) t.bet([t.leg('a')], 2n * E18);
  assert.throws(() => t.bet([t.leg('a', 1)], E18 / 2n), /limit on a match/);
  assert.throws(() => t.bet([t.leg('a')], E18 / 1000n), /below the minimum/);
  t.balanced();
  assert.throws(() => t.chain.send(owner, BOOK, 'withdraw', [s(91n * E18)]), /promised/);
  t.chain.send(owner, BOOK, 'withdraw', [s(90n * E18)]);
  assert.equal(t.chain.balance(owner), 90n * E18);
  t.balanced();
});

test('only the right wallets can post, report, fund or withdraw', () => {
  const t = setup();
  t.post(t.match('a'));
  for (const [method, args] of [['post', ['[]']], ['report', ['a', '1', '0']], ['cancel', ['a']]]) {
    assert.throws(() => t.chain.send(bob, BOOK, method, args), /reporter only/);
  }
  for (const [method, args] of [['withdraw', ['1']], ['setReporter', [bob]], ['setLimit', ['maxBetBps', '10000']], ['setPaused', ['1']]]) {
    assert.throws(() => t.chain.send(bob, BOOK, method, args), /admin only/);
    assert.throws(() => t.chain.send(reporter, BOOK, method, args), /admin only/);
  }
  assert.throws(() => t.chain.send(bob, BOOK, 'fund', [], E18), /admin only/);
});

test('posted odds that could be bet on every side for a profit are refused', () => {
  const t = setup();
  assert.throws(() => t.post(t.match('a', { markets: { ml: { odds: [4000, 4000, 4000] } } })), /sure profit/);
});

test('a result can be corrected inside the window and not after', () => {
  const t = setup();
  t.post(t.match('a'));
  const betId = t.bet([t.leg('a')]);
  assert.throws(() => t.chain.send(reporter, BOOK, 'report', ['a', '1', '0']), /not waiting/);
  t.advance(11n * HOUR);
  t.chain.send(reporter, BOOK, 'report', ['a', '0', '1']);
  assert.throws(() => t.settle(betId), /waiting/);
  t.chain.send(reporter, BOOK, 'report', ['a', '1', '0']);
  t.advance(HOUR);
  assert.throws(() => t.chain.send(reporter, BOOK, 'report', ['a', '0', '1']), /not waiting/);
  assert.throws(() => t.chain.send(reporter, BOOK, 'cancel', ['a']), /already final/);
  assert.equal(t.settle(betId), 'won');
});

test('a cancelled match, or one never reported, returns the stake', () => {
  for (const how of ['cancel', 'silence']) {
    const t = setup();
    t.post(t.match('a'));
    const before = t.chain.balance(bob);
    const betId = t.bet([t.leg('a')]);
    if (how === 'cancel') t.chain.send(reporter, BOOK, 'cancel', ['a']);
    else t.advance(82n * HOUR);
    assert.equal(t.settle(betId), 'void');
    assert.equal(t.chain.balance(bob), before);
    t.balanced();
  }
});

test('posting again cannot reopen a match that has started', () => {
  const t = setup();
  t.post(t.match('a'));
  t.advance(10n * HOUR);
  t.post(t.match('a', { start: s(1_000_000n + 100n * HOUR) }));
  assert.equal(t.chain.view(bob, BOOK, 'match', ['a']).state, 'started');
});

test('record, badges and leaderboard count bets, not stake sizes', () => {
  const t = setup();
  t.post(t.match('a'), t.match('b'), t.match('c'));
  assert.throws(() => t.chain.send(bob, BOOK, 'join', [TEAM]), /bet first/);
  const betId = t.bet([t.leg('a'), t.leg('b'), t.leg('c')], E18 / 100n);
  t.chain.send(bob, BADGES, 'claim', ['0']);
  assert.throws(() => t.chain.send(bob, BADGES, 'claim', ['2']), /not earned/);
  t.finish({ a: [1, 0], b: [1, 0], c: [1, 0] });
  t.settle(betId);
  for (const kind of ['1', '2', '3']) t.chain.send(bob, BADGES, 'claim', [kind]);
  assert.throws(() => t.chain.send(bob, BADGES, 'claim', ['1']), /already claimed/);
  assert.deepEqual(t.chain.view(bob, BADGES, 'badgesOf', [bob]), [1, 1, 1, 1, 0, 0]);
  t.chain.send(bob, BOOK, 'join', [TEAM]);
  const board = t.chain.view(bob, BOOK, 'leaderboard', ['0']);
  assert.equal(board.total, 1);
  assert.equal(board.list[0].units, 7000);
  t.chain.send(bob, BOOK, 'leave');
  assert.equal(t.chain.view(bob, BOOK, 'leaderboard', ['0']).total, 0);
});

test('a kickoff moved earlier closes betting', () => {
  const t = setup();
  t.post(t.match('a'), t.match('b'));
  const legA = t.leg('a');
  const legB = t.leg('b');
  t.chain.send(reporter, BOOK, 'reschedule', ['a', '1']);
  t.post(t.match('b', { start: '1' }));
  assert.throws(() => t.bet([legA]), /closed/);
  assert.throws(() => t.bet([legB]), /closed/);
  assert.throws(() => t.chain.send(bob, BOOK, 'reschedule', ['a', '1']), /reporter only/);
});
