# Met het Mes op Tafel — Trivia & Inzet

A web-based trivia and betting game inspired by the Dutch TV show
*Met het Mes op Tafel*. Three contestants answer the same four questions in
secret; the correct answers are revealed, and then the table bids for a central
pot before the sheets are opened. Built for online play with a room code — each
player on their own PC — with the one-screen modes tucked into a side card.

![status](https://img.shields.io/badge/status-playable-e8c478)

## Play

```bash
npm install
npm run dev
```

`npm run dev` starts the Vite client on `http://localhost:5173` and the game
server on port `8787` (Vite proxies `/ws`).

Modes:

- **Online** — the main table: everyone on their own device and the host shares a
  room code. Two players make a two-player game; a third can still join.
- **Solo**, **Duo** and **Lokaal** — the same game on one screen, in the compact
  side card of the start screen: you against two bots, two friends plus a bot,
  or three players passing the screen with a curtain for secret answers.

The end screen shows the final leaderboard and the pot each player took home.

**Question sets.** Before starting, pick which bank to play: **Klassiek** (440
questions across the eleven trivia categories) or **Memes** (60 funny and
internet-culture questions). The meme set is smaller, so it caps the table at
seven rounds instead of nine. Online, the host picks the set when creating the
room and everyone else plays that set.

## Online with a friend

1. Start the game (`npm run dev`) on the PC that hosts the table, enter your
   name and pick **Nieuwe tafel**. The question set and number of rounds live
   under **Meer instellingen**; the defaults are Klassiek and seven rounds.
2. The waiting room shows a **tafelcode** (five characters) and an
   **invite link** that already contains your network address, e.g.
   `http://192.168.x.x:5173/?room=3CNC8`.
3. Your friend opens that link (or the same URL and fills the code under
   **Deelnemen**) on their own PC, in the same Wi-Fi network.
4. When the second player sits down, the host presses **Start het spel**. Two
   humans means a two-player game — no bot fills the third chair. A third human
   can still join before the start.

Things worth knowing:

- Online everyone fills in their sheet at the same moment on one shared
  countdown. When the last sheet is locked, the correct answers appear on every
  screen; the host then opens the bidding round (it opens by itself when the
  reveal timer runs out). Sheets still can't be submitted twice, and when the
  clock hits zero the sheets that are still open are locked empty.
- The correct answers become public before the bidding starts, but the written
  sheets and the scores stay on the server until the round is settled. Every
  player only receives their own sheet, and only the player whose turn it is can
  bid.
- The host may add up to four topics when creating a classic table (for
  example *wielrennen, Frankrijk*). The server then assembles one question pool
  before the first round and plays it through the same reducer as the shipped
  bank, so shootouts draw from it too. If the model is unavailable or its
  questions don't validate, the table silently plays the classic bank instead —
  a game always starts. Set `OPENAI_API_KEY` in `.env` on the game server to
  enable it.
- Refreshing a page keeps your seat: the browser stores a resume token, so you
  rejoin the same table after a reload or a short network drop.
- Windows may ask to allow Node through the firewall the first time. Allow it on
  private networks, otherwise the other PC cannot connect.
- Players on another network cannot use the `192.168.x.x` invite link — see
  **Sharing over the internet** below.

## Sharing over the internet

The invite link the waiting room shows contains your local address, so it only
works inside your own network. To let someone elsewhere join, expose the game
through a tunnel.

1. Build and serve the app from one port (stop `npm run dev` first, it holds
   `8787`):

   ```bash
   npm run build && npm start
   ```

2. Tunnel that port with [cloudflared](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)
   (no account needed):

   ```bash
   cloudflared tunnel --url http://localhost:8787
   ```

   It prints a public `https://….trycloudflare.com` address. Open that address
   yourself, create a table, and send the invite link it now shows — the link
   picks up the public hostname automatically.

Worth knowing: a quick tunnel's hostname is random and changes every time
cloudflared restarts; the PC running it has to stay awake; anyone with the URL
can reach the lobby, though a table code is still needed to sit down; and rooms
live in memory, so restarting the server ends open tables. If you would rather
run the dev server behind the tunnel, `vite.config.ts` already allows
`*.trycloudflare.com` — point the tunnel at port `5173` instead and the `/ws`
proxy follows.

## Rules in one minute

1. **Vier vragen** — every round deals four questions from different
   categories. Everyone starts with **€750** and pays an obligatory opening
   stake before the questions: **€10** in round 1, **€20** in round 2, **€40**
   in round 3 and **€80** from round 4 onwards. All four answers go on one
   secret sheet; online all sheets are written at the same time.
2. **De antwoorden** — once every sheet is locked, the table sees the four
   correct answers. You know how you did; the other sheets stay closed.
3. **Inzetten** — the obligatory stake is already in the pot, so bidding opens
   with a raise or a fold. Raises go in steps of €10, up to €50 above the
   obligatory stake of the round; you can call, raise or fold. Every extra bet is paid from your bankroll straight into the
   pot. If all opponents fold, the last player may still raise or fold.
4. **Onthullen** — all sheets open. The pot is claimed by the non-folded
   player with the **most correct answers**. If several players tie for the
   top score, they play a shootout for the pot instead of splitting it. If no
   remaining player has a correct answer, the pot carries over and grows.
5. **Shootout** — only the tied top scorers may buzz (keys `1`–`3`, one per
   seat). A correct answer takes the whole pot. A wrong answer eliminates you:
   with two players the other one wins at once, with three a fresh question
   goes to the two survivors. If nobody buzzes in time, a new question follows;
   when the bank runs out, the pot is split. The last round ends on the end
   screen — there is no finale shootout.

## Stack

- React 19 + TypeScript + Vite
- Pure reducer state machine, no external state or UI libraries
- Authoritative Node game server (`ws`) that owns rooms and redacts state
- WebAudio-synthesised sound effects, no audio assets
- JSON question bank split in two sets: 440 classic questions across 11
  categories, and 60 Dutch meme and comedy questions in their own category
- Vitest for reducer, answer-matching, room/projection and full-game tests

## Structure

```text
src/
  App.tsx                 screen routing, sound preference, rules modal
  game/
    machine.ts            pure reducer: answers → answer reveal → bidding → reveal → shootout
    engine.ts             constants, obligatory stakes, player creation, bidding helpers
    ai.ts                 bot answer, bid, buzz and shootout logic
    matching.ts           accent/punctuation-insensitive answer matching
    data/questions.json   440 classic and 60 meme questions with accepted alternatives
    machine.test.ts       rules and scoring tests
    simulation.test.ts    20 complete solo games driven by the AI
  hooks/
    useGame.ts            timers and bot scheduling (local modes)
    useGameAudio.ts       reducer events → sound cues
    useOnlineGame.ts      WebSocket client: rooms, resume, reconnects
  net/protocol.ts         shared client/server message and room types
  components/             lobby, online room, table, seats, pot, phases
  styles.css              broadcast-style dark/gold responsive theme
  online.css              online lobby and waiting-room styles
server/
  index.ts                HTTP + WebSocket server, turns, timers, redaction
  room.ts                 room codes, host handover, seats, tokens
  projection.ts           per-player view: other sheets stay hidden
  bots.ts                 bot answers and bids on a timer
  main.ts                 dev/production entry (`tsx server/main.ts --serve`)
```

## Commands

```bash
npm run dev         # Vite client + game server together
npm run dev:client  # client only
npm run dev:server  # game server only (port 8787)
npm run build       # typecheck + production build
npm start           # serve dist and the WebSocket on one port
npm test            # vitest run
npm run test:e2e    # build + Playwright: speelt complete potjes in Chromium
npm run test:e2e:headed  # hetzelfde, met een zichtbaar browservenster
npm run typecheck   # tsc --noEmit
```

## Testing

Two layers, one command each. The game is a state machine that spans screens,
so the interesting failures are not in a single function: they are a sheet that
lands in the wrong seat, a pot that is claimed by a folded player, a round that
skips a phase. The tests are aimed at exactly that.

### Unit and integration — `npm test`

65 Vitest tests over seven files, no browser needed, under two seconds:

| File | Tests | What it pins down |
|---|---|---|
| `machine.test.ts` | 41 | the reducer: turns, bid steps, folding, tie shootout, carry-over |
| `questions.test.ts` | 4 | question bank: unique ids and prompts, category sizes, non-empty answers |
| `generation.test.ts` | 6 | generated pools: schema checks, bank dedupe, top-up, fallback, reducer feed |
| `matching.test.ts` | 5 | answer matching: case, accents, articles, typos, alternative spellings |
| `projection.test.ts` | 3 | what each player receives over the socket — another player's sheet stays closed |
| `online.test.ts` | 5 | rooms: create, join, start, no secret sheets, a generated pool at the table, bank fallback |
| `simulation.test.ts` | 1 | twenty complete games against the bots, checked for illegal state |

The projection tests are the security-relevant ones: they assert the server,
not the UI, is what keeps the other sheets hidden. A change that leaks them
fails there even if the screens look right.

### End-to-end — `npm run test:e2e`

This builds the app, serves it on port `8899` in a temporary Node process (so a
live table on `8787` is left alone) and plays four complete games in Chromium:

- a solo classic game of five rounds, through the tie shootouts and the end screen;
- a solo meme game of five rounds;
- a three-player local game with the pass-the-screen curtain;
- a two-player online game in two browser contexts, joined with a room code.

Each round the scripts read the four questions from the screen, answer them
from `src/game/data/questions.json`, check the answer reveal, bid, check the
pot and score, and finish any tie shootout. They read the question bank instead of
hard-coding answers, so the suite keeps working when questions change — and
fails loudly if the screen shows a question that is not in the bank.

Run `npx playwright install chromium` once to fetch the browser. A failure
keeps a screenshot in `test-results/` (add `--trace on` for a Playwright
trace); the config also gives each run its own server and a 1280×900 viewport,
so a run never depends on a table that happens to be open.

## Notes

- Answers are normalised for case, accents and articles, with small typo
  tolerance and alternative spellings per question.
- The seeded RNG makes bot decisions and question shuffles reproducible from a
  game seed. Bots answer all four questions of their sheet in one turn and bid
  on how many they actually got right, which they know once the answers are on
  the table.
- Local modes run entirely in the browser. Online rooms run on the bundled
  Node server; no external service or database is involved and rooms live in
  memory, so a restart of the server ends open tables.
