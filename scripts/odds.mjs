// Turns The Odds API responses into what contracts/book.js takes. No network here.

// The free plan has 500 credits a month, so the default list is short. Each
// entry costs one credit per market every time its odds are fetched.
export const LEAGUES = [
  { key: 'soccer_epl', sport: 'soccer', league: 'Premier League', markets: ['h2h', 'totals'] },
  { key: 'soccer_spain_la_liga', sport: 'soccer', league: 'La Liga', markets: ['h2h', 'totals'] },
  { key: 'soccer_uefa_champs_league', sport: 'soccer', league: 'Champions League', markets: ['h2h', 'totals'] },
  { key: 'basketball_nba', sport: 'basketball', league: 'NBA', markets: ['h2h', 'totals', 'spreads'] },
];

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const thousandths = (odds) => Math.round(odds * 1000);
const usable = (odds) => odds.every((o) => o >= 1010 && o <= 101000) && odds.reduce((sum, o) => sum + 1000000 / o, 0) >= 1000;

/**
 * One market across all bookmakers: the line most of them offer, at the median
 * price of each side. `names` gives the order of the outcomes. For a handicap
 * the line is the first name's.
 */
function market(event, key, names) {
  const offers = [];
  for (const bookmaker of event.bookmakers ?? []) {
    const found = bookmaker.markets.find((m) => m.key === key);
    if (!found) continue;
    const outcomes = names.map((name) => found.outcomes.find((o) => o.name === name));
    if (outcomes.some((o) => !o)) continue;
    const line = key === 'h2h' ? 0 : Math.round(outcomes[0].point * 10);
    // Quarter lines cannot be settled by the contract.
    if (line % 5 !== 0) continue;
    offers.push({ line, prices: outcomes.map((o) => o.price) });
  }
  if (!offers.length) return null;
  const tally = new Map();
  for (const { line } of offers) tally.set(line, (tally.get(line) ?? 0) + 1);
  // Most common line; a half line wins a tie, as it cannot end level.
  const [line] = [...tally].sort((a, b) => b[1] - a[1] || Math.abs(b[0] % 10) - Math.abs(a[0] % 10))[0];
  const same = offers.filter((o) => o.line === line);
  const odds = names.map((_, i) => thousandths(median(same.map((o) => o.prices[i]))));
  if (!usable(odds)) return null;
  return key === 'h2h' ? { odds } : { line, odds };
}

export function toMatch(event, { sport, league }) {
  const { home_team: home, away_team: away } = event;
  const markets = {};
  const ml = market(event, 'h2h', sport === 'soccer' ? [home, away, 'Draw'] : [home, away]);
  const tot = market(event, 'totals', ['Over', 'Under']);
  const spr = market(event, 'spreads', [home, away]);
  if (ml) markets.ml = ml;
  if (tot) markets.tot = tot;
  if (spr) markets.spr = spr;
  if (!ml) return null;
  return {
    id: event.id,
    sport,
    league,
    home: home.slice(0, 48),
    away: away.slice(0, 48),
    start: String(Date.parse(event.commence_time)),
    markets,
  };
}

/** [home, away] goals or points of a finished game, or null. */
export function finalScore(game) {
  if (!game.completed || !game.scores) return null;
  const of = (team) => game.scores.find((s) => s.name === team)?.score;
  const score = [of(game.home_team), of(game.away_team)];
  return score.every((s) => /^[0-9]{1,3}$/.test(s ?? '')) ? score : null;
}
