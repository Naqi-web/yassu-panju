# Yassu Panju — Data Structures & Algorithms

*Report section: design, implementation and complexity of the DSA used in the game.
Code references are to files in this repository.*

---

## 1. Overview

Yassu Panju Web is a real-time multiplayer game for 2–5 players on separate
devices. A Node.js server is the single source of truth: browsers only send
what a player wants to do, and the server applies the rules using the data
structures below, then broadcasts the new state.

```
 ┌──────────────┐  socket events   ┌──────────────────────┐  method calls  ┌────────────────────────────┐
 │  Browser     │ ───────────────▶ │  GameServer          │ ─────────────▶ │  Engine (pure JS, no I/O)  │
 │  (phone /    │                  │  Express + Socket.IO │                │                            │
 │   laptop)    │ ◀─────────────── │  timers, reconnects  │ ◀───────────── │  RoomManager  (Hash Maps)  │
 └──────────────┘   room:state     └──────────────────────┘    new state   │   └─ Room                  │
                                                                           │       ├─ roster (DynArray) │
                                                                           │       ├─ ring   (Circular) │
                                                                           │       ├─ slapQueue (Queue) │
                                                                           │       └─ log    (Stack)    │
                                                                           └────────────────────────────┘
```

| DSA | Where it lives | Game job |
|---|---|---|
| Circular linked list | `src/ds/CircularLinkedList.js` → `Room.ring` | The 5 chant words, counting that wraps around |
| Queue (FIFO) | `src/ds/Queue.js` → `Room.slapQueue` | Order of slap turns |
| Stack (LIFO) | `src/ds/Stack.js` → `Room.log` | Recent-actions history |
| Dynamic array | `src/ds/DynamicArray.js` → `Room.roster` | Players in seat order, scoreboard |
| Hash map | `Map` in `RoomManager` | Room code → room, socket → player |
| Searching | `Room.isNameTaken`, `RoomManager.findRoom` | Duplicate names, room lookup |
| Sorting (merge sort) | `DynamicArray.sorted` | Ranked scoreboard |
| Modular arithmetic | `src/engine/countRound.js` | Which word loses |

The data structures are written by hand (not library classes) so their
behaviour and cost can be explained and tested. The only built-in structure
used directly is JavaScript's `Map`, which is a hash table.

---

## 2. Circular Linked List — the chant ring

### Structure

Each node stores a chant word, the player who owns it (or `null`) and a
pointer to the next node. The last node points back to the first.

```
        head                                                     tail
         │                                                         │
         ▼                                                         ▼
     ┌────────┐    ┌────────┐    ┌────────┐    ┌──────────┐    ┌────────┐
     │ Yassu  │──▶ │ Panju  │──▶ │  Har   │──▶ │ Kabootar │──▶ │ Dolli  │──┐
     │ Naqi   │    │ Umar   │    │ Ibrahim│    │  null    │    │  null  │  │
     └────────┘    └────────┘    └────────┘    └──────────┘    └────────┘  │
         ▲                                                                 │
         └─────────────────────────── next ────────────────────────────────┘
                    (3 players: Kabootar and Dolli have no owner)
```

### Why this structure

The real game is played in a circle and the count keeps going round. Following
`next` pointers copies that exactly: there is no "end of the array" to check.

When a player is eliminated their **node stays** and only `player` becomes
`null`. That matters, because the word is still chanted in later rounds — it
just belongs to nobody, which is how "nobody is out, pick again" happens.

### Operations

| Operation | How | Time |
|---|---|---|
| `append(word)` | link after `tail`, point new tail to `head` | O(1) |
| `walk(steps)` | follow `next` `steps mod size` times | O(size) = O(5) |
| `findByWord` / `findByPlayer` | linear search, one lap | O(size) |
| eliminate (`clearPlayer`) | find node, set `player = null` | O(size) search + O(1) update |
| `activePlayers()` | one lap, collect non-null | O(size) |

Space: O(5) nodes per room.

---

## 3. Counting algorithm — modular elimination

### Rule

Every active player shows 1–5 fingers. Total = **F**. Starting at Yassu, one
word is chanted per finger. The F-th word loses.

