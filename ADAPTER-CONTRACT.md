# NTH STAR Online SDK — Adapter Contract (frozen, v1.1.0)

This is the frozen contract a game must satisfy to go online on the shared
SDK (`src/online-1.1.0.js`). Derived from the SDK header (identical in the
Tap TaP and Tic Tac Triumph v1.0.0 copies) and proven by the two live
adapters:

- Tic Tac Triumph adapter — `~/workspace/tic-tac-triumph-card/game.js`
  (~line 150, ~60 lines). A move is `{type:'place'|'buff'|'attack',
  index, roll}` or `{type:'pass', roll}`.
- Tap TaP adapter —
  `~/workspace/global-game-mode-taptap-pilot/repo-main/index.html`
  (~line 1387, ~100 lines). A move is one whole turn:
  `{type:'place'|'remove'|'pass', roll:0-5, grid:0-1, cell:0-15,
  piece:id}`.

The SDK never knows any game's rules. The adapter is the ONLY per-game
online code.

## 1. Adapter interface

```js
var MyGameAdapter = {
  gameId: 'my-game',            // string, MUST be in APPROVED_GAME_IDS
  createInitialState: function () { /* -> plain-JSON state for a new game */ },
  isLegalMove: function (state, move, side) { /* -> boolean */ },
  applyMove: function (state, move, side) {
    /* -> { state, bonusTurn:boolean, winner:0|1|null, draw:boolean } */
  },
  // Optional:
  serialize: function (state) { /* -> plain JSON (default: state as-is) */ },
  deserialize: function (state) { /* -> game state (default: state as-is) */ },
  checkWinner: function (state) { /* optional helper; applyMove's return wins */ },
};
```

Rules the adapter must obey:

- `side` is the ROOM side, `0 | 1` — NOT the game's internal player
  number. The adapter maps room sides to its own players (TTT: `player =
  side + 1`; Tap TaP: `s.current = side` on a deep copy).
- `applyMove` MUST NOT mutate its input state. Deep-copy first, then
  return the new state (both live adapters `JSON.parse(JSON.stringify(
  state))` at the top).
- `bonusTurn: true` keeps the SAME turn (Roll-a-Six / bonus turns). The
  SDK owns the turn (`room.turn`); the adapter does NOT check whose turn
  it is — the SDK rejects out-of-turn moves before the adapter runs.
- `winner` is the winning ROOM side (`0 | 1`), or `null`. `draw: true`
  ends the game as a draw. The adapter returns the winner; the SDK
  writes the room/result docs.
- Pressure / end-of-round / end-of-game effects are the adapter's job:
  apply them inside `applyMove` before returning (TTT applies pressure
  and re-checks the winner there; Tap TaP applies win/draw detection
  from its `placeMove` result there).
- `isLegalMove` must be a pure predicate: no state changes, no I/O. The
  SDK calls it to validate a submitted move inside the room transaction.
- State MUST be plain JSON (no functions, no class instances, no
  `undefined`, no circular refs). Firestore stores the room `state` map
  as-is; anything non-JSON will fail to sync or to load on the other
  device.
- The adapter may throw from `applyMove` on an illegal move; the SDK
  treats a throw as a rejected move (the room is unchanged).

## 2. Room doc — `rooms/{CODE}` (CODE = 6 letters, A-Z only)

```js
{
  gameId,                 // adapter.gameId, must be approved
  version: '1.1.0',       // SDK VERSION; must match the joining client's
  status: 'waiting' | 'playing' | 'finished',
  players: [{ uid, displayName, side: 0 }, { uid, displayName, side: 1 }],
  turn: 0 | 1,            // room side to move
  state: {},              // opaque game state (the adapter's JSON)
  moveCount, createdAt, updatedAt,
  winnerSide: null | 0 | 1, winnerUid: string | null,
  forfeit: false,
  gameNo: 1,              // increments on rematch
  starterSide: 0 | 1,     // rematch: winner starts; draw keeps the starter
  rematchRequestedBy: uid | null,
  lastMoveId: string | null,   // dedupe key for double-submits
}
```

Room creation requires this EXACT field set (enforced by the Firestore
rules — no extra fields, no missing fields). The SDK writes `version`
from its `VERSION` var, so a client on the wrong SDK version cannot
create or join the room: joining a room whose version != VERSION is
rejected with an "update your game" message, never a silent failure.

## 3. Lock doc — `onlineLocks/{uid}`

