export const E18 = 10n ** 18n;

/** "1.5" -> wei, or null when it is not a valid amount. */
export function parseAmount(text) {
  const match = /^(\d*)(?:\.(\d*))?$/.exec(text.trim());
  if (!match || (!match[1] && !match[2]) || (match[2] || '').length > 18) return null;
  return BigInt(match[1] || '0') * E18 + BigInt((match[2] || '').padEnd(18, '0'));
}
export function formatAse(wei, places = 4) {
  const value = BigInt(wei);
  const fraction = (value % E18).toString().padStart(18, '0').slice(0, places).replace(/0+$/, '');
  return `${value / E18}${fraction ? '.' + fraction : ''}`;
}
/** 1910 -> "1.91" */
export const formatOdds = (odds) => (odds / 1000).toFixed(2);
export const formatTime = (ms) => new Date(Number(ms)).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const MARKET_NAMES = { ml: 'Winner', tot: 'Total', spr: 'Handicap' };
const signed = (n) => (n > 0 ? '+' : '') + n;

/** What a pick means, in words. `line` is in tenths. */
export function pickName({ market, pick, line, home, away, sport }) {
  if (market === 'ml') return [home, away, 'Draw'][pick];
  if (market === 'tot') return `${pick === 0 ? 'Over' : 'Under'} ${line / 10} ${sport === 'soccer' ? 'goals' : 'points'}`;
  return pick === 0 ? `${home} ${signed(line / 10)}` : `${away} ${signed(-line / 10)}`;
}

/** The same rounding as the contract: leg by leg, always down. */
export const payoutOf = (stake, odds) => odds.reduce((value, o) => (value * BigInt(o)) / 1000n, stake);