Chanting F words from the head means moving **F − 1** steps, so:

```
            losing index = (F − 1) mod 5
```

### Pseudocode (`countRound` in `src/engine/countRound.js`)

```
countRound(fingers[], ring):
    F ← 0
    for each v in fingers:                 // O(p), p = active players ≤ 5
        if v not an integer in 1..5: error
        F ← F + v
    node ← ring.walk(F − 1)                // walk() applies mod 5 → ≤ 4 moves
    return { total: F, word: node.word, player: node.player }   // player may be null
```

### Worked example (3 players)

```
Picks:  Naqi 1, Umar 1, Ibrahim 1        F = 3
Index:  (3 − 1) mod 5 = 2

Chant:  Yassu(1) → Panju(2) → Har(3)
                                 ▲
                        Ibrahim owns Har → OUT, enqueued for slapping

Next round, Naqi 1 + Umar 1 = 2  →  (2 − 1) mod 5 = 1 → Panju → Umar OUT
Naqi is the last one left → Naqi is the Dodger
```

### Correctness check

The unit test `countRound picks the right word for every total 2..25` checks
every possible total against `words[(F − 1) % 5]`.

### Complexity

Summing is **O(p)** and the walk is at most 4 moves, so a round is **O(p)**
with p ≤ 5. Without the `mod`, walking F steps directly would be O(F) with
F up to 25: the modulo turns a long walk into at most one lap.

### Fairness note

With fewer than 5 players some words have no owner, so some totals land on
nobody and the round is replayed (with 2 players, 3 of every 5 totals). This
follows the agreed rule set. The alternative, counting only owned words
(`(F − 1) mod k` for k active players), would always eliminate someone; it
is a one-line change in `countRound` if wanted.

---

## 4. Queue (FIFO) — slap order

### Structure

A singly linked list with pointers to both ends.

```
 dequeue ◀──  head                              tail  ◀── enqueue
             ┌─────────┐    ┌──────┐    ┌──────────┐
             │ Ibrahim │──▶ │ Umar │──▶ │  Moeez   │──▶ null
             └─────────┘    └──────┘    └──────────┘
            (first out,                 (last out,
             slaps first)                slaps last)
```

### Why this structure

The proposal says eliminated players slap **in the order they went out**.
That is exactly first-in, first-out. Players are enqueued at elimination
and dequeued when their slap turn starts.

A plain JavaScript array with `shift()` would also work, but `shift()` moves
every remaining element one place left, which is O(n). With head and tail
pointers both ends are O(1).

| Operation | Time |
|---|---|
| `enqueue` | O(1) |
| `dequeue` | O(1) |
| `peek`, `isEmpty`, `length` | O(1) |
| `remove(predicate)` (a player quits mid-match) | O(n) |

---

## 5. Stack (LIFO) — action log

```
            push ──▶ ┌──────────────────────────────┐ ◀── top (newest)
                     │ Zara dodged Ibrahim! +100     │
                     ├──────────────────────────────┤
                     │ Ibrahim is lining up a slap   │
                     ├──────────────────────────────┤
                     │ Moeez slapped Zara! +100      │
                     ├──────────────────────────────┤
                     │            ...                │
                     └──────────────────────────────┘ ◀── bottom (oldest)
```

Every event (join, ready, pick result, elimination, slap, dodge) is pushed.
The "Recent actions" panel shows the newest first, which is simply reading
from the top down: `recent(k)` is O(k).

The stack is capped at 50 entries so a long session can't grow memory
forever; when it's full the oldest (bottom) entry is dropped.

| Operation | Time |
|---|---|
| `push`, `pop`, `peek` | O(1) amortized |
| `recent(k)` | O(k) |

---

## 6. Dynamic Array — roster and scoreboard

### Growth by doubling

The roster keeps players in seat order (seat 1 = Yassu, seat 2 = Panju …).
It is a hand-made resizable array: a fixed block of `capacity` slots that is
replaced by a block **twice as big** when full.

