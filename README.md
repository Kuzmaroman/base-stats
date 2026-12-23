# Base Stats

Base Stats is a mobile-friendly Base wallet activity checker built with Next.js.

It loads indexed Base transaction history through `GET /api/stats/[address]`.

The app also includes an unofficial Base Score based on wallet activity. It is not related to any token, reward, airdrop, eligibility system, or official Base ranking.

## Features

- Base wallet activity stats
- Base Score from `0` to `100`
- Fun score level
- Daily Check-in on Base
- Share card PNG download
- Privacy mode
- Wallet connect and manual address input

## Tech

- Next.js App Router
- TypeScript
- Tailwind CSS
- Blockscout and optional Ankr Advanced API for indexed wallet history

## Data Provider

Blockscout is queried first. Its [hosted Base API requires a paid plan](https://docs.blockscout.com/base-api), so public explorer requests can be denied. Configure the server fallback before deploying:

1. Sign in to [Ankr](https://www.ankr.com/rpc/) on [Freemium](https://www.ankr.com/docs/rpc-service/service-plans/). Use only the API key from the Advanced API endpoint, not the whole URL. No wallet private key or transaction signature is needed.
2. Set `ANKR_API_KEY` in Vercel Project Settings > Environment Variables for Production, or in ignored `.env.local` for local testing. Never use a `NEXT_PUBLIC_` prefix. Deploy the updated code after saving the variable.
3. Check a known active Base wallet. Look for HTTP 200 and `method: "ankr"` in the server logs on a cache miss when Blockscout denies access. If the free account rejects the method, check permissions and limits rather than enabling billing.

With the key set, an unavailable or incomplete Blockscout txlist triggers [ankr_getTransactionsByAddress](https://www.ankr.com/docs/api-reference/aapi/query-api/) for Base only. The provider counts unique direct transactions, including failures, and calculates activity from successful transactions. It rejects unfinished scans (10 pages of 1,000, 18 seconds total for Ankr) instead of scoring partial results. Without the key the original Blockscout v2 fallback remains available.

Results are cached for 30 minutes. If live history fails, a previously cached txlist or Ankr result up to 24 hours old can be shown with a warning. Server memory does not survive cold starts. The file cache is local development only.

## Important Disclaimer

Base Score is unofficial and not related to any token, reward, airdrop, or official Base ranking.

## Local Setup

1. Install dependencies:

```bash
npm install
```

2. Start the dev server:

```bash
npm run dev -- --webpack
```

3. Open [http://localhost:3000](http://localhost:3000)

## Environment Variables

```bash
ANKR_API_KEY=
NEXT_PUBLIC_CHECKIN_CONTRACT_ADDRESS=TBD
NEXT_PUBLIC_CHECKIN_CHAIN_ID=84532
NEXT_PUBLIC_BASE_BUILDER_CODE=bc_bh8kp8yz
```

Daily Check-in is optional and onchain. If the check-in contract address is not configured yet,
the app keeps working and shows the Daily Check-in section in a disabled configuration-needed state.
For local or testnet check-in, use Base Sepolia chain id `84532`. Production/mainnet check-in
should use Base Mainnet chain id `8453` and a Base mainnet contract address.
If `NEXT_PUBLIC_BASE_BUILDER_CODE` is present, the Daily Check-in write transaction appends
the ERC-8021 attribution suffix for Base Builder Code tracking.

## Checks

Run the offline provider tests:

```bash
npx --no-install tsc tests/walletHistory.test.ts --outDir .cache/tests --module commonjs --target es2022 --esModuleInterop --skipLibCheck --strict
node --test .cache/tests/tests/walletHistory.test.js
```

Run lint:

```bash
npm run lint
```

Run a production build:

```bash
npm run build
```

## Privacy Notes

- The main app can display a wallet address for active checking
- The downloadable share card never shows a full wallet address
- Share card privacy mode is enabled by default and shows `Private Wallet`
- If privacy is turned off, the share card shows only a shortened wallet address

## Notes

- CDP debug helpers may still exist under `/api/debug`, but CDP is not used in the normal stats flow
- API debug routes are intentionally grouped under `/api/debug`

## Base Builder Notes

- Base Stats is designed as a small Base App-ready wallet activity checker.
- Wallet stats use Blockscout with optional Ankr fallback.
- Base Score is unofficial.
- Daily Check-in is the first optional onchain action for Base Stats.
- Future steps: Base Dashboard registration, Builder Codes / attribution research, and Base App testing.
