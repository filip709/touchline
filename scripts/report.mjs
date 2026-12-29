// The reporter: posts matches and odds, reports scores and settles bets. Safe to
// run as often as you like; it reads what is already on chain first.
//
//   node scripts/report.mjs                     one round (needs ODDS_API_KEY)
//   node scripts/report.mjs settle              only settle finished bets
//   node scripts/report.mjs sample <minutes>    post made-up matches, for testing
//   node scripts/report.mjs result <id> 2 1     enter a score by hand
//   node scripts/report.mjs cancel <id>         void a match
//
// The key comes from REPORTER_KEY or .reporter.json.
import { readFileSync } from 'node:fs';
import { toAse1 } from '@asentum/sdk';
import { client, done, file, loadWallet } from './chain.mjs';
import { LEAGUES, toMatch, finalScore } from './odds.mjs';

const HOUR = 3_600_000;
const API = 'https://api.the-odds-api.com/v4/sports';
// Odds are fetched again after this long. The contract refuses them at 36 hours.
const REFRESH = Number(process.env.REFRESH_HOURS ?? 22) * HOUR;
const AHEAD = 7 * 24 * HOUR;
// How long after kickoff a score is first asked for.
const PLAYED = { soccer: 2 * HOUR, basketball: 3 * HOUR };

const { book } = JSON.parse(readFileSync(file('web/src/deployment.json')));
const wallet = loadWallet('REPORTER_KEY', '.reporter.json');
const view = (method, args = []) => client.view(book, method, args);
const send = async (label, method, args = []) => done(label, await wallet.sendCall({ to: book, method, args }));

async function pages(method, total) {
  const all = [];
  for (let start = 0; start < total; start += 50) all.push(...(await view(method, [String(start)])));
  return all;
}

async function api(path, params = {}) {
  const url = new URL(API + path);
  url.search = new URLSearchParams({ ...params, apiKey: process.env.ODDS_API_KEY });
  const res = await fetch(url);
  // The key is in the URL, so the URL is never put in a message.
  if (!res.ok) throw new Error(`odds feed ${path} answered ${res.status}`);
  const left = res.headers.get('x-requests-remaining');
  if (left) console.log(`${path}: ${left} credits left`);
  return res.json();
}

const post = async (matches) => {
  for (let i = 0; i < matches.length; i += 10) {
    const batch = matches.slice(i, i + 10);
    await send(`post ${batch.length} matches`, 'post', [JSON.stringify(batch)]);
  }
};

async function results(matches) {
  const now = Date.now();
  const waiting = matches.filter((m) => m.state === 'started' && now >= Number(m.start) + PLAYED[m.sport]);
  for (const league of LEAGUES) {
    const here = waiting.filter((m) => m.league === league.league);
    if (!here.length) continue;
    const games = await api(`/${league.key}/scores`, { daysFrom: '3' });
    for (const match of here) {
      const game = games.find((g) => g.id === match.id);
      const score = game && finalScore(game);
      if (score) await send(`result ${match.home} ${score.join('-')} ${match.away}`, 'report', [match.id, ...score]);
    }
  }
}

async function odds(matches) {
  const now = Date.now();
  for (const league of LEAGUES) {
    // Listing events is free; odds are not.
    const listed = await api(`/${league.key}/events`);
    const open = matches.filter((m) => m.state === 'open' && m.league === league.league);
    // A moved kickoff is passed on at once: betting must close on time.
    for (const match of open) {
      const event = listed.find((e) => e.id === match.id);
      const start = event && String(Date.parse(event.commence_time));
      if (start && start !== match.start) await send(`move ${match.home} v ${match.away}`, 'reschedule', [match.id, start]);
    }
    const events = listed.filter((e) => {
      const start = Date.parse(e.commence_time);
      return start > now && start < now + AHEAD;
    });
    if (!events.length) continue;
    const newest = Math.max(0, ...open.map((m) => Number(m.updated)));
    if (now - newest < REFRESH) continue;
    const priced = await api(`/${league.key}/odds`, { regions: 'eu', markets: league.markets.join(','), oddsFormat: 'decimal' });
    await post(priced.map((e) => toMatch(e, league)).filter((m) => m && Number(m.start) > now && Number(m.start) < now + AHEAD));
  }
}

async function settle() {
  const { open } = await view('info');
  const ready = (await pages('openBets', open)).filter(
    (b) => b.legs.some((l) => l.result === 'lost') || b.legs.every((l) => l.result !== 'pending'),
  );
  for (const bet of ready.slice(0, 50)) await send(`settle bet ${bet.id}`, 'settle', [bet.id]);
}

function sample(minutes) {
  const start = String(Date.now() + minutes * 60_000);
  const stamp = Date.now().toString(36);
  const game = (n, sport, league, home, away, markets) => ({ id: `sample-${stamp}-${n}`, sport, league, home, away, start, markets });
  return [
    game(1, 'soccer', 'Sample league', 'Harbour City', 'Northfield', { ml: { odds: [2100, 3400, 3200] }, tot: { line: 25, odds: [1900, 1900] } }),
    game(2, 'soccer', 'Sample league', 'Old Mill', 'Riverside', { ml: { odds: [1650, 3800, 4600] }, tot: { line: 25, odds: [1800, 2000] } }),
    game(3, 'basketball', 'Sample hoops', 'Comets', 'Foxes', { ml: { odds: [1500, 2550] }, tot: { line: 2155, odds: [1900, 1900] }, spr: { line: -55, odds: [1900, 1900] } }),
  ];
}

const [command, ...args] = process.argv.slice(2);
console.log(`Reporter ${toAse1(wallet.addressHex)}`);
if (command === 'sample') {
  const matches = sample(Number(args[0] ?? 60));
  await post(matches);
  console.log(matches.map((m) => m.id).join('\n'));
} else if (command === 'result') await send('result', 'report', args);
else if (command === 'cancel') await send('cancel', 'cancel', args);
else {
  if (!command) {
    if (!process.env.ODDS_API_KEY) throw new Error('set ODDS_API_KEY');
    const { matches: total } = await view('info');
    // Only the newest are read; older ones are long finished.
    const from = Math.max(0, total - 200);
    const matches = [];
    for (let start = from; start < total; start += 50) matches.push(...(await view('matches', [String(start)])));
    // A feed problem must not stop bets from being settled.
    for (const step of [results, odds]) {
      try {
        await step(matches);
      } catch (err) {
        console.error(err.message);
        process.exitCode = 1;
      }
    }
  }
  await settle();
}