```
capacity 2:  [ Naqi | Umar ]                      full → grow
capacity 4:  [ Naqi | Umar | Ibrahim |  ·  ]      copy 2 items, then insert
capacity 4:  [ Naqi | Umar | Ibrahim | Moeez ]    full → grow
capacity 8:  [ Naqi | Umar | Ibrahim | Moeez | Zara | · | · | · ]
```

**Amortized O(1) push:** a copy costs O(n), but it only happens when the size
reaches 1, 2, 4, 8, … The total copying for n pushes is at most
1 + 2 + 4 + … + n < 2n, so the average cost per push is constant.

| Operation | Time |
|---|---|
| `get(i)`, `set(i)` | O(1) |
| `push` | O(1) amortized, O(n) worst case |
| `removeAt(i)` | O(n), shifts later elements left |
| `findIndex` / `find` (linear search) | O(n) |
| `sorted(compare)` (merge sort) | O(n log n) |

### Scoreboard: merge sort

The scoreboard is a sorted copy of the roster: points high to low, ties by
name. Merge sort splits the list in half, sorts each half and merges them.

```
          [Umar 100, Naqi 0, Zara 200, Moeez 100]
                 /                     \
        [Umar 100, Naqi 0]      [Zara 200, Moeez 100]
          /         \              /            \
     [Umar 100]  [Naqi 0]    [Zara 200]   [Moeez 100]
          \         /              \            /
        [Umar 100, Naqi 0]      [Zara 200, Moeez 100]
                 \                     /
          [Zara 200, Moeez 100, Umar 100, Naqi 0]
```

Merge sort is **O(n log n)** in every case and **stable**, so players with
the same points always keep the same order. That stops the scoreboard
"flickering" between updates.

---

## 7. Hash Maps — rooms and sockets

`RoomManager` uses two JavaScript `Map`s (hash tables):

```
   rooms                                   sockets
 ┌──────────┬──────────────┐           ┌────────────────┬──────────────────────────────┐
 │ "AB9YTP" │ ─▶ Room {…}  │           │ "xK3…" (socket)│ ─▶ { code:"AB9YTP", player }│
 │ "ZBRC2R" │ ─▶ Room {…}  │           │ "p9Q…"         │ ─▶ { code:"AB9YTP", player }│
 └──────────┴──────────────┘           └────────────────┴──────────────────────────────┘
```

Every message from a phone arrives with only its socket id. One lookup in
`sockets` gives the room code and player, and one lookup in `rooms` gives the
room — both **O(1) on average**. Without the maps the server would have to
scan every room and every player on every click: O(R · n).

The second map also enables **reconnecting**: when a phone refreshes it gets
a new socket id, so the server simply points the new socket id at the same
player entry (after checking a secret token).

**Room codes** are 6 characters from a 31-letter alphabet (no 0/O, 1/I/L):
31⁶ ≈ 887 million codes. A new code is checked with `rooms.has(code)` and
regenerated on a clash, so creating a room is O(1) expected.

| Operation | Average | Worst case |
|---|---|---|
| `findRoom(code)` | O(1) | O(R) (all keys collide; not seen in practice) |
| `getEntry(socketId)` | O(1) | O(S) |
| insert / delete | O(1) | O(R) |

---

## 8. Searching

| Search | Method | Time | Why this method |
|---|---|---|---|
| Room by code | Hash lookup | O(1) avg | Many rooms on the server |
| Player by socket | Hash lookup | O(1) avg | Happens on every event |
| Duplicate name in a room | Linear search, case-insensitive | O(n), n ≤ 5 | Tiny list; a hash would cost more to build than it saves |
| Player by id in a room | Linear search | O(n), n ≤ 5 | Same reason |
| Word / player in the ring | Linear search, one lap | O(5) | Ring is fixed at 5 nodes |

---

## 9. Slap & Dodge timing

For each slap turn the server picks a window W, a random whole number in
[400, 600] ms. The swing animation takes exactly W, so the hand lands when the
window closes: the Dodger has to pull before it lands.

```
 time ─────────────────────────────────────────────────────────────▶
          slapAt                       slapAt + W
            │◀────────── window W ────────▶│
   tap here: flinch (0.5 s pause)  pull here: DODGE   pull here / never: HIT
 ───────────┼──────────────────────────────┼───────────────────────────
```

