/* NTH STAR global game mode card — shared module v1.1.0 (2026-12-12).
 *
 * Copy-forward of card-1.0.0.js (which is immutable and untouched) for
 * the Regicide online pilot. Design accepted by Cleveland Dec 12, 2026
 * (~/workspace/regicide-online-pilot/SPEC.md design addenda, which
 * override the frozen v1.0 colours/copy for this version):
 *   - chunky cream panel (~#FBF3D9), thick navy (~#1E1B3A) outlines,
 *     hard offset shadows, chunky rounded cards;
 *   - Solo: gold (~#FFCE54), target icon, NO subtext;
 *   - Online: deep purple (~#3D2E9E), globe icon, lobby expanded
 *     directly under the Online button;
 *   - Same device: phone icon, subtext "Two players, one device";
 *   - signed-in username chip on the card;
 *   - lobby player rows: username + wait time + W-L record + Invite
 *     button; in-game players shown with a disabled "In game" button;
 *   - Find a match + Friend code, lobby visibility toggle, 60-second
 *     invite-expiry countdown, and the note that invites expire and
 *     only one online game can be played at a time;
 *   - NO reconnect selector and NO disconnect warning anywhere on the
 *     card, lobby, or joiner screen (logic lives in the SDK / game
 *     setup / in-game countdown, not here);
 *   - joiner screen: host username + record + Accept/Decline + invite
 *     expiry only — no settings/colour/undo rows, no warning;
 *   - decline screen: "<username> declined your invite" +
 *     Find a match / Back to lobby.
 *
 * The card is a pure UI component. It NEVER talks to Firebase (or any
 * network) directly: the host game / online SDK supplies lobby data
 * and receives action callbacks. One self-contained file, plain
 * JS/CSS, no dependencies. It never implements game logic, never
 * hooks newGame(), and never touches the tutorial, How to Play, or
 * game-over summary screens. Daily never sees the card (isDaily gate,
 * as in v1.0.0); the card is launch-only (postgame Change mode always
 * re-renders, as in v1.0.0).
 *
 * API — everything from v1.0.0 is preserved:
 *   NTHCard.show(config) / hide() / resetLaunch() / isShown()
 *   NTHCard.renderHTML(config) / renderCSS() / validateConfig(config)
 *   config: { gameId, modes:{solo,online,same}, onlineVariant,
 *             onSolo, onOnline, onSame, online:{...inline...},
 *             isDaily, context, onBack }
 * New in v1.1.0:
 *   onlineVariant: 'lobby' (in addition to 'inline' | 'deeplink' |
 *     'disabled'). Requires config.lobby (below). The lobby renders
 *     expanded directly under Online; tapping Online while signed out
 *     starts sign-in, otherwise it is a no-op (already expanded).
 *   config.username: optional string; shown in the signed-in chip for
 *     non-lobby variants when supplied.
 *   config.lobbyState: optional initial lobby state (below), used by
 *     renderHTML and as the starting state for show().
 *   config.lobby: {
 *     isSignedIn() -> boolean                      (required)
 *     signIn() -> void|Promise                     (required)
 *     onInvite(player) -> void|Promise             (required)
 *     onFindMatch() -> void|Promise                (required)
 *     onJoinCode(code) -> void|Promise             (required, 6 letters)
 *     onVisibilityChange(visible:boolean)          (required)
 *     getUsername() -> string                      (optional)
 *     getState() -> lobbyState                     (optional; read on
 *                                                   show / sign-in /
 *                                                   claim refresh)
 *     subscribe(cb) -> unsubscribeFn               (optional; cb(state)
 *                                                   on every SDK update)
 *     onCreateFriendCode()                         (optional; button
 *                                                   only renders if set)
 *     onClaimUsername(name) -> void|Promise        (optional; required
 *                                                   if state ever sets
 *                                                   needsUsername)
 *     onAcceptInvite(invite) / onDeclineInvite(invite) (optional;
 *                                                   required if state
 *                                                   sets incomingInvite)
 *     onCancelSearch() / onPlayAI() / onKeepWaiting()  (optional;
 *                                                   buttons render only
 *                                                   in the matching
 *                                                   searching state)
 *     onInviteExpired(invite)                      (optional)
 *     now() -> ms epoch                            (optional, tests)
 *   }
 *   Lobby state (host/SDK supplied, all fields optional):
 *   {
 *     signedIn, username, needsUsername, usernameSuggestion,
 *     usernameError,
 *     visible: boolean (default true — listed in the lobby),
 *     players: [{ id|uid, username,
 *                 status: 'available'|'inGame'|'queueing',
 *                 waitSeconds | waitingSince (ms epoch),
 *                 wins, losses | record:{wins,losses} | record:'12-3' }],
 *     invite: { toId, toUsername, secondsLeft | expiresAt } | null,
 *     incomingInvite: { hostUsername, wins, losses|record,
 *                       secondsLeft | expiresAt, ... } | null,
 *     searching: boolean, searchSecondsLeft | searchExpiresAt,
 *     searchFallback: boolean (60s empty-queue offer),
 *     friendCode: string (host's created code, displayed),
 *     message, error: string (host-supplied line, e.g. quota copy)
 *   }
 *   NTHCard.updateLobby(state) — merge a fresh lobby state into the
 *     visible card and re-render (input values are preserved). If
 *     state.incomingInvite is set, the joiner screen replaces the
 *     card; clearing it returns to the card.
 *   NTHCard.showJoiner({ hostUsername, wins, losses|record,
 *     secondsLeft|expiresAt, onAccept, onDecline, onExpire })
 *   NTHCard.showDecline({ username, onFindMatch, onBackToLobby })
 *     "<username> declined your invite" + Find a match / Back to
 *     lobby. Back to lobby returns to the card when one is configured.
 *   NTHCard.renderJoinerHTML(data) / renderDeclineHTML(data) — pure
 *     string builders (callbacks not required for rendering).
 *
 * Disabled-state lesson (Xact, carried from v1.0.0): the disabled
 * grey is declared on the mode-button IDs (#gm-solo:disabled etc.)
 * as well as the class, because per-mode ID backgrounds otherwise
 * beat the class grey. Dynamic lobby buttons (Invite / In game /
 * Find a match) carry NO ID background — class rules only — so their
 * :disabled grey cannot be beaten by an ID rule.
 *
 * The sticker logo artwork below is byte-identical to
 * ~/workspace/nth-star-website/mockups/sticker-logo.svg. Never redraw,
 * recolour, crop, or replace it with a text pill placeholder.
 * (Known constraint, as v1.0.0: the SVG carries clipPath
 * id="nthstar-clip"; a game adopting this card must remove its own
 * card copy so no second copy with the same id remains on the page.)
 *
 * React consumers — hook placement (CARD-CONTRACT §6): place every
 * hook above any screen-decision early return. This module is
 * framework-free and holds no React state.
 *
 * Versioning: this file is immutable once released (kit rule 1). A
 * fix ships as a NEW versioned file, never as an edit here.
 */
