# 🍌 Do Not Feed the Undead

A co-op first-person banana shooter for phone and desktop browsers. You're a chimp; the zoo animals are zombies. 1–4 players, four modes, invite friends with a text message.

- **Feeding Frenzy (flagship):** endless round-based survival on three maps the host picks in the lobby: **Midnight Promenade**, **Glasshouse After Dark** and **Polar Pier**. Earn your own Banana Bucks, pool them into gates, buy weapons at kiosks, roll the Mystery Produce Crate, restore power, upgrade at the Ripening Press, drink perks. A trader break with ready-up follows each round; an elite arrives every 5th round and each map's boss every 10th.
- **Classic modes:** Last Tram Out · Zoo Blackout · Boss Rush (every mode works solo)
- **13 fruit weapons**, two carried at once, each with its own first-person model, sound, reload and a Ripened upgrade that changes how it behaves
- **Zombie zoo:** penguins, flamingos, rhinos, hyenas, tortoises (shield the penguins behind them), howler monkeys (call reinforcements unless interrupted), elites (Penguin King, Armored Rhino, Howler Alpha) and bosses (Zombie Elephant, Strangler Python, Walrus Warlord)
- **Stack:** Three.js + TypeScript + Vite client, Node + Express + Socket.IO server, one shared simulation (`shared/sim`) that runs on the server for online rooms and in the page for solo
- No asset files: every model, texture and sound is generated in code

## Run it locally

Requires Node 20+ (tested on Node 22).

```bash
cd do-not-feed-the-undead
npm install
npm run build
npm start
```

Open **http://localhost:3000**. To play with a phone on the same Wi-Fi, open `http://<your-computer's-LAN-IP>:3000` on the phone (for example `http://192.168.1.20:3000`); invite links use whatever address you opened.

Development mode with hot reload (client on :5173, server on :3000):

```bash
npm run dev
```

### Tests

```bash
npm test               # 56 headless simulation tests (vitest)
npm run build          # needed before the browser suites
npm run test:e2e       # two independent Chromium browsers play together through all 4 modes
npm run test:devices   # 11 phone/tablet profiles, portrait + landscape, real touch input in a busy round
node tests/e2e/shots.mjs  # one in-game screenshot per map + a throttled fps probe (tests/e2e/out/maps/)
```

The browser suites use Playwright's Chromium (`npx playwright install chromium` if you don't have it). They start their own server with `DEBUG_TOOLS=1` on ports 3107/3108. Screenshots land in `tests/e2e/out/`.

## Put it online (one public URL for friends on any network)

The game is a single Node process that serves the page and the multiplayer socket on `$PORT`, so any Node host works. Use **one instance** (rooms live in memory).

### Option A — Render (free tier, easiest)
1. Push this folder to a GitHub repo.
2. On render.com: **New → Web Service**, pick the repo.
3. Runtime **Node**, Build command `npm ci && npm run build`, Start command `npm start`.
4. Deploy, then share the `https://<name>.onrender.com` URL. Rooms are created from there and invite links point at it.

(Free Render services sleep when idle; the first visit takes ~30 s to wake up.)

### Option B — Railway
New project → Deploy from GitHub repo. Railway detects Node; set Build `npm ci && npm run build`, Start `npm start`. Under **Settings → Networking** click **Generate Domain**.

### Option C — Docker / Fly.io
```bash
docker build -t undead-zoo .
docker run -p 3000:3000 undead-zoo
# or on Fly.io:
fly launch --internal-port 3000 --now   # uses the Dockerfile; keep it to 1 machine
```

### Option D — temporary URL from your own computer (no account)
```bash
npm run build && npm start
npx cloudflared tunnel --url http://localhost:3000
```
cloudflared prints an `https://….trycloudflare.com` address that works from any network while your computer stays on.

All options give HTTPS, which phones need for full-screen and audio unlocking. WebSockets are used where allowed, with automatic long-polling fallback for restrictive networks.

### Environment variables
| Var | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP + Socket.IO port |
| `RECORDS_FILE` | `server/records.json` | where fastest Boss Rush clears / best Feeding Frenzy round per map are saved |
| `DEBUG_TOOLS` | off | `1` enables test/debug commands (skip wave, god mode…). **Never enable in public deployments.** |

## How to play
- **Phone:** left thumb moves (floating stick), swipe the right side to look. Hold 🍌 FIRE and drag it to aim while shooting. Jump / swap / peel (reload) by your right thumb. Landscape is best; portrait works. Settings: sensitivity, auto-fire, aim assist, invert, graphics quality, mute.
- **Desktop:** click to lock the mouse, WASD, Space jump, Q / mouse wheel / 1–2 swap, R reload, E (or F) USE. Mute is the 🔊 button, always on screen.
- **USE:** walk up to a barricade, kiosk, the Fruit Cart, the crate, the Press, a perk stand or the power switch: a prompt shows the price and what it does. Hold USE at a gate to keep chipping in (on phones the ✋ USE button appears when something is in reach).
- **Learn the tells:** penguins crouch and wobble, then slide straight (sidestep). Flamingos pull their heads back before spitting. Rhinos scrape a hoof and show a red lane; dodge so they hit a wall and get stunned. The elephant rears up; jump the shockwave.
- **Teamwork:** stand next to a downed chimp for 3 s to revive. In Feeding Frenzy, Bucks are per player and support pays too (assists, revives, healing with the Smoothie Sprayer, frost shatters). Gate prices are pooled.
- **Reconnect:** if your phone locks or you switch apps, reopen the page within 90 s and you're back in your slot.

## Project layout
```
shared/      constants, weapons, protocol, room logic
shared/maps/ the three MapDefs (geometry, zones, gates, entrances, kiosks, secrets)
shared/world/ layered collision (floors, ramps, bridges, gates)
shared/sim/  simulation: enemies & AI, projectiles, economy, revives, survival rounds, classic modes
server/      Express + Socket.IO host, records
client/      index.html, src/ (game, render [mapview + per-map themes loaded on demand], input, ui, audio, net)
tests/       sim/ (vitest), e2e/ (Playwright: run.mjs two-player, devices.mjs)
```
