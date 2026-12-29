import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toMatch, finalScore } from '../scripts/odds.mjs';

const bm = (h2h, totals) => ({
  markets: [
    { key: 'h2h', outcomes: [{ name: 'A', price: h2h[0] }, { name: 'B', price: h2h[1] }, { name: 'Draw', price: h2h[2] }] },
    ...(totals ? [{ key: 'totals', outcomes: [{ name: 'Over', price: totals[1], point: totals[0] }, { name: 'Under', price: totals[2], point: totals[0] }] }] : []),
  ],
});
const event = (bookmakers) => ({ id: 'abc', home_team: 'A', away_team: 'B', commence_time: '2027-01-02T15:00:00Z', bookmakers });
const league = { sport: 'soccer', league: 'Premier League' };

test('takes the median price on the most common line', () => {
  const match = toMatch(event([bm([2, 3.4, 3.2], [2.5, 1.9, 1.9]), bm([2.2, 3.6, 3.4], [2.5, 2, 1.8]), bm([2.1, 3.5, 3.3], [3.5, 3, 1.3])]), league);
  assert.deepEqual(match.markets.ml.odds, [2100, 3500, 3300]);
  assert.deepEqual(match.markets.tot, { line: 25, odds: [1950, 1850] });
  assert.equal(match.start, String(Date.parse('2027-01-02T15:00:00Z')));
});

test('skips quarter lines, sure-profit prices and matches with no winner market', () => {
  assert.equal(toMatch(event([bm([2, 3.4, 3.2], [2.25, 1.9, 1.9])]), league).markets.tot, undefined);
  assert.equal(toMatch(event([bm([4, 4, 4])]), league), null);
  assert.equal(toMatch(event([]), league), null);
});

test('a score is read by team name, only once the game is complete', () => {
  const game = { completed: true, home_team: 'A', away_team: 'B', scores: [{ name: 'B', score: '1' }, { name: 'A', score: '3' }] };
  assert.deepEqual(finalScore(game), ['3', '1']);
  assert.equal(finalScore({ ...game, completed: false }), null);
  assert.equal(finalScore({ ...game, scores: null }), null);
});
