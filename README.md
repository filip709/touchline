# Touchline

A testnet sportsbook on Asentum: fixed odds, singles and parlays, a house bank
that takes the other side, badges, a leaderboard and token teams. Test ASE has
no value. This is not real-money betting.

## How it works

- `contracts/book.js` holds the bank and the stakes. Placing a bet sets aside
  the full possible win, so every open bet can be paid. The owner can only take
  what is not set aside.
- `scripts/report.mjs` posts matches and odds from The Odds API, reports scores
  and settles bets. GitHub Actions runs it every two hours.
- `contracts/badges.js` gives badge NFTs that cannot be moved.
- `web/` is the site.

## Run it

    npm install
    npm test
    OWNER=<your address> BANK=100 npm run deploy
    npm run dev

To try it without an odds key, post made-up matches and enter their scores:

    REPORTER_KEY="$(cat .deployer.json)" node scripts/report.mjs sample 10
    REPORTER_KEY="$(cat .deployer.json)" node scripts/report.mjs result <id> 2 1

## Set up the automatic reporter

1. Get a key at https://the-odds-api.com and run `gh secret set ODDS_API_KEY`.
2. `node scripts/keygen.mjs | gh secret set REPORTER_KEY`
3. Send the printed address a little test ASE for gas.
4. An admin sets it: `node scripts/admin.mjs setReporter <address>`

## Limits to know

- The reporter and the two admin wallets are trusted: they decide odds and
  results. A score can be corrected for an hour before it pays out.
- Odds are fetched about once a day to stay inside the free plan, so they can
  lag behind team news. The contract refuses odds older than 36 hours.
- No live betting: testnet blocks are too slow for it.
- One pick per match in a parlay. Picks from one match depend on each other,
  and multiplying their odds would overpay.
- Soccer settles on the score the feed gives. For cup ties that go to extra
  time, check it is the 90 minute score and correct it if not.
- A match with no result after 72 hours is void and stakes are returned.