(function (global) {
  'use strict';

  var VERSION = '1.1.0';

  /* Sticker logo, byte-identical artwork to the mockup. Injected from
   * the mockup file at build time — do not hand-edit this string. */
  var LOGO_SVG = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 550 290\" width=\"550\" height=\"290\" role=\"img\" aria-label=\"NTH Star logo\">\n  <g transform=\"translate(0,30) rotate(-4 275 100)\">\n    <g transform=\"translate(4,7)\" opacity=\"0.18\" fill=\"none\" stroke=\"#000000\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <path d=\"M143 81V31L205 81V31M244 31H306M275 31V81M345 31V81M407 31V81M345 56H407\" stroke-width=\"50\" />\n      <path d=\"M174 124C172 111 146 111 146 127C146 141 174 136 174 152C174 166 148 166 144 156M209 115H243M226 115V165M373 165V115H391C410 115 410 142 391 142H373M389 142L407 165\" stroke-width=\"50\" />\n      <polygon points=\"0,-40 11.17,-15.37 38.04,-12.36 18.07,5.87 23.51,32.36 0,19 -23.51,32.36 -18.07,5.87 -38.04,-12.36 -11.17,-15.37\" transform=\"translate(308,140)\" stroke-width=\"50\" />\n      <rect x=\"150\" y=\"186\" width=\"250\" height=\"46\" rx=\"23\" stroke-width=\"50\" />\n    </g>\n    <g fill=\"none\" stroke=\"#C9C4E8\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <path d=\"M143 81V31L205 81V31M244 31H306M275 31V81M345 31V81M407 31V81M345 56H407\" stroke-width=\"51\" />\n      <path d=\"M174 124C172 111 146 111 146 127C146 141 174 136 174 152C174 166 148 166 144 156M209 115H243M226 115V165M373 165V115H391C410 115 410 142 391 142H373M389 142L407 165\" stroke-width=\"51\" />\n      <polygon points=\"0,-40 11.17,-15.37 38.04,-12.36 18.07,5.87 23.51,32.36 0,19 -23.51,32.36 -18.07,5.87 -38.04,-12.36 -11.17,-15.37\" transform=\"translate(308,140)\" stroke-width=\"51\" />\n      <rect x=\"147.5\" y=\"183.5\" width=\"255\" height=\"51\" rx=\"25.5\" stroke-width=\"51\" />\n    </g>\n    <g fill=\"none\" stroke=\"#FFFFFF\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <path d=\"M143 81V31L205 81V31M244 31H306M275 31V81M345 31V81M407 31V81M345 56H407\" stroke-width=\"46\" />\n      <path d=\"M174 124C172 111 146 111 146 127C146 141 174 136 174 152C174 166 148 166 144 156M209 115H243M226 115V165M373 165V115H391C410 115 410 142 391 142H373M389 142L407 165\" stroke-width=\"46\" />\n      <polygon points=\"0,-40 11.17,-15.37 38.04,-12.36 18.07,5.87 23.51,32.36 0,19 -23.51,32.36 -18.07,5.87 -38.04,-12.36 -11.17,-15.37\" transform=\"translate(308,140)\" stroke-width=\"46\" />\n      <rect x=\"150\" y=\"186\" width=\"250\" height=\"46\" rx=\"23\" stroke-width=\"46\" />\n    </g>\n    <path d=\"M143 81V31L205 81V31M244 31H306M275 31V81M345 31V81M407 31V81M345 56H407\" fill=\"none\" stroke=\"#7B68D9\" stroke-width=\"18\" stroke-linecap=\"round\" stroke-linejoin=\"round\" />\n    <path d=\"M174 124C172 111 146 111 146 127C146 141 174 136 174 152C174 166 148 166 144 156M209 115H243M226 115V165M373 165V115H391C410 115 410 142 391 142H373M389 142L407 165\" fill=\"none\" stroke=\"#3B2A8F\" stroke-width=\"18\" stroke-linecap=\"round\" stroke-linejoin=\"round\" />\n    <g fill=\"#FFFFFF\">\n      <circle cx=\"144\" cy=\"62\" r=\"3.2\" /><circle cx=\"205\" cy=\"45\" r=\"2.4\" /><circle cx=\"173\" cy=\"57\" r=\"2.8\" />\n      <circle cx=\"258\" cy=\"32\" r=\"2.6\" /><circle cx=\"276\" cy=\"67\" r=\"3.4\" /><circle cx=\"297\" cy=\"30\" r=\"1.8\" />\n      <circle cx=\"345\" cy=\"41\" r=\"2.6\" /><circle cx=\"407\" cy=\"72\" r=\"3\" /><circle cx=\"377\" cy=\"57\" r=\"2.2\" />\n      <circle cx=\"408\" cy=\"39\" r=\"1.8\" /><circle cx=\"159\" cy=\"115\" r=\"2.4\" /><circle cx=\"161\" cy=\"139\" r=\"2.8\" />\n      <circle cx=\"159\" cy=\"163\" r=\"2.6\" /><circle cx=\"216\" cy=\"116\" r=\"2.4\" /><circle cx=\"226\" cy=\"148\" r=\"3.2\" />\n      <circle cx=\"373\" cy=\"130\" r=\"2.8\" /><circle cx=\"374\" cy=\"156\" r=\"2\" /><circle cx=\"405\" cy=\"128\" r=\"2.4\" />\n      <circle cx=\"398\" cy=\"153\" r=\"2.6\" />\n    </g>\n    <g transform=\"translate(308,140)\">\n      <clipPath id=\"nthstar-clip\">\n        <polygon points=\"0,-40 11.17,-15.37 38.04,-12.36 18.07,5.87 23.51,32.36 0,19 -23.51,32.36 -18.07,5.87 -38.04,-12.36 -11.17,-15.37\" />\n      </clipPath>\n      <polygon points=\"0,-40 11.17,-15.37 38.04,-12.36 18.07,5.87 23.51,32.36 0,19 -23.51,32.36 -18.07,5.87 -38.04,-12.36 -11.17,-15.37\" fill=\"#FFC93C\" stroke=\"#FFC93C\" stroke-width=\"8\" stroke-linejoin=\"round\" />\n      <g clip-path=\"url(#nthstar-clip)\">\n        <polygon points=\"0,-40 -11.17,-15.37 -38.04,-12.36 -18.07,5.87 -23.51,32.36 0,19\" fill=\"#E5A100\" />\n      </g>\n      <ellipse cx=\"14\" cy=\"-14\" rx=\"5\" ry=\"3\" transform=\"rotate(-35 14 -14)\" fill=\"#FFFFFF\" opacity=\"0.6\" />\n    </g>\n    <text x=\"275\" y=\"216\" text-anchor=\"middle\" font-family=\"sans-serif\" font-size=\"22\" font-weight=\"500\" letter-spacing=\"1.5\" fill=\"#3B2A8F\">Cleveland Bennett</text>\n  </g>\n</svg>";

  var TAGLINE = 'Choose how to play.';
  var DISABLED_LABEL = 'Not available for this game';
  var BACK_LABEL = '\u2190 Back to the finished game';
  var LOBBY_NOTE = 'Invites expire after 60 seconds. You can only play one online game at a time.';
  var INVITE_SECONDS = 60;

  /* Mode subtext under the accepted design: Solo never has subtext,
   * Same device defaults to the accepted copy, Online shows subtext
   * only when the game explicitly supplies one (the expanded lobby
   * sits directly under it). */
  var DEFAULT_SUBS = {
    solo: null,
    online: null,
    same: 'Two players, one device'
  };

  var MODE_ORDER = ['solo', 'online', 'same'];
  var MODE_IDS = { solo: 'gm-solo', online: 'gm-online', same: 'gm-same' };
  var MODE_LABELS = { solo: 'Solo', online: 'Online', same: 'Same device' };

  /* Chunky line icons (target / globe / phone), stroke = currentColor
   * so each mode button's text colour drives its icon. Decorative:
   * aria-hidden, the button label carries the meaning. */
  var ICONS = {
    solo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/></svg>',
    online: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.7 2.6 4 5.7 4 9s-1.3 6.4-4 9c-2.7-2.6-4-5.7-4-9s1.3-6.4 4-9z"/></svg>',
    same: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>'
  };

  /* Session state. _launchShown is the launch-only session flag. */
  var _launchShown = false;
  var _shown = false;
  var _overlay = null;
  var _current = null; /* { cfg, screen, lobbyState, joiner, decline, unsubscribe, timer, expiredFired } */

  /* ------------------------------------------------------------------ */
  /* Config validation — fail loudly with a named error, never render   */
  /* a dead or half-wired button.                                       */
  /* ------------------------------------------------------------------ */
  function _fail(msg) { throw new TypeError('NTHCard: ' + msg); }

  function _isFn(v) { return typeof v === 'function'; }

  var LOBBY_REQUIRED = ['isSignedIn', 'signIn', 'onInvite', 'onFindMatch', 'onJoinCode', 'onVisibilityChange'];
  var LOBBY_OPTIONAL = ['getUsername', 'getState', 'subscribe', 'onCreateFriendCode',
    'onClaimUsername', 'onAcceptInvite', 'onDeclineInvite', 'onCancelSearch',
    'onPlayAI', 'onKeepWaiting', 'onInviteExpired', 'now'];

  function validateConfig(cfg) {
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
      _fail('config must be an object passed to NTHCard.show(config)');
    }
    if (typeof cfg.gameId !== 'string' || !cfg.gameId) {
      _fail('config.gameId must be a non-empty string');
    }
    if (!cfg.modes || typeof cfg.modes !== 'object' || Array.isArray(cfg.modes)) {
      _fail('config.modes must be an object with solo, online and same entries');
    }
    var modes = {};
    MODE_ORDER.forEach(function (key) {
      var m = cfg.modes[key];
      if (!m || typeof m !== 'object' || Array.isArray(m)) {
        _fail('config.modes.' + key + ' must be an object { live: boolean, sub?: string }');
      }
      if (m.live !== true && m.live !== false) {
        _fail('config.modes.' + key + '.live must be true or false');
      }
      if (m.sub !== undefined && typeof m.sub !== 'string') {
        _fail('config.modes.' + key + '.sub must be a string');
      }
      /* Solo never renders subtext (accepted design), even if supplied. */
      var sub = key === 'solo' ? null
        : (m.sub !== undefined ? m.sub : DEFAULT_SUBS[key]);
      modes[key] = { live: m.live, sub: sub };
    });
    var variant = cfg.onlineVariant;
    if (modes.online.live) {
      if (variant !== 'inline' && variant !== 'deeplink' && variant !== 'lobby') {
        _fail('config.onlineVariant must be "inline", "deeplink" or "lobby" when modes.online.live is true');
      }
    } else {
      if (variant === undefined) { variant = 'disabled'; }
      if (variant !== 'disabled') {
        _fail('config.onlineVariant must be "disabled" (or omitted) when modes.online.live is false');
      }
    }
    if (modes.solo.live && !_isFn(cfg.onSolo)) {
      _fail('config.onSolo must be a function when modes.solo.live is true');
    }
    if (modes.same.live && !_isFn(cfg.onSame)) {
      _fail('config.onSame must be a function when modes.same.live is true');
    }
    if (variant === 'deeplink' && !_isFn(cfg.onOnline)) {
      _fail('config.onOnline must be a function when onlineVariant is "deeplink"');
    }
    var online = null;
    if (variant === 'inline') {
      online = cfg.online;
      if (!online || typeof online !== 'object') {
        _fail('config.online must be an object when onlineVariant is "inline"');
      }
      ['isSignedIn', 'signIn', 'createRoom', 'joinRoom', 'getUserLabel'].forEach(function (fn) {
        if (!_isFn(online[fn])) {
          _fail('config.online.' + fn + ' must be a function when onlineVariant is "inline"');
        }
      });
    }
    var lobby = null;
    if (variant === 'lobby') {
      lobby = cfg.lobby;
      if (!lobby || typeof lobby !== 'object' || Array.isArray(lobby)) {
        _fail('config.lobby must be an object when onlineVariant is "lobby"');
      }
      LOBBY_REQUIRED.forEach(function (fn) {
        if (!_isFn(lobby[fn])) {
          _fail('config.lobby.' + fn + ' must be a function when onlineVariant is "lobby"');
        }
      });
      LOBBY_OPTIONAL.forEach(function (fn) {
        if (lobby[fn] !== undefined && !_isFn(lobby[fn])) {
          _fail('config.lobby.' + fn + ' must be a function');
        }
      });
    }
    if (cfg.lobbyState !== undefined &&
        (!cfg.lobbyState || typeof cfg.lobbyState !== 'object' || Array.isArray(cfg.lobbyState))) {
      _fail('config.lobbyState must be an object');
    }
    if (cfg.username !== undefined && typeof cfg.username !== 'string') {
      _fail('config.username must be a string');
    }
    if (cfg.isDaily !== undefined && !_isFn(cfg.isDaily)) {
      _fail('config.isDaily must be a function');
    }
    var context = cfg.context === undefined ? 'launch' : cfg.context;
    if (context !== 'launch' && context !== 'postgame') {
      _fail('config.context must be "launch" or "postgame"');
    }
    if (context === 'postgame' && !_isFn(cfg.onBack)) {
      _fail('config.onBack must be a function when context is "postgame"');
    }
    return {
      gameId: cfg.gameId,
      modes: modes,
      onlineVariant: variant,
      onSolo: cfg.onSolo,
      onOnline: cfg.onOnline,
      onSame: cfg.onSame,
      online: online,
      lobby: lobby,
      lobbyState: cfg.lobbyState || null,
      username: cfg.username || null,
      isDaily: cfg.isDaily || null,
      context: context,
      onBack: cfg.onBack || null
    };
  }

  /* ------------------------------------------------------------------ */
  /* Lobby state normalisation. Host/SDK data in, render-ready state    */
  /* out. Rows without a username are skipped (live presence data is    */
  /* never allowed to crash the card); everything else is coerced.      */
  /* ------------------------------------------------------------------ */
  function _now(cfg) {
    if (cfg && cfg.lobby && _isFn(cfg.lobby.now)) {
      var t = cfg.lobby.now();
      if (typeof t === 'number' && isFinite(t)) { return t; }
    }
    return Date.now();
  }

  function _recordOf(src) {
    if (!src || typeof src !== 'object') { return null; }
    var wins = null, losses = null;
    if (typeof src.wins === 'number') { wins = src.wins; }
    if (typeof src.losses === 'number') { losses = src.losses; }
    if ((wins === null || losses === null) && src.record && typeof src.record === 'object') {
      if (wins === null && typeof src.record.wins === 'number') { wins = src.record.wins; }
      if (losses === null && typeof src.record.losses === 'number') { losses = src.record.losses; }
    }
    if ((wins === null || losses === null) && typeof src.record === 'string') {
      var m = src.record.match(/(\d+)\s*[-–]\s*(\d+)/);
      if (m) { wins = parseInt(m[1], 10); losses = parseInt(m[2], 10); }
    }
    if (wins === null && losses === null) { return null; }
    return { wins: wins || 0, losses: losses || 0 };
  }

  function _expiryOf(src, nowMs, defaultSeconds) {
    if (!src || typeof src !== 'object') { return null; }
    if (typeof src.expiresAt === 'number' && isFinite(src.expiresAt)) {
      return { expiresAt: src.expiresAt, secondsLeft: Math.max(0, Math.ceil((src.expiresAt - nowMs) / 1000)) };
    }
    var secs = null;
    if (typeof src.secondsLeft === 'number' && isFinite(src.secondsLeft)) { secs = src.secondsLeft; }
    else if (typeof defaultSeconds === 'number') { secs = defaultSeconds; }
    if (secs === null) { return null; }
    secs = Math.max(0, Math.ceil(secs));
    return { expiresAt: nowMs + secs * 1000, secondsLeft: secs };
  }

  function _normalisePlayer(p, nowMs) {
    if (!p || typeof p !== 'object') { return null; }
    var username = typeof p.username === 'string' ? p.username
      : (typeof p.displayName === 'string' ? p.displayName : '');
    if (!username) { return null; }
    var status = 'available';
    if (p.status === 'inGame' || p.status === 'in-game' || p.status === 'playing') { status = 'inGame'; }
    else if (p.status === 'queueing' || p.status === 'searching' || p.status === 'inQueue') { status = 'queueing'; }
    var waitSeconds = null;
    if (typeof p.waitSeconds === 'number' && isFinite(p.waitSeconds)) { waitSeconds = Math.max(0, Math.floor(p.waitSeconds)); }
    else if (typeof p.waitingSeconds === 'number' && isFinite(p.waitingSeconds)) { waitSeconds = Math.max(0, Math.floor(p.waitingSeconds)); }
    else if (typeof p.waitingSince === 'number' && isFinite(p.waitingSince)) {
      waitSeconds = Math.max(0, Math.floor((nowMs - p.waitingSince) / 1000));
    }
    return {
      id: (p.id !== undefined && p.id !== null) ? String(p.id)
        : ((p.uid !== undefined && p.uid !== null) ? String(p.uid) : username),
      username: username,
      status: status,
      waitSeconds: waitSeconds,
      record: _recordOf(p),
      raw: p
    };
  }

  function normaliseLobbyState(cfg, raw) {
    var nowMs = _now(cfg);
    var s = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    var signedIn = null;
    if (cfg && cfg.lobby && _isFn(cfg.lobby.isSignedIn)) {
      try { signedIn = !!cfg.lobby.isSignedIn(); } catch (e) { signedIn = null; }
    }
    if (signedIn === null) { signedIn = !!s.signedIn; }
    var username = (typeof s.username === 'string' && s.username) ? s.username : null;
    if (!username && cfg && cfg.lobby && _isFn(cfg.lobby.getUsername)) {
      try { username = cfg.lobby.getUsername() || null; } catch (e) { username = null; }
    }
    if (!username && cfg && cfg.username) { username = cfg.username; }
    var players = [];
    if (Array.isArray(s.players)) {
      s.players.forEach(function (p) {
        var n = _normalisePlayer(p, nowMs);
        if (n) { players.push(n); }
      });
    }
    var invite = null;
    if (s.invite && typeof s.invite === 'object') {
      var ie = _expiryOf(s.invite, nowMs, INVITE_SECONDS);
      invite = {
        toId: (s.invite.toId !== undefined && s.invite.toId !== null) ? String(s.invite.toId)
          : ((s.invite.toUid !== undefined && s.invite.toUid !== null) ? String(s.invite.toUid) : null),
        toUsername: typeof s.invite.toUsername === 'string' ? s.invite.toUsername : null,
        expiresAt: ie.expiresAt,
        secondsLeft: ie.secondsLeft,
        raw: s.invite
      };
    }
    var incoming = null;
    if (s.incomingInvite && typeof s.incomingInvite === 'object') {
      incoming = normaliseJoiner(s.incomingInvite, nowMs, true);
    }
    var searchExpiry = _expiryOf(
      { secondsLeft: s.searchSecondsLeft, expiresAt: s.searchExpiresAt }, nowMs, null);
    return {
      signedIn: signedIn,
      username: username,
      needsUsername: !!s.needsUsername,
      usernameSuggestion: typeof s.usernameSuggestion === 'string' ? s.usernameSuggestion : '',
      usernameError: typeof s.usernameError === 'string' ? s.usernameError : '',
      visible: s.visible !== false,
      players: players,
      invite: invite,
      incomingInvite: incoming,
      searching: !!s.searching,
      searchSecondsLeft: searchExpiry ? searchExpiry.secondsLeft : null,
      searchFallback: !!s.searchFallback,
      friendCode: typeof s.friendCode === 'string' ? s.friendCode : '',
      message: typeof s.message === 'string' ? s.message : '',
      error: typeof s.error === 'string' ? s.error : ''
    };
  }

  function normaliseJoiner(data, nowMs, lenient) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      if (lenient) { return null; }
      _fail('joiner data must be an object { hostUsername, ... }');
    }
    var host = typeof data.hostUsername === 'string' ? data.hostUsername
      : (typeof data.username === 'string' ? data.username
        : (typeof data.fromUsername === 'string' ? data.fromUsername : ''));
    if (!host) {
      if (lenient) { return null; }
      _fail('joiner.hostUsername must be a non-empty string');
    }
    var e = _expiryOf(data, nowMs, INVITE_SECONDS);
    return {
      hostUsername: host,
      record: _recordOf(data),
      expiresAt: e.expiresAt,
      secondsLeft: e.secondsLeft,
      raw: data
    };
  }

  function normaliseDecline(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      _fail('decline data must be an object { username, ... }');
    }
    var username = typeof data.username === 'string' ? data.username
      : (typeof data.declinedBy === 'string' ? data.declinedBy : '');
    if (!username) { _fail('decline.username must be a non-empty string'); }
    return { username: username, raw: data };
  }

  /* ------------------------------------------------------------------ */
  /* Formatting helpers (pure, unit-tested).                            */
  /* ------------------------------------------------------------------ */
  function formatCountdown(totalSeconds) {
    var s = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function formatWait(waitSeconds) {
    if (waitSeconds === null || waitSeconds === undefined) { return ''; }
    var s = Math.max(0, Math.floor(waitSeconds));
    if (s < 60) { return 'waiting ' + s + 's'; }
    var m = Math.floor(s / 60);
    if (m < 60) { return 'waiting ' + m + 'm'; }
    var h = Math.floor(m / 60);
    var rm = m % 60;
    return 'waiting ' + h + 'h' + (rm ? ' ' + rm + 'm' : '');
  }

  function formatRecord(record) {
    if (!record) { return ''; }
    return record.wins + '\u2013' + record.losses + ' W\u2013L';
  }

  /* ------------------------------------------------------------------ */
  /* CSS — accepted chunky design. Cream panel, thick navy outlines,    */
  /* hard offset shadows. Scoped under #nthcard-overlay.                */
  /*                                                                    */
  /* XACT LESSON (carried from v1.0.0): the disabled grey MUST be       */
  /* declared on the mode-button IDs too, not just .gm-mode:disabled —  */
  /* per-mode ID backgrounds otherwise beat the class grey. Dynamic     */
  /* lobby buttons have no ID background, so their class :disabled      */
  /* grey always wins.                                                  */
  /* ------------------------------------------------------------------ */
  var CSS_LINES = [
    '#nthcard-overlay{position:fixed;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(30,27,58,.55);box-sizing:border-box}',
    '#nthcard-overlay[hidden]{display:none}',
    '#nthcard-overlay,#nthcard-overlay *{box-sizing:border-box}',
    '#nthcard-overlay .nthcard-panel{background:#FBF3D9;color:#1E1B3A;border:3px solid #1E1B3A;border-radius:20px;box-shadow:8px 8px 0 #1E1B3A;padding:18px;width:min(400px,100%);max-height:85vh;max-height:85dvh;overflow:auto;font-family:inherit}',
    '#nthcard-overlay .gm-logo svg{display:block;margin:0 auto 4px;width:230px;max-width:100%;height:auto}',
    '#nthcard-overlay .gm-tagline{margin:4px 0 12px;text-align:center;font-size:16px;font-weight:800;color:#1E1B3A}',
    '#nthcard-overlay .gm-chip-row{display:flex;justify-content:center;margin:0 0 12px}',
    '#nthcard-overlay .gm-user-chip{display:inline-flex;align-items:center;gap:7px;background:#FFFFFF;border:2.5px solid #1E1B3A;border-radius:999px;box-shadow:3px 3px 0 #1E1B3A;padding:4px 12px;font-size:13px;font-weight:800;color:#1E1B3A}',
    '#nthcard-overlay .gm-dot{flex:none;width:10px;height:10px;border-radius:50%;background:#2FA84F;border:2px solid #1E1B3A}',
    '#nthcard-overlay .gm-dot-busy{background:#F2A93B}',
    '#nthcard-overlay .gm-dot-queue{background:#7B68D9}',
    '#nthcard-overlay .gm-modes{display:flex;flex-direction:column;gap:12px}',
    '#nthcard-overlay .gm-mode{display:flex;align-items:center;gap:12px;text-align:left;width:100%;font:inherit;border-radius:16px;padding:14px 16px;font-weight:bold;border:3px solid #1E1B3A;box-shadow:4px 4px 0 #1E1B3A;cursor:pointer;color:#1E1B3A}',
    '#nthcard-overlay .gm-mode:active{transform:translate(2px,2px);box-shadow:2px 2px 0 #1E1B3A}',
    '#nthcard-overlay .gm-mode .gm-icon{flex:none;display:inline-flex;width:34px;height:34px}',
    '#nthcard-overlay .gm-mode .gm-icon svg{width:34px;height:34px}',
    '#nthcard-overlay .gm-mode .gm-mode-text{display:flex;flex-direction:column;gap:1px;min-width:0}',
    '#nthcard-overlay .gm-mode strong{font-size:18px}',
    '#nthcard-overlay .gm-mode .gm-sub{font-size:13px;font-weight:normal}',
    '#nthcard-overlay .gm-mode .gm-state{font-size:12px;font-weight:bold}',
    '#nthcard-overlay #gm-solo{background:#FFCE54;color:#1E1B3A}',
    '#nthcard-overlay #gm-online{background:#3D2E9E;color:#FFFFFF}',
    '#nthcard-overlay #gm-same{background:#FFFFFF;color:#1E1B3A}',
    '#nthcard-overlay .gm-mode:disabled,#nthcard-overlay #gm-solo:disabled,#nthcard-overlay #gm-online:disabled,#nthcard-overlay #gm-same:disabled{background:#E8E8E8;color:#888888;border-color:#D9D9D9;box-shadow:4px 4px 0 #D9D9D9;cursor:not-allowed;transform:none}',
    '#nthcard-overlay .gm-lobby{background:#FFFFFF;border:3px solid #1E1B3A;border-radius:16px;box-shadow:4px 4px 0 #1E1B3A;padding:14px}',
    '#nthcard-overlay .gm-lobby[hidden]{display:none}',
    '#nthcard-overlay .gm-lobby h3{margin:0 0 8px;font-size:16px}',
    '#nthcard-overlay .gm-lobby p{margin:6px 0;font-size:14px}',
    '#nthcard-overlay .gm-lobby .gm-error{color:#B3261E;font-weight:700}',
    '#nthcard-overlay .gm-players{display:flex;flex-direction:column;gap:8px;margin:8px 0}',
    '#nthcard-overlay .gm-player{display:flex;align-items:center;gap:9px;border:2.5px solid #1E1B3A;border-radius:12px;padding:8px 10px;background:#FBF3D9}',
    '#nthcard-overlay .gm-player-main{flex:1;min-width:0;display:flex;flex-direction:column}',
    '#nthcard-overlay .gm-player-name{font-weight:800;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#nthcard-overlay .gm-player-meta{font-size:12px;color:#4A4670}',
    '#nthcard-overlay .gm-invite{flex:none;font:inherit;font-weight:800;font-size:13px;background:#FFCE54;color:#1E1B3A;border:2.5px solid #1E1B3A;border-radius:10px;box-shadow:3px 3px 0 #1E1B3A;padding:7px 12px;cursor:pointer}',
    '#nthcard-overlay .gm-invite:active{transform:translate(1px,1px);box-shadow:2px 2px 0 #1E1B3A}',
    '#nthcard-overlay .gm-invite:disabled{background:#E8E8E8;color:#888888;border-color:#D9D9D9;box-shadow:3px 3px 0 #D9D9D9;cursor:not-allowed;transform:none}',
    '#nthcard-overlay .gm-empty{font-size:14px;color:#4A4670;margin:8px 0}',
    '#nthcard-overlay .gm-invite-banner{background:#EFE9FF;border:2.5px solid #1E1B3A;border-radius:12px;padding:8px 10px;font-size:13px;font-weight:700;margin:8px 0}',
    '#nthcard-overlay .gm-toggle-row{display:flex;align-items:center;gap:10px;margin:12px 0 4px}',
    '#nthcard-overlay .gm-toggle{flex:none;width:52px;height:30px;border-radius:999px;border:3px solid #1E1B3A;background:#E8E8E8;box-shadow:3px 3px 0 #1E1B3A;cursor:pointer;position:relative;padding:0}',
    '#nthcard-overlay .gm-toggle .gm-knob{position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;background:#FFFFFF;border:2.5px solid #1E1B3A}',
    '#nthcard-overlay .gm-toggle[aria-checked="true"]{background:#2FA84F}',
    '#nthcard-overlay .gm-toggle[aria-checked="true"] .gm-knob{left:22px}',
    '#nthcard-overlay .gm-toggle-label{font-size:14px;font-weight:700}',
    '#nthcard-overlay .gm-hidden-note{font-size:12px;color:#4A4670;margin:2px 0 0}',
    '#nthcard-overlay .gm-row{display:flex;gap:8px}',
    '#nthcard-overlay .gm-find{width:100%;font:inherit;font-weight:800;font-size:15px;background:#3D2E9E;color:#FFFFFF;border:3px solid #1E1B3A;border-radius:12px;box-shadow:4px 4px 0 #1E1B3A;padding:11px 14px;cursor:pointer;margin-top:12px}',
    '#nthcard-overlay .gm-find:active{transform:translate(2px,2px);box-shadow:2px 2px 0 #1E1B3A}',
    '#nthcard-overlay .gm-find:disabled{background:#E8E8E8;color:#888888;border-color:#D9D9D9;box-shadow:4px 4px 0 #D9D9D9;cursor:not-allowed;transform:none}',
    '#nthcard-overlay .gm-friend{margin-top:14px;border-top:2.5px dashed #1E1B3A;padding-top:12px}',
    '#nthcard-overlay .gm-friend h4{margin:0 0 8px;font-size:14px}',
    '#nthcard-overlay #gm-join-code,#nthcard-overlay #gm-username-input{flex:1;min-width:0;padding:10px;border:2.5px solid #1E1B3A;border-radius:10px;font:inherit;background:#FFFFFF;color:#1E1B3A}',
    '#nthcard-overlay .gm-primary{font:inherit;background:#FFCE54;color:#1E1B3A;border:2.5px solid #1E1B3A;border-radius:10px;box-shadow:3px 3px 0 #1E1B3A;padding:10px 14px;font-weight:800;cursor:pointer}',
    '#nthcard-overlay .gm-primary:active{transform:translate(1px,1px);box-shadow:2px 2px 0 #1E1B3A}',
    '#nthcard-overlay .gm-primary:disabled{background:#E8E8E8;color:#888888;border-color:#D9D9D9;box-shadow:3px 3px 0 #D9D9D9;cursor:not-allowed;transform:none}',
    '#nthcard-overlay .gm-secondary{font:inherit;background:#FFFFFF;color:#1E1B3A;border:2.5px solid #1E1B3A;border-radius:10px;box-shadow:3px 3px 0 #1E1B3A;padding:10px 14px;font-weight:800;cursor:pointer}',
    '#nthcard-overlay .gm-secondary:disabled{background:#E8E8E8;color:#888888;border-color:#D9D9D9;box-shadow:3px 3px 0 #D9D9D9;cursor:not-allowed}',
    '#nthcard-overlay .gm-friend-code{font-size:20px;font-weight:900;letter-spacing:3px;text-align:center;background:#FBF3D9;border:2.5px solid #1E1B3A;border-radius:12px;padding:8px;margin:8px 0}',
    '#nthcard-overlay .gm-note{font-size:12px;color:#4A4670;margin:12px 0 0}',
    '#nthcard-overlay .gm-stickybar{position:sticky;bottom:0;z-index:2;background:#FFFFFF;margin-top:12px;padding:10px 0 2px}',
    '#nthcard-overlay .gm-back{margin-top:14px;background:none;border:none;color:#1E1B3A;font-weight:800;font-size:14px;cursor:pointer;font-family:inherit;padding:4px 0}',
    '#nthcard-overlay .gm-back[hidden]{display:none}',
    '#nthcard-overlay .gm-screen-title{margin:6px 0 8px;text-align:center;font-size:20px;font-weight:900;color:#1E1B3A}',
    '#nthcard-overlay .gm-screen-sub{margin:0 0 12px;text-align:center;font-size:14px;color:#4A4670}',
    '#nthcard-overlay .gm-expiry{display:flex;justify-content:center;margin:0 0 14px}',
    '#nthcard-overlay .gm-expiry-pill{display:inline-flex;background:#FFFFFF;border:2.5px solid #1E1B3A;border-radius:999px;box-shadow:3px 3px 0 #1E1B3A;padding:5px 14px;font-size:13px;font-weight:800}',
    '#nthcard-overlay .gm-screen-actions{display:flex;flex-direction:column;gap:12px}',
    '#nthcard-overlay .gm-accept{font:inherit;font-weight:900;font-size:16px;background:#FFCE54;color:#1E1B3A;border:3px solid #1E1B3A;border-radius:14px;box-shadow:4px 4px 0 #1E1B3A;padding:13px 16px;cursor:pointer}',
    '#nthcard-overlay .gm-accept:disabled{background:#E8E8E8;color:#888888;border-color:#D9D9D9;box-shadow:4px 4px 0 #D9D9D9;cursor:not-allowed}',
    '#nthcard-overlay .gm-decline-btn{font:inherit;font-weight:800;font-size:15px;background:#FFFFFF;color:#1E1B3A;border:3px solid #1E1B3A;border-radius:14px;box-shadow:4px 4px 0 #1E1B3A;padding:12px 16px;cursor:pointer}',
    '#nthcard-overlay button:focus-visible,#nthcard-overlay input:focus-visible{outline:3px solid #3D2E9E;outline-offset:2px}',
    '@media (prefers-reduced-motion:reduce){#nthcard-overlay .gm-mode:active,#nthcard-overlay .gm-find:active{transform:none}}'
  ];

  function renderCSS() { return CSS_LINES.join('\n'); }

  /* ------------------------------------------------------------------ */
  /* Tree builders — one builder per screen, two renderers (HTML        */
  /* string and live DOM), so tested markup == shipped markup.          */
  /* Node: { tag, attrs, text, html, children, onClick, data }.         */
  /* `html` is raw inner markup (logo + icons only — never user text).  */
  /* ------------------------------------------------------------------ */
  function _el(tag, attrs, children) {
    return { tag: tag, attrs: attrs || {}, children: children || [], text: null, html: null, onClick: null, data: null };
  }
  function _text(tag, attrs, text) {
    var n = _el(tag, attrs, []);
    n.text = text;
    return n;
  }
  function _btn(attrs, label, onClick, data) {
    var b = _text('button', attrs, label);
    b.onClick = onClick;
    b.data = data || null;
    return b;
  }
  function _logoNode() {
    var d = _el('div', { 'class': 'gm-logo' }, []);
    d.html = LOGO_SVG;
    return d;
  }

  function _modeButton(cfg, key) {
    var m = cfg.modes[key];
    var icon = _el('span', { 'class': 'gm-icon', 'data-icon': key, 'aria-hidden': 'true' }, []);
    icon.html = ICONS[key];
    var textKids = [_text('strong', {}, MODE_LABELS[key])];
    if (m.sub) { textKids.push(_text('span', { 'class': 'gm-sub' }, m.sub)); }
    if (!m.live) { textKids.push(_text('span', { 'class': 'gm-state' }, DISABLED_LABEL)); }
    var btn = _el('button', { 'class': 'gm-mode', id: MODE_IDS[key], type: 'button' }, [
      icon,
      _el('span', { 'class': 'gm-mode-text' }, textKids)
    ]);
    if (!m.live) { btn.attrs.disabled = true; }
    return btn;
  }

  function _playerRow(cfg, state, player) {
    var dotClass = 'gm-dot' + (player.status === 'inGame' ? ' gm-dot-busy'
      : (player.status === 'queueing' ? ' gm-dot-queue' : ''));
    var metaParts = [];
    if (player.status === 'available') {
      var w = formatWait(player.waitSeconds);
      if (w) { metaParts.push(w); }
    } else if (player.status === 'inGame') {
      metaParts.push('In a game');
    } else {
      metaParts.push('Looking for a match');
    }
    var rec = formatRecord(player.record);
    if (rec) { metaParts.push(rec); }

    var invitePending = !!(state.invite &&
      ((state.invite.toId && state.invite.toId === player.id) ||
       (state.invite.toUsername && state.invite.toUsername === player.username)));
    var action;
    if (player.status === 'inGame') {
      action = _btn({ 'class': 'gm-invite gm-in-game', type: 'button', disabled: true,
        'aria-label': player.username + ' is in a game' }, 'In game', null, player);
    } else if (player.status === 'queueing') {
      action = _btn({ 'class': 'gm-invite gm-in-queue', type: 'button', disabled: true,
        'aria-label': player.username + ' is looking for a match' }, 'In queue', null, player);
    } else if (invitePending) {
      action = _btn({ 'class': 'gm-invite gm-invited', type: 'button', disabled: true,
        'aria-label': 'Invite sent to ' + player.username },
        'Invited \u00B7 ' + formatCountdown(state.invite.secondsLeft), null, player);
    } else {
      action = _btn({ 'class': 'gm-invite', type: 'button',
        'aria-label': 'Invite ' + player.username }, 'Invite', 'invite', player);
      if (state.invite || state.searching) { action.attrs.disabled = true; }
    }

    return _el('div', { 'class': 'gm-player', 'data-player-id': player.id }, [
      _el('span', { 'class': dotClass, 'aria-hidden': 'true' }, []),
      _el('span', { 'class': 'gm-player-main' }, [
        _text('span', { 'class': 'gm-player-name' }, player.username),
        _text('span', { 'class': 'gm-player-meta' }, metaParts.join(' \u00B7 '))
      ]),
      action
    ]);
  }

  function _lobbySection(cfg, state) {
    var kids = [_text('h3', {}, 'Play online')];

    if (!state.signedIn) {
      kids.push(_text('p', { id: 'gm-online-status' }, 'Sign in with Google to play online'));
      kids.push(_el('div', { 'class': 'gm-stickybar' }, [
        _btn({ 'class': 'gm-primary', id: 'gm-signin', type: 'button' }, 'Sign in with Google', 'signin')
      ]));
      return _el('div', { 'class': 'gm-lobby', id: 'gm-panel-online' }, kids);
    }

    if (state.needsUsername) {
      kids.push(_text('p', { id: 'gm-online-status' }, 'Choose a username to play online'));
      var claimKids = [
        _el('div', { 'class': 'gm-row' }, [
          _el('input', { id: 'gm-username-input', type: 'text', placeholder: 'Username',
            autocomplete: 'off', maxlength: '20', value: state.usernameSuggestion || '' }, []),
          _btn({ 'class': 'gm-primary', id: 'gm-claim-username', type: 'button' }, 'Claim', 'claim')
        ])
      ];
      if (state.usernameError) {
        claimKids.push(_text('p', { 'class': 'gm-error', id: 'gm-username-error' }, state.usernameError));
      }
      kids.push(_el('div', { id: 'gm-username-gate' }, claimKids));
      return _el('div', { 'class': 'gm-lobby', id: 'gm-panel-online' }, kids);
    }

    if (state.error) {
      kids.push(_text('p', { 'class': 'gm-error', id: 'gm-lobby-error' }, state.error));
    }
    if (state.message) {
      kids.push(_text('p', { id: 'gm-lobby-message' }, state.message));
    }

    if (state.invite) {
      var who = state.invite.toUsername ? (' to ' + state.invite.toUsername) : '';
      var banner = _el('div', { 'class': 'gm-invite-banner', id: 'gm-invite-banner' }, [
        _text('span', {}, 'Invite sent' + who + ' \u00B7 expires in '),
        _text('span', { id: 'gm-invite-countdown' }, formatCountdown(state.invite.secondsLeft))
      ]);
      kids.push(banner);
    }

    if (state.players.length) {
      kids.push(_el('div', { 'class': 'gm-players', id: 'gm-players' },
        state.players.map(function (p) { return _playerRow(cfg, state, p); })));
    } else {
      kids.push(_text('p', { 'class': 'gm-empty', id: 'gm-players-empty' },
        'No other players here yet. Find a match or share a friend code.'));
    }

    /* Visibility toggle — hidden players can still invite / find a
     * match, they just are not listed (accepted design). */
    var toggle = _el('button', {
      'class': 'gm-toggle', id: 'gm-visibility', type: 'button', role: 'switch',
      'aria-checked': state.visible ? 'true' : 'false',
      'aria-label': 'Show me in the lobby'
    }, [_el('span', { 'class': 'gm-knob', 'aria-hidden': 'true' }, [])]);
    toggle.onClick = 'visibility';
    kids.push(_el('div', { 'class': 'gm-toggle-row' }, [
      toggle,
      _text('span', { 'class': 'gm-toggle-label' }, 'Show me in the lobby')
    ]));
    if (!state.visible) {
      kids.push(_text('p', { 'class': 'gm-hidden-note', id: 'gm-hidden-note' },
        'You\u2019re hidden \u2014 you can still invite players and find a match.'));
    }

    /* Find a match (+ searching / empty-queue fallback states). */
    if (state.searching) {
      var label = 'Searching\u2026' +
        (state.searchSecondsLeft !== null ? ' ' + formatCountdown(state.searchSecondsLeft) : '');
      kids.push(_btn({ 'class': 'gm-find', id: 'gm-find-match', type: 'button', disabled: true }, label, null));
      var searchBtns = [];
      if (cfg.lobby && _isFn(cfg.lobby.onCancelSearch)) {
        searchBtns.push(_btn({ 'class': 'gm-secondary', id: 'gm-cancel-search', type: 'button' }, 'Cancel search', 'cancelSearch'));
      }
      if (state.searchFallback && cfg.lobby && _isFn(cfg.lobby.onPlayAI)) {
        searchBtns.push(_btn({ 'class': 'gm-secondary', id: 'gm-play-ai', type: 'button' }, 'Play AI', 'playAI'));
      }
      if (state.searchFallback && cfg.lobby && _isFn(cfg.lobby.onKeepWaiting)) {
        searchBtns.push(_btn({ 'class': 'gm-secondary', id: 'gm-keep-waiting', type: 'button' }, 'Keep waiting', 'keepWaiting'));
      }
      if (searchBtns.length) {
        kids.push(_el('div', { 'class': 'gm-row', style: 'margin-top:8px;flex-wrap:wrap' }, searchBtns));
      }
    } else {
      var findBtn = _btn({ 'class': 'gm-find', id: 'gm-find-match', type: 'button' }, 'Find a match', 'findMatch');
      if (state.invite) { findBtn.attrs.disabled = true; }
      kids.push(findBtn);
    }

    /* Friend code: create (host) + join by code. */
    var friendKids = [_text('h4', {}, 'Friend code')];
    if (state.friendCode) {
      friendKids.push(_text('p', {}, 'Share this code with your friend:'));
      friendKids.push(_text('div', { 'class': 'gm-friend-code', id: 'gm-friend-code' }, state.friendCode));
    } else if (cfg.lobby && _isFn(cfg.lobby.onCreateFriendCode)) {
      friendKids.push(_btn({ 'class': 'gm-secondary', id: 'gm-create-code', type: 'button' },
        'Create friend code', 'createCode'));
    }
    friendKids.push(_el('div', { 'class': 'gm-row', style: 'margin-top:8px' }, [
      _el('input', { id: 'gm-join-code', type: 'text', placeholder: 'Friend code (6 letters)',
        autocomplete: 'off', maxlength: '6' }, []),
      _btn({ 'class': 'gm-primary', id: 'gm-join', type: 'button' }, 'Join', 'joinCode')
    ]));
    friendKids.push(_text('p', { 'class': 'gm-error', id: 'gm-join-error', hidden: true }, ''));
    kids.push(_el('div', { 'class': 'gm-friend', id: 'gm-friend' }, friendKids));

    kids.push(_text('p', { 'class': 'gm-note', id: 'gm-lobby-note' }, LOBBY_NOTE));
    return _el('div', { 'class': 'gm-lobby', id: 'gm-panel-online' }, kids);
  }

  function _inlinePanel() {
    /* v1.0.0 inline variant, preserved (restyled): delegates to the
     * game's existing sign-in / create / join functions. */
    return _el('div', { 'class': 'gm-lobby', id: 'gm-panel-online', hidden: true }, [
      _text('h3', {}, 'Play online'),
      _text('p', { id: 'gm-online-status' }, 'Sign in with Google to play online'),
      _el('div', { id: 'gm-online-signin' }, [
        _el('div', { 'class': 'gm-stickybar' }, [
          _btn({ 'class': 'gm-primary', id: 'gm-signin', type: 'button' }, 'Sign in with Google', 'signin')
        ])
      ]),
      _el('div', { id: 'gm-online-lobby', hidden: true }, [
        _el('div', { 'class': 'gm-stickybar' }, [
          _btn({ 'class': 'gm-primary', id: 'gm-create', type: 'button' }, 'Create room', 'create'),
          _el('div', { 'class': 'gm-row', style: 'margin-top:8px' }, [
            _el('input', { id: 'gm-join-code', type: 'text', placeholder: 'Friend code (6 letters)', autocomplete: 'off' }, []),
            _btn({ 'class': 'gm-primary', id: 'gm-join', type: 'button' }, 'Join', 'join')
          ])
        ])
      ])
    ]);
  }

  function buildCardTree(cfg, state) {
    var children = [_logoNode(), _text('p', { 'class': 'gm-tagline' }, TAGLINE)];

    if (state.signedIn && state.username) {
      children.push(_el('div', { 'class': 'gm-chip-row' }, [
        _el('span', { 'class': 'gm-user-chip', id: 'gm-user-chip' }, [
          _el('span', { 'class': 'gm-dot', 'aria-hidden': 'true' }, []),
          _text('span', { 'class': 'gm-chip-name' }, state.username)
        ])
      ]));
    }

    /* Solo, Online, [lobby expanded directly under Online], Same. */
    var modeKids = [_modeButton(cfg, 'solo'), _modeButton(cfg, 'online')];
    if (cfg.onlineVariant === 'lobby') { modeKids.push(_lobbySection(cfg, state)); }
    else if (cfg.onlineVariant === 'inline') { modeKids.push(_inlinePanel()); }
    modeKids.push(_modeButton(cfg, 'same'));
    children.push(_el('div', { 'class': 'gm-modes' }, modeKids));

    var back = _btn({ 'class': 'gm-back', id: 'gm-back', type: 'button' }, BACK_LABEL, 'back');
    if (cfg.context !== 'postgame') { back.attrs.hidden = true; }
    children.push(back);

    var panelNode = _el('div', { 'class': 'nthcard-panel', role: 'dialog', 'aria-label': 'Game mode selection' }, children);
    return _el('div', { id: 'nthcard-overlay', hidden: true }, [panelNode]);
  }

  function buildJoinerTree(joiner) {
    /* Host + record + Accept/Decline + expiry ONLY. No settings,
     * colour, undo, or warning rows (accepted design). */
    var kids = [_logoNode()];
    kids.push(_text('p', { 'class': 'gm-screen-title', id: 'gm-joiner-title' },
      joiner.hostUsername + ' invited you to play'));
    var rec = formatRecord(joiner.record);
    if (rec) {
      kids.push(_text('p', { 'class': 'gm-screen-sub', id: 'gm-joiner-record' }, rec));
    }
    kids.push(_el('div', { 'class': 'gm-expiry' }, [
      _el('span', { 'class': 'gm-expiry-pill' }, [
        _text('span', {}, 'Invite expires in '),
        _text('span', { id: 'gm-joiner-countdown' }, formatCountdown(joiner.secondsLeft))
      ])
    ]));
    kids.push(_el('div', { 'class': 'gm-screen-actions' }, [
      _btn({ 'class': 'gm-accept', id: 'gm-joiner-accept', type: 'button' }, 'Accept', 'joinerAccept'),
      _btn({ 'class': 'gm-decline-btn', id: 'gm-joiner-decline', type: 'button' }, 'Decline', 'joinerDecline')
    ]));
    var panelNode = _el('div', { 'class': 'nthcard-panel', role: 'dialog', 'aria-label': 'Game invite' }, kids);
    return _el('div', { id: 'nthcard-overlay', hidden: true }, [panelNode]);
  }

  function buildDeclineTree(decline) {
    var kids = [_logoNode()];
    kids.push(_text('p', { 'class': 'gm-screen-title', id: 'gm-decline-title' },
      decline.username + ' declined your invite'));
    kids.push(_text('p', { 'class': 'gm-screen-sub' }, 'No game was started.'));
    kids.push(_el('div', { 'class': 'gm-screen-actions' }, [
      _btn({ 'class': 'gm-accept', id: 'gm-decline-find', type: 'button' }, 'Find a match', 'declineFind'),
      _btn({ 'class': 'gm-decline-btn', id: 'gm-decline-back', type: 'button' }, 'Back to lobby', 'declineBack')
    ]));
    var panelNode = _el('div', { 'class': 'nthcard-panel', role: 'dialog', 'aria-label': 'Invite declined' }, kids);
    return _el('div', { id: 'nthcard-overlay', hidden: true }, [panelNode]);
  }

  function _esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function treeToHTML(node) {
    var attrs = '';
    Object.keys(node.attrs).forEach(function (k) {
      var v = node.attrs[k];
      if (v === true) { attrs += ' ' + k; }
      else if (v !== false && v !== null && v !== undefined) { attrs += ' ' + k + '="' + _esc(v) + '"'; }
    });
    var inner = '';
    if (node.html !== null && node.html !== undefined) { inner += node.html; }
    if (node.text !== null && node.text !== undefined) { inner += _esc(node.text); }
    node.children.forEach(function (c) { inner += treeToHTML(c); });
    if (node.tag === 'input') { return '<' + node.tag + attrs + '>'; }
    return '<' + node.tag + attrs + '>' + inner + '</' + node.tag + '>';
  }

  function _initialState(cfg) {
    var raw = cfg.lobbyState;
    if (!raw && cfg.lobby && _isFn(cfg.lobby.getState)) {
      try { raw = cfg.lobby.getState(); } catch (e) { raw = null; }
    }
    if (!raw && cfg.onlineVariant === 'inline' && cfg.online) {
      var signed = false, label = null;
      try { signed = !!cfg.online.isSignedIn(); } catch (e) { signed = false; }
      if (signed) { try { label = cfg.online.getUserLabel() || null; } catch (e) { label = null; } }
      raw = { signedIn: signed, username: label };
    }
    if (!raw && cfg.username) { raw = { signedIn: true, username: cfg.username }; }
    return normaliseLobbyState(cfg, raw);
  }

  function renderHTML(rawCfg) {
    var cfg = validateConfig(rawCfg);
    return treeToHTML(buildCardTree(cfg, _initialState(cfg)));
  }

  function renderJoinerHTML(data) {
    return treeToHTML(buildJoinerTree(normaliseJoiner(data, Date.now(), false)));
  }

  function renderDeclineHTML(data) {
    return treeToHTML(buildDeclineTree(normaliseDecline(data)));
  }

  /* ------------------------------------------------------------------ */
  /* Live DOM layer.                                                    */
  /* ------------------------------------------------------------------ */
  function treeToDOM(doc, node, handlers) {
    var el = doc.createElement(node.tag);
    Object.keys(node.attrs).forEach(function (k) {
      var v = node.attrs[k];
      if (k === 'hidden' || k === 'disabled') { el[k] = !!v; return; }
      if (k === 'value') { el.value = String(v); el.setAttribute(k, String(v)); return; }
      if (v === true) { el.setAttribute(k, ''); return; }
      if (v !== false && v !== null && v !== undefined) { el.setAttribute(k, String(v)); }
    });
    if (node.html !== null && node.html !== undefined) { el.innerHTML = node.html; }
    if (node.text !== null && node.text !== undefined) { el.textContent = node.text; }
    node.children.forEach(function (c) { el.appendChild(treeToDOM(doc, c, handlers)); });
    if (node.onClick && handlers && handlers[node.onClick] && !el.disabled) {
      var handler = handlers[node.onClick];
      var data = node.data;
      el.addEventListener('click', function () { handler(data, el); });
    }
    return el;
  }

  function _findById(root, id) {
    if (!root) { return null; }
    if (root.id === id) { return root; }
    var kids = root.children || [];
    for (var i = 0; i < kids.length; i++) {
      var found = _findById(kids[i], id);
      if (found) { return found; }
    }
    return null;
  }

  function ensureStyle(doc) {
    if (doc.getElementById && doc.getElementById('nthcard-style')) { return; }
    var style = doc.createElement('style');
    style.setAttribute('id', 'nthcard-style');
    style.textContent = renderCSS();
    doc.head.appendChild(style);
  }

  function _maybePromise(value, after, onError) {
    if (value && typeof value.then === 'function') {
      value.then(function () { after(); }, function (err) {
        if (onError) { onError(err); } else { after(); }
      });
    } else {
      after();
    }
  }

  function _stopTimer() {
    if (_current && _current.timer) {
      clearInterval(_current.timer);
      _current.timer = null;
    }
  }

  function _startTimer() {
    _stopTimer();
    if (!_current) { return; }
    var needsTick = (_current.screen === 'card' && _current.lobbyState && _current.lobbyState.invite) ||
      (_current.screen === 'joiner' && _current.joiner);
    if (!needsTick || typeof setInterval === 'undefined') { return; }
    _current.timer = setInterval(function () { _refreshCountdown(); }, 500);
    if (_current.timer && _isFn(_current.timer.unref)) { _current.timer.unref(); }
  }

  /* Countdown tick. nowMs is injectable for tests. Returns the
   * seconds left shown, or null when no countdown is active. */
  function _refreshCountdown(nowMs) {
    if (!_current || !_overlay) { return null; }
    var now = (typeof nowMs === 'number') ? nowMs : _now(_current.cfg);
    if (_current.screen === 'card' && _current.lobbyState && _current.lobbyState.invite) {
      var invite = _current.lobbyState.invite;
      var left = Math.max(0, Math.ceil((invite.expiresAt - now) / 1000));
      var el = _findById(_overlay, 'gm-invite-countdown');
      if (el) { el.textContent = formatCountdown(left); }
      if (left <= 0 && !_current.expiredFired) {
        _current.expiredFired = true;
        var expired = invite;
        _current.lobbyState.invite = null;
        _current.lobbyState.message = 'That invite expired \u2014 you can invite again.';
        if (_current.cfg && _current.cfg.lobby && _isFn(_current.cfg.lobby.onInviteExpired)) {
          _current.cfg.lobby.onInviteExpired(expired.raw || expired);
        }
        _rerender();
      }
      return left;
    }
    if (_current.screen === 'joiner' && _current.joiner) {
      var j = _current.joiner;
      var jLeft = Math.max(0, Math.ceil((j.expiresAt - now) / 1000));
      var jEl = _findById(_overlay, 'gm-joiner-countdown');
      if (jEl) { jEl.textContent = formatCountdown(jLeft); }
      if (jLeft <= 0 && !_current.expiredFired) {
        _current.expiredFired = true;
        var accept = _findById(_overlay, 'gm-joiner-accept');
        if (accept) { accept.disabled = true; }
        if (jEl) { jEl.textContent = '0:00'; }
        var onExpire = _current.joinerHandlers && _current.joinerHandlers.onExpire;
        if (_isFn(onExpire)) { onExpire(j.raw || j); }
        _stopTimer();
      }
      return jLeft;
    }
    return null;
  }

  function _captureInputs() {
    var values = {};
    if (!_overlay) { return values; }
    ['gm-join-code', 'gm-username-input'].forEach(function (id) {
      var el = _findById(_overlay, id);
      if (el && typeof el.value === 'string' && el.value) { values[id] = el.value; }
    });
    return values;
  }

  function _restoreInputs(values) {
    Object.keys(values).forEach(function (id) {
      var el = _findById(_overlay, id);
      if (el) { el.value = values[id]; }
    });
  }

  function _mount(tree, handlers) {
    var doc = document;
    ensureStyle(doc);
    var inputs = _captureInputs();
    if (_overlay && _overlay.parentNode) { _overlay.parentNode.removeChild(_overlay); }
    _overlay = treeToDOM(doc, tree, handlers);
    doc.body.appendChild(_overlay);
    _overlay.hidden = false;
    _shown = true;
    _restoreInputs(inputs);
    _startTimer();
    return _overlay;
  }

  function _requireDocument(api) {
    if (typeof document === 'undefined') {
      throw new TypeError('NTHCard.' + api + ': no document \u2014 use the render*HTML builders in Node, or load the module in a browser');
    }
  }

  function _refreshFromHost() {
    /* Re-read host state after sign-in / claim, then re-render. */
    if (!_current || !_current.cfg) { return; }
    var cfg = _current.cfg;
    if (cfg.lobby && _isFn(cfg.lobby.getState)) {
      var raw = null;
      try { raw = cfg.lobby.getState(); } catch (e) { raw = null; }
      if (raw) { _current.lobbyState = normaliseLobbyState(cfg, raw); }
      else { _current.lobbyState = normaliseLobbyState(cfg, _current.lobbyState); }
    } else {
      _current.lobbyState = normaliseLobbyState(cfg, _current.lobbyState);
    }
    _current.screen = _current.lobbyState.incomingInvite ? 'joiner' : 'card';
    if (_current.screen === 'joiner') {
      _current.joiner = _current.lobbyState.incomingInvite;
      _current.joinerHandlers = {
        onAccept: cfg.lobby && cfg.lobby.onAcceptInvite,
        onDecline: cfg.lobby && cfg.lobby.onDeclineInvite,
        onExpire: cfg.lobby && cfg.lobby.onInviteExpired
      };
      _current.expiredFired = false;
    }
    _rerender();
  }

  function _handlers() {
    return {
      back: function () {
        var cfg = _current.cfg;
        _closeCard();
        cfg.onBack();
      },
      signin: function () {
        var cfg = _current.cfg;
        if (cfg.onlineVariant === 'lobby') {
          _maybePromise(cfg.lobby.signIn(), _refreshFromHost, _refreshFromHost);
        } else if (cfg.online) {
          _maybePromise(cfg.online.signIn(), function () { _renderInlinePanel(); });
        }
      },
      create: function () { _current.cfg.online.createRoom(); },
      join: function () {
        var cfg = _current.cfg;
        var input = _findById(_overlay, 'gm-join-code');
        var code = ((input && input.value) || '').trim().toUpperCase();
        var status = _findById(_overlay, 'gm-online-status');
        if (code.length !== 6) {
          if (status) { status.textContent = 'Friend codes are 6 letters \u2014 check the code and try again.'; }
          return;
        }
        cfg.online.joinRoom(code);
      },
      claim: function () {
        var cfg = _current.cfg;
        if (!cfg.lobby || !_isFn(cfg.lobby.onClaimUsername)) {
          _fail('config.lobby.onClaimUsername must be a function when the username gate is shown');
        }
        var input = _findById(_overlay, 'gm-username-input');
        var name = ((input && input.value) || '').trim();
        if (!/^[A-Za-z][A-Za-z0-9_]{2,19}$/.test(name)) {
          _current.lobbyState.usernameError =
            'Usernames are 3\u201320 characters, start with a letter, and use letters, numbers or underscores.';
          _rerender();
          return;
        }
        _maybePromise(cfg.lobby.onClaimUsername(name), _refreshFromHost, function (err) {
          _current.lobbyState.usernameError =
            (err && err.message) ? String(err.message) : 'That username could not be claimed. Try another.';
          _rerender();
        });
      },
      invite: function (player) {
        var cfg = _current.cfg;
        /* Optimistic 60s countdown; the host/SDK state update (via
         * updateLobby/subscribe) replaces it with the real expiry. */
        _current.lobbyState.invite = {
          toId: player.id, toUsername: player.username,
          expiresAt: _now(cfg) + INVITE_SECONDS * 1000,
          secondsLeft: INVITE_SECONDS, raw: null
        };
        _current.expiredFired = false;
        _rerender();
        _maybePromise(cfg.lobby.onInvite(player.raw || player), function () {}, function () {
          _current.lobbyState.invite = null;
          _current.lobbyState.error = 'That invite could not be sent. Please try again.';
          _rerender();
        });
      },
      visibility: function (data, el) {
        var cfg = _current.cfg;
        var next = !_current.lobbyState.visible;
        _current.lobbyState.visible = next;
        if (el && el.setAttribute) { el.setAttribute('aria-checked', next ? 'true' : 'false'); }
        cfg.lobby.onVisibilityChange(next);
        _rerender();
      },
      findMatch: function () {
        var cfg = _current.cfg;
        _current.lobbyState.searching = true;
        _current.lobbyState.searchFallback = false;
        _rerender();
        _maybePromise(cfg.lobby.onFindMatch(), function () {}, function () {
          _current.lobbyState.searching = false;
          _rerender();
        });
      },
      cancelSearch: function () {
        var cfg = _current.cfg;
        _current.lobbyState.searching = false;
        _current.lobbyState.searchFallback = false;
        _rerender();
        if (_isFn(cfg.lobby.onCancelSearch)) { cfg.lobby.onCancelSearch(); }
      },
      playAI: function () {
        var cfg = _current.cfg;
        _closeCard();
        cfg.lobby.onPlayAI();
      },
      keepWaiting: function () {
        var cfg = _current.cfg;
        _current.lobbyState.searchFallback = false;
        _rerender();
        if (_isFn(cfg.lobby.onKeepWaiting)) { cfg.lobby.onKeepWaiting(); }
      },
      createCode: function () {
        var cfg = _current.cfg;
        _maybePromise(cfg.lobby.onCreateFriendCode(), _refreshFromHost, _refreshFromHost);
      },
      joinCode: function () {
        var cfg = _current.cfg;
        var input = _findById(_overlay, 'gm-join-code');
        var code = ((input && input.value) || '').trim().toUpperCase();
        if (code.length !== 6) {
          var err = _findById(_overlay, 'gm-join-error');
          if (err) {
            err.textContent = 'Friend codes are 6 letters \u2014 check the code and try again.';
            err.hidden = false;
          }
          return;
        }
        cfg.lobby.onJoinCode(code);
      },
      joinerAccept: function () {
        var h = _current.joinerHandlers || {};
        var joiner = _current.joiner;
        _stopTimer();
        if (_isFn(h.onAccept)) { h.onAccept(joiner.raw || joiner); }
        /* Host flow takes over from here; it hides the card when its
         * online flow starts (same contract as v1.0.0 createRoom). */
      },
      joinerDecline: function () {
        var h = _current.joinerHandlers || {};
        var joiner = _current.joiner;
        _stopTimer();
        if (_isFn(h.onDecline)) { h.onDecline(joiner.raw || joiner); }
        if (_current.cfg) {
          _current.lobbyState.incomingInvite = null;
          _current.screen = 'card';
          _current.joiner = null;
          _rerender();
        } else {
          _closeCard();
        }
      },
      declineFind: function () {
        var h = _current.declineHandlers || {};
        if (_current.cfg) {
          _current.screen = 'card';
          _current.decline = null;
          _current.lobbyState.searching = true;
          _rerender();
        } else {
          _closeCard();
        }
        if (_isFn(h.onFindMatch)) { h.onFindMatch(); }
        else if (_current.cfg && _current.cfg.lobby) { _current.cfg.lobby.onFindMatch(); }
      },
      declineBack: function () {
        var h = _current.declineHandlers || {};
        if (_current.cfg) {
          _current.screen = 'card';
          _current.decline = null;
          _rerender();
        } else {
          _closeCard();
        }
        if (_isFn(h.onBackToLobby)) { h.onBackToLobby(); }
      }
    };
  }

  function _renderInlinePanel() {
    /* v1.0.0 inline panel refresh (signed-in lobby / signed-out
     * sign-in block, status line names the user). */
    var cfg = _current.cfg;
    var signin = _findById(_overlay, 'gm-online-signin');
    var lobby = _findById(_overlay, 'gm-online-lobby');
    var status = _findById(_overlay, 'gm-online-status');
    if (!signin || !lobby || !status) { return; }
    var signed = cfg.online.isSignedIn();
    signin.hidden = signed;
    lobby.hidden = !signed;
    if (signed) {
      var label = '';
      try { label = cfg.online.getUserLabel() || 'friend'; } catch (e) { label = 'friend'; }
      status.textContent = 'Signed in as ' + label + ' \u2014 Create a game or Join with a friend code to start.';
    } else {
      status.textContent = 'Sign in with Google to play online';
    }
  }

  function _rerender() {
    if (!_current) { return; }
    var tree;
    if (_current.screen === 'joiner' && _current.joiner) {
      tree = buildJoinerTree(_current.joiner);
    } else if (_current.screen === 'decline' && _current.decline) {
      tree = buildDeclineTree(_current.decline);
    } else {
      _current.screen = 'card';
      tree = buildCardTree(_current.cfg, _current.lobbyState);
    }
    _mount(tree, _handlers());
    _wireModeButtons();
    if (_current.cfg && _current.cfg.onlineVariant === 'inline' && _current.screen === 'card') {
      var panel = _findById(_overlay, 'gm-panel-online');
      if (panel) { panel.hidden = !_current.inlineOpen; }
      _renderInlinePanel();
    }
  }

  function _wireModeButtons() {
    if (!_current || _current.screen !== 'card') { return; }
    var cfg = _current.cfg;
    var solo = _findById(_overlay, 'gm-solo');
    var same = _findById(_overlay, 'gm-same');
    var online = _findById(_overlay, 'gm-online');
    /* Disabled buttons get no listener at all (v1.0.0 pattern). */
    if (solo && !solo.disabled) {
      solo.addEventListener('click', function () {
        _closeCard();
        cfg.onSolo();
      });
    }
    if (same && !same.disabled) {
      same.addEventListener('click', function () {
        _closeCard();
        cfg.onSame();
      });
    }
    if (online && !online.disabled) {
      if (cfg.onlineVariant === 'deeplink') {
        online.addEventListener('click', function () {
          _closeCard();
          cfg.onOnline();
        });
      } else if (cfg.onlineVariant === 'inline') {
        online.addEventListener('click', function () {
          _current.inlineOpen = !_current.inlineOpen;
          var panel = _findById(_overlay, 'gm-panel-online');
          if (panel) {
            panel.hidden = !_current.inlineOpen;
            if (_current.inlineOpen) { _renderInlinePanel(); }
          }
        });
      } else if (cfg.onlineVariant === 'lobby') {
        online.addEventListener('click', function () {
          /* Lobby is already expanded under Online. Signed out (or
           * username gate pending), tapping Online starts sign-in. */
          if (!_current.lobbyState.signedIn) {
            _maybePromise(cfg.lobby.signIn(), _refreshFromHost, _refreshFromHost);
          }
        });
      }
    }
  }

  function _closeCard() {
    _stopTimer();
    if (_overlay) { _overlay.hidden = true; }
    _shown = false;
  }

  function _teardownSubscription() {
    if (_current && _isFn(_current.unsubscribe)) {
      try { _current.unsubscribe(); } catch (e) { /* host cleanup */ }
      _current.unsubscribe = null;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */
  function show(rawCfg) {
    var cfg = validateConfig(rawCfg);
    /* Daily exclusion, second line of defence. The game gates daily
     * itself and never calls show() in daily mode; the module renders
     * nothing if isDaily() is true. */
    if (cfg.isDaily && cfg.isDaily()) { return false; }
    /* Launch-only session flag. Postgame (Change mode) always shows. */
    if (cfg.context === 'launch' && _launchShown) { return false; }
    _requireDocument('show');
    _teardownSubscription();
    var state = _initialState(cfg);
    _current = {
      cfg: cfg,
      screen: state.incomingInvite ? 'joiner' : 'card',
      lobbyState: state,
      joiner: state.incomingInvite,
      joinerHandlers: state.incomingInvite ? {
        onAccept: cfg.lobby && cfg.lobby.onAcceptInvite,
        onDecline: cfg.lobby && cfg.lobby.onDeclineInvite,
        onExpire: cfg.lobby && cfg.lobby.onInviteExpired
      } : null,
      decline: null,
      declineHandlers: null,
      inlineOpen: false,
      unsubscribe: null,
      timer: null,
      expiredFired: false
    };
    _rerender();
    if (cfg.lobby && _isFn(cfg.lobby.subscribe)) {
      var unsub = cfg.lobby.subscribe(function (nextState) { updateLobby(nextState); });
      if (_isFn(unsub)) { _current.unsubscribe = unsub; }
    }
    if (cfg.context === 'launch') { _launchShown = true; }
    return true;
  }

  function updateLobby(nextState) {
    if (!_current || !_current.cfg) { return false; }
    if (!nextState || typeof nextState !== 'object' || Array.isArray(nextState)) {
      _fail('updateLobby(state) requires a lobby state object');
    }
    var cfg = _current.cfg;
    /* Merge over the current raw-ish state so partial SDK updates
     * (players only, searching only, ...) do not wipe the rest. */
    var merged = {};
    var prev = _current.lobbyState;
    Object.keys(prev).forEach(function (k) { merged[k] = prev[k]; });
    Object.keys(nextState).forEach(function (k) { merged[k] = nextState[k]; });
    /* Normalised prev.players carry raw host objects; re-normalising
     * them is safe (username/status/record/wait all round-trip). */
    _current.lobbyState = normaliseLobbyState(cfg, merged);
    if (_current.lobbyState.incomingInvite) {
      if (_current.screen !== 'joiner') { _current.expiredFired = false; }
      _current.screen = 'joiner';
      _current.joiner = _current.lobbyState.incomingInvite;
      _current.joinerHandlers = {
        onAccept: cfg.lobby && cfg.lobby.onAcceptInvite,
        onDecline: cfg.lobby && cfg.lobby.onDeclineInvite,
        onExpire: cfg.lobby && cfg.lobby.onInviteExpired
      };
    } else if (_current.screen === 'joiner') {
      _current.screen = 'card';
      _current.joiner = null;
    }
    if (_shown) { _rerender(); }
    return true;
  }

  function showJoiner(data) {
    _requireDocument('showJoiner');
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      _fail('showJoiner(data) requires an object { hostUsername, onAccept, onDecline }');
    }
    if (!_isFn(data.onAccept)) { _fail('showJoiner.onAccept must be a function'); }
    if (!_isFn(data.onDecline)) { _fail('showJoiner.onDecline must be a function'); }
    if (data.onExpire !== undefined && !_isFn(data.onExpire)) {
      _fail('showJoiner.onExpire must be a function');
    }
    var joiner = normaliseJoiner(data, _current ? _now(_current.cfg) : Date.now(), false);
    if (!_current) {
      _current = { cfg: null, lobbyState: null, decline: null, declineHandlers: null,
        inlineOpen: false, unsubscribe: null, timer: null };
    }
    _current.screen = 'joiner';
    _current.joiner = joiner;
    _current.joinerHandlers = { onAccept: data.onAccept, onDecline: data.onDecline, onExpire: data.onExpire };
    _current.expiredFired = false;
    _rerender();
    return true;
  }

  function showDecline(data) {
    _requireDocument('showDecline');
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      _fail('showDecline(data) requires an object { username, onFindMatch, onBackToLobby }');
    }
    if (data.onFindMatch !== undefined && !_isFn(data.onFindMatch)) {
      _fail('showDecline.onFindMatch must be a function');
    }
    if (data.onBackToLobby !== undefined && !_isFn(data.onBackToLobby)) {
      _fail('showDecline.onBackToLobby must be a function');
    }
    var decline = normaliseDecline(data);
    if (!_current) {
      _current = { cfg: null, lobbyState: null, joiner: null, joinerHandlers: null,
        inlineOpen: false, unsubscribe: null, timer: null };
    }
    _current.screen = 'decline';
    _current.decline = decline;
    _current.declineHandlers = { onFindMatch: data.onFindMatch, onBackToLobby: data.onBackToLobby };
    _stopTimer();
    _rerender();
    return true;
  }

  function hide() {
    _closeCard();
    return true;
  }

  function resetLaunch() {
    _launchShown = false;
    return true;
  }

  function isShown() {
    return !!(_shown && _overlay && !_overlay.hidden);
  }

  var NTHCard = {
    VERSION: VERSION,
    show: show,
    hide: hide,
    resetLaunch: resetLaunch,
    isShown: isShown,
    renderHTML: renderHTML,
    renderCSS: renderCSS,
    validateConfig: validateConfig,
    updateLobby: updateLobby,
    showJoiner: showJoiner,
    showDecline: showDecline,
    renderJoinerHTML: renderJoinerHTML,
    renderDeclineHTML: renderDeclineHTML,
    /* Test-only introspection (not part of the game contract). */
    _test: {
      get launchShown() { return _launchShown; },
      get overlay() { return _overlay; },
      get screen() { return _current ? _current.screen : null; },
      get lobbyState() { return _current ? _current.lobbyState : null; },
      LOGO_SVG: LOGO_SVG,
      TAGLINE: TAGLINE,
      DISABLED_LABEL: DISABLED_LABEL,
      LOBBY_NOTE: LOBBY_NOTE,
      formatCountdown: formatCountdown,
      formatWait: formatWait,
      formatRecord: formatRecord,
      refreshCountdown: _refreshCountdown
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = NTHCard;
  }
  global.NTHCard = NTHCard;

})(typeof window !== 'undefined' ? window : this);
