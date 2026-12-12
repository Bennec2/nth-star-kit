/* ============================================================================
 * NTH STAR — Shared Online-Play SDK  (window.NTHOnline)
 * Version 1.1.0 — canonical shared SDK (nth-star-kit). Baseline: the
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
 *   VERSION        '1.1.0'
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
 *   { gameId, version:'1.1.0', status:'waiting'|'playing'|'finished',
 *     players:[{uid,displayName,side:0},{uid,displayName,side:1}],
 *     turn:0|1, state:{}, moveCount, createdAt, updatedAt,
 *     winnerSide:null|0|1, winnerUid:string|null, forfeit:false,
 *     gameNo:1, starterSide:0|1, rematchRequestedBy:uid|null,
 *     lastMoveId:string|null }
 *
 * LOCK DOC — onlineLocks/{uid}
 *   { uid, activeRoomCode, gameId, updatedAt }
 *   One game at a time. Heartbeat every 30s while in a game. A lock whose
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

  var VERSION = '1.1.0';
  var GAME_ID = 'tic-tac-triumph';
  var APPROVED_GAME_IDS = ['tic-tac-triumph', 'tap-tap']; // GENERATED from the registry — do not hand-edit. See nth-star-registry/generate_online_lists.py.
  var LOCK_TTL_MS = 10 * 60 * 1000;      // 10 minutes
  var HEARTBEAT_MS = 30 * 1000;          // 30 seconds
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
  }

  MockTransport.prototype.nowMs = function () { return Date.now(); };
  MockTransport.prototype.timestamp = function () { return Date.now(); };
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
    if (this.locks.has(lock.uid)) {
      return Promise.reject(nthError('ALREADY_IN_GAME', ALREADY_IN_GAME_MSG));
    }
    var next = cloneJson(room);
    next.players.push({ uid: player.uid, displayName: player.displayName || null, side: 1 });
    next.status = 'playing';
    next.updatedAt = Date.now();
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
  }

  NTHOnlineCore.prototype._emitRoom = function () {
    var snapshot = this.room ? cloneJson(this.room) : null;
    this._roomListeners.forEach(function (cb) {
      try { cb(snapshot); } catch (e) { /* a listener must never break the core */ }
    });
  };

  NTHOnlineCore.prototype._emitError = function (err) {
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
    this.user = {
      uid: user.uid,
      displayName: user.displayName || null,
      email: user.email || null
    };
    return this.user;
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

  NTHOnlineCore.prototype._buildRoom = function (code) {
    var initial = serializeState(this.adapter, this.adapter.createInitialState());
    var ts = this.transport.timestamp();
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
      lastMoveId: null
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
        self._writeResult(room);
        self.transport.deleteLock(self.user.uid).catch(function () { /* ignore */ });
      }
      // If the game went live while our lock was missing (e.g. it was
      // reclaimed after a finish), re-create it best-effort.
      if (room.status === 'playing' && self.mySide !== null) {
        self._ensureLock(room.code || code).catch(function () { /* best effort */ });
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
      self._emitError(nthError('RESULT_WRITE_FAILED',
        'The game finished, but the result could not be saved. ' + (err && err.message ? err.message : '')));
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

  NTHOnlineCore.prototype.createRoom = function (adapter) {
    var self = this;
    try {
      if (adapter) self.setAdapter(adapter);
      self._requireUserAndAdapter();
    } catch (err) { return Promise.reject(err); }
    if (self.room) return Promise.reject(nthError('ALREADY_IN_GAME', ALREADY_IN_GAME_MSG));
    return self._assertNoLiveLock().then(function () {
      var attempts = 0;
      var createdCode = null;
      function attempt() {
        attempts++;
        var code = generateRoomCode();
        var room = self._buildRoom(code);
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
    });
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
    return self._assertNoLiveLock().then(function () {
      return self.transport.getRoom(clean);
    }).then(function (room) {
      if (!room) throw nthError('ROOM_NOT_FOUND', 'No room with that code. Check the code and try again.');
      if (room.version !== VERSION) throw nthError('VERSION_MISMATCH', UPDATE_GAME_MSG);
      if (room.status === 'finished') throw nthError('ROOM_FINISHED', 'That game is already finished. Ask your friend to start a new game.');
      if (room.status !== 'waiting' || !room.players || room.players.length >= 2) {
        throw nthError('ROOM_FULL', 'That room already has two players.');
      }
      var player = { uid: self.user.uid, displayName: self.user.displayName };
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
    });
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
      next.state = serializeState(self.adapter, self.adapter.createInitialState());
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

  NTHOnlineCore.prototype.getState = function () {
    return {
      signedIn: !!this.user,
      user: this.user ? cloneJson(this.user) : null,
      room: this.room ? cloneJson(this.room) : null,
      mySide: this.mySide,
      isMyTurn: !!(this.room && this.room.status === 'playing' && this.room.turn === this.mySide),
      inRoom: !!this.room,
      status: this.room ? this.room.status : null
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
        if (existing) {
          core.setUser(toCoreUser(existing));
          return { user: core.user };
        }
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
                core.setUser(toCoreUser(cred.user));
                return { user: core.user };
              });
            }
            throw err;
          });
        }
        return auth.signInWithPopup(provider).then(function (cred) {
          core.setUser(toCoreUser(cred.user));
          return { user: core.user };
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
          core.setUser(toCoreUser(cred.user));
          return { user: core.user };
        });
      }).catch(function (err) {
        core._emitError(err);
        throw err;
      });
    }

    function signOut() {
      var leave = core.room ? core.leaveRoom() : Promise.resolve(null);
      return leave.then(function () {
        if (typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser) {
          return firebase.auth().signOut();
        }
        return null;
      }).then(function () {
        core.user = null;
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
          return core.user;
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
      createRoom: function (adapter) { adoptRedirectUser(); return core.createRoom(adapter); },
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
    normalizeRoomCode: normalizeRoomCode,
    generateRoomCode: generateRoomCode,
    NTHOnlineCore: NTHOnlineCore,
    MockTransport: MockTransport,
    FirebaseTransport: FirebaseTransport,
    browserSingleton: browserSingleton
  };
});
