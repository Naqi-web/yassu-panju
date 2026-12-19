# Yassu Panju — DSA Game Engine + Multiplayer Server

- **Phase 1 (`src/`):** plain Node.js engine with every game rule and data
  structure. No packages, no timers, no sockets.
- **Phase 2 (`server/`, `public/`):** Express + Socket.IO server that runs real
  rooms on top of the engine, plus a plain test page to play from phones and
  laptops.
- **Phase 3 (`public/`):** the desi-themed frontend: rolling jalebi loader,
  floating Punjabi food background, phulkari border, food logos, SVG hand
  signs, chant animation round the ring, slap & dodge animation, podium.

## Run it

```bash
npm install                                # once: express, socket.io
npm start                                  # http://localhost:3000
npm test                                   # 36 tests: data structures, engine, live server
npm run simulate                           # full 5-player match in the terminal
node scripts/simulate.js --players 3 --seed 7   # repeatable run
```

**Playing on phones:** `npm start` prints a `Network:` address such as
`http://192.168.1.5:3000`. Phones on the same Wi-Fi open that address. If it
doesn't load, allow Node.js through Windows Firewall (Windows asks the first
time you run it; tick "Private networks").

## More docs

- [`DEPLOY.md`](DEPLOY.md): put the game online for free on Render, step by step.
- [`docs/DSA-REPORT.md`](docs/DSA-REPORT.md): report section on every data structure and algorithm, with diagrams and complexity.

## Rules the engine implements

1. **Lobby:** a host creates a room and gets a 6-character code. Up to 4 more
   players join with it (2–5 total). Names must be unique in the room. When
   everyone is ready, the host starts.
2. **Chant words:** players get a word in seat order:
   `Yassu → Panju → Har → Kabootar → Dolli`, wrapping back to Yassu.
3. **Counting round:** every active player shows 1–5 fingers (random pick if
   they miss the 10 s timer). Total `F`. One word per finger from Yassu.
   The losing word is `chant[(F − 1) mod 5]`; its owner is out.
   If nobody holds that word (fewer than 5 players, or its owner is already
   out), nobody is out and everyone picks again.
4. **Slap & Dodge:** the last player left is the **Dodger**. Eliminated
   players slap in the order they went out (FIFO queue). Each turn the server
   picks a window of 400–600 ms and the hand takes exactly that long to come
   down. Pull before it lands: dodge (+100 Dodger). Too slow or no pull: hit
   (+100 slapper). Tapping before the swing is a flinch: nothing happens except
   a 0.5 s pause on your taps. A slapper who doesn't slap within 20 s gives the
   Dodger the point.
5. **Scoreboard:** sorted by points. Points carry over to rematches.

## Folder layout

```
src/
  ds/
    CircularLinkedList.js   ring of 5 chant words (node -> player | null)
    Queue.js                linked-list FIFO for slap order
    Stack.js                LIFO action log
    DynamicArray.js         hand-made resizable array + merge sort
  engine/
    constants.js            all numbers in one place
    countRound.js           countRound(fingers, ring), (F-1) mod 5
    slapJudge.js            O(1) hit/dodge decision
    Room.js                 one room's state machine
    RoomManager.js          hash maps: code -> room, socket -> player
  index.js                  require('./src') exports everything
server/
  index.js                  Express app, HTTP API, starts the server
  GameServer.js             socket events -> engine, timers, disconnects
public/
  index.html                all screens: home, lobby, game, finished
  css/style.css             desi theme, animations, mobile-first layout
  js/art.js                 every picture as SVG drawn in code (jalebi, hands, food)
  js/app.js                 socket events -> screens and animations
test/                       unit tests + live server tests
scripts/simulate.js         terminal match
```

## Data structures and where they are used