`{ uid, activeRoomCode, gameId, updatedAt }`. One game at a time per
player. Heartbeat every 30s while in a game. A lock whose `updatedAt`
is >10 min old is stale: the SDK deletes it and proceeds. A second
create/join while locked fails with exactly: "you are already in a
game, finish or leave it first".

## 4. Result doc — `gameResults/{roomCode}-{gameNo}` (deterministic id)

`{ roomCode, gameNo, gameId, winnerSide, winnerUid, winnerDisplayName,
loserUid, loserDisplayName, players:[uid,uid], forfeit, moveCount,
createdAt }` + `draw:true` only on a draw (winner fields null). Both
devices attempt the write; the second gets "already exists" and is
ignored. Display name only, never email. Append-only: no updates,
no deletes.

## 5. Public API the game uses (`window.NTHOnline`, v1.1.0)

- `VERSION` — `'1.1.0'`
- `signInGoogle()` -> `Promise<{user}|{cancelled:true}|{redirecting:true}|{timedOut:true}>`
  Google sign-in, ONLY when ONLINE PLAY is tapped (never on game load,
  except the silent boot adopt below). Redirect-first on mobile browsers
  (iPhone/iPad/Android), popup on desktop, redirect fallback on
  popup-blocked. Both paths race a 30s timeout. Popup closed by the user
  is a clean cancel. A failed CDN load returns a clean error and the game
  stays in its offline mode.
- `signInWithCustomToken(token)` -> `Promise<{user}>` (NEW in v1.1.0 —
  SSO pilot, Nov 22). Silent sign-in with a Firebase custom token minted
  server-side by the site for the already-signed-in site user, handed to
  the game through the /auth-bridge postMessage handoff — NEVER in a URL.
  Never opens a popup or redirect; never throws for a missing/expired
  token (the caller falls back to per-game sign-in).
- `adoptSignedInUser()` -> `Promise<user|null>` — silent boot adopt:
  lazy-loads Firebase, drains `getRedirectResult()`, adopts
  `auth.currentUser` if present. NEVER a popup, NEVER a redirect.
- `signOut()` — leaves any room first, then signs out.
- `createRoom(adapter)` / `joinRoom(code, adapter)` -> `Promise<room>`
- `leaveRoom()` — forfeit if playing, close if creator waiting, withdraw
  if joiner waiting; deletes the lock.
- `closeRoom()` — creator only, while status = waiting.
- `rematch()` — finished -> playing, `gameNo` + 1, winner starts
  (draw = same starter as last game).
- `submitMove(move)` -> `Promise<room>` — validated, transacted, deduped.
- `onRoom(cb)` / `onError(cb)` -> unsubscribe fn.
- `getState()` -> `{signedIn, user, room, mySide, isMyTurn, inRoom, status}`
- `isOnline()` — true when signed in AND in a room.
- `getLockStatus()` -> `Promise<{locked, activeRoomCode, gameId, stale, updatedAtMs}>`
- `MockTransport` (exposed as `NTHOnline._MockTransport`) and
  `NTHOnlineCore` — for Node harnesses. All browser-only code is guarded
  so `node --check` passes and the file can be required in Node.

## 6. Boundary — what this SDK is for (and not for)

- IN SCOPE: turn-based, 2-player, perfect-information games. Both
  players see the whole state; moves are discrete turns; the winner is
  decided by the adapter. Regicide, Tic Tac Triumph, Tap TaP fit.
- OUT OF SCOPE for v1.1: real-time games, hidden information, 3+ players,
  and solo score games. Solo score games get online as the shared
  leaderboard only (decided Nov 19) — no head-to-head. Anything outside
  the boundary gets a later SDK version, never a hack on this one.
- The SDK owns: auth, rooms, turns, locks, heartbeat, rematch, results,
  version gating, dedupe. The GAME owns: its rules (the adapter), its
  board UI, its mode card wiring (the card is the sole mode selector;
  Online opens the SDK's Create/Join flow), and its settings agreement
  (e.g. host sets game settings at room creation — the adapter must
  carry any settings both devices need into the initial state).

## 7. Proof required per game (before it ships online)

1. Adapter logic tests against `MockTransport` — no Firebase needed.
   The kit harness is `test/online-core.test.js` (16 tests).
2. Headless pass at 390px: card shows Online, Create/Join works,
   a move syncs to the second context.
3. Real two-device game to completion (two signed-in devices), plus
   disconnect and rematch paths.
4. Rules: the game's slug must be in the generated allowlists (SDK +
   Firestore) AND the published rules must accept the SDK version the
   game ships (see README — the version check is a separate step).
