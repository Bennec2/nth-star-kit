/* ============================================================================
 * NTH STAR — Shared Online-Play SDK  (window.NTHOnline)
 * Version 1.2.0 — canonical shared SDK (nth-star-kit). Copy-forward of
 * 1.1.0 (immutable, unchanged) + Regicide pilot features (SPEC Dec 12,
 * 2026 incl. addenda): mandatory username gate, lobby presence +
 * visibility toggle, Find-a-match queue, 60s invites with decline
 * cooldown, host-set reconnect limit (60/90/120/no-limit, default 90;
 * selector lives in game settings, NOT on the lobby/joiner screens),
 * room presence + claim-disconnect-win, generic quota message.
 * Baseline: the
 * Tap TaP online.js copy (1,442 lines), incl. the Nov 22 redirect-first
 * mobile sign-in fix. Canonical source of truth for online play: games
 * load a pinned, versioned copy of this file and never copy it per game.
 *
 * WHAT THIS IS
 *   A transport-agnostic online-play core (rooms, turns, moves, locks,
 *   rematch, results) plus two transports: a real FirebaseTransport
 *   (Firestore, project `nth-star`) and an in-memory MockTransport
 *   (for Node tests and offline harnesses). The game itself supplies an
 *   ADAPTER (see "ADAPTER INTERFACE" below); the SDK never knows the
 *   rules of any specific game. No bundler, no npm deps, plain browser JS.
 *
 * HOW TO USE (from a game page — Tic Tac Triumph pilot)
 *   1. <script src="online.js"></script>   (loads nothing else; Firebase
 *      is lazy-loaded ONLY when the player taps ONLINE PLAY)
 *   2. const adapter = { gameId:'tic-tac-triumph', createInitialState,
 *      isLegalMove, applyMove, ... };        // see ADAPTER INTERFACE
 *   3. await NTHOnline.signInGoogle();       // popup, redirect fallback
 *   4. const room = await NTHOnline.createRoom(adapter);   // or joinRoom(code, adapter)
 *   5. NTHOnline.onRoom(room => render(room));              // live updates
 *   6. await NTHOnline.submitMove(move);                   // validated + transacted
 *   7. await NTHOnline.leaveRoom();  // forfeit if playing
 *      await NTHOnline.rematch();    // after a finished game
 *
 * PUBLIC API (window.NTHOnline)
 *   VERSION        '1.2.0'
 *   GAME_ID        'tic-tac-triumph' (pilot default; adapter.gameId is
 *                  authoritative and must be in APPROVED_GAME_IDS)
 *   signInGoogle() -> Promise<{user}|{cancelled:true}|{redirecting:true}|{timedOut:true}>
 *                  Redirect-first on mobile browsers (iPhone/iPad/
 *                  Android), popup on desktop, redirect fallback on
 *                  popup-blocked. Popup closed by the user = clean cancel
 *                  ({cancelled:true}), no lock, no lobby, no stuck state.
 *                  BOTH paths race a 30s timeout: a sign-in that never
 *                  settles returns {timedOut:true} instead of hanging
 *                  the UI forever. Sign-in happens ONLY when ONLINE PLAY
 *                  is tapped or the held prompt asks —
 *                  never on game load, except adoptSignedInUser below.
 *   adoptSignedInUser() -> Promise<user|null>  SILENT boot adopt (P24):
 *                  lazy-loads Firebase, drains getRedirectResult(),
 *                  adopts auth.currentUser if present. NEVER a popup,
 *                  NEVER a redirect. Called by the game on boot when the
 *                  player previously selected online play, or when a
 *                  sign-in redirect just returned / a held result is
 *                  waiting (redirect-first fix, 2026-11-22).
 *                  (persisted flag). Returns null silently when nobody
 *                  is signed in (e.g. cancelled redirect).
 *   signOut()      -> Promise<void>  leaves any room first, then signs out
 *   createRoom(adapter) -> Promise<room>   creates rooms/{CODE} + lock
 *   joinRoom(code, adapter) -> Promise<room>
 *   leaveRoom()    -> Promise<void>  forfeit if playing, close if creator
 *                  waiting, withdraw if joiner waiting; deletes the lock
 *   closeRoom()    -> Promise<void>  creator only, while status=waiting
 *   rematch()      -> Promise<room>  finished -> playing, gameNo+1,
 *                  winner starts (draw = same starter as last game)
 *   submitMove(move) -> Promise<room>  validated, transacted, deduped
 *   onRoom(cb)     -> unsubscribe fn   cb(room|null) on every room change
 *   onError(cb)    -> unsubscribe fn   cb(Error)
 *   getState()     -> {signedIn, user, room, mySide, isMyTurn, inRoom, status}
 *   isOnline()     -> true when signed in AND in a room
 *   getLockStatus()-> Promise<{locked, activeRoomCode, gameId, stale, updatedAtMs}>
 *   -- 1.2.0 additions --
 *   resolveUsername() / ensureUsername() / claimUsername(name) /
 *     getUsernameState() / onUsernameRequired(cb) / validateUsername(name)
 *     Username gate: profiles/{uid} read after any sign-in; displayName
 *     IS the username everywhere online. No username = online blocked
 *     (USERNAME_REQUIRED); no Google-name / Player-XXXX fallback, ever.
 *     Claim = transaction on profiles/{uid}+usernames/{lower} (same
 *     shape/validation as site lib/profile.js + lib/username.js).
 *   createRoom(adapter, opts) opts: {visibility:'private'|'public'|
 *     'invite' (default private), reconnectSeconds:60|90|120|null
 *     (default 90, host sets in game settings), settings (passed to
 *     adapter.createInitialState(settings)), waitingTtlMs}
 *   enterLobby(adapter, opts) / leaveLobby() / onLobby(cb) /
 *     setLobbyVisibility(bool) / setLobbyStatus(status)
 *     opts: {visible (default true; hidden = no presence write, not
 *     listed, can still invite/find match), status, wins, losses,
 *     waitingSince} — wait/W-L fields pass through to the presence doc
 *     when supplied (rules must allow them; see parent rules publish).
 *   findMatch(adapter, opts) -> {status:'match-found', room} (two-step:
 *     acceptMatch(code) / declineMatch(code)) or {status:'waiting',
 *     room, fallbackAt}; onQueueFallback(cb) fires at 60s;
 *     keepWaiting() re-arms; cancelQueue() deletes room + lock.
 *     opts.autoAccept claims oldest immediately (race -> next/re-query).
 *   invitePlayer(toUid, adapter, opts) / acceptInvite(invite) /
 *     declineInvite(invite) / cancelInvite() / onInvites(cb) /
 *     onInviteEvent(cb)  60s expiry, 1 pending per host, decline
 *     releases host lock/room + same-pair cooldown.
 *   getOpponentPresence() / onOpponentPresence(cb) /
 *     claimDisconnectWin()  No-limit rooms have no claim path.
 *     Disconnect != slow move: no move clock, ever.
 *   Quota: resource-exhausted anywhere online -> QUOTA_MESSAGE exactly,
 *     code QUOTA_UNAVAILABLE; raw Firebase errors never surface.
 *
 * ADAPTER INTERFACE (one per game; the game owns its rules)
 *   adapter.gameId             string, must be in APPROVED_GAME_IDS
 *   adapter.createInitialState() -> plain-JSON state for a new game
 *   adapter.isLegalMove(state, move, side) -> boolean
 *     side is 0 | 1 (room side, NOT the game's internal player number).
 *     The adapter maps room sides to its own players.
 *   adapter.applyMove(state, move, side)
 *       -> { state, bonusTurn:boolean, winner:0|1|null, draw:boolean }
 *     `state` is the NEW state (adapter must not mutate its input).
 *     `bonusTurn:true` keeps the SAME turn (Roll-a-Six / bonus turns).
 *     `winner` is the winning room side, or null. `draw:true` = draw.
 *     Pressure / end-of-round effects are the adapter's job: apply them
 *     inside applyMove before returning.
 *   adapter.serialize(state)   optional; default is the state as-is
 *   adapter.deserialize(state) optional; default is the state as-is
 *   adapter.checkWinner(state) optional helper; applyMove's return wins
 *
 * TRANSPORT INTERFACE (MockTransport and FirebaseTransport are identical)
 *   getRoom(code) -> Promise<room|null>
 *   subscribeRoom(code, cb) -> unsubscribe fn
 *   atomicCreateRoom(code, room, lock) -> Promise<room>
 *     Throws ROOM_EXISTS if the room exists, ALREADY_IN_GAME if the
 *     caller's lock already exists. Creates room + lock atomically.
 *   atomicJoinRoom(code, player, lock) -> Promise<room>
 *     Re-checks version / status / capacity inside the transaction and
 *     throws ROOM_NOT_FOUND, VERSION_MISMATCH, ROOM_FINISHED, ROOM_FULL,
 *     or ALREADY_IN_GAME. Sets players[1], status='playing', creates lock.
 *   runRoomTransaction(code, fn) -> Promise<room|null>
 *     fn(currentRoom) returns a NEW room object to write, or returns the
 *     SAME object reference to commit nothing (dedupe no-op). Throws
 *     inside fn abort the transaction. Used by submitMove / leave / rematch.
 *   deleteRoom(code) -> Promise<void>
 *   getLock(uid) -> Promise<lock|null>
 *   createLock(lock) -> Promise<void>  (throws ALREADY_IN_GAME if exists)
 *   updateLock(uid, fields) -> Promise<void>   (heartbeat)
 *   deleteLock(uid) -> Promise<void>
 *   createResultIfAbsent(docId, data) -> Promise<boolean> (false = existed)
 *   timestamp() -> server-timestamp sentinel for this transport
 *   toMillis(value) -> number|null   (normalises a stored timestamp)
 *   nowMs() -> number
 *   A test harness can serve MockTransport over HTTP: its interface is
 *   identical to FirebaseTransport's, so the core never knows which one
 *   it is talking to. (No HTTP server ships in v1.)
 *
 * ROOM DOC — rooms/{CODE} (CODE = 6 letters, A-Z only)
 *   { gameId, version:'1.2.0', status:'waiting'|'playing'|'finished',
 *     players:[{uid,displayName(=username),side:0},{...side:1}],
 *     visibility:'private'|'public'|'invite', reconnectSeconds:60|90|120|null,
 *     waitingExpiresAt (19-field create in 1.2.0),
 *     turn:0|1, state:{}, moveCount, createdAt, updatedAt,
 *     winnerSide:null|0|1, winnerUid:string|null, forfeit:false,
 *     gameNo:1, starterSide:0|1, rematchRequestedBy:uid|null,
 *     lastMoveId:string|null }
 *
 * LOCK DOC — onlineLocks/{uid}
 *   { uid, activeRoomCode, gameId, updatedAt }
 *   One game at a time. Heartbeat every 120s while in a game (1.2.0). A lock whose
 *   updatedAt is >10 min old is stale: the SDK deletes it and proceeds
 *   (client-side reclamation; the scheduled Cloud Function does the same
 *   server-side). Second create/join while locked fails with exactly:
 *     'you are already in a game, finish or leave it first'
 *
 * RESULT DOC — gameResults/{roomCode}-{gameNo} (deterministic id)
 *   { roomCode, gameNo, gameId, winnerSide, winnerUid, winnerDisplayName,
 *     loserUid, loserDisplayName, players:[uid,uid], forfeit, moveCount,
 *     createdAt } + draw:true only on a draw (winnerSide/winnerUid null).
 *   Both devices attempt the write; the second gets "already exists"
 *   and is ignored. Display name only, never email.
 *
 * VERSIONING
 *   SDK VERSION and room version must match exactly. Joining a room whose
 *   version != VERSION is rejected with an 'update your game' message,
 *   never a silent failure. Bump VERSION only with a matching rules +
 *   games-registry update; old clients keep working against old rooms
 *   only if their version matches the room.
 *
 * FIREBASE CONFIG (public web config — meant to be shipped in client
 * code; it is NOT a secret. Never paste a service-account key here.)
 *   Project: nth-star. authDomain for the GAME origin is
 *   nth-star.firebaseapp.com — NOT nthstargames.com. The site's
 *   /__/auth proxy rewrite lives only on the site's Vercel project and
 *   does not exist on a game subdomain, so the game must use the
 *   Firebase-hosted auth handler. Values below are copied from
 *   ~/workspace/nth-star-website/site/lib/firebase-config.js.
 *   (The apiKey value is intentionally NOT repeated in any report or
 *   chat; it lives only in this client-side file and the site config.)
 *
 * NODE / TESTABILITY
 *   All browser-only code (window, document, Firebase CDN loading) is
 *   guarded so `node --check online.js` passes and the file can be
 *   required in Node: module.exports = { VERSION, GAME_ID,
 *   APPROVED_GAME_IDS, normalizeRoomCode, generateRoomCode,
 *   NTHOnlineCore, MockTransport, FirebaseTransport }.
 *   In the browser, window.NTHOnline is the singleton bound to
 *   FirebaseTransport. MockTransport is exposed on it as
 *   NTHOnline._MockTransport for harnesses.
 * ==========================================================================
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else if (root) {
    root.NTHOnline = api.browserSingleton;
  }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (root) {
  'use strict';

  var VERSION = '1.2.0';
  var GAME_ID = 'tic-tac-triumph';
  var APPROVED_GAME_IDS = ['regicide', 'tap-tap', 'tic-tac-triumph']; // GENERATED from the registry — do not hand-edit. See nth-star-registry/generate_online_lists.py (generated/sdk-allowlist.js, Dec 12 2026).
  var LOCK_TTL_MS = 10 * 60 * 1000;      // 10 minutes
  var HEARTBEAT_MS = 120 * 1000;         // lock heartbeat 120s in 1.2.0 (was 30s; TTL stays 10 min)
  var LOCK_HEARTBEAT_MS = HEARTBEAT_MS;
  var LOBBY_HEARTBEAT_MS = 120 * 1000;   // lobby presence heartbeat
  var LOBBY_PRESENCE_TTL_MS = 5 * 60 * 1000;
  var LOBBY_PRESENCE_CAP = 25;
  var ROOM_PRESENCE_HEARTBEAT_MS = 20 * 1000; // in-room, only while playing
  var DISCONNECT_DETECT_MS = 30 * 1000;  // Inference: >1 missed 20s heartbeat + grace = disconnected chip
  var INVITE_TTL_MS = 60 * 1000;         // invite expiry (addendum: 60s countdown)
  var INVITE_DECLINE_COOLDOWN_MS = 10 * 1000; // Inference (SPEC abuse defaults): same-pair re-invite cooldown after decline
  var QUEUE_FALLBACK_MS = 60 * 1000;     // empty queue -> Play AI / friend code / keep waiting offer
  var RECONNECT_OPTIONS = [60, 90, 120, null]; // null = no limit
  var DEFAULT_RECONNECT_SECONDS = 90;
  var WAITING_TTL_MS = { 'public': 5 * 60 * 1000, 'invite': 5 * 60 * 1000, 'private': 30 * 60 * 1000 }; // Inference defaults (SPEC §5)
  var QUOTA_MESSAGE = 'Sorry \u2014 our online features are temporarily unavailable due to high traffic. You can still play, and your progress on this device is safe. Please try again later.';
  var CODE_LENGTH = 6;
  var CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  var ALREADY_IN_GAME_MSG = 'you are already in a game, finish or leave it first';
  var UPDATE_GAME_MSG = 'This room was created by a newer version of the game. Please update your game and try again.';
  var FIREBASE_CDN_VERSION = '11.0.2';
  var FIREBASE_CDN_BASE = 'https://www.gstatic.com/firebasejs/' + FIREBASE_CDN_VERSION + '/';

  // Public web config for project nth-star (see header). authDomain is the
  // Firebase-hosted handler because the game origin has no /__/auth proxy.
  var GAME_FIREBASE_CONFIG = {
    apiKey: 'AIzaSyD3L5wAFcNTxRdTMrJoYbn2ZmCK2QwavI4',
    authDomain: 'nth-star.firebaseapp.com',
    projectId: 'nth-star',
    storageBucket: 'nth-star.firebasestorage.app',
    messagingSenderId: '66674833155',
    appId: '1:66674833155:web:3c56585d0db712f61b1b36'
  };

  /* ---------------- errors ---------------- */

  function nthError(code, message) {
    var err = new Error(message || code);
    err.code = code;
    err.name = 'NTHOnlineError';
    return err;
  }


  /* ---------------- quota (SPEC §1: one generic message) ---------------- */

  function isQuotaError(err) {
    if (!err) return false;
    var code = err.code;
    if (code === 'resource-exhausted' || code === 'auth/quota-exceeded' ||
        code === 'quota-exceeded' || code === 8) return true;
    var message = typeof err.message === 'string' ? err.message : '';
    if (/resource-exhausted/i.test(message)) return true;
    if (/quota[\s-]?exceeded/i.test(message)) return true;
    if (typeof code === 'string' && /quota-exceeded/i.test(code)) return true;
    return false;
  }

  // Convert a quota failure to the exact generic message; pass others through.
  function normalizeOnlineError(err) {
    if (isQuotaError(err)) {
      var q = nthError('QUOTA_UNAVAILABLE', QUOTA_MESSAGE);
      q.causeCode = err.code || null;
      return q;
    }
    return err;
  }

  function guardQuota(promise) {
    return Promise.resolve(promise).catch(function (err) {
      throw normalizeOnlineError(err);
    });
  }

  /* ---------------- username validation ----------------
   * Same rules/lists as site lib/username.js (Nov 17): 3-20 chars,
   * letters/numbers/underscore, starts with a letter, reserved +
   * profanity (leetspeak-normalised substring), case-insensitive
   * unique, permanent. Keep in sync with the site lists. */

  var USERNAME_MIN = 3;
  var USERNAME_MAX = 20;
  var RESERVED_USERNAMES = ['admin', 'administrator', 'nthstar', 'nth-star',
    'nth_star', 'support', 'moderator', 'mod', 'system', 'official', 'staff',
    'root', 'null', 'player', 'guest', 'anonymous', 'everyone', 'nth', 'star'];
  var USERNAME_PROFANITY = ['fuck', 'shit', 'bitch', 'bastard', 'damn', 'whore',
    'slut', 'nigger', 'nigga', 'faggot', 'retard', 'cunt', 'dick', 'cock',
    'pussy', 'porn', 'sex', 'rape', 'nazi', 'hitler', 'kill', 'pedo'];
  var USERNAME_LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's',
    '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i' };

  function usernameLower(name) {
    return String(name || '').trim().toLowerCase();
  }

  function normalizeForBlockCheck(name) {
    return String(name || '').toLowerCase().split('').map(function (ch) {
      return USERNAME_LEET[ch] || ch;
    }).join('').replace(/_/g, '');
  }

  // -> {ok:true} | {ok:false, error}  (error strings match the site modal)
  function validateUsername(name) {
    var value = String(name || '').trim();
    if (!value) return { ok: false, error: 'Enter a username.' };
    if (value.length < USERNAME_MIN) {
      return { ok: false, error: 'Usernames must be at least ' + USERNAME_MIN + ' characters.' };
    }
    if (value.length > USERNAME_MAX) {
      return { ok: false, error: 'Usernames can be at most ' + USERNAME_MAX + ' characters.' };
    }
    if (!/^[A-Za-z]/.test(value)) {
      return { ok: false, error: 'Your username must start with a letter.' };
    }
    if (!/^[A-Za-z0-9_]+$/.test(value)) {
      return { ok: false, error: 'Use only letters, numbers and underscores — no spaces.' };
    }
    if (RESERVED_USERNAMES.indexOf(usernameLower(value)) !== -1) {
      return { ok: false, error: 'That username is reserved. Pick another.' };
    }
    var norm = normalizeForBlockCheck(value);
    for (var i = 0; i < USERNAME_PROFANITY.length; i++) {
      if (norm.indexOf(USERNAME_PROFANITY[i]) !== -1) {
        return { ok: false, error: "That username isn't allowed. Pick another." };
      }
    }
    return { ok: true };
  }

  function isValidUsernameShape(name) {
    return typeof name === 'string' && name.length >= USERNAME_MIN &&
      name.length <= USERNAME_MAX;
  }

  /* ---------------- reconnect / visibility options ---------------- */

  function validateReconnectSeconds(value) {
    if (value === undefined) return DEFAULT_RECONNECT_SECONDS;
    if (value === null || value === 60 || value === 90 || value === 120) return value;
    throw nthError('BAD_RECONNECT',
      'Reconnect limit must be 60, 90, 120 seconds or no limit.');
  }

  function validateVisibility(value) {
    if (value === undefined) return 'private';
    if (value === 'private' || value === 'public' || value === 'invite') return value;
    throw nthError('BAD_VISIBILITY', 'Room visibility must be private, public or invite.');
  }

  // Optional lobby-row passthrough fields (wait time + W-L record).
  // Only copied when the caller supplies them, so the base presence doc
  // keeps the exact SPEC §5 field set.
  function passthroughPresenceFields(source, target) {
    if (!source) return target;
    ['wins', 'losses', 'waitingSince'].forEach(function (k) {
      if (source[k] !== undefined && source[k] !== null) target[k] = source[k];
    });
    return target;
  }

  /* ---------------- pure helpers (transport-agnostic) ---------------- */

  // trim, uppercase, strip spaces/hyphens. Lower-case input must work.
  function normalizeRoomCode(input) {
    if (input === null || input === undefined) return '';
    return String(input).trim().toUpperCase().replace(/[\s-]/g, '');
  }

  function isValidRoomCode(code) {
    return typeof code === 'string' && code.length === CODE_LENGTH &&
      /^[A-Z]{6}$/.test(code);
  }

  function randomValues(n) {
    var out = new Uint8Array(n);
    var cryptoObj = (typeof globalThis !== 'undefined' && globalThis.crypto) ||
      (typeof root !== 'undefined' && root.crypto) || null;
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      cryptoObj.getRandomValues(out);
    } else {
      // Fallback only when WebCrypto is unavailable (old environments).
      // Not used in any supported browser or in Node >= 19.
      for (var i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
    }
    return out;
  }

  function generateRoomCode() {
    var bytes = randomValues(CODE_LENGTH);
    var code = '';
    for (var i = 0; i < CODE_LENGTH; i++) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    return code;
  }

  function generateMoveId() {
    var bytes = randomValues(12);
    var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    var id = '';
    for (var i = 0; i < 12; i++) id += chars[bytes[i] % chars.length];
    return 'm_' + id;
  }

  function cloneJson(value) {
    if (value === null || value === undefined) return value;
    return JSON.parse(JSON.stringify(value));
  }

  function isStaleLock(lock, nowMs) {
    if (!lock || lock.updatedAt === undefined || lock.updatedAt === null) return false;
    var ms = (typeof lock.updatedAt === 'number') ? lock.updatedAt : null;
    if (ms === null) return false; // non-numeric stamps are judged by the transport
    return (nowMs - ms) > LOCK_TTL_MS;
  }

  function validateAdapter(adapter) {
    if (!adapter || typeof adapter !== 'object') {
      throw nthError('BAD_ADAPTER', 'An adapter object is required.');
    }
    if (APPROVED_GAME_IDS.indexOf(adapter.gameId) === -1) {
      throw nthError('BAD_ADAPTER',
        'adapter.gameId must be one of: ' + APPROVED_GAME_IDS.join(', ') +
        '. Got: ' + String(adapter.gameId));
    }
    if (typeof adapter.createInitialState !== 'function' ||
        typeof adapter.isLegalMove !== 'function' ||
        typeof adapter.applyMove !== 'function') {
      throw nthError('BAD_ADAPTER',
        'Adapter must provide createInitialState(), isLegalMove() and applyMove().');
    }
  }

  function serializeState(adapter, state) {
    if (adapter && typeof adapter.serialize === 'function') return adapter.serialize(state);
    return state;
  }

  function deserializeState(adapter, state) {
    if (adapter && typeof adapter.deserialize === 'function') return adapter.deserialize(state);
    return state;
  }

  /* ---------------- MockTransport (in-memory, for tests) ---------------- */

  function MockTransport() {
    this.rooms = new Map();   // code -> room (plain JSON)
    this.locks = new Map();   // uid -> lock
    this.results = new Map(); // docId -> result
    this.listeners = new Map(); // code -> Set<cb>
    // 1.2.0 collections
    this.profiles = new Map();      // uid -> {username, usernameLower, createdAt}
    this.usernames = new Map();     // lower -> {uid}
    this.lobbyPresence = new Map(); // gameId_uid -> presence doc
    this.lobbyListeners = new Map();
    this.invites = new Map();       // id -> invite doc
    this.inviteListeners = new Map();
    this.invitesForListeners = new Map();
    this.roomPresence = new Map();  // roomCode_uid -> {roomCode, uid, lastSeen}
    this.roomPresenceListeners = new Map();
    this._nowMs = null; // test hook: set to a number to freeze/advance time
  }

  MockTransport.prototype.nowMs = function () { return this._nowMs !== null ? this._nowMs : Date.now(); };
  MockTransport.prototype.timestamp = function () { return this.nowMs(); };
  MockTransport.prototype.toMillis = function (v) {
    if (typeof v === 'number') return v;
    if (v && typeof v.toMillis === 'function') return v.toMillis();
    return null;
  };

  MockTransport.prototype._notify = function (code) {
    var set = this.listeners.get(code);
    if (!set) return;
    var stored = this.rooms.get(code);
    // Attach the doc id as `code`, exactly like FirebaseTransport does
    // (Firestore doc ids are not stored inside the document).
    var room = stored ? cloneJson(stored) : null;
    if (room) room.code = code;
    set.forEach(function (cb) { try { cb(room); } catch (e) { /* listener errors must not break the store */ } });
  };

  MockTransport.prototype.getRoom = function (code) {
    var room = this.rooms.get(code);
    if (!room) return Promise.resolve(null);
    var copy = cloneJson(room);
    copy.code = code;
    return Promise.resolve(copy);
  };

  MockTransport.prototype.subscribeRoom = function (code, cb) {
    var set = this.listeners.get(code);
    if (!set) { set = new Set(); this.listeners.set(code, set); }
    set.add(cb);
    var self = this;
    // Emit current state immediately so the subscriber can render at once.
    setTimeout(function () {
      var room = self.rooms.get(code);
      if (room) { room = cloneJson(room); room.code = code; }
      cb(room || null);
    }, 0);
    return function unsubscribe() {
      var s = self.listeners.get(code);
      if (s) { s.delete(cb); if (s.size === 0) self.listeners.delete(code); }
    };
  };

  MockTransport.prototype.atomicCreateRoom = function (code, room, lock) {
    if (this.rooms.has(code)) {
      return Promise.reject(nthError('ROOM_EXISTS', 'A room with this code already exists.'));
    }
    if (this.locks.has(lock.uid)) {
      return Promise.reject(nthError('ALREADY_IN_GAME', ALREADY_IN_GAME_MSG));
    }
    this.rooms.set(code, cloneJson(room));
    this.locks.set(lock.uid, cloneJson(lock));
    this._notify(code);
    return Promise.resolve(cloneJson(room));
  };

  MockTransport.prototype.atomicJoinRoom = function (code, player, lock) {
    var room = this.rooms.get(code);
    if (!room) return Promise.reject(nthError('ROOM_NOT_FOUND', 'No room with that code. Check the code and try again.'));
    if (room.version !== VERSION) return Promise.reject(nthError('VERSION_MISMATCH', UPDATE_GAME_MSG));
    if (room.status === 'finished') return Promise.reject(nthError('ROOM_FINISHED', 'That game is already finished. Ask your friend to start a new game.'));
    if (room.status !== 'waiting' || room.players.length >= 2) {
      return Promise.reject(nthError('ROOM_FULL', 'That room already has two players.'));
    }
    if (room.players[0] && room.players[0].uid === player.uid) {
      return Promise.reject(nthError('OWN_ROOM', 'You cannot join your own game.'));
    }
    if (typeof room.waitingExpiresAt === 'number' && room.waitingExpiresAt <= this.nowMs()) {
      return Promise.reject(nthError('ROOM_EXPIRED', 'That game has expired. Ask your friend to start a new game.'));
    }
    if (this.locks.has(lock.uid)) {
      return Promise.reject(nthError('ALREADY_IN_GAME', ALREADY_IN_GAME_MSG));
    }
    var next = cloneJson(room);
    next.players.push({ uid: player.uid, displayName: player.displayName || null, side: 1 });
    next.status = 'playing';
    next.updatedAt = this.nowMs();
    this.rooms.set(code, next);
    this.locks.set(lock.uid, cloneJson(lock));
    this._notify(code);
    return Promise.resolve(cloneJson(next));
  };

  // fn(currentRoom) -> new room object to write, or the SAME object to
  // commit nothing (dedupe no-op). Throws abort the transaction.
  MockTransport.prototype.runRoomTransaction = function (code, fn) {
    var current = this.rooms.get(code);
    var currentClone = current ? cloneJson(current) : null;
    var result;
    try {
      result = fn(currentClone);
    } catch (e) {
      return Promise.reject(e);
    }
    if (!result) return Promise.resolve(currentClone);
    if (result === currentClone) return Promise.resolve(cloneJson(currentClone));
    this.rooms.set(code, cloneJson(result));
    this._notify(code);
    return Promise.resolve(cloneJson(result));
  };

  MockTransport.prototype.deleteRoom = function (code) {
    this.rooms.delete(code);
    this._notify(code);
    return Promise.resolve();
  };

  MockTransport.prototype.getLock = function (uid) {
    var lock = this.locks.get(uid);
    return Promise.resolve(lock ? cloneJson(lock) : null);
  };

  MockTransport.prototype.createLock = function (lock) {
    if (this.locks.has(lock.uid)) {
      return Promise.reject(nthError('ALREADY_IN_GAME', ALREADY_IN_GAME_MSG));
    }
    this.locks.set(lock.uid, cloneJson(lock));
    return Promise.resolve();
  };

  MockTransport.prototype.updateLock = function (uid, fields) {
    var lock = this.locks.get(uid);
    if (!lock) return Promise.resolve(); // heartbeat for a deleted lock: no-op
    var next = Object.assign({}, lock, fields);
    this.locks.set(uid, next);
    return Promise.resolve();
  };

  MockTransport.prototype.deleteLock = function (uid) {
    this.locks.delete(uid);
    return Promise.resolve();
  };

  MockTransport.prototype.createResultIfAbsent = function (docId, data) {
    if (this.results.has(docId)) return Promise.resolve(false);
    this.results.set(docId, cloneJson(data));
    return Promise.resolve(true);
  };


  /* ---- 1.2.0 MockTransport: profiles/usernames, lobbyPresence,
   * invites, roomPresence, public-room query, disconnect claim ---- */

  MockTransport.prototype.timestampPlus = function (ms) { return this.nowMs() + ms; };

  MockTransport.prototype.getProfile = function (uid) {
    var prof = this.profiles.get(uid);
    return Promise.resolve(prof ? cloneJson(prof) : null);
  };

  // Same transaction semantics as site claimUsername(): permanent,
  // case-insensitive unique, profiles/{uid} + usernames/{lower}.
  MockTransport.prototype.claimUsername = function (uid, desired) {
    var check = validateUsername(desired);
    if (!check.ok) return Promise.reject(nthError('username-invalid', check.error));
    var username = String(desired).trim();
    var lower = usernameLower(username);
    var existing = this.profiles.get(uid);
    if (existing && existing.username) {
      return Promise.reject(nthError('username-permanent',
        "You already have a username — usernames can't be changed."));
    }
    var holder = this.usernames.get(lower);
    if (holder && holder.uid !== uid) {
      return Promise.reject(nthError('username-taken',
        'That username is taken. Pick another.'));
    }
    this.profiles.set(uid, { username: username, usernameLower: lower, createdAt: this.nowMs() });
    this.usernames.set(lower, { uid: uid });
    return Promise.resolve(username);
  };

  MockTransport.prototype._notifyLobby = function (gameId) {
    var set = this.lobbyListeners.get(gameId);
    if (!set) return;
    var self = this;
    this.listLobbyPresence(gameId, LOBBY_PRESENCE_CAP).then(function (rows) {
      set.forEach(function (cb) { try { cb(cloneJson(rows)); } catch (e) { /* ignore */ } });
      void self;
    });
  };

  MockTransport.prototype.setLobbyPresence = function (doc) {
    var id = doc.gameId + '_' + doc.uid;
    this.lobbyPresence.set(id, cloneJson(doc));
    this._notifyLobby(doc.gameId);
    return Promise.resolve(cloneJson(doc));
  };

  MockTransport.prototype.deleteLobbyPresence = function (gameId, uid) {
    var id = gameId + '_' + uid;
    var existing = this.lobbyPresence.get(id);
    this.lobbyPresence.delete(id);
    if (existing) this._notifyLobby(gameId);
    return Promise.resolve();
  };

  MockTransport.prototype.listLobbyPresence = function (gameId, limit) {
    var now = this.nowMs();
    var rows = [];
    this.lobbyPresence.forEach(function (doc) {
      if (doc.gameId !== gameId) return;
      var exp = typeof doc.expiresAt === 'number' ? doc.expiresAt : null;
      if (exp !== null && exp <= now) return; // expired rows never listed
      rows.push(cloneJson(doc));
    });
    rows.sort(function (a, b) { return (a.updatedAt || 0) - (b.updatedAt || 0); });
    return Promise.resolve(rows.slice(0, limit || LOBBY_PRESENCE_CAP));
  };

  MockTransport.prototype.subscribeLobbyPresence = function (gameId, cb) {
    var set = this.lobbyListeners.get(gameId);
    if (!set) { set = new Set(); this.lobbyListeners.set(gameId, set); }
    set.add(cb);
    var self = this;
    setTimeout(function () {
      self.listLobbyPresence(gameId, LOBBY_PRESENCE_CAP).then(function (rows) { cb(rows); });
    }, 0);
    return function unsubscribe() {
      var s = self.lobbyListeners.get(gameId);
      if (s) { s.delete(cb); if (s.size === 0) self.lobbyListeners.delete(gameId); }
    };
  };

  // Public waiting rooms, oldest first (queue query, SPEC §5).
  MockTransport.prototype.queryPublicWaitingRooms = function (gameId, limit) {
    var rows = [];
    this.rooms.forEach(function (room, code) {
      if (room.gameId === gameId && room.visibility === 'public' &&
          room.status === 'waiting') {
        var copy = cloneJson(room); copy.code = code; rows.push(copy);
      }
    });
    rows.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    return Promise.resolve(rows.slice(0, limit || 5));
  };

  MockTransport.prototype._notifyInvite = function (id) {
    var set = this.inviteListeners.get(id);
    var stored = this.invites.get(id);
    if (set) {
      var copy = stored ? cloneJson(stored) : null;
      if (copy) copy.id = id;
      set.forEach(function (cb) { try { cb(copy ? cloneJson(copy) : null); } catch (e) { /* ignore */ } });
    }
    // Incoming-invite listeners for both parties refresh too.
    if (stored) {
      this._notifyInvitesFor(stored.toUid);
      this._notifyInvitesFor(stored.fromUid);
    }
  };

  MockTransport.prototype._notifyInvitesFor = function (uid) {
    var set = this.invitesForListeners.get(uid);
    if (!set) return;
    var self = this;
    this.listPendingInvitesFor(uid).then(function (rows) {
      set.forEach(function (cb) { try { cb(cloneJson(rows)); } catch (e) { /* ignore */ } });
      void self;
    });
  };

  MockTransport.prototype.createInvite = function (doc) {
    var id = 'inv_' + generateMoveId().slice(2);
    this.invites.set(id, cloneJson(doc));
    this._notifyInvite(id);
    var out = cloneJson(doc); out.id = id;
    return Promise.resolve(out);
  };

  MockTransport.prototype.getInvite = function (id) {
    var doc = this.invites.get(id);
    if (!doc) return Promise.resolve(null);
    var copy = cloneJson(doc); copy.id = id;
    return Promise.resolve(copy);
  };

  MockTransport.prototype.listPendingInvitesFor = function (uid) {
    var now = this.nowMs();
    var rows = [];
    this.invites.forEach(function (doc, id) {
      if (doc.toUid === uid && doc.status === 'pending') {
        var copy = cloneJson(doc); copy.id = id;
        copy.expired = typeof doc.expiresAt === 'number' && doc.expiresAt <= now;
        rows.push(copy);
      }
    });
    rows.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    return Promise.resolve(rows.slice(0, 5));
  };

  MockTransport.prototype.listInvitesFrom = function (uid) {
    var rows = [];
    this.invites.forEach(function (doc, id) {
      if (doc.fromUid === uid) { var c = cloneJson(doc); c.id = id; rows.push(c); }
    });
    return Promise.resolve(rows);
  };

  // Status-only transition, checked atomically (mirrors rules §3.4):
  // pending -> accepted/declined (toUid), cancelled (fromUid),
  // expired (either, only once expiresAt has passed). Accept after
  // expiry is rejected. Returns the updated invite.
  MockTransport.prototype.transitionInvite = function (id, toStatus, actorUid) {
    var doc = this.invites.get(id);
    if (!doc) return Promise.reject(nthError('INVITE_NOT_FOUND', 'That invite no longer exists.'));
    if (doc.status !== 'pending') {
      return Promise.reject(nthError('INVITE_NOT_PENDING',
        'That invite is no longer pending.'));
    }
    var now = this.nowMs();
    var expired = typeof doc.expiresAt === 'number' && doc.expiresAt <= now;
    if (toStatus === 'accepted' || toStatus === 'declined') {
      if (actorUid !== doc.toUid) {
        return Promise.reject(nthError('INVITE_FORBIDDEN', 'Only the invited player can answer this invite.'));
      }
      if (toStatus === 'accepted' && expired) {
        return Promise.reject(nthError('INVITE_EXPIRED', 'That invite has expired.'));
      }
    } else if (toStatus === 'cancelled') {
      if (actorUid !== doc.fromUid) {
        return Promise.reject(nthError('INVITE_FORBIDDEN', 'Only the host can cancel this invite.'));
      }
    } else if (toStatus === 'expired') {
      if (actorUid !== doc.fromUid && actorUid !== doc.toUid) {
        return Promise.reject(nthError('INVITE_FORBIDDEN', 'Only the players in this invite can expire it.'));
      }
      if (!expired) {
        return Promise.reject(nthError('INVITE_NOT_EXPIRED', 'That invite has not expired yet.'));
      }
    } else {
      return Promise.reject(nthError('INVITE_BAD_STATUS', 'Unknown invite status.'));
    }
    var next = cloneJson(doc);
    next.status = toStatus;
    this.invites.set(id, next);
    this._notifyInvite(id);
    var out = cloneJson(next); out.id = id;
    return Promise.resolve(out);
  };

  MockTransport.prototype.subscribeInvite = function (id, cb) {
    var set = this.inviteListeners.get(id);
    if (!set) { set = new Set(); this.inviteListeners.set(id, set); }
    set.add(cb);
    var self = this;
    setTimeout(function () { self.getInvite(id).then(cb); }, 0);
    return function unsubscribe() {
      var s = self.inviteListeners.get(id);
      if (s) { s.delete(cb); if (s.size === 0) self.inviteListeners.delete(id); }
    };
  };

  MockTransport.prototype.subscribeInvitesFor = function (uid, cb) {
    var set = this.invitesForListeners.get(uid);
    if (!set) { set = new Set(); this.invitesForListeners.set(uid, set); }
    set.add(cb);
    var self = this;
    setTimeout(function () { self.listPendingInvitesFor(uid).then(cb); }, 0);
    return function unsubscribe() {
      var s = self.invitesForListeners.get(uid);
      if (s) { s.delete(cb); if (s.size === 0) self.invitesForListeners.delete(uid); }
    };
  };

  MockTransport.prototype.setRoomPresence = function (doc) {
    var id = doc.roomCode + '_' + doc.uid;
    this.roomPresence.set(id, cloneJson(doc));
    var set = this.roomPresenceListeners.get(id);
    if (set) {
      var copy = cloneJson(doc);
      set.forEach(function (cb) { try { cb(cloneJson(copy)); } catch (e) { /* ignore */ } });
    }
    return Promise.resolve(cloneJson(doc));
  };

  MockTransport.prototype.getRoomPresence = function (roomCode, uid) {
    var doc = this.roomPresence.get(roomCode + '_' + uid);
    return Promise.resolve(doc ? cloneJson(doc) : null);
  };

  MockTransport.prototype.deleteRoomPresence = function (roomCode, uid) {
    this.roomPresence.delete(roomCode + '_' + uid);
    return Promise.resolve();
  };

  MockTransport.prototype.subscribeRoomPresence = function (roomCode, uid, cb) {
    var id = roomCode + '_' + uid;
    var set = this.roomPresenceListeners.get(id);
    if (!set) { set = new Set(); this.roomPresenceListeners.set(id, set); }
    set.add(cb);
    var self = this;
    setTimeout(function () { self.getRoomPresence(roomCode, uid).then(cb); }, 0);
    return function unsubscribe() {
      var s = self.roomPresenceListeners.get(id);
      if (s) { s.delete(cb); if (s.size === 0) self.roomPresenceListeners.delete(id); }
    };
  };

  // Claim-disconnect-win transition (rules §3.2e), atomic in Mock:
  // caller is a player, status playing, reconnectSeconds != null, and
  // opponent roomPresence.lastSeen is older than the limit. Missing
  // presence doc = denied (fail-closed, mirrors rules get()).
  MockTransport.prototype.atomicClaimDisconnectWin = function (code, callerUid) {
    var room = this.rooms.get(code);
    if (!room) return Promise.reject(nthError('ROOM_NOT_FOUND', 'No room with that code.'));
    if (room.status !== 'playing') {
      return Promise.reject(nthError('NOT_PLAYING', 'This game is not in play.'));
    }
    if (room.reconnectSeconds === null || room.reconnectSeconds === undefined) {
      return Promise.reject(nthError('NO_RECONNECT_LIMIT',
        'This game has no disconnect limit, so it cannot be claimed. The game waits for your opponent to reconnect.'));
    }
    var me = null, opponent = null;
    room.players.forEach(function (p) {
      if (p.uid === callerUid) me = p; else opponent = p;
    });
    if (!me || !opponent) {
      return Promise.reject(nthError('NOT_IN_ROOM', 'You are not in this game.'));
    }
    var presence = this.roomPresence.get(code + '_' + opponent.uid);
    var lastSeen = presence ? this.toMillis(presence.lastSeen) : null;
    if (lastSeen === null || (this.nowMs() - lastSeen) <= room.reconnectSeconds * 1000) {
      return Promise.reject(nthError('RECONNECT_NOT_EXPIRED',
        'Your opponent still has time to reconnect.'));
    }
    var next = cloneJson(room);
    next.status = 'finished';
    next.winnerSide = me.side;
    next.winnerUid = callerUid;
    next.forfeit = true;
    next.updatedAt = this.nowMs();
    this.rooms.set(code, next);
    this._notify(code);
    var out = cloneJson(next); out.code = code;
    return Promise.resolve(out);
  };

  /* ---------------- FirebaseTransport (real, Firestore, nth-star) ----------------
   * Browser-only: every method throws a clear error until ensureFirebase()
   * has lazy-loaded the compat SDKs (called by signInGoogle, never on
   * game load). No firebase global is touched at file-load time, so Node
   * can require this file safely.
   */
  function FirebaseTransport(config) {
    this.config = config || GAME_FIREBASE_CONFIG;
    this._ready = null; // Promise<firebase namespace>
    this._db = null;
    this._auth = null;
  }

  FirebaseTransport.prototype._loadScript = function (src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () {
        reject(nthError('FIREBASE_CDN_FAILED',
          'Could not load the online-play service. Check your connection and try again. The game still works in Vs AI mode.'));
      };
      document.head.appendChild(s);
    });
  };

  // Lazy-loads firebase-app/auth/firestore compat v11, initialises the app
  // once, and drains any pending redirect sign-in result. Never called on
  // game load — only from signInGoogle().
  FirebaseTransport.prototype.ensureFirebase = function () {
    var self = this;
    if (self._ready) return self._ready;
    self._ready = (function () {
      var chain = Promise.resolve();
      if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) {
        chain = chain
          .then(function () { return self._loadScript(FIREBASE_CDN_BASE + 'firebase-app-compat.js'); })
          .then(function () { return self._loadScript(FIREBASE_CDN_BASE + 'firebase-auth-compat.js'); })
          .then(function () { return self._loadScript(FIREBASE_CDN_BASE + 'firebase-firestore-compat.js'); });
      }
      return chain.then(function () {
        if (!firebase.apps.length) firebase.initializeApp(self.config);
        self._db = firebase.firestore();
        self._auth = firebase.auth();
        // If a previous tap fell back to redirect, the result lands here.
        return self._auth.getRedirectResult().catch(function () { return null; });
      }).then(function () { return firebase; });
    })();
    // A failed load must be retryable on the next tap, not cached forever.
    self._ready.catch(function () { self._ready = null; });
    return self._ready;
  };

  FirebaseTransport.prototype._requireDb = function () {
    if (!this._db) {
      throw nthError('FIREBASE_NOT_READY',
        'Online play is not ready yet. Tap ONLINE PLAY to connect first.');
    }
    return this._db;
  };

  FirebaseTransport.prototype.nowMs = function () { return Date.now(); };
  FirebaseTransport.prototype.timestamp = function () {
    if (typeof firebase !== 'undefined' && firebase.firestore &&
        firebase.firestore.FieldValue) {
      return firebase.firestore.FieldValue.serverTimestamp();
    }
    return Date.now();
  };
  FirebaseTransport.prototype.toMillis = function (v) {
    if (typeof v === 'number') return v;
    if (v && typeof v.toMillis === 'function') return v.toMillis();
    if (v && typeof v.seconds === 'number') return v.seconds * 1000;
    return null;
  };

  FirebaseTransport.prototype._roomRef = function (code) {
    return this._requireDb().collection('rooms').doc(code);
  };
  FirebaseTransport.prototype._lockRef = function (uid) {
    return this._requireDb().collection('onlineLocks').doc(uid);
  };

  FirebaseTransport.prototype.getRoom = function (code) {
    return this._roomRef(code).get().then(function (snap) {
      if (!snap.exists) return null;
      var data = snap.data();
      data.code = code;
      return data;
    });
  };

  FirebaseTransport.prototype.subscribeRoom = function (code, cb) {
    var unsubscribe = this._roomRef(code).onSnapshot(function (snap) {
      if (!snap.exists) { cb(null); return; }
      var data = snap.data();
      data.code = code;
      cb(data);
    }, function (err) {
      // Snapshot errors surface through the core's onError channel via
      // the stored handler (set by the singleton); here we rethrow to
      // the caller through a rejected listener is not possible, so the
      // error is delivered by the core's _emitError when it subscribes.
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[NTHOnline] room subscription error:', err);
      }
    });
    return unsubscribe;
  };

  FirebaseTransport.prototype.atomicCreateRoom = function (code, room, lock) {
    var self = this;
    var db = self._requireDb();
    return db.runTransaction(function (tx) {
      var roomRef = db.collection('rooms').doc(code);
      var lockRef = db.collection('onlineLocks').doc(lock.uid);
      return tx.get(roomRef).then(function (roomSnap) {
        if (roomSnap.exists) throw nthError('ROOM_EXISTS', 'A room with this code already exists.');
        return tx.get(lockRef);
      }).then(function (lockSnap) {
        if (lockSnap.exists) {
          var existing = lockSnap.data();
          var stale = existing && existing.updatedAt &&
            self.toMillis(existing.updatedAt) !== null &&
            (Date.now() - self.toMillis(existing.updatedAt)) > LOCK_TTL_MS;
          if (!stale) throw nthError('ALREADY_IN_GAME', ALREADY_IN_GAME_MSG);
          // Stale lock: the transaction deletes it and proceeds.
          tx.delete(lockRef);
        }
        tx.set(roomRef, room);
        tx.set(lockRef, lock);
        return room;
      });
    });
  };

  FirebaseTransport.prototype.atomicJoinRoom = function (code, player, lock) {
    var self = this;
    var db = self._requireDb();
    return db.runTransaction(function (tx) {
      var roomRef = db.collection('rooms').doc(code);
      var lockRef = db.collection('onlineLocks').doc(lock.uid);
      var roomSnap;
      return tx.get(roomRef).then(function (snap) {
        roomSnap = snap;
        if (!snap.exists) throw nthError('ROOM_NOT_FOUND', 'No room with that code. Check the code and try again.');
        var room = snap.data();
        if (room.version !== VERSION) throw nthError('VERSION_MISMATCH', UPDATE_GAME_MSG);
        if (room.status === 'finished') throw nthError('ROOM_FINISHED', 'That game is already finished. Ask your friend to start a new game.');
        if (room.status !== 'waiting' || !room.players || room.players.length >= 2) {
          throw nthError('ROOM_FULL', 'That room already has two players.');
        }
        if (room.players[0] && room.players[0].uid === player.uid) {
          throw nthError('OWN_ROOM', 'You cannot join your own game.');
        }
        var waitExpMs = self.toMillis(room.waitingExpiresAt);
        if (waitExpMs !== null && waitExpMs <= Date.now()) {
          throw nthError('ROOM_EXPIRED', 'That game has expired. Ask your friend to start a new game.');
        }
        return tx.get(lockRef);
      }).then(function (lockSnap) {
        if (lockSnap.exists) {
          var existing = lockSnap.data();
          var stale = existing && existing.updatedAt &&
            self.toMillis(existing.updatedAt) !== null &&
            (Date.now() - self.toMillis(existing.updatedAt)) > LOCK_TTL_MS;
          if (!stale) throw nthError('ALREADY_IN_GAME', ALREADY_IN_GAME_MSG);
          tx.delete(lockRef);
        }
        var room = roomSnap.data();
        var next = Object.assign({}, room, {
          players: room.players.concat([{ uid: player.uid, displayName: player.displayName || null, side: 1 }]),
          status: 'playing',
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        tx.update(roomRef, next);
        tx.set(lockRef, lock);
        next.code = code;
        return next;
      });
    });
  };

  FirebaseTransport.prototype.runRoomTransaction = function (code, fn) {
    var db = this._requireDb();
    return db.runTransaction(function (tx) {
      var ref = db.collection('rooms').doc(code);
      return tx.get(ref).then(function (snap) {
        var current = snap.exists ? snap.data() : null;
        if (current) current.code = code;
        var result = fn(current);
        if (!result || result === current) return current; // no-op: nothing to write
        var toWrite = Object.assign({}, result);
        delete toWrite.code;
        if (snap.exists) tx.update(ref, toWrite); else tx.set(ref, toWrite);
        return result;
      });
    });
  };

  FirebaseTransport.prototype.deleteRoom = function (code) {
    return this._roomRef(code).delete();
  };

  FirebaseTransport.prototype.getLock = function (uid) {
    return this._lockRef(uid).get().then(function (snap) {
      return snap.exists ? snap.data() : null;
    });
  };

  FirebaseTransport.prototype.createLock = function (lock) {
    var self = this;
    var ref = self._lockRef(lock.uid);
    return ref.get().then(function (snap) {
      if (snap.exists) throw nthError('ALREADY_IN_GAME', ALREADY_IN_GAME_MSG);
      return ref.set(lock);
    });
  };

  FirebaseTransport.prototype.updateLock = function (uid, fields) {
    var self = this;
    return self._lockRef(uid).update(fields).catch(function () {
      // Heartbeat for a deleted lock: no-op, never crash the game.
      return null;
    });
  };

  FirebaseTransport.prototype.deleteLock = function (uid) {
    return this._lockRef(uid).delete();
  };

  FirebaseTransport.prototype.createResultIfAbsent = function (docId, data) {
    var ref = this._requireDb().collection('gameResults').doc(docId);
    return ref.get().then(function (snap) {
      if (snap.exists) return false; // the other device already wrote it
      return ref.set(data).then(function () { return true; });
    });
  };


  /* ---- 1.2.0 FirebaseTransport: profiles, lobbyPresence, invites,
   * roomPresence, public-room query, disconnect claim ---- */

  FirebaseTransport.prototype.timestampPlus = function (ms) {
    if (typeof firebase !== 'undefined' && firebase.firestore &&
        firebase.firestore.Timestamp) {
      return firebase.firestore.Timestamp.fromMillis(Date.now() + ms);
    }
    return Date.now() + ms;
  };

  FirebaseTransport.prototype.getProfile = function (uid) {
    return this._requireDb().collection('profiles').doc(uid).get()
      .then(function (snap) { return snap.exists ? snap.data() : null; });
  };

  // Same claim transaction as site lib/profile.js claimUsername().
  FirebaseTransport.prototype.claimUsername = function (uid, desired) {
    var check = validateUsername(desired);
    if (!check.ok) return Promise.reject(nthError('username-invalid', check.error));
    var username = String(desired).trim();
    var lower = usernameLower(username);
    var db = this._requireDb();
    var profileRef = db.collection('profiles').doc(uid);
    var nameRef = db.collection('usernames').doc(lower);
    return db.runTransaction(function (tx) {
      return tx.get(profileRef).then(function (profileSnap) {
        return tx.get(nameRef).then(function (nameSnap) {
          var existing = profileSnap.exists ? (profileSnap.data().username || null) : null;
          var holder = nameSnap.exists ? (nameSnap.data().uid || null) : null;
          if (existing) {
            throw nthError('username-permanent',
              "You already have a username — usernames can't be changed.");
          }
          if (holder && holder !== uid) {
            throw nthError('username-taken', 'That username is taken. Pick another.');
          }
          tx.set(profileRef, {
            username: username,
            usernameLower: lower,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          });
          tx.set(nameRef, { uid: uid });
          return username;
        });
      });
    });
  };

  FirebaseTransport.prototype.setLobbyPresence = function (doc) {
    var id = doc.gameId + '_' + doc.uid;
    return this._requireDb().collection('lobbyPresence').doc(id).set(doc)
      .then(function () { return doc; });
  };

  FirebaseTransport.prototype.deleteLobbyPresence = function (gameId, uid) {
    return this._requireDb().collection('lobbyPresence')
      .doc(gameId + '_' + uid).delete();
  };

  FirebaseTransport.prototype._lobbyQuery = function (gameId) {
    // SPEC §5 intent: gameId==, expiresAt>now, order updatedAt,
    // limit 25. Firestore requires the inequality field to lead the
    // orderBy, so order by expiresAt then updatedAt and sort rows by
    // updatedAt client-side (list/subscribe below). Needs the
    // composite index noted in RULES-CHANGE-PLAN §1.5.
    return this._requireDb().collection('lobbyPresence')
      .where('gameId', '==', gameId)
      .where('expiresAt', '>', firebase.firestore.Timestamp.fromMillis(Date.now()))
      .orderBy('expiresAt')
      .orderBy('updatedAt')
      .limit(LOBBY_PRESENCE_CAP);
  };

  FirebaseTransport.prototype.listLobbyPresence = function (gameId) {
    return this._lobbyQuery(gameId).get().then(function (snap) {
      var rows = [];
      snap.forEach(function (d) { rows.push(d.data()); });
      rows.sort(function (a, b) {
        return (a.updatedAt && a.updatedAt.toMillis ? a.updatedAt.toMillis() : 0) -
          (b.updatedAt && b.updatedAt.toMillis ? b.updatedAt.toMillis() : 0);
      });
      return rows;
    });
  };

  FirebaseTransport.prototype.subscribeLobbyPresence = function (gameId, cb) {
    return this._lobbyQuery(gameId).onSnapshot(function (snap) {
      var rows = [];
      snap.forEach(function (d) { rows.push(d.data()); });
      rows.sort(function (a, b) {
        return (a.updatedAt && a.updatedAt.toMillis ? a.updatedAt.toMillis() : 0) -
          (b.updatedAt && b.updatedAt.toMillis ? b.updatedAt.toMillis() : 0);
      });
      cb(rows);
    }, function (err) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[NTHOnline] lobby subscription error:', normalizeOnlineError(err).message);
      }
    });
  };

  FirebaseTransport.prototype.queryPublicWaitingRooms = function (gameId, limit) {
    return this._requireDb().collection('rooms')
      .where('gameId', '==', gameId)
      .where('visibility', '==', 'public')
      .where('status', '==', 'waiting')
      .orderBy('createdAt')
      .limit(limit || 5)
      .get().then(function (snap) {
        var rows = [];
        snap.forEach(function (d) { var r = d.data(); r.code = d.id; rows.push(r); });
        return rows;
      });
  };

  FirebaseTransport.prototype.createInvite = function (doc) {
    return this._requireDb().collection('invites').add(doc).then(function (ref) {
      var out = Object.assign({}, doc); out.id = ref.id;
      return out;
    });
  };

  FirebaseTransport.prototype.getInvite = function (id) {
    return this._requireDb().collection('invites').doc(id).get()
      .then(function (snap) {
        if (!snap.exists) return null;
        var data = snap.data(); data.id = id;
        return data;
      });
  };

  FirebaseTransport.prototype.listPendingInvitesFor = function (uid) {
    return this._requireDb().collection('invites')
      .where('toUid', '==', uid)
      .where('status', '==', 'pending')
      .limit(5)
      .get().then(function (snap) {
        var rows = [];
        snap.forEach(function (d) { var r = d.data(); r.id = d.id; rows.push(r); });
        return rows;
      });
  };

  FirebaseTransport.prototype.listInvitesFrom = function (uid) {
    return this._requireDb().collection('invites')
      .where('fromUid', '==', uid)
      .limit(10)
      .get().then(function (snap) {
        var rows = [];
        snap.forEach(function (d) { var r = d.data(); r.id = d.id; rows.push(r); });
        return rows;
      });
  };

  FirebaseTransport.prototype.transitionInvite = function (id, toStatus, actorUid) {
    var self = this;
    var db = self._requireDb();
    var ref = db.collection('invites').doc(id);
    return db.runTransaction(function (tx) {
      return tx.get(ref).then(function (snap) {
        if (!snap.exists) throw nthError('INVITE_NOT_FOUND', 'That invite no longer exists.');
        var doc = snap.data();
        if (doc.status !== 'pending') {
          throw nthError('INVITE_NOT_PENDING', 'That invite is no longer pending.');
        }
        var expMs = self.toMillis(doc.expiresAt);
        var expired = expMs !== null && expMs <= Date.now();
        if (toStatus === 'accepted' || toStatus === 'declined') {
          if (actorUid !== doc.toUid) {
            throw nthError('INVITE_FORBIDDEN', 'Only the invited player can answer this invite.');
          }
          if (toStatus === 'accepted' && expired) {
            throw nthError('INVITE_EXPIRED', 'That invite has expired.');
          }
        } else if (toStatus === 'cancelled') {
          if (actorUid !== doc.fromUid) {
            throw nthError('INVITE_FORBIDDEN', 'Only the host can cancel this invite.');
          }
        } else if (toStatus === 'expired') {
          if (actorUid !== doc.fromUid && actorUid !== doc.toUid) {
            throw nthError('INVITE_FORBIDDEN', 'Only the players in this invite can expire it.');
          }
          if (!expired) throw nthError('INVITE_NOT_EXPIRED', 'That invite has not expired yet.');
        } else {
          throw nthError('INVITE_BAD_STATUS', 'Unknown invite status.');
        }
        tx.update(ref, { status: toStatus });
        var out = Object.assign({}, doc, { status: toStatus });
        out.id = id;
        return out;
      });
    });
  };

  FirebaseTransport.prototype.subscribeInvite = function (id, cb) {
    return this._requireDb().collection('invites').doc(id).onSnapshot(
      function (snap) {
        if (!snap.exists) { cb(null); return; }
        var data = snap.data(); data.id = id;
        cb(data);
      }, function (err) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[NTHOnline] invite subscription error:', normalizeOnlineError(err).message);
        }
      });
  };

  FirebaseTransport.prototype.subscribeInvitesFor = function (uid, cb) {
    return this._requireDb().collection('invites')
      .where('toUid', '==', uid)
      .where('status', '==', 'pending')
      .limit(5)
      .onSnapshot(function (snap) {
        var rows = [];
        snap.forEach(function (d) { var r = d.data(); r.id = d.id; rows.push(r); });
        cb(rows);
      }, function (err) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[NTHOnline] invites subscription error:', normalizeOnlineError(err).message);
        }
      });
  };

  FirebaseTransport.prototype.setRoomPresence = function (doc) {
    return this._requireDb().collection('roomPresence')
      .doc(doc.roomCode + '_' + doc.uid).set(doc)
      .then(function () { return doc; });
  };

  FirebaseTransport.prototype.getRoomPresence = function (roomCode, uid) {
    return this._requireDb().collection('roomPresence')
      .doc(roomCode + '_' + uid).get()
      .then(function (snap) { return snap.exists ? snap.data() : null; });
  };

  FirebaseTransport.prototype.deleteRoomPresence = function (roomCode, uid) {
    return this._requireDb().collection('roomPresence')
      .doc(roomCode + '_' + uid).delete();
  };

  FirebaseTransport.prototype.subscribeRoomPresence = function (roomCode, uid, cb) {
    return this._requireDb().collection('roomPresence')
      .doc(roomCode + '_' + uid).onSnapshot(function (snap) {
        cb(snap.exists ? snap.data() : null);
      }, function (err) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[NTHOnline] room presence error:', normalizeOnlineError(err).message);
        }
      });
  };

  FirebaseTransport.prototype.atomicClaimDisconnectWin = function (code, callerUid) {
    var self = this;
    var db = self._requireDb();
    var roomRef = db.collection('rooms').doc(code);
    return db.runTransaction(function (tx) {
      return tx.get(roomRef).then(function (snap) {
        if (!snap.exists) throw nthError('ROOM_NOT_FOUND', 'No room with that code.');
        var room = snap.data();
        if (room.status !== 'playing') throw nthError('NOT_PLAYING', 'This game is not in play.');
        if (room.reconnectSeconds === null || room.reconnectSeconds === undefined) {
          throw nthError('NO_RECONNECT_LIMIT',
            'This game has no disconnect limit, so it cannot be claimed. The game waits for your opponent to reconnect.');
        }
        var me = null, opponent = null;
        (room.players || []).forEach(function (p) {
          if (p.uid === callerUid) me = p; else opponent = p;
        });
        if (!me || !opponent) throw nthError('NOT_IN_ROOM', 'You are not in this game.');
        var presenceRef = db.collection('roomPresence').doc(code + '_' + opponent.uid);
        return tx.get(presenceRef).then(function (presenceSnap) {
          var lastSeen = presenceSnap.exists
            ? self.toMillis(presenceSnap.data().lastSeen) : null;
          if (lastSeen === null ||
              (Date.now() - lastSeen) <= room.reconnectSeconds * 1000) {
            throw nthError('RECONNECT_NOT_EXPIRED',
              'Your opponent still has time to reconnect.');
          }
          var next = Object.assign({}, room, {
            status: 'finished',
            winnerSide: me.side,
            winnerUid: callerUid,
            forfeit: true,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          });
          tx.update(roomRef, next);
          next.code = code;
          return next;
        });
      });
    });
  };

  /* ---------------- NTHOnlineCore (transport-agnostic) ---------------- */

  function NTHOnlineCore(options) {
    options = options || {};
    this.transport = options.transport || new MockTransport();
    this.user = null;      // {uid, displayName, email}
    this.adapter = null;
    this.room = null;      // latest room snapshot (plain object)
    this.mySide = null;    // 0 | 1 | null
    this._roomListeners = new Set();
    this._errorListeners = new Set();
    this._unsubscribeRoom = null;
    this._heartbeatTimer = null;
    this._resultWrittenFor = new Set(); // 'code-gameNo' already written by us
    // 1.2.0 state
    this.username = null;
    this._usernameResolved = false;
    this._usernameListeners = new Set();
    this._lobby = null; // {gameId, visible, status, wins, losses, waitingSince, rows}
    this._lobbyListeners = new Set();
    this._unsubscribeLobby = null;
    this._lobbyHeartbeatTimer = null;
    this._queue = null; // {searching, fallbackAt, declined:Set}
    this._queueFallbackListeners = new Set();
    this._queueFallbackTimer = null;
    this._pendingInvite = null; // outgoing invite doc (host)
    this._unsubscribeInvite = null;
    this._inviteExpiryTimer = null;
    this._inviteEventListeners = new Set();
    this._incomingInvites = [];
    this._invitesListeners = new Set();
    this._unsubscribeInvites = null;
    this._inviteCooldowns = new Map(); // toUid -> untilMs (observed declines)
    this._roomPresenceTimer = null;
    this._unsubscribeOpponentPresence = null;
    this._opponentPresence = null;
    this._opponentPresenceListeners = new Set();
    // Test hooks (durations only; defaults are the SPEC constants).
    this._timers = {
      queueFallbackMs: options.queueFallbackMs || QUEUE_FALLBACK_MS,
      inviteTtlMs: options.inviteTtlMs || INVITE_TTL_MS,
      inviteCooldownMs: options.inviteCooldownMs !== undefined
        ? options.inviteCooldownMs : INVITE_DECLINE_COOLDOWN_MS,
      lobbyHeartbeatMs: options.lobbyHeartbeatMs || LOBBY_HEARTBEAT_MS,
      roomPresenceHeartbeatMs: options.roomPresenceHeartbeatMs || ROOM_PRESENCE_HEARTBEAT_MS
    };
  }

  NTHOnlineCore.prototype._emitRoom = function () {
    var snapshot = this.room ? cloneJson(this.room) : null;
    this._roomListeners.forEach(function (cb) {
      try { cb(snapshot); } catch (e) { /* a listener must never break the core */ }
    });
  };

  NTHOnlineCore.prototype._emitError = function (err) {
    err = normalizeOnlineError(err);
    if (this._errorListeners.size === 0) return;
    this._errorListeners.forEach(function (cb) {
      try { cb(err); } catch (e) { /* ignore listener errors */ }
    });
  };

  NTHOnlineCore.prototype.onRoom = function (cb) {
    this._roomListeners.add(cb);
    var self = this;
    return function () { self._roomListeners.delete(cb); };
  };

  NTHOnlineCore.prototype.onError = function (cb) {
    this._errorListeners.add(cb);
    var self = this;
    return function () { self._errorListeners.delete(cb); };
  };

  NTHOnlineCore.prototype.setUser = function (user) {
    if (!user || !user.uid) throw nthError('NOT_SIGNED_IN', 'Sign in with Google first.');
    // 1.2.0: displayName IS the username, never the Google name. The
    // Google name is kept only as a claim-panel prefill suggestion.
    this.username = isValidUsernameShape(user.username) ? user.username : null;
    this._usernameResolved = !!this.username;
    this.user = {
      uid: user.uid,
      username: this.username,
      displayName: this.username,
      googleDisplayName: user.displayName || null,
      email: user.email || null
    };
    return this.user;
  };

  /* ---- username gate (SPEC §3) ---- */

  NTHOnlineCore.prototype.getUsernameState = function () {
    return {
      signedIn: !!this.user,
      username: this.username,
      needsUsername: !!this.user && this._usernameResolved && !this.username,
      resolved: this._usernameResolved,
      // Prefill suggestion for the claim panel only; never displayed
      // as the player's name and never written anywhere online.
      suggestedUsername: this._suggestedUsername()
    };
  };

  NTHOnlineCore.prototype._suggestedUsername = function () {
    var raw = (this.user && this.user.googleDisplayName) || '';
    var cleaned = String(raw).replace(/[^A-Za-z0-9_]/g, '');
    if (!/^[A-Za-z]/.test(cleaned)) return '';
    return cleaned.slice(0, USERNAME_MAX);
  };

  NTHOnlineCore.prototype.onUsernameRequired = function (cb) {
    this._usernameListeners.add(cb);
    var self = this;
    return function () { self._usernameListeners.delete(cb); };
  };

  NTHOnlineCore.prototype._emitUsernameRequired = function () {
    var state = this.getUsernameState();
    this._usernameListeners.forEach(function (cb) {
      try { cb(state); } catch (e) { /* ignore listener errors */ }
    });
  };

  NTHOnlineCore.prototype._applyUsername = function (username) {
    this.username = username || null;
    this._usernameResolved = true;
    if (this.user) {
      this.user.username = this.username;
      this.user.displayName = this.username;
    }
    if (!this.username) this._emitUsernameRequired();
    return this.getUsernameState();
  };

  // Read profiles/{uid} via the transport. Present -> displayName =
  // username. Absent -> needsUsername (claim panel). Quota -> generic
  // quota message; other read failures block online plainly (never a
  // Google-name fallback).
  NTHOnlineCore.prototype.resolveUsername = function () {
    var self = this;
    if (!self.user) return Promise.reject(nthError('NOT_SIGNED_IN', 'Sign in with Google first.'));
    return guardQuota(self.transport.getProfile(self.user.uid)).then(function (profile) {
      var name = profile && isValidUsernameShape(profile.username)
        ? profile.username : null;
      return self._applyUsername(name);
    }).catch(function (err) {
      if (err && err.code === 'QUOTA_UNAVAILABLE') throw err;
      throw nthError('USERNAME_UNAVAILABLE',
        "Your username couldn't be checked just now — try again in a moment.");
    });
  };

  // Gate used by every online entry point. Resolves once, then blocks.
  NTHOnlineCore.prototype.ensureUsername = function () {
    var self = this;
    if (!self.user) return Promise.reject(nthError('NOT_SIGNED_IN', 'Sign in with Google first.'));
    if (self.username) return Promise.resolve(self.getUsernameState());
    var ready = self._usernameResolved
      ? Promise.resolve(self.getUsernameState())
      : self.resolveUsername();
    return ready.then(function (state) {
      if (!state.username) {
        self._emitUsernameRequired();
        throw nthError('USERNAME_REQUIRED',
          'Choose a username to play online.');
      }
      return state;
    });
  };

  // Claim-panel hook: same transaction/validation as the site.
  NTHOnlineCore.prototype.claimUsername = function (desired) {
    var self = this;
    if (!self.user) return Promise.reject(nthError('NOT_SIGNED_IN', 'Sign in with Google first.'));
    var check = validateUsername(desired);
    if (!check.ok) return Promise.reject(nthError('username-invalid', check.error));
    return guardQuota(self.transport.claimUsername(self.user.uid, desired))
      .then(function (username) { return self._applyUsername(username); });
  };

  NTHOnlineCore.prototype.setAdapter = function (adapter) {
    validateAdapter(adapter);
    this.adapter = adapter;
    return adapter;
  };

  NTHOnlineCore.prototype._requireUserAndAdapter = function () {
    if (!this.user) throw nthError('NOT_SIGNED_IN', 'Sign in with Google first.');
    if (!this.adapter) throw nthError('BAD_ADAPTER', 'No game adapter set. Pass the adapter to createRoom() or joinRoom().');
  };

  NTHOnlineCore.prototype._mySideInRoom = function (room) {
    if (!room || !this.user) return null;
    for (var i = 0; i < room.players.length; i++) {
      if (room.players[i].uid === this.user.uid) return room.players[i].side;
    }
    return null;
  };

  // Throws ALREADY_IN_GAME (exact message) when a live lock exists.
  // Deletes a stale (>10 min) lock and returns, so the caller may proceed.
  NTHOnlineCore.prototype._assertNoLiveLock = function () {
    var self = this;
    return self.transport.getLock(self.user.uid).then(function (lock) {
      if (!lock) return null;
      var updatedMs = self.transport.toMillis(lock.updatedAt);
      var stale = updatedMs !== null && (self.transport.nowMs() - updatedMs) > LOCK_TTL_MS;
      if (!stale) throw nthError('ALREADY_IN_GAME', ALREADY_IN_GAME_MSG);
      // Stale-lock reclamation (client-side fallback for the Cloud Function).
      return self.transport.deleteLock(self.user.uid).then(function () { return lock; });
    });
  };

  NTHOnlineCore.prototype._buildRoom = function (code, opts) {
    opts = opts || {};
    var visibility = validateVisibility(opts.visibility);
    var reconnectSeconds = validateReconnectSeconds(opts.reconnectSeconds);
    var initial = serializeState(this.adapter,
      this.adapter.createInitialState(opts.settings));
    var ts = this.transport.timestamp();
    var waitingTtlMs = opts.waitingTtlMs || WAITING_TTL_MS[visibility];
    return {
      gameId: this.adapter.gameId,
      version: VERSION,
      status: 'waiting',
      players: [{ uid: this.user.uid, displayName: this.user.displayName, side: 0 }],
      turn: 0,
      state: initial,
      moveCount: 0,
      createdAt: ts,
      updatedAt: ts,
      winnerSide: null,
      winnerUid: null,
      forfeit: false,
      gameNo: 1,
      starterSide: 0,
      rematchRequestedBy: null,
      lastMoveId: null,
      visibility: visibility,
      reconnectSeconds: reconnectSeconds,
      waitingExpiresAt: this.transport.timestampPlus(waitingTtlMs)
    };
  };

  NTHOnlineCore.prototype._buildLock = function (roomCode) {
    return {
      uid: this.user.uid,
      activeRoomCode: roomCode,
      gameId: this.adapter.gameId,
      updatedAt: this.transport.timestamp()
    };
  };

  NTHOnlineCore.prototype._subscribe = function (code) {
    var self = this;
    if (self._unsubscribeRoom) { try { self._unsubscribeRoom(); } catch (e) { /* ignore */ } }
    self._unsubscribeRoom = self.transport.subscribeRoom(code, function (room) {
      if (!room) {
        // Room deleted (creator closed it while waiting).
        self._clearLocalRoom();
        self._emitError(nthError('ROOM_CLOSED', 'The room was closed.'));
        self._emitRoom();
        return;
      }
      self.room = room;
      self.mySide = self._mySideInRoom(room);
      if (room.status === 'finished' && self.mySide !== null) {
        // Finished on EITHER device: both players clean up their own
        // lock and attempt the result write (second write is ignored).
        // This runs on the snapshot, so the loser also unblocks even
        // though only the winner's submitMove called _finishCleanup.
        self._stopHeartbeat();
        self._stopRoomPresence();
        self.transport.deleteRoomPresence(room.code || code, self.user.uid)
          .catch(function () { /* best effort */ });
        self._writeResult(room);
        self.transport.deleteLock(self.user.uid).catch(function () { /* ignore */ });
      }
      // If the game went live while our lock was missing (e.g. it was
      // reclaimed after a finish), re-create it best-effort.
      if (room.status === 'playing' && self.mySide !== null) {
        self._ensureLock(room.code || code).catch(function () { /* best effort */ });
        // 1.2.0: match start deletes lobby presence (SPEC default),
        // stops the queue fallback timer, starts room presence.
        self._stopQueueFallback();
        self._queue = null;
        if (self._lobby) {
          self.transport.deleteLobbyPresence(self._lobby.gameId, self.user.uid)
            .catch(function () { /* best effort */ });
        }
        self._startRoomPresence(room);
      }
      self._emitRoom();
    });
  };

  NTHOnlineCore.prototype._ensureLock = function (roomCode) {
    var self = this;
    return self.transport.getLock(self.user.uid).then(function (lock) {
      if (lock) return lock;
      return self.transport.createLock(self._buildLock(roomCode)).catch(function (err) {
        if (err && err.code === 'ALREADY_IN_GAME') return null;
        throw err;
      });
    });
  };

  NTHOnlineCore.prototype._startHeartbeat = function () {
    var self = this;
    self._stopHeartbeat();
    if (typeof setInterval === 'undefined') return;
    self._heartbeatTimer = setInterval(function () {
      if (!self.user || !self.room) { self._stopHeartbeat(); return; }
      self.transport.updateLock(self.user.uid, { updatedAt: self.transport.timestamp() })
        .catch(function () { /* heartbeat failure never crashes the game */ });
    }, HEARTBEAT_MS);
  };

  NTHOnlineCore.prototype._stopHeartbeat = function () {
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
  };

  NTHOnlineCore.prototype._clearLocalRoom = function () {
    this._stopHeartbeat();
    this._stopRoomPresence();
    this._stopQueueFallback();
    this._queue = null;
    if (this._unsubscribeRoom) {
      try { this._unsubscribeRoom(); } catch (e) { /* ignore */ }
      this._unsubscribeRoom = null;
    }
    this.room = null;
    this.mySide = null;
  };

  NTHOnlineCore.prototype._otherPlayer = function (room) {
    var other = null;
    room.players.forEach(function (p) {
      if (p.uid !== (this.user && this.user.uid)) other = p;
    }, this);
    return other;
  };

  NTHOnlineCore.prototype._meAsPlayer = function (room) {
    var me = null;
    room.players.forEach(function (p) {
      if (p.uid === (this.user && this.user.uid)) me = p;
    }, this);
    return me;
  };

  // One result write per finished match. Deterministic id
  // gameResults/{roomCode}-{gameNo}; the second writer gets "exists".
  NTHOnlineCore.prototype._writeResult = function (room) {
    var self = this;
    var code = room.code || (self.room && self.room.code);
    var key = (room.code || code) + '-' + room.gameNo;
    if (self._resultWrittenFor.has(key)) return Promise.resolve(false);
    self._resultWrittenFor.add(key);
    var me = self._meAsPlayer(room);
    var other = self._otherPlayer(room);
    var isDraw = room.winnerSide === null || room.winnerSide === undefined;
    var winner = null, loser = null;
    if (!isDraw) {
      room.players.forEach(function (p) {
        if (p.side === room.winnerSide) winner = p; else loser = p;
      });
    }
    var data = {
      roomCode: room.code || code,
      gameNo: room.gameNo,
      gameId: room.gameId,
      winnerSide: isDraw ? null : room.winnerSide,
      winnerUid: isDraw ? null : (winner ? winner.uid : (room.winnerUid || null)),
      winnerDisplayName: isDraw ? null : (winner ? (winner.displayName || null) : null),
      loserUid: isDraw ? null : (loser ? loser.uid : null),
      loserDisplayName: isDraw ? null : (loser ? (loser.displayName || null) : null),
      players: room.players.map(function (p) { return p.uid; }),
      forfeit: !!room.forfeit,
      moveCount: room.moveCount,
      createdAt: self.transport.timestamp()
    };
    if (isDraw) data.draw = true;
    var docId = data.roomCode + '-' + data.gameNo;
    return self.transport.createResultIfAbsent(docId, data).catch(function (err) {
      // A failed result write must never break the finished game.
      if (isQuotaError(err)) {
        self._emitError(nthError('QUOTA_UNAVAILABLE', QUOTA_MESSAGE));
      } else {
        self._emitError(nthError('RESULT_WRITE_FAILED',
          'The game finished, but the result could not be saved.'));
      }
      return false;
    });
  };

  NTHOnlineCore.prototype._finishCleanup = function (room) {
    var self = this;
    self._stopHeartbeat();
    var p = self._writeResult(room);
    // Leave/finish deletes the lock (rematch re-creates it).
    p.then(function () {
      return self.transport.deleteLock(self.user.uid).catch(function () { /* ignore */ });
    });
    return p;
  };

  /* ---- public core operations ---- */

  NTHOnlineCore.prototype.createRoom = function (adapter, opts) {
    var self = this;
    try {
      if (adapter) self.setAdapter(adapter);
      self._requireUserAndAdapter();
    } catch (err) { return Promise.reject(err); }
    if (self.room) return Promise.reject(nthError('ALREADY_IN_GAME', ALREADY_IN_GAME_MSG));
    return guardQuota(self.ensureUsername().then(function () {
      return self._assertNoLiveLock();
    }).then(function () {
      var attempts = 0;
      var createdCode = null;
      function attempt() {
        attempts++;
        var code = generateRoomCode();
        var room = self._buildRoom(code, opts);
        var lock = self._buildLock(code);
        return self.transport.atomicCreateRoom(code, room, lock).then(function (created) {
          createdCode = code;
          return created;
        }).catch(function (err) {
          if (err && err.code === 'ROOM_EXISTS' && attempts < 10) return attempt();
          throw err;
        });
      }
      return attempt().then(function (room) {
        room.code = createdCode;
        return room;
      });
    }).then(function (room) {
      self.room = room;
      self.mySide = 0;
      self._subscribe(room.code);
      self._startHeartbeat();
      self._emitRoom();
      return cloneJson(room);
    }));
  };

  NTHOnlineCore.prototype.joinRoom = function (code, adapter) {
    var self = this;
    try {
      if (adapter) self.setAdapter(adapter);
      self._requireUserAndAdapter();
    } catch (err) { return Promise.reject(err); }
    if (self.room) return Promise.reject(nthError('ALREADY_IN_GAME', ALREADY_IN_GAME_MSG));
    var clean = normalizeRoomCode(code);
    if (!isValidRoomCode(clean)) {
      return Promise.reject(nthError('INVALID_CODE',
        'That code does not look right — friend codes are 6 letters, A–Z.'));
    }
    return guardQuota(self.ensureUsername().then(function () {
      return self._assertNoLiveLock();
    }).then(function () {
      return self.transport.getRoom(clean);
    }).then(function (room) {
      if (!room) throw nthError('ROOM_NOT_FOUND', 'No room with that code. Check the code and try again.');
      if (room.version !== VERSION) throw nthError('VERSION_MISMATCH', UPDATE_GAME_MSG);
      if (room.status === 'finished') throw nthError('ROOM_FINISHED', 'That game is already finished. Ask your friend to start a new game.');
      if (room.status !== 'waiting' || !room.players || room.players.length >= 2) {
        throw nthError('ROOM_FULL', 'That room already has two players.');
      }
      var waitExpMs = self.transport.toMillis(room.waitingExpiresAt);
      if (waitExpMs !== null && waitExpMs <= self.transport.nowMs()) {
        throw nthError('ROOM_EXPIRED', 'That game has expired. Ask your friend to start a new game.');
      }
      var player = { uid: self.user.uid, displayName: self.username };
      var lock = self._buildLock(clean);
      return self.transport.atomicJoinRoom(clean, player, lock);
    }).then(function (room) {
      room.code = clean;
      self.room = room;
      self.mySide = 1;
      self._subscribe(clean);
      self._startHeartbeat();
      self._emitRoom();
      return cloneJson(room);
    }));
  };

  NTHOnlineCore.prototype.submitMove = function (move) {
    var self = this;
    try { self._requireUserAndAdapter(); } catch (err) { return Promise.reject(err); }
    if (!self.room || self.mySide === null || self.mySide === undefined) {
      return Promise.reject(nthError('NOT_IN_ROOM', 'You are not in a game.'));
    }
    var code = self.room.code;
    var mySide = self.mySide;
    if (self.room.status !== 'playing') {
      return Promise.reject(nthError('NOT_PLAYING', 'This game is not in play.'));
    }
    // (a) Reject out-of-turn locally, before any network call.
    if (self.room.turn !== mySide) {
      return Promise.reject(nthError('NOT_YOUR_TURN', 'It is not your turn.'));
    }
    // (b) Reject invalid moves via the adapter, locally.
    var state;
    try {
      state = deserializeState(self.adapter, self.room.state);
      if (!self.adapter.isLegalMove(state, move, mySide)) {
        return Promise.reject(nthError('ILLEGAL_MOVE', 'That move is not legal in this position.'));
      }
    } catch (err) {
      if (err && err.code) return Promise.reject(err);
      return Promise.reject(nthError('ILLEGAL_MOVE', 'That move is not legal in this position.'));
    }
    var moveId = generateMoveId();
    var expectedMoveCount = self.room.moveCount;
    // (c) Firestore transaction: read room, verify turn/uid/moveCount,
    // apply adapter, write new state + turn + moveCount+1 in one write.
    // Double-submit (same moveId) applies once: lastMoveId dedupes.
    return self.transport.runRoomTransaction(code, function (fresh) {
      if (!fresh) throw nthError('NOT_IN_ROOM', 'This room no longer exists.');
      if (fresh.status !== 'playing') throw nthError('NOT_PLAYING', 'This game is not in play.');
      if (fresh.turn !== mySide) throw nthError('NOT_YOUR_TURN', 'It is not your turn.');
      if (fresh.lastMoveId === moveId) return fresh; // dedupe: already applied
      if (fresh.moveCount !== expectedMoveCount) {
        throw nthError('STALE_STATE', 'The game changed while you were moving. Please try again.');
      }
      var freshState = deserializeState(self.adapter, fresh.state);
      if (!self.adapter.isLegalMove(freshState, move, mySide)) {
        throw nthError('ILLEGAL_MOVE', 'That move is not legal in this position.');
      }
      var outcome = self.adapter.applyMove(freshState, move, mySide);
      if (!outcome || typeof outcome !== 'object' || !('state' in outcome)) {
        throw nthError('BAD_ADAPTER', 'applyMove must return { state, bonusTurn, winner, draw }.');
      }
      var winnerSide = (outcome.winner === 0 || outcome.winner === 1) ? outcome.winner : null;
      var isDraw = !!outcome.draw && winnerSide === null;
      var finished = winnerSide !== null || isDraw;
      var next = cloneJson(fresh);
      next.state = serializeState(self.adapter, outcome.state);
      // Bonus turn keeps the SAME turn; otherwise the turn flips.
      next.turn = outcome.bonusTurn ? mySide : (mySide === 0 ? 1 : 0);
      next.moveCount = fresh.moveCount + 1;
      next.lastMoveId = moveId;
      next.updatedAt = self.transport.timestamp();
      if (finished) {
        next.status = 'finished';
        next.winnerSide = isDraw ? null : winnerSide;
        next.winnerUid = isDraw ? null : fresh.players[winnerSide].uid;
        next.forfeit = false;
      }
      return next;
    }).then(function (room) {
      if (!room) throw nthError('NOT_IN_ROOM', 'This room no longer exists.');
      room.code = code;
      self.room = room;
      self._emitRoom();
      if (room.status === 'finished') self._finishCleanup(room);
      return cloneJson(room);
    });
  };

  NTHOnlineCore.prototype.leaveRoom = function () {
    var self = this;
    if (!self.room || !self.user) return Promise.resolve(null);
    var code = self.room.code;
    var room = self.room;
    var mySide = self.mySide;
    if (room.status === 'playing') {
      // Forfeit: the other player wins. One transaction, then result + lock.
      var otherSide = mySide === 0 ? 1 : 0;
      return self.transport.runRoomTransaction(code, function (fresh) {
        if (!fresh || fresh.status !== 'playing') return fresh;
        var next = cloneJson(fresh);
        next.status = 'finished';
        next.winnerSide = otherSide;
        next.winnerUid = fresh.players[otherSide] ? fresh.players[otherSide].uid : null;
        next.forfeit = true;
        next.updatedAt = self.transport.timestamp();
        return next;
      }).then(function (finishedRoom) {
        if (finishedRoom && finishedRoom.status === 'finished') {
          finishedRoom.code = code;
          self._finishCleanup(finishedRoom);
        } else {
          self.transport.deleteLock(self.user.uid).catch(function () { /* ignore */ });
        }
        self._clearLocalRoom();
        self._emitRoom();
        return null;
      });
    }
    if (room.status === 'waiting') {
      if (mySide === 0) return self.closeRoom();
      // Joiner withdraws: remove self from players, keep the room waiting.
      return self.transport.runRoomTransaction(code, function (fresh) {
        if (!fresh || fresh.status !== 'waiting') return fresh;
        var next = cloneJson(fresh);
        next.players = fresh.players.filter(function (p) { return p.uid !== self.user.uid; });
        next.updatedAt = self.transport.timestamp();
        return next;
      }).then(function () {
        return self.transport.deleteLock(self.user.uid).catch(function () { /* ignore */ });
      }).then(function () {
        self._clearLocalRoom();
        self._emitRoom();
        return null;
      });
    }
    // Finished room: just leave locally and drop the lock.
    return self.transport.deleteLock(self.user.uid).catch(function () { /* ignore */ })
      .then(function () {
        self._clearLocalRoom();
        self._emitRoom();
        return null;
      });
  };

  NTHOnlineCore.prototype.closeRoom = function () {
    var self = this;
    if (!self.room || !self.user) return Promise.resolve(null);
    var code = self.room.code;
    if (self.room.status !== 'waiting' || self.mySide !== 0) {
      return Promise.reject(nthError('NOT_CREATOR_WAITING',
        'Only the room creator can close a room, and only while waiting for a player.'));
    }
    return self.transport.deleteRoom(code).then(function () {
      return self.transport.deleteLock(self.user.uid).catch(function () { /* ignore */ });
    }).then(function () {
      self._clearLocalRoom();
      self._emitRoom();
      return null;
    });
  };

  NTHOnlineCore.prototype.rematch = function () {
    var self = this;
    try { self._requireUserAndAdapter(); } catch (err) { return Promise.reject(err); }
    if (!self.room) return Promise.reject(nthError('NOT_IN_ROOM', 'You are not in a game.'));
    var code = self.room.code;
    var myUid = self.user.uid;
    return self.transport.runRoomTransaction(code, function (fresh) {
      if (!fresh) throw nthError('NOT_IN_ROOM', 'This room no longer exists.');
      if (fresh.status !== 'finished') {
        throw nthError('NOT_FINISHED', 'Rematch is only available after a game finishes.');
      }
      // First-rematch-wins guard: only one initiation per finished game.
      if (fresh.rematchRequestedBy) {
        throw nthError('REMATCH_ALREADY_STARTED', 'A rematch has already been started for this game.');
      }
      var next = cloneJson(fresh);
      var starter = (fresh.winnerSide === 0 || fresh.winnerSide === 1)
        ? fresh.winnerSide
        : fresh.starterSide; // draw: same starter as last game
      next.state = serializeState(self.adapter, self.adapter.createInitialState(fresh.state && fresh.state.settings));
      next.status = 'playing';
      next.turn = starter;
      next.starterSide = starter;
      next.moveCount = 0;
      next.gameNo = fresh.gameNo + 1;
      next.winnerSide = null;
      next.winnerUid = null;
      next.forfeit = false;
      next.rematchRequestedBy = myUid;
      next.lastMoveId = null;
      next.updatedAt = self.transport.timestamp();
      return next;
    }).then(function (room) {
      room.code = code;
      self.room = room;
      self.mySide = self._mySideInRoom(room);
      // The finish deleted our lock; re-create it for the new game.
      return self.transport.createLock(self._buildLock(code)).catch(function (err) {
        if (err && err.code === 'ALREADY_IN_GAME') return null;
        throw err;
      }).then(function () {
        self._startHeartbeat();
        self._emitRoom();
        return cloneJson(room);
      });
    });
  };

  /* ================= 1.2.0: lobby presence ================= */

  NTHOnlineCore.prototype.onLobby = function (cb) {
    this._lobbyListeners.add(cb);
    var self = this;
    return function () { self._lobbyListeners.delete(cb); };
  };

  NTHOnlineCore.prototype._emitLobby = function () {
    var rows = this._lobby ? cloneJson(this._lobby.rows || []) : [];
    this._lobbyListeners.forEach(function (cb) {
      try { cb(rows); } catch (e) { /* ignore */ }
    });
  };

  NTHOnlineCore.prototype._lobbyPresenceDoc = function () {
    var doc = {
      gameId: this._lobby.gameId,
      uid: this.user.uid,
      username: this.username,
      status: this._lobby.status || 'available',
      updatedAt: this.transport.timestamp(),
      expiresAt: this.transport.timestampPlus(LOBBY_PRESENCE_TTL_MS)
    };
    return passthroughPresenceFields(this._lobby, doc);
  };

  NTHOnlineCore.prototype._writeLobbyPresence = function () {
    if (!this._lobby || !this._lobby.visible) return Promise.resolve(null);
    return this.transport.setLobbyPresence(this._lobbyPresenceDoc());
  };

  NTHOnlineCore.prototype._startLobbyHeartbeat = function () {
    var self = this;
    self._stopLobbyHeartbeat();
    if (typeof setInterval === 'undefined') return;
    self._lobbyHeartbeatTimer = setInterval(function () {
      if (!self._lobby) { self._stopLobbyHeartbeat(); return; }
      self._writeLobbyPresence().catch(function () { /* heartbeat never crashes */ });
    }, self._timers.lobbyHeartbeatMs);
  };

  NTHOnlineCore.prototype._stopLobbyHeartbeat = function () {
    if (this._lobbyHeartbeatTimer) {
      clearInterval(this._lobbyHeartbeatTimer);
      this._lobbyHeartbeatTimer = null;
    }
  };

  // Open the per-game lobby. Hidden (visible:false): no presence write,
  // not listed; the player can still invite / find a match.
  NTHOnlineCore.prototype.enterLobby = function (adapter, opts) {
    var self = this;
    opts = opts || {};
    try {
      if (adapter) self.setAdapter(adapter);
      self._requireUserAndAdapter();
    } catch (err) { return Promise.reject(err); }
    return guardQuota(self.ensureUsername().then(function () {
      self._lobby = {
        gameId: self.adapter.gameId,
        visible: opts.visible !== false,
        status: opts.status || 'available',
        wins: opts.wins, losses: opts.losses, waitingSince: opts.waitingSince,
        rows: []
      };
      if (self._unsubscribeLobby) {
        try { self._unsubscribeLobby(); } catch (e) { /* ignore */ }
      }
      self._unsubscribeLobby = self.transport.subscribeLobbyPresence(
        self._lobby.gameId, function (rows) {
          if (!self._lobby) return;
          self._lobby.rows = (rows || []).slice(0, LOBBY_PRESENCE_CAP).map(function (r) {
            var row = cloneJson(r);
            row.isSelf = r.uid === self.user.uid;
            row.inviteable = !row.isSelf && r.status === 'available';
            return row;
          });
          self._emitLobby();
        });
      // Incoming invites are listened to while the lobby is open.
      self._subscribeIncomingInvites();
      return self._writeLobbyPresence().then(function () {
        self._startLobbyHeartbeat();
        return self.transport.listLobbyPresence(self._lobby.gameId, LOBBY_PRESENCE_CAP);
      }).then(function (rows) {
        return { rows: rows, visible: self._lobby.visible, username: self.username };
      });
    }));
  };

  NTHOnlineCore.prototype.setLobbyVisibility = function (visible) {
    var self = this;
    if (!self._lobby) return Promise.reject(nthError('NOT_IN_LOBBY', 'Open the lobby first.'));
    self._lobby.visible = !!visible;
    if (!visible) {
      return guardQuota(self.transport.deleteLobbyPresence(
        self._lobby.gameId, self.user.uid)).then(function () {
        return { visible: false };
      });
    }
    return guardQuota(self.ensureUsername().then(function () {
      return self._writeLobbyPresence();
    })).then(function () { return { visible: true }; });
  };

  NTHOnlineCore.prototype.setLobbyStatus = function (status, extra) {
    var self = this;
    if (!self._lobby) return Promise.reject(nthError('NOT_IN_LOBBY', 'Open the lobby first.'));
    if (['available', 'queueing', 'inGame'].indexOf(status) === -1) {
      return Promise.reject(nthError('BAD_LOBBY_STATUS', 'Unknown lobby status.'));
    }
    self._lobby.status = status;
    if (extra) passthroughPresenceFields(extra, self._lobby);
    return guardQuota(self._writeLobbyPresence()).then(function () {
      return { status: status };
    });
  };

  NTHOnlineCore.prototype.leaveLobby = function () {
    var self = this;
    var lobby = self._lobby;
    self._stopLobbyHeartbeat();
    if (self._unsubscribeLobby) {
      try { self._unsubscribeLobby(); } catch (e) { /* ignore */ }
      self._unsubscribeLobby = null;
    }
    self._lobby = null;
    self._emitLobby();
    if (!lobby || !self.user) return Promise.resolve(null);
    return guardQuota(self.transport.deleteLobbyPresence(lobby.gameId, self.user.uid))
      .then(function () { return null; });
  };

  /* ================= 1.2.0: Find-a-match queue ================= */

  NTHOnlineCore.prototype.onQueueFallback = function (cb) {
    this._queueFallbackListeners.add(cb);
    var self = this;
    return function () { self._queueFallbackListeners.delete(cb); };
  };

  NTHOnlineCore.prototype._armQueueFallback = function () {
    var self = this;
    self._stopQueueFallback();
    if (!self._queue) return;
    self._queue.fallbackAt = self.transport.nowMs() + self._timers.queueFallbackMs;
    self._queue.fallbackOffered = false;
    if (typeof setTimeout === 'undefined') return;
    self._queueFallbackTimer = setTimeout(function () {
      if (!self._queue || !self.room || self.room.status !== 'waiting') return;
      self._queue.fallbackOffered = true;
      var offer = {
        searchingMs: self._timers.queueFallbackMs,
        options: ['play-ai', 'friend-code', 'keep-waiting'],
        message: 'No match yet. Play the AI, use a friend code, or keep waiting.'
      };
      self._queueFallbackListeners.forEach(function (cb) {
        try { cb(offer); } catch (e) { /* ignore */ }
      });
    }, self._timers.queueFallbackMs);
  };

  NTHOnlineCore.prototype._stopQueueFallback = function () {
    if (this._queueFallbackTimer) {
      clearTimeout(this._queueFallbackTimer);
      this._queueFallbackTimer = null;
    }
  };

  NTHOnlineCore.prototype.keepWaiting = function () {
    if (!this._queue || !this.room || this.room.status !== 'waiting') {
      return Promise.reject(nthError('NOT_QUEUEING', 'You are not searching for a match.'));
    }
    this._armQueueFallback();
    return Promise.resolve({ status: 'waiting', room: cloneJson(this.room),
      fallbackAt: this._queue.fallbackAt });
  };

  NTHOnlineCore.prototype.cancelQueue = function () {
    var self = this;
    if (!self._queue) return Promise.resolve(null);
    self._stopQueueFallback();
    self._queue = null;
    var done = function () {
      if (self._lobby) {
        self._lobby.status = 'available';
        return self._writeLobbyPresence().catch(function () { return null; });
      }
      return null;
    };
    if (self.room && self.room.status === 'waiting' && self.mySide === 0) {
      return self.closeRoom().then(done).then(function () { return null; });
    }
    return Promise.resolve(done()).then(function () { return null; });
  };

  NTHOnlineCore.prototype._queueCandidates = function (declined) {
    var self = this;
    return self.transport.queryPublicWaitingRooms(self.adapter.gameId, 5)
      .then(function (rooms) {
        var now = self.transport.nowMs();
        return rooms.filter(function (room) {
          if (room.version !== VERSION) return false;
          if (room.players && room.players[0] &&
              room.players[0].uid === self.user.uid) return false; // never own room
          if (declined && declined.has(room.code)) return false;
          var exp = self.transport.toMillis(room.waitingExpiresAt);
          if (exp !== null && exp <= now) return false; // unexpired only
          return true;
        });
      });
  };

  // Find a match. Default two-step (SPEC inference): returns
  // {status:'match-found', room} showing host settings/reconnect
  // before acceptMatch() writes the join; declineMatch() tries next.
  // No candidate -> creates a public waiting room (host settings =
  // opts.settings, standard for queue) + 60s fallback offer.
  // opts.autoAccept claims the oldest candidate in one step; a claim
  // race falls through to the next candidate / one re-query.
  NTHOnlineCore.prototype.findMatch = function (adapter, opts) {
    var self = this;
    opts = opts || {};
    try {
      if (adapter) self.setAdapter(adapter);
      self._requireUserAndAdapter();
    } catch (err) { return Promise.reject(err); }
    if (self.room) return Promise.reject(nthError('ALREADY_IN_GAME', ALREADY_IN_GAME_MSG));
    var declined = (self._queue && self._queue.declined) || new Set();
    return guardQuota(self.ensureUsername().then(function () {
      return self._assertNoLiveLock();
    }).then(function () {
      return self._queueCandidates(declined);
    }).then(function (candidates) {
      if (candidates.length && !opts.autoAccept) {
        self._queue = { searching: true, declined: declined, opts: opts };
        return { status: 'match-found', room: candidates[0] };
      }
      if (candidates.length && opts.autoAccept) {
        return self._claimQueueCandidate(candidates, opts, declined, true);
      }
      return self._createQueueRoom(opts, declined);
    }));
  };

  NTHOnlineCore.prototype._createQueueRoom = function (opts, declined) {
    var self = this;
    return self.createRoom(self.adapter, {
      visibility: 'public',
      reconnectSeconds: opts.reconnectSeconds,
      settings: opts.settings,
      waitingTtlMs: opts.waitingTtlMs
    }).then(function (room) {
      self._queue = { searching: true, declined: declined || new Set(), opts: opts };
      if (self._lobby) {
        self._lobby.status = 'queueing';
        self._writeLobbyPresence().catch(function () { /* best effort */ });
      }
      self._armQueueFallback();
      return { status: 'waiting', room: room, fallbackAt: self._queue.fallbackAt };
    });
  };

  NTHOnlineCore.prototype._claimQueueCandidate = function (candidates, opts, declined, mayRequery) {
    var self = this;
    var candidate = candidates[0];
    return self.joinRoom(candidate.code).then(function (room) {
      self._queue = null;
      return { status: 'matched', room: room };
    }).catch(function (err) {
      var race = err && (err.code === 'ROOM_FULL' || err.code === 'ROOM_EXPIRED' ||
        err.code === 'ROOM_NOT_FOUND' || err.code === 'ROOM_FINISHED');
      if (!race) throw err;
      // Taken between query and accept: try next, else re-query once,
      // else plain message (no double-join, no stuck lock).
      var rest = candidates.slice(1);
      if (rest.length) return self._claimQueueCandidate(rest, opts, declined, mayRequery);
      if (mayRequery) {
        return self._queueCandidates(declined).then(function (fresh) {
          if (fresh.length) {
            return self._claimQueueCandidate(fresh, opts, declined, false);
          }
          throw nthError('QUEUE_RACE',
            'That match was just taken. Search again to find another opponent.');
        });
      }
      throw nthError('QUEUE_RACE',
        'That match was just taken. Search again to find another opponent.');
    });
  };

  NTHOnlineCore.prototype.acceptMatch = function (code) {
    var self = this;
    var opts = (self._queue && self._queue.opts) || {};
    var declined = (self._queue && self._queue.declined) || new Set();
    return guardQuota(self._queueCandidates(declined).then(function (candidates) {
      var target = candidates.filter(function (r) { return r.code === code; });
      var ordered = target.concat(candidates.filter(function (r) {
        return r.code !== code;
      }));
      if (!ordered.length) {
        throw nthError('QUEUE_RACE',
          'That match was just taken. Search again to find another opponent.');
      }
      return self._claimQueueCandidate(ordered, opts, declined, true);
    }));
  };

  NTHOnlineCore.prototype.declineMatch = function (code) {
    var self = this;
    var opts = (self._queue && self._queue.opts) || {};
    var declined = (self._queue && self._queue.declined) || new Set();
    declined.add(code);
    self._queue = { searching: true, declined: declined, opts: opts };
    return guardQuota(self._queueCandidates(declined).then(function (candidates) {
      if (candidates.length) return { status: 'match-found', room: candidates[0] };
      return self._createQueueRoom(opts, declined);
    }));
  };

  /* ================= 1.2.0: invites ================= */

  NTHOnlineCore.prototype.onInvites = function (cb) {
    this._invitesListeners.add(cb);
    var self = this;
    return function () { self._invitesListeners.delete(cb); };
  };

  NTHOnlineCore.prototype.onInviteEvent = function (cb) {
    this._inviteEventListeners.add(cb);
    var self = this;
    return function () { self._inviteEventListeners.delete(cb); };
  };

  NTHOnlineCore.prototype._emitInviteEvent = function (event) {
    this._inviteEventListeners.forEach(function (cb) {
      try { cb(event); } catch (e) { /* ignore */ }
    });
  };

  NTHOnlineCore.prototype._subscribeIncomingInvites = function () {
    var self = this;
    if (self._unsubscribeInvites || !self.user) return;
    self._unsubscribeInvites = self.transport.subscribeInvitesFor(
      self.user.uid, function (rows) {
        var now = self.transport.nowMs();
        self._incomingInvites = (rows || []).filter(function (inv) {
          var exp = self.transport.toMillis(inv.expiresAt);
          if (exp !== null && exp <= now) {
            // Expire on sight (either party may), best-effort.
            self.transport.transitionInvite(inv.id, 'expired', self.user.uid)
              .catch(function () { /* already transitioned */ });
            return false;
          }
          return true;
        });
        var snapshot = cloneJson(self._incomingInvites);
        self._invitesListeners.forEach(function (cb) {
          try { cb(snapshot); } catch (e) { /* ignore */ }
        });
      });
  };

  // Host invites a lobby player. Creates invite-visibility room +
  // invite doc (60s). 1 pending per host; same-pair cooldown after an
  // observed decline; one-game lock applies.
  NTHOnlineCore.prototype.invitePlayer = function (toUid, adapter, opts) {
    var self = this;
    opts = opts || {};
    try {
      if (adapter) self.setAdapter(adapter);
      self._requireUserAndAdapter();
    } catch (err) { return Promise.reject(err); }
    if (!toUid || toUid === self.user.uid) {
      return Promise.reject(nthError('BAD_INVITE', 'Pick another player to invite.'));
    }
    if (self.room || self._pendingInvite) {
      return Promise.reject(nthError('ALREADY_IN_GAME', ALREADY_IN_GAME_MSG));
    }
    var cooldownUntil = self._inviteCooldowns.get(toUid) || 0;
    if (cooldownUntil > self.transport.nowMs()) {
      return Promise.reject(nthError('INVITE_COOLDOWN',
        'That player just declined. Wait a few seconds before inviting them again.'));
    }
    var reconnectSeconds;
    try {
      reconnectSeconds = validateReconnectSeconds(opts.reconnectSeconds);
    } catch (err) { return Promise.reject(err); }
    return guardQuota(self.ensureUsername().then(function () {
      return self.transport.listInvitesFrom(self.user.uid);
    }).then(function (mine) {
      var now = self.transport.nowMs();
      var pending = mine.filter(function (inv) {
        var exp = self.transport.toMillis(inv.expiresAt);
        return inv.status === 'pending' && (exp === null || exp > now);
      });
      if (pending.length) {
        throw nthError('INVITE_PENDING', 'You already have a pending invite.');
      }
      return self.createRoom(self.adapter, {
        visibility: 'invite',
        reconnectSeconds: reconnectSeconds,
        settings: opts.settings
      });
    }).then(function (room) {
      var doc = {
        gameId: self.adapter.gameId,
        fromUid: self.user.uid,
        fromUsername: self.username,
        toUid: toUid,
        roomCode: room.code,
        reconnectSeconds: reconnectSeconds,
        settings: opts.settings || null,
        status: 'pending',
        createdAt: self.transport.timestamp(),
        expiresAt: self.transport.timestampPlus(self._timers.inviteTtlMs)
      };
      return self.transport.createInvite(doc).catch(function (err) {
        // No invite doc -> close the room so no lock/room leaks.
        return self.closeRoom().catch(function () { return null; })
          .then(function () { throw err; });
      }).then(function (invite) {
        self._pendingInvite = invite;
        self._watchOutgoingInvite(invite);
        return invite;
      });
    }));
  };

  NTHOnlineCore.prototype._watchOutgoingInvite = function (invite) {
    var self = this;
    if (self._unsubscribeInvite) {
      try { self._unsubscribeInvite(); } catch (e) { /* ignore */ }
    }
    self._unsubscribeInvite = self.transport.subscribeInvite(invite.id,
      function (doc) {
        if (!doc || doc.status === 'pending') return;
        self._handleInviteResolved(doc);
      });
    if (self._inviteExpiryTimer) clearTimeout(self._inviteExpiryTimer);
    if (typeof setTimeout !== 'undefined') {
      self._inviteExpiryTimer = setTimeout(function () {
        if (!self._pendingInvite || self._pendingInvite.id !== invite.id) return;
        self.transport.transitionInvite(invite.id, 'expired', self.user.uid)
          .catch(function () { /* already resolved */ });
      }, self._timers.inviteTtlMs);
    }
  };

  NTHOnlineCore.prototype._handleInviteResolved = function (invite) {
    var self = this;
    if (!self._pendingInvite || self._pendingInvite.id !== invite.id) return;
    self._pendingInvite = null;
    if (self._inviteExpiryTimer) {
      clearTimeout(self._inviteExpiryTimer);
      self._inviteExpiryTimer = null;
    }
    if (self._unsubscribeInvite) {
      try { self._unsubscribeInvite(); } catch (e) { /* ignore */ }
      self._unsubscribeInvite = null;
    }
    if (invite.status === 'accepted') {
      self._emitInviteEvent({ type: 'accepted', invite: invite,
        message: 'Invite accepted — your game is starting.' });
      return; // room subscription drives the playing state
    }
    if (invite.status === 'declined') {
      self._inviteCooldowns.set(invite.toUid,
        self.transport.nowMs() + self._timers.inviteCooldownMs);
    }
    // Declined / expired / cancelled: no game started, host lock and
    // waiting room released, back to lobby / Find a match.
    var cleanup = (self.room && self.room.status === 'waiting' && self.mySide === 0)
      ? self.closeRoom().catch(function () { return null; })
      : Promise.resolve(null);
    cleanup.then(function () {
      var declinerRow = self._lobby && (self._lobby.rows || []).filter(
        function (r) { return r.uid === invite.toUid; })[0];
      var messages = {
        declined: declinerRow
          ? declinerRow.username + ' declined your invite'
          : 'declined your invite',
        expired: 'Invite expired — no game started.',
        cancelled: 'Invite cancelled — no game started.'
      };
      self._emitInviteEvent({
        type: invite.status,
        invite: invite,
        // Decline copy: '<username> declined your invite' when the
        // lobby row is known; otherwise suffix + toUid for the game
        // to resolve. Never a guessed name.
        toUid: invite.toUid,
        message: invite.status === 'declined'
          ? messages.declined : messages[invite.status]
      });
    });
  };

  NTHOnlineCore.prototype.acceptInvite = function (invite, adapter) {
    var self = this;
    var id = typeof invite === 'string' ? invite : invite && invite.id;
    if (!id) return Promise.reject(nthError('BAD_INVITE', 'That invite no longer exists.'));
    try { if (adapter) self.setAdapter(adapter); } catch (err) {
      return Promise.reject(err);
    }
    return guardQuota(self.ensureUsername().then(function () {
      return self.transport.getInvite(id);
    }).then(function (doc) {
      if (!doc) throw nthError('INVITE_NOT_FOUND', 'That invite no longer exists.');
      if (doc.toUid !== self.user.uid) {
        throw nthError('INVITE_FORBIDDEN', 'Only the invited player can answer this invite.');
      }
      if (doc.status !== 'pending') {
        throw nthError('INVITE_NOT_PENDING', 'That invite is no longer pending.');
      }
      var exp = self.transport.toMillis(doc.expiresAt);
      if (exp !== null && exp <= self.transport.nowMs()) {
        return self.transport.transitionInvite(id, 'expired', self.user.uid)
          .catch(function () { return null; })
          .then(function () {
            throw nthError('INVITE_EXPIRED', 'That invite has expired.');
          });
      }
      // Accept = join room + invite accepted (SPEC §5). One-game lock
      // is enforced inside joinRoom.
      return self.joinRoom(doc.roomCode).then(function (room) {
        return self.transport.transitionInvite(id, 'accepted', self.user.uid)
          .then(function (accepted) {
            return { invite: accepted, room: room };
          });
      });
    }));
  };

  NTHOnlineCore.prototype.declineInvite = function (invite) {
    var self = this;
    var id = typeof invite === 'string' ? invite : invite && invite.id;
    if (!id || !self.user) {
      return Promise.reject(nthError('BAD_INVITE', 'That invite no longer exists.'));
    }
    return guardQuota(self.transport.transitionInvite(id, 'declined', self.user.uid));
  };

  NTHOnlineCore.prototype.cancelInvite = function () {
    var self = this;
    if (!self._pendingInvite) {
      return Promise.reject(nthError('NO_PENDING_INVITE', 'You have no pending invite.'));
    }
    var id = self._pendingInvite.id;
    return guardQuota(self.transport.transitionInvite(id, 'cancelled', self.user.uid)
      .then(function (doc) {
        self._handleInviteResolved(doc);
        return doc;
      }));
  };

  NTHOnlineCore.prototype.expireInvite = function (invite) {
    var self = this;
    var id = typeof invite === 'string' ? invite : invite && invite.id;
    if (!id || !self.user) {
      return Promise.reject(nthError('BAD_INVITE', 'That invite no longer exists.'));
    }
    return guardQuota(self.transport.transitionInvite(id, 'expired', self.user.uid)
      .then(function (doc) {
        self._handleInviteResolved(doc);
        return doc;
      }));
  };

  /* ================= 1.2.0: room presence / reconnect ================= */

  NTHOnlineCore.prototype.onOpponentPresence = function (cb) {
    this._opponentPresenceListeners.add(cb);
    var self = this;
    return function () { self._opponentPresenceListeners.delete(cb); };
  };

  NTHOnlineCore.prototype._writeRoomPresence = function () {
    if (!this.room || !this.user) return Promise.resolve(null);
    return this.transport.setRoomPresence({
      roomCode: this.room.code,
      uid: this.user.uid,
      lastSeen: this.transport.timestamp()
    });
  };

  NTHOnlineCore.prototype._startRoomPresence = function (room) {
    var self = this;
    if (self._roomPresenceTimer) return; // already running for this game
    // Initial lastSeen on game start so a never-heartbeated opponent
    // is still claimable after the limit (rules plan §3.2e).
    self._writeRoomPresence().catch(function () { /* best effort */ });
    if (typeof setInterval === 'undefined') return;
    self._roomPresenceTimer = setInterval(function () {
      if (!self.room || self.room.status !== 'playing') {
        self._stopRoomPresence();
        return;
      }
      self._writeRoomPresence().catch(function () { /* never crashes */ });
    }, self._timers.roomPresenceHeartbeatMs);
    var opponent = self._otherPlayer(room);
    if (opponent && !self._unsubscribeOpponentPresence) {
      self._unsubscribeOpponentPresence = self.transport.subscribeRoomPresence(
        room.code, opponent.uid, function (doc) {
          self._opponentPresence = doc;
          var state = self.getOpponentPresence();
          self._opponentPresenceListeners.forEach(function (cb) {
            try { cb(state); } catch (e) { /* ignore */ }
          });
        });
    }
  };

  NTHOnlineCore.prototype._stopRoomPresence = function () {
    if (this._roomPresenceTimer) {
      clearInterval(this._roomPresenceTimer);
      this._roomPresenceTimer = null;
    }
    if (this._unsubscribeOpponentPresence) {
      try { this._unsubscribeOpponentPresence(); } catch (e) { /* ignore */ }
      this._unsubscribeOpponentPresence = null;
    }
    this._opponentPresence = null;
  };

  // Nav-chip state: connected / disconnected + live countdown.
  // No-limit: disconnected shows waiting, no countdown, no claim.
  // Connected slow play is never penalised (no move clock).
  NTHOnlineCore.prototype.getOpponentPresence = function () {
    var room = this.room;
    var reconnectSeconds = room ? room.reconnectSeconds : undefined;
    var lastSeenMs = this._opponentPresence
      ? this.transport.toMillis(this._opponentPresence.lastSeen) : null;
    var now = this.transport.nowMs();
    var ageMs = lastSeenMs === null ? null : now - lastSeenMs;
    var disconnected = !!(room && room.status === 'playing' &&
      ageMs !== null && ageMs > DISCONNECT_DETECT_MS);
    var secondsRemaining = null;
    var claimable = false;
    if (disconnected && reconnectSeconds !== null &&
        reconnectSeconds !== undefined) {
      secondsRemaining = Math.max(0,
        Math.ceil(reconnectSeconds - ageMs / 1000));
      claimable = ageMs > reconnectSeconds * 1000;
    }
    return {
      connected: !disconnected,
      disconnected: disconnected,
      lastSeenMs: lastSeenMs,
      reconnectSeconds: reconnectSeconds === undefined ? null : reconnectSeconds,
      secondsRemaining: secondsRemaining,
      claimable: claimable,
      waiting: disconnected && (reconnectSeconds === null ||
        reconnectSeconds === undefined)
    };
  };

  NTHOnlineCore.prototype.claimDisconnectWin = function () {
    var self = this;
    if (!self.room || !self.user) {
      return Promise.reject(nthError('NOT_IN_ROOM', 'You are not in a game.'));
    }
    var code = self.room.code;
    return guardQuota(self.transport.atomicClaimDisconnectWin(code, self.user.uid)
      .then(function (room) {
        room.code = code;
        self.room = room;
        self._stopHeartbeat();
        self._stopRoomPresence();
        self._finishCleanup(room);
        self._emitRoom();
        return cloneJson(room);
      }));
  };

  // Clear every timer/subscription (sign-out, page teardown, tests).
  NTHOnlineCore.prototype.dispose = function () {
    this._stopHeartbeat();
    this._stopLobbyHeartbeat();
    this._stopQueueFallback();
    this._stopRoomPresence();
    if (this._inviteExpiryTimer) clearTimeout(this._inviteExpiryTimer);
    [this._unsubscribeRoom, this._unsubscribeLobby, this._unsubscribeInvite,
     this._unsubscribeInvites].forEach(function (unsub) {
      if (unsub) { try { unsub(); } catch (e) { /* ignore */ } }
    });
    this._unsubscribeRoom = null;
    this._unsubscribeLobby = null;
    this._unsubscribeInvite = null;
    this._unsubscribeInvites = null;
  };

  NTHOnlineCore.prototype.getState = function () {
    return {
      signedIn: !!this.user,
      user: this.user ? cloneJson(this.user) : null,
      room: this.room ? cloneJson(this.room) : null,
      mySide: this.mySide,
      isMyTurn: !!(this.room && this.room.status === 'playing' && this.room.turn === this.mySide),
      inRoom: !!this.room,
      status: this.room ? this.room.status : null,
      username: this.username,
      needsUsername: !!this.user && this._usernameResolved && !this.username,
      lobby: this._lobby ? {
        visible: this._lobby.visible, status: this._lobby.status,
        rows: cloneJson(this._lobby.rows || [])
      } : null,
      queue: this._queue ? {
        searching: true, fallbackAt: this._queue.fallbackAt || null,
        fallbackOffered: !!this._queue.fallbackOffered
      } : null,
      pendingInvite: this._pendingInvite ? cloneJson(this._pendingInvite) : null,
      incomingInvites: cloneJson(this._incomingInvites),
      opponentPresence: this.getOpponentPresence()
    };
  };

  NTHOnlineCore.prototype.isOnline = function () {
    return !!(this.user && this.room);
  };

  NTHOnlineCore.prototype.getLockStatus = function () {
    var self = this;
    if (!self.user) return Promise.resolve({ locked: false, activeRoomCode: null, gameId: null, stale: false, updatedAtMs: null });
    return self.transport.getLock(self.user.uid).then(function (lock) {
      if (!lock) return { locked: false, activeRoomCode: null, gameId: null, stale: false, updatedAtMs: null };
      var updatedMs = self.transport.toMillis(lock.updatedAt);
      return {
        locked: true,
        activeRoomCode: lock.activeRoomCode || null,
        gameId: lock.gameId || null,
        stale: updatedMs !== null && (self.transport.nowMs() - updatedMs) > LOCK_TTL_MS,
        updatedAtMs: updatedMs
      };
    });
  };

  // Quota failures on any remaining public op surface as the exact
  // generic message (SPEC §1), never raw Firebase text.
  ['submitMove', 'leaveRoom', 'closeRoom', 'rematch', 'getLockStatus']
    .forEach(function (name) {
      var original = NTHOnlineCore.prototype[name];
      NTHOnlineCore.prototype[name] = function () {
        return guardQuota(original.apply(this, arguments));
      };
    });

  /* ---------------- browser singleton (window.NTHOnline) ----------------
   * Only constructed in a browser. In Node, factory returns the classes
   * and helpers via module.exports and no singleton is built.
   */
  var browserSingleton = null;

  function buildBrowserSingleton() {
    var transport = new FirebaseTransport(GAME_FIREBASE_CONFIG);
    var core = new NTHOnlineCore({ transport: transport });

    function currentFirebaseUser() {
      if (typeof firebase === 'undefined' || !firebase.auth) return null;
      return firebase.auth().currentUser || null;
    }

    function toCoreUser(fbUser) {
      if (!fbUser) return null;
      return {
        uid: fbUser.uid,
        displayName: fbUser.displayName || null,
        email: fbUser.email || null
      };
    }

    // After ANY sign-in path (Google popup/redirect adopt/custom
    // token): read profiles/{uid}; username becomes displayName, or
    // needsUsername=true and the claim panel blocks online (SPEC §3).
    function adoptCoreUser(fbUser) {
      core.setUser(toCoreUser(fbUser));
      return core.resolveUsername().then(function (state) {
        return { user: core.user, username: state.username,
          needsUsername: state.needsUsername };
      });
    }

    // Google sign-in. Redirect-first on mobile browsers (iPhone/iPad/
    // Android Safari): iOS Safari's popup can open and never settle, and
    // the old code had no timeout on that path, so the held prompt stuck
    // on "Signing in…" forever. Desktop keeps the popup. BOTH paths race
    // a 30s timeout: on timeout the caller gets {timedOut:true} and
    // shows a clear retry message — sign-in can never stick silently
    // again. A redirect sets a session marker first, so the game's boot
    // code can adopt the session on return even in Vs Computer mode
    // (where online was never selected). Popup closed by the user is
    // still a clean cancel ({cancelled:true}). A failed CDN load returns
    // a clean error and the game stays in Vs AI mode.
    var SIGNIN_TIMEOUT_MS = 30000;
    var REDIRECT_SIGNIN_KEY = 'taptap_signin_redirect';
    function isMobileRedirectBrowser() {
      try {
        var nav = (typeof navigator !== 'undefined') ? navigator : {};
        var ua = nav.userAgent || '';
        var platform = nav.platform || '';
        var touch = nav.maxTouchPoints || 0;
        if (/iPhone|iPad|iPod/i.test(ua)) return true;
        if (platform === 'MacIntel' && touch > 1) return true; // iPadOS 13+ reports as Mac
        if (/Android/i.test(ua) && /Mobile/i.test(ua)) return true;
      } catch (e) { /* fall through to the popup path */ }
      return false;
    }
    function markRedirectSignIn() {
      try {
        if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(REDIRECT_SIGNIN_KEY, '1');
      } catch (e) { /* marker is best-effort; the held queue still triggers adopt on return */ }
    }
    function withSignInTimeout(promise) {
      return new Promise(function (resolve, reject) {
        var done = false;
        var timer = setTimeout(function () {
          if (done) return; done = true;
          resolve({ timedOut: true, user: null });
        }, SIGNIN_TIMEOUT_MS);
        promise.then(function (value) {
          if (done) return; done = true; clearTimeout(timer); resolve(value);
        }, function (err) {
          if (done) return; done = true; clearTimeout(timer); reject(err);
        });
      });
    }
    function signInGoogle() {
      return withSignInTimeout(transport.ensureFirebase().then(function () {
        var auth = firebase.auth();
        var existing = auth.currentUser;
        if (existing) return adoptCoreUser(existing);
        var provider = new firebase.auth.GoogleAuthProvider();
        if (isMobileRedirectBrowser()) {
          // Redirect-first on mobile: no popup to hang. The result
          // lands via getRedirectResult() after the page reloads, and
          // the game's boot adopt picks the session up.
          markRedirectSignIn();
          return auth.signInWithRedirect(provider).then(function () {
            return { redirecting: true, user: null };
          }).catch(function (err) {
            var code = (err && err.code) || '';
            if (code === 'auth/operation-not-supported' ||
                code === 'auth/operation-not-allowed') {
              return auth.signInWithPopup(provider).then(function (cred) {
                return adoptCoreUser(cred.user);
              });
            }
            throw err;
          });
        }
        return auth.signInWithPopup(provider).then(function (cred) {
          return adoptCoreUser(cred.user);
        }).catch(function (err) {
          var code = (err && err.code) || '';
          if (code === 'auth/popup-closed-by-user' ||
              code === 'auth/cancelled-popup-request' ||
              code === 'auth/user-cancelled') {
            return { cancelled: true, user: null };
          }
          if (code === 'auth/popup-blocked' ||
              code === 'auth/operation-not-supported' ||
              code === 'auth/operation-not-allowed') {
            // Fall back to redirect; the result lands via
            // getRedirectResult() on the next ONLINE PLAY tap (or reload).
            markRedirectSignIn();
            return auth.signInWithRedirect(provider).then(function () {
              return { redirecting: true, user: null };
            });
          }
          throw err;
        });
      })).catch(function (err) {
        core._emitError(err);
        throw err;
      });
    }

    // Silent sign-in with a Firebase custom token (SSO pilot,
    // 2026-11-22). The token is minted server-side by the site
    // (/api/auth/token) for the already-signed-in site user and handed
    // to the game through the /auth-bridge postMessage handoff — it is
    // NEVER in a URL. Never opens a popup or a redirect, and never
    // throws for a missing/expired token: the caller falls back to
    // per-game sign-in. On success the core user is set exactly as
    // signInGoogle/adoptSignedInUser do, so the leaderboard, rooms
    // and lobby all see the same signed-in player.
    function signInWithCustomToken(token) {
      return transport.ensureFirebase().then(function () {
        var auth = firebase.auth();
        return auth.signInWithCustomToken(token).then(function (cred) {
          return adoptCoreUser(cred.user);
        });
      }).catch(function (err) {
        core._emitError(err);
        throw err;
      });
    }

    function signOut() {
      var leave = core.room ? core.leaveRoom() : Promise.resolve(null);
      return leave.then(function () {
        return core.leaveLobby().catch(function () { return null; });
      }).then(function () {
        core.dispose();
        if (typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser) {
          return firebase.auth().signOut();
        }
        return null;
      }).then(function () {
        core.user = null;
        core.username = null;
        core._usernameResolved = false;
      });
    }

    // Silent boot adopt (Prototype 24): lazy-load Firebase, drain any
    // pending redirect result (ensureFirebase does that), adopt
    // auth.currentUser if one is signed in. NEVER opens a popup or a
    // redirect, and never throws: no user -> null, silently.
    function adoptSignedInUser() {
      return transport.ensureFirebase().then(function () {
        var fbUser = currentFirebaseUser();
        if (fbUser) {
          try { core.setUser(toCoreUser(fbUser)); } catch (e) { /* ignore */ }
          return core.resolveUsername().then(function () {
            return core.user;
          }).catch(function (err) {
            core._emitError(err); // quota -> generic message; never throws
            return core.user;
          });
        }
        return null;
      }).catch(function () { return null; });
    }

    // If a previous tap fell back to redirect, pick the user up now.
    function adoptRedirectUser() {
      var fbUser = currentFirebaseUser();
      if (fbUser && !core.user) {
        try { core.setUser(toCoreUser(fbUser)); } catch (e) { /* ignore */ }
      }
      return core.user;
    }

    return {
      VERSION: VERSION,
      GAME_ID: GAME_ID,
      APPROVED_GAME_IDS: APPROVED_GAME_IDS.slice(),
      signInGoogle: signInGoogle,
      signInWithCustomToken: signInWithCustomToken,
      adoptSignedInUser: adoptSignedInUser,
      signOut: signOut,
      createRoom: function (adapter, opts) { adoptRedirectUser(); return core.createRoom(adapter, opts); },
      joinRoom: function (code, adapter) { adoptRedirectUser(); return core.joinRoom(code, adapter); },
      leaveRoom: function () { return core.leaveRoom(); },
      closeRoom: function () { return core.closeRoom(); },
      rematch: function () { return core.rematch(); },
      submitMove: function (move) { return core.submitMove(move); },
      onRoom: function (cb) { return core.onRoom(cb); },
      onError: function (cb) { return core.onError(cb); },
      getState: function () { adoptRedirectUser(); return core.getState(); },
      isOnline: function () { return core.isOnline(); },
      getLockStatus: function () { return core.getLockStatus(); },
      // 1.2.0
      QUOTA_MESSAGE: QUOTA_MESSAGE,
      RECONNECT_OPTIONS: RECONNECT_OPTIONS.slice(),
      DEFAULT_RECONNECT_SECONDS: DEFAULT_RECONNECT_SECONDS,
      validateUsername: validateUsername,
      resolveUsername: function () { adoptRedirectUser(); return core.resolveUsername(); },
      ensureUsername: function () { adoptRedirectUser(); return core.ensureUsername(); },
      claimUsername: function (name) { adoptRedirectUser(); return core.claimUsername(name); },
      getUsernameState: function () { adoptRedirectUser(); return core.getUsernameState(); },
      onUsernameRequired: function (cb) { return core.onUsernameRequired(cb); },
      enterLobby: function (adapter, opts) {
        adoptRedirectUser(); return core.enterLobby(adapter, opts);
      },
      leaveLobby: function () { return core.leaveLobby(); },
      onLobby: function (cb) { return core.onLobby(cb); },
      setLobbyVisibility: function (v) { return core.setLobbyVisibility(v); },
      setLobbyStatus: function (status, extra) { return core.setLobbyStatus(status, extra); },
      findMatch: function (adapter, opts) {
        adoptRedirectUser(); return core.findMatch(adapter, opts);
      },
      acceptMatch: function (code) { return core.acceptMatch(code); },
      declineMatch: function (code) { return core.declineMatch(code); },
      keepWaiting: function () { return core.keepWaiting(); },
      cancelQueue: function () { return core.cancelQueue(); },
      onQueueFallback: function (cb) { return core.onQueueFallback(cb); },
      invitePlayer: function (toUid, adapter, opts) {
        adoptRedirectUser(); return core.invitePlayer(toUid, adapter, opts);
      },
      acceptInvite: function (invite, adapter) {
        adoptRedirectUser(); return core.acceptInvite(invite, adapter);
      },
      declineInvite: function (invite) { return core.declineInvite(invite); },
      cancelInvite: function () { return core.cancelInvite(); },
      expireInvite: function (invite) { return core.expireInvite(invite); },
      onInvites: function (cb) { return core.onInvites(cb); },
      onInviteEvent: function (cb) { return core.onInviteEvent(cb); },
      getOpponentPresence: function () { return core.getOpponentPresence(); },
      onOpponentPresence: function (cb) { return core.onOpponentPresence(cb); },
      claimDisconnectWin: function () { return core.claimDisconnectWin(); },
      // Test / harness hooks (not part of the game-facing API).
      _core: core,
      _transport: transport,
      _NTHOnlineCore: NTHOnlineCore,
      _MockTransport: MockTransport,
      _FirebaseTransport: FirebaseTransport
    };
  }

  if (typeof window !== 'undefined') {
    browserSingleton = buildBrowserSingleton();
  }

  return {
    VERSION: VERSION,
    GAME_ID: GAME_ID,
    APPROVED_GAME_IDS: APPROVED_GAME_IDS,
    QUOTA_MESSAGE: QUOTA_MESSAGE,
    RECONNECT_OPTIONS: RECONNECT_OPTIONS,
    DEFAULT_RECONNECT_SECONDS: DEFAULT_RECONNECT_SECONDS,
    INVITE_TTL_MS: INVITE_TTL_MS,
    INVITE_DECLINE_COOLDOWN_MS: INVITE_DECLINE_COOLDOWN_MS,
    QUEUE_FALLBACK_MS: QUEUE_FALLBACK_MS,
    LOBBY_HEARTBEAT_MS: LOBBY_HEARTBEAT_MS,
    LOBBY_PRESENCE_CAP: LOBBY_PRESENCE_CAP,
    ROOM_PRESENCE_HEARTBEAT_MS: ROOM_PRESENCE_HEARTBEAT_MS,
    LOCK_HEARTBEAT_MS: LOCK_HEARTBEAT_MS,
    validateUsername: validateUsername,
    isQuotaError: isQuotaError,
    normalizeRoomCode: normalizeRoomCode,
    generateRoomCode: generateRoomCode,
    NTHOnlineCore: NTHOnlineCore,
    MockTransport: MockTransport,
    FirebaseTransport: FirebaseTransport,
    browserSingleton: browserSingleton
  };
});