| DSA | Where | Why |
|---|---|---|
| Circular linked list | `Room.ring` | Counting wraps Dolli → Yassu forever; following `next` models that with no bounds checks. Eliminated players leave a `null` node so the word is still chanted. |
| Queue (FIFO) | `Room.slapQueue` | First player out is first to slap. Linked list gives O(1) at both ends (array `shift()` would be O(n)). |
| Stack (LIFO) | `Room.log` | Newest action is on top, so "recent actions" is a read from the top. Capped at 50 entries. |
| Dynamic array | `Room.roster`, scoreboard | Seat order with O(1) index access; doubles capacity when full. Scoreboard is a merge-sorted copy. |
| Hash map (`Map`) | `RoomManager.rooms`, `RoomManager.sockets` | Room code → room and socket id → player in O(1) average, so a socket event finds its room instantly. |
| Searching | `Room.isNameTaken`, `RoomManager.findRoom` | Linear scan for duplicate names (n ≤ 5); hash lookup for room codes. |
| Sorting | `DynamicArray.sorted` | Merge sort, stable, so tied players keep a fixed order. |
| Modular arithmetic | `countRound` | `(F − 1) mod 5` gives the losing word in O(1) arithmetic, then a ≤ 5 step walk. |

## Time and space complexity

`n` = players in a room (≤ 5), `R` = live rooms, `F` = finger total (≤ 25), `L` = log limit (50).

| Operation | Time | Notes |
|---|---|---|
| `CircularLinkedList.append` | O(1) | tail pointer |
| `CircularLinkedList.walk(steps)` | O(steps mod 5) = O(1) | at most one lap |
| `findByWord` / `findByPlayer` | O(5) | linear search on the ring |
| `Queue.enqueue` / `dequeue` / `peek` | O(1) | head and tail pointers |
| `Queue.remove` (player left) | O(n) | rare |
| `Stack.push` / `pop` / `peek` | O(1) amortized | `recent(k)` is O(k) |
| `DynamicArray.push` | O(1) amortized | O(n) on a resize |
| `DynamicArray.get` / `set` | O(1) | |
| `DynamicArray.removeAt` | O(n) | shifts left |
| Merge sort scoreboard | O(n log n) time, O(n) space | |
| `countRound` | O(n) | sum picks, then O(1) walk |
| `chantSequence` (animation) | O(F) | |
| `Room.addPlayer` | O(n) | duplicate-name scan |
| `Room.resolveRound` | O(n) | |
| `judgeSlap` | O(1) | |
| `RoomManager.findRoom` / `getRoomBySocket` | O(1) average | `Map` |
| `RoomManager.generateCode` | O(1) expected | 31⁶ ≈ 887 million codes |

**Space:** O(n) per room (roster, ring of 5, queue, picks) plus O(L) log,
so O(R · n) for the whole server.

## Phase 2: the server

**How it fits together.** The browser only sends what a player wants to do
("pick 3", "slap"). The server checks it with the engine, changes the state,
and sends the new public state to everyone in the room. Nobody's device
decides anything, so nobody can cheat by editing the page.

```
phone/laptop  --socket event-->  GameServer  --method call-->  Room (engine)
     ^                               |
     +------ room:state, results ----+   (to every socket in the room)
```

**Socket events, client → server.** Each takes a callback that gets
`{ ok: true, ... }` or `{ ok: false, error: { code, message } }`.