| Situation | Result | Points |
|---|---|---|
| Dodger taps before the swing | Flinch: taps pause for 0.5 s | none |
| Pull within W after the slap | DODGE | +100 Dodger |
| Pull later than W, or never | HIT | +100 slapper |
| Slapper never slaps (20 s limit) | DODGE | +100 Dodger |

Judging is a handful of comparisons: **O(1)**.

**Removing network delay from the result.** If the server timed the dodge,
a player on slow Wi-Fi would lose: they see the swing late and their tap
arrives late. Instead the timing is done on the Dodger's own device:

```
 server          slap:turn {W} ─────▶ every device PRELOADS a W-ms swing animation
 slapper taps ─▶ server: slapAt
 server          slap:swing ────────▶ each device starts its swing when the signal arrives
 Dodger's phone  t0 = performance.now()                (swing starts on this screen)
 Dodger taps     reaction = performance.now() − t0  ─▶ server
 server          pullAt = slapAt + clamp(reaction, 0, now − slapAt)
                 DODGE if pullAt − slapAt ≤ W, else HIT
```

Screens may start the swing a few milliseconds apart, but each one plays the
same W-ms timespan, and the Dodger is judged on their own screen's timespan.
If the hand lands on the Dodger's screen first, the phone reports "landed"
and the server scores a hit at once. A fallback timer (W + 2.5 s) covers a
phone that drops off.

The server still checks the reported number: it can't be negative and can't
be longer than the time that really passed on the server since the slap.
This trusts the Dodger's device a little, which is a fair trade for a game
between friends. All of it is O(1).

---

## 10. Full match flow

```
 LOBBY ──start──▶ COUNTING ──(1 player left)──▶ SLAP ──(queue empty)──▶ FINISHED
   ▲                 │  ▲                          │  ▲                    │
   │                 └──┘ next round               └──┘ next slapper       │
   └────────────────────────────── rematch (points kept) ──────────────────┘
```

1. **Lobby:** `addPlayer` (linear search for duplicate names) → `roster.push`.
2. **Start:** words assigned in seat order → ring nodes get their players.
3. **Each round:** collect picks (`Map` player → fingers), random pick for
   anyone past the 10 s limit, `countRound`, eliminated player → `slapQueue.enqueue`.
4. **Slap phase:** `slapQueue.dequeue()` gives each slapper in turn; the judge awards points.
5. **End:** scoreboard = merge-sorted copy of the roster. Every step was pushed onto the log stack.

---

## 11. Complexity summary

n = players in a room (≤ 5), R = live rooms, F = finger total (≤ 25), L = log limit (50).

| Operation | Time | Space |
|---|---|---|
| Create room (code + insert) | O(1) expected | O(n) per room |
| Join room (hash lookup + name search) | O(1) + O(n) | O(1) |
| Find room / player behind a socket | O(1) average | — |
| Counting round | O(n) | O(n) picks |
| Eliminate a player | O(5) search + O(1) enqueue | O(1) |
| Next slap turn | O(1) dequeue | O(1) |
| Judge a slap | O(1) | O(1) |
| Log an action | O(1) amortized | O(L) total |
| Recent actions | O(k) | O(k) |
| Scoreboard | O(n log n) | O(n) |
| Chant animation sequence | O(F) | O(F) |
| Whole server | — | O(R · n + R · L) |

---

## 12. Testing

`npm test` runs 36 automated tests (Node's built-in test runner):

- **Data structures:** circular wrap-around, FIFO and LIFO order, the queue
  after removing from the middle and the tail, array doubling, merge-sort
  stability.
- **Engine rules:** every total from 2 to 25, correct elimination, "nobody holds
  the word", random picks on timeout, slap scoring, the flinch rule, host
  hand-over, unique room codes, reconnect tokens.
- **Live server:** real Socket.IO clients play a complete match, check lobby
  errors (full room, duplicate name, wrong code, non-host start), timeouts,
  disconnects, and rejoining after a refresh.

`npm run simulate` plays a full 5-player match in the terminal, printing
every round, the slap queue and the final scoreboard.