| Event | Payload | What it does |
|---|---|---|
| `room:create` | `{ name, avatar }` | New room with a 6-character code; you are host |
| `room:join` | `{ code, name, avatar }` | Join by code (case doesn't matter) |
| `room:rejoin` | `{ code, playerId, token }` | Take your seat back after a refresh |
| `room:leave` | | Leave the room |
| `player:ready` | `{ ready }` | Toggle ready in the lobby |
| `game:start` | | Host only, needs 2+ players all ready |
| `round:pick` | `{ fingers }` | Pick 1–5 (can change until the round resolves) |
| `slap:hit` | | Slapper swings |
| `slap:pull` | | Dodger pulls away |
| `game:rematch` | | Host only, back to the lobby, points kept |

**Server → clients in the room**

| Event | When |
|---|---|
| `room:state` | After every change. Full public state from `Room.getState()` |
| `round:result` | A counting round finished: picks, total, chant sequence, who is out |
| `slap:turn` | A slap turn opened: `{ slapperId, dodgerId, maxMs }` |
| `slap:swing` | The slapper pressed slap. The Dodger should pull now |
| `slap:result` | Who won the turn and why |
| `match:over` | Final scoreboard |

**HTTP API:** `GET /api/rooms/:code` (does the room exist, is it joinable,
which logos are taken), `GET /api/config` (logos, chant words, limits),
`GET /api/health`.

**Timers** live only in `GameServer`, never in the engine:

| Timer | Default | |
|---|---|---|
| Pick timeout | 10 s | idle players get a random pick |
| Reveal pause | 4.5 s | after each round, so the chant animation can play; picks are closed |
| Slap turn | 6 s | slapper must swing in this time |
| Dodge window | 400–600 ms | secret, random per turn, measured on the server clock |
| Gap between turns | 2.5 s | |

**Disconnects:** a player who closes the tab is removed. In the lobby they
leave the list. Mid-match they are taken out of the ring and the slap queue,
which can end the counting phase early. The host role passes to the next
player, and an empty room is deleted along with its timers.

**Reconnecting:** if a phone locks or the page is refreshed, the player keeps
their seat for 20 s and is shown as reconnecting. The browser keeps a secret
token for its seat (per tab) and rejoins automatically. Pressing **Leave room**
gives the seat up at once.

**Fair dodging over Wi-Fi:** the swing animation is preloaded at the start of
each turn with that turn's exact length. The slap only sends a signal; every
device starts its own copy when the signal arrives, so all screens play the
same timespan. The Dodger's own device times the reaction (from when the swing
started on that screen to the tap) and sends that number, so network delay
never counts against the Dodger (see `Room.pullWithReaction`). The server
caps the reported time at what really passed. Buttons fire on touch-down,
and the whole table is a tap target.

**Known limits (fine for a uni demo):** rooms live in memory, so restarting
the server clears them. The 400–600 ms window includes network delay, which
is fair on the same Wi-Fi but harder over slow mobile data.

**Logos:** `jalebi, samosa, lassi, ladoo, chai, paratha, golgappa, kulfi`.
If a player doesn't choose one, they get the first logo nobody is using.

Every engine error is a `GameError` with a `code` (`ROOM_FULL`, `NAME_TAKEN`,
`NO_ROOM`, `NOT_HOST`, `BAD_PICK`, `PICKS_CLOSED`, ...) so the page can show
the player a friendly message.

`getState()` never reveals other players' picks mid-round or the secret slap
window, so clients cannot cheat by reading the network traffic.

## Phase 3: the frontend

Plain HTML, CSS and JavaScript, no framework and no image files. Every
picture (jalebi, hands with 1–5 fingers and bangles, 8 food logos) is SVG
drawn in `js/art.js`, so the site is small and loads fast on phones.

| Screen | What happens |
|---|---|
| Loader | A jalebi rolls back and forth across a plate while the page connects and while creating/joining a room |
| Home | Name, pick a food logo, create a room or type a 6-letter code. Invite links (`/?room=CODE`) fill the code in. Logos already used in that room are greyed out |
| Lobby | Big room code, share/copy invite, 5 seats showing which chant word each seat gets, ready badges, host crown, start button for the host |
| Counting | The 5 words sit in a circle with each owner's logo. A ring timer counts down. Players tap a hand showing 1–5 fingers. After everyone picks, all hands pop up, the highlight hops word by word round the ring, and the losing word shakes: OUT! or "Safe!" if nobody holds it |
| Slap & Dodge | A wooden table with two hands. The slapper's hand wiggles, swings down on SLAP, and the Dodger's hand slides away on PULL. THAPP! burst and screen shake on a hit, WHOOSH! on a dodge. Phones vibrate. Space bar works on laptops |
| Finished | Podium for the top 3, full scoreboard, falling food confetti, rematch button for the host |

The scoreboard and recent-actions log sit under the game on phones and in a
sidebar on wide screens. Fonts are Baloo 2 and Poppins from Google Fonts; with
no internet the page falls back to system fonts and still works.
