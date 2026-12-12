/* NTH STAR global game mode card — Node unit tests for card-1.1.0.js.
 *
 * Covers the Dec 12, 2026 accepted design (Regicide online pilot):
 * chunky cream/navy card, Solo gold + target icon + NO subtext,
 * Online deep purple + globe icon with the lobby expanded directly
 * under it, Same device phone icon + "Two players, one device",
 * signed-in username chip, lobby player rows (username + wait + W-L +
 * Invite, in-game disabled), Find a match + Friend code, visibility
 * toggle, 60s invite countdown, invites-expire/one-game note, NO
 * reconnect selector or warning anywhere, joiner screen (host +
 * record + Accept/Decline + expiry only), decline screen.
 * Plus the v1.0.0 contract invariants that carry over: daily
 * exclusion, launch-only flag, disabled-grey-on-IDs, logo artwork
 * byte-identical to the sticker mockup.
 *
 * No browser, no network: render*HTML/renderCSS run as pure string
 * builders and show()/showJoiner()/showDecline() run against a
 * minimal in-file DOM shim. Exit 0 = all passed.
 *
 * Run from this folder: node card-1.1.0.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const CARD_PATH = path.join(__dirname, '..', 'src', 'card-1.1.0.js');
const MOCKUP_PATH = path.join(__dirname, '..', '..', 'nth-star-website', 'mockups', 'sticker-logo.svg');

function freshCard() {
  delete require.cache[require.resolve(CARD_PATH)];
  return require(CARD_PATH);
}

/* --- Minimal DOM shim (only what the module uses) -------------------- */
class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attributes = {};
    this._listeners = {};
    this._classSet = new Set();
    this.style = {};
    this.textContent = '';
    this.innerHTML = '';
    this.hidden = false;
    this.disabled = false;
    this.value = '';
    this.id = '';
    this.className = '';
  }
  get classList() {
    const self = this;
    return {
      add(c) { self._classSet.add(c); self._syncClass(); },
      remove(c) { self._classSet.delete(c); self._syncClass(); },
      toggle(c, force) {
        if (force === undefined) { force = !self._classSet.has(c); }
        if (force) { self._classSet.add(c); } else { self._classSet.delete(c); }
        self._syncClass();
        return force;
      },
      contains(c) { return self._classSet.has(c); }
    };
  }
  _syncClass() { this.className = Array.from(this._classSet).join(' '); }
  setAttribute(k, v) {
    this.attributes[k] = String(v);
    if (k === 'id') { this.id = String(v); }
    if (k === 'class') {
      this._classSet = new Set(String(v).split(/\s+/).filter(Boolean));
      this._syncClass();
    }
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; }
  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) { this.children.splice(i, 1); }
    child.parentNode = null;
    return child;
  }
  addEventListener(type, fn) {
    (this._listeners[type] = this._listeners[type] || []).push(fn);
  }
  click() {
    /* A real browser never dispatches a click on a disabled button. */
    if (this.disabled) { return; }
    (this._listeners.click || []).forEach((fn) => fn());
  }
}

class FakeDocument {
  constructor() {
    this.head = new FakeElement('head');
    this.body = new FakeElement('body');
  }
  createElement(tag) { return new FakeElement(tag); }
  getElementById(id) {
    const walk = (node) => {
      if (node.id === id) { return node; }
      for (const c of node.children) {
        const found = walk(c);
        if (found) { return found; }
      }
      return null;
    };
    return walk(this.head) || walk(this.body);
  }
}

function findById(root, id) {
  if (!root) { return null; }
  if (root.id === id) { return root; }
  for (const c of root.children || []) {
    const found = findById(c, id);
    if (found) { return found; }
  }
  return null;
}

function findAll(root, pred, out) {
  out = out || [];
  if (!root) { return out; }
  if (pred(root)) { out.push(root); }
  (root.children || []).forEach((c) => findAll(c, pred, out));
  return out;
}

function collectText(node) {
  let out = '';
  if (node.textContent) { out += node.textContent; }
  if (node.innerHTML && typeof node.innerHTML === 'string') { out += node.innerHTML; }
  for (const c of node.children || []) { out += collectText(c); }
  return out;
}

function countSub(str, sub) {
  if (!sub) { return 0; }
  return str.split(sub).length - 1;
}

/* --- Harness ---------------------------------------------------------- */
let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('PASS ' + name);
  } catch (e) {
    failed++;
    failures.push(name + ': ' + e.message);
    console.log('FAIL ' + name + ' — ' + e.message);
  }
}

function assert(cond, msg) {
  if (!cond) { throw new Error(msg || 'assertion failed'); }
}

function assertThrows(fn, fragment, msg) {
  let threw = null;
  try { fn(); } catch (e) { threw = e; }
  assert(threw, (msg || 'expected a throw') + ' (nothing thrown)');
  assert(threw instanceof TypeError, (msg || 'expected TypeError') + ' (got ' + threw.constructor.name + ')');
  if (fragment) {
    assert(String(threw.message).indexOf(fragment) >= 0,
      (msg || 'error message') + ' should name "' + fragment + '" (got: ' + threw.message + ')');
  }
}

/* --- Fixtures --------------------------------------------------------- */
function lobbyConfig(overrides) {
  const cfg = {
    gameId: 'regicide',
    modes: {
      solo: { live: true },
      online: { live: true },
      same: { live: true }
    },
    onlineVariant: 'lobby',
    onSolo: function () {},
    onSame: function () {},
    isDaily: function () { return false; },
    lobby: {
      isSignedIn: function () { return true; },
      signIn: function () {},
      getUsername: function () { return 'Cleveland'; },
      onInvite: function () {},
      onFindMatch: function () {},
      onJoinCode: function () {},
      onVisibilityChange: function () {}
    },
    lobbyState: {
      signedIn: true,
      username: 'Cleveland',
      visible: true,
      players: [
        { id: 'u1', username: 'Ada', status: 'available', waitSeconds: 125, wins: 12, losses: 3 },
        { id: 'u2', username: 'Ben', status: 'inGame', wins: 4, losses: 9 },
        { id: 'u3', username: 'Cy', status: 'available', waitSeconds: 40, record: '7-7' }
      ]
    }
  };
  if (overrides) {
    Object.keys(overrides).forEach((k) => { cfg[k] = overrides[k]; });
  }
  return cfg;
}

function deeplinkConfig(overrides) {
  const cfg = lobbyConfig({ onlineVariant: 'deeplink', onOnline: function () {} });
  delete cfg.lobby;
  delete cfg.lobbyState;
  if (overrides) {
    Object.keys(overrides).forEach((k) => { cfg[k] = overrides[k]; });
  }
  return cfg;
}

function withDoc(NTHCard, fn) {
  const doc = new FakeDocument();
  const prev = global.document;
  global.document = doc;
  try {
    return fn(doc);
  } finally {
    if (prev === undefined) { delete global.document; }
    else { global.document = prev; }
  }
}

function clickById(doc, id) {
  const el = findById(doc.body, id);
  assert(el, 'element #' + id + ' must exist');
  el.click();
  return el;
}

/* --- 1. Version + validation ------------------------------------------ */
test('version: module reports 1.1.0', () => {
  assert(freshCard().VERSION === '1.1.0', 'VERSION must be 1.1.0');
});

test('validation: lobby variant requires the full lobby object', () => {
  const NTHCard = freshCard();
  const noLobby = lobbyConfig();
  delete noLobby.lobby;
  assertThrows(() => NTHCard.show(noLobby), 'config.lobby must be an object');
  ['isSignedIn', 'signIn', 'onInvite', 'onFindMatch', 'onJoinCode', 'onVisibilityChange'].forEach((fnName) => {
    const bad = lobbyConfig();
    delete bad.lobby[fnName];
    assertThrows(() => NTHCard.show(bad), 'config.lobby.' + fnName);
  });
  const badOptional = lobbyConfig();
  badOptional.lobby.onCreateFriendCode = 'yes';
  assertThrows(() => NTHCard.show(badOptional), 'config.lobby.onCreateFriendCode');
});

test('validation: variant rules carry over from v1.0.0', () => {
  const NTHCard = freshCard();
  assertThrows(() => NTHCard.show(lobbyConfig({ onlineVariant: 'popup' })), 'onlineVariant');
  assertThrows(() => NTHCard.show(lobbyConfig({
    modes: { solo: { live: true }, online: { live: false }, same: { live: true } },
    onlineVariant: 'lobby'
  })), 'onlineVariant');
  const noSolo = lobbyConfig();
  delete noSolo.onSolo;
  assertThrows(() => NTHCard.show(noSolo), 'onSolo');
  assertThrows(() => NTHCard.show(lobbyConfig({ context: 'postgame' })), 'onBack');
  assertThrows(() => NTHCard.show(lobbyConfig({ lobbyState: 'x' })), 'lobbyState');
});

/* --- 2. Rendered card structure (accepted design) --------------------- */
test('render: logo artwork is byte-identical to the sticker mockup', () => {
  const NTHCard = freshCard();
  const mockup = fs.readFileSync(MOCKUP_PATH, 'utf8').replace(/\n$/, '');
  assert(NTHCard._test.LOGO_SVG === mockup, 'embedded logo must equal the mockup file bytes');
  const artOf = (svg) => {
    const m = svg.match(/<svg[^>]*>([\s\S]*)<\/svg>/);
    return m ? m[1] : null;
  };
  assert(artOf(NTHCard._test.LOGO_SVG) === artOf(mockup), 'logo artwork must match the mockup');
  const html = NTHCard.renderHTML(lobbyConfig());
  assert(html.indexOf(mockup) >= 0, 'rendered card embeds the exact sticker SVG');
  assert(html.indexOf('Cleveland Bennett') >= 0, 'logo text present (not a chat pill placeholder)');
});

test('render: tagline once, no heading, no How-to, no game name', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(lobbyConfig());
  assert(countSub(html, 'Choose how to play.') === 1, 'tagline exactly once');
  assert(countSub(html, 'Select game mode') === 0, 'no "Select game mode"');
  assert(html.indexOf('<h1') < 0 && html.indexOf('<h2') < 0, 'no heading element');
  assert(html.indexOf('How to Play') < 0, 'no How to Play on the card');
  assert(html.replace(/<svg[\s\S]*?<\/svg>/g, '').indexOf('Regicide') < 0, 'no game name on the card');
});

test('render: order is Solo, Online, lobby expanded under Online, Same device', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(lobbyConfig());
  const iSolo = html.indexOf('id="gm-solo"');
  const iOnline = html.indexOf('id="gm-online"');
  const iLobby = html.indexOf('id="gm-panel-online"');
  const iSame = html.indexOf('id="gm-same"');
  assert(iSolo >= 0 && iOnline > iSolo, 'Solo before Online');
  assert(iLobby > iOnline, 'lobby directly under Online');
  assert(iSame > iLobby, 'Same device below the expanded lobby');
  assert(!/id="gm-panel-online"[^>]*hidden/.test(html), 'lobby renders expanded, not hidden');
});

test('render: mode icons — target for Solo, globe for Online, phone for Same', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(lobbyConfig());
  assert(html.indexOf('data-icon="solo"') >= 0, 'Solo target icon');
  assert(html.indexOf('data-icon="online"') >= 0, 'Online globe icon');
  assert(html.indexOf('data-icon="same"') >= 0, 'Same device phone icon');
  assert(countSub(html, 'class="gm-icon"') === 3, 'exactly three mode icons');
});

test('render: Solo has NO subtext, even when config supplies one', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(lobbyConfig({
    modes: {
      solo: { live: true, sub: 'Play alone — you vs the AI' },
      online: { live: true },
      same: { live: true }
    }
  }));
  const soloBtn = html.slice(html.indexOf('id="gm-solo"'), html.indexOf('id="gm-online"'));
  assert(soloBtn.indexOf('gm-sub') < 0, 'no sub element inside the Solo button');
  assert(html.indexOf('Play alone') < 0, 'Solo subtext copy never renders');
  assert(html.indexOf('<strong>Solo</strong>') >= 0, 'Solo label present');
});

test('render: Same device subtext is "Two players, one device"', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(lobbyConfig());
  assert(html.indexOf('<span class="gm-sub">Two players, one device</span>') >= 0,
    'accepted Same device subtext');
});

test('render: chunky design colours, thick navy outlines, hard offset shadows', () => {
  const NTHCard = freshCard();
  const css = NTHCard.renderCSS();
  ['#FBF3D9', '#1E1B3A', '#FFCE54', '#3D2E9E'].forEach((c) => {
    assert(css.indexOf(c) >= 0, 'CSS must contain accepted colour ' + c);
  });
  assert(/#gm-solo\{background:#FFCE54/.test(css), 'Solo is gold');
  assert(/#gm-online\{background:#3D2E9E/.test(css), 'Online is deep purple');
  assert(css.indexOf('border:3px solid #1E1B3A') >= 0, 'thick navy outlines');
  assert(css.indexOf('box-shadow:8px 8px 0 #1E1B3A') >= 0, 'hard offset panel shadow');
  assert(css.indexOf('box-shadow:4px 4px 0 #1E1B3A') >= 0, 'hard offset button shadows');
  assert(css.indexOf('linear-gradient') < 0 && css.indexOf('radial-gradient') < 0, 'no gradients');
  assert(css.indexOf('width:min(400px,100%)') >= 0, 'panel width guard for 390px');
});

test('render: signed-in username chip shows; signed out it does not', () => {
  const NTHCard = freshCard();
  const signedIn = NTHCard.renderHTML(lobbyConfig());
  assert(signedIn.indexOf('id="gm-user-chip"') >= 0, 'username chip present when signed in');
  assert(signedIn.indexOf('gm-chip-name">Cleveland<') >= 0, 'chip carries the username');
  const signedOutCfg = lobbyConfig({
    lobbyState: { signedIn: false, players: [] }
  });
  signedOutCfg.lobby.isSignedIn = function () { return false; };
  signedOutCfg.lobby.getUsername = function () { return null; };
  const signedOut = NTHCard.renderHTML(signedOutCfg);
  assert(signedOut.indexOf('gm-user-chip') < 0, 'no chip when signed out');
  assert(signedOut.indexOf('Sign in with Google') >= 0, 'sign-in offered in the lobby');
  assert(signedOut.indexOf('gm-players') < 0, 'no player rows while signed out');
});

test('render: disabled modes carry gm-state and disabled-grey-on-IDs (Xact lesson)', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(deeplinkConfig({
    modes: { solo: { live: true }, online: { live: true }, same: { live: false } }
  }));
  assert(countSub(html, '<span class="gm-state">Not available for this game</span>') === 1,
    'gm-state span on the disabled button');
  assert(/id="gm-same"[^>]*disabled/.test(html), 'Same button disabled attribute');
  const css = NTHCard.renderCSS();
  ['#gm-solo:disabled', '#gm-online:disabled', '#gm-same:disabled'].forEach((sel) => {
    assert(css.indexOf(sel) >= 0, 'disabled grey declared on ' + sel);
  });
  const m = css.match(/#nthcard-overlay #gm-solo:disabled[^{]*\{([^}]*)\}/);
  assert(m && m[1].indexOf('#E8E8E8') >= 0, 'ID disabled rule sets grey background');
  assert(css.indexOf('.gm-invite:disabled') >= 0, 'invite/in-game disabled grey rule');
});

/* --- 3. Lobby rows ----------------------------------------------------- */
test('lobby: player rows show username, wait time, W-L and Invite', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(lobbyConfig());
  assert(countSub(html, 'class="gm-player"') === 3, 'three player rows');
  assert(html.indexOf('gm-player-name">Ada<') >= 0, 'username in row');
  assert(html.indexOf('waiting 2m') >= 0, 'wait time formatted from waitSeconds');
  assert(html.indexOf('12\u20133 W\u2013L') >= 0, 'W-L record from wins/losses');
  assert(html.indexOf('waiting 40s') >= 0, 'sub-minute wait');
  assert(html.indexOf('7\u20137 W\u2013L') >= 0, 'W-L record from record string');
  assert(countSub(html, '>Invite</button>') === 2, 'Invite button on available rows only');
});

test('lobby: in-game player row is shown with a disabled In game button', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(lobbyConfig());
  assert(html.indexOf('gm-player-name">Ben<') >= 0, 'in-game player still listed');
  assert(/class="gm-invite gm-in-game"[^>]*disabled[^>]*>In game<\/button>/.test(html),
    'In game button present and disabled');
  assert(html.indexOf('4\u20139 W\u2013L') >= 0, 'in-game row still shows record');
});

test('lobby: usernames are escaped, never raw HTML', () => {
  const NTHCard = freshCard();
  const cfg = lobbyConfig({
    lobbyState: {
      signedIn: true, username: 'Cleveland', visible: true,
      players: [{ id: 'x', username: '<img src=x onerror=alert(1)>', status: 'available', waitSeconds: 5 }]
    }
  });
  const html = NTHCard.renderHTML(cfg);
  assert(html.indexOf('<img src=x') < 0, 'raw username HTML must not render');
  assert(html.indexOf('&lt;img') >= 0, 'username is escaped');
});

test('lobby: empty lobby explains Find a match / friend code', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(lobbyConfig({
    lobbyState: { signedIn: true, username: 'Cleveland', players: [] }
  }));
  assert(html.indexOf('id="gm-players-empty"') >= 0, 'empty state renders');
  assert(html.indexOf('No other players here yet') >= 0, 'empty copy');
});

test('lobby: Find a match, Friend code and the expiry/one-game note', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(lobbyConfig());
  assert(html.indexOf('id="gm-find-match"') >= 0 && html.indexOf('>Find a match</button>') >= 0,
    'Find a match button');
  assert(html.indexOf('<h4>Friend code</h4>') >= 0, 'Friend code section');
  assert(html.indexOf('id="gm-join-code"') >= 0, 'friend code input');
  assert(html.indexOf('id="gm-join"') >= 0, 'Join button');
  assert(html.indexOf('Invites expire after 60 seconds.') >= 0, 'invite expiry note');
  assert(html.indexOf('one online game at a time') >= 0, 'one-game note');
});

test('lobby: created friend code is displayed', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(lobbyConfig({
    lobbyState: { signedIn: true, username: 'Cleveland', players: [], friendCode: 'ABCDEF' }
  }));
  assert(html.indexOf('id="gm-friend-code">ABCDEF<') >= 0, 'friend code shown');
});

test('lobby: NO reconnect selector or disconnect warning anywhere', () => {
  const NTHCard = freshCard();
  const card = NTHCard.renderHTML(lobbyConfig());
  const joiner = NTHCard.renderJoinerHTML({ hostUsername: 'Ada', wins: 1, losses: 2, secondsLeft: 60 });
  const decline = NTHCard.renderDeclineHTML({ username: 'Ada' });
  const css = NTHCard.renderCSS();
  [card, joiner, decline, css].forEach((out) => {
    assert(!/reconnect/i.test(out), 'no reconnect UI/copy');
    assert(!/disconnect/i.test(out), 'no disconnect warning');
    assert(!/you lose/i.test(out), 'no lose warning');
  });
});

/* --- 4. Visibility toggle ---------------------------------------------- */
test('visibility: toggle renders as a switch reflecting state', () => {
  const NTHCard = freshCard();
  const shown = NTHCard.renderHTML(lobbyConfig());
  assert(/id="gm-visibility"[^>]*role="switch"[^>]*aria-checked="true"/.test(shown) ||
    /role="switch"[^>]*aria-checked="true"/.test(shown), 'visible state aria-checked true');
  assert(shown.indexOf('Show me in the lobby') >= 0, 'toggle label');
  const hiddenCfg = lobbyConfig();
  hiddenCfg.lobbyState.visible = false;
  const hidden = NTHCard.renderHTML(hiddenCfg);
  assert(hidden.indexOf('aria-checked="false"') >= 0, 'hidden state aria-checked false');
  assert(hidden.indexOf('still invite players and find a match') >= 0,
    'hidden note: can still invite / find a match');
});

test('visibility: tapping the toggle fires onVisibilityChange and flips state', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const calls = [];
    const cfg = lobbyConfig();
    cfg.lobby.onVisibilityChange = (v) => calls.push(v);
    NTHCard.show(cfg);
    clickById(doc, 'gm-visibility');
    assert(calls.length === 1 && calls[0] === false, 'callback receives false (got ' + calls.join(',') + ')');
    assert(findById(doc.body, 'gm-visibility').getAttribute('aria-checked') === 'false',
      'switch reflects hidden');
    clickById(doc, 'gm-visibility');
    assert(calls.length === 2 && calls[1] === true, 'callback receives true on second tap');
    assert(findById(doc.body, 'gm-visibility').getAttribute('aria-checked') === 'true',
      'switch reflects visible again');
  });
});

/* --- 5. Invite flow + countdown ---------------------------------------- */
test('invite: tapping Invite calls onInvite with the player and starts the 60s countdown', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const invited = [];
    const cfg = lobbyConfig();
    cfg.lobby.onInvite = (p) => invited.push(p);
    NTHCard.show(cfg);
    const inviteBtns = findAll(doc.body, (el) =>
      (el.attributes.class || '').indexOf('gm-invite') >= 0 && el.textContent === 'Invite');
    assert(inviteBtns.length === 2, 'two enabled Invite buttons');
    inviteBtns[0].click();
    assert(invited.length === 1 && invited[0].username === 'Ada',
      'onInvite receives the tapped player');
    const countdown = findById(doc.body, 'gm-invite-countdown');
    assert(countdown && countdown.textContent === '1:00',
      'countdown starts at 1:00 (got ' + (countdown && countdown.textContent) + ')');
    assert(collectText(doc.body).indexOf('Invite sent to Ada') >= 0, 'invite banner names the player');
    const invitedBtn = findAll(doc.body, (el) =>
      (el.attributes.class || '').indexOf('gm-invited') >= 0)[0];
    assert(invitedBtn && invitedBtn.disabled, 'invited row button disabled while pending');
    assert(invitedBtn.textContent.indexOf('Invited') >= 0, 'invited row shows pending state');
  });
});

test('invite: countdown state renders from host-supplied secondsLeft', () => {
  const NTHCard = freshCard();
  const cfg = lobbyConfig();
  cfg.lobbyState.invite = { toId: 'u1', toUsername: 'Ada', secondsLeft: 47 };
  const html = NTHCard.renderHTML(cfg);
  assert(html.indexOf('id="gm-invite-countdown">0:47<') >= 0, 'countdown shows 0:47');
  assert(html.indexOf('Invited \u00B7 0:47') >= 0, 'row button shows the countdown');
});

test('invite: countdown ticks down and expiry re-enables inviting', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    let now = 1000000;
    const expired = [];
    const cfg = lobbyConfig();
    cfg.lobby.now = () => now;
    cfg.lobby.onInviteExpired = (inv) => expired.push(inv);
    cfg.lobbyState.invite = { toId: 'u1', toUsername: 'Ada', expiresAt: now + 60000 };
    NTHCard.show(cfg);
    now += 13000;
    const left = NTHCard._test.refreshCountdown(now);
    assert(left === 47, '47s left after 13s (got ' + left + ')');
    assert(findById(doc.body, 'gm-invite-countdown').textContent === '0:47', 'DOM countdown updated');
    now += 47000;
    NTHCard._test.refreshCountdown(now);
    assert(expired.length === 1, 'onInviteExpired fired once');
    assert(findById(doc.body, 'gm-invite-countdown') === null, 'banner gone after expiry');
    const inviteBtns = findAll(doc.body, (el) => el.textContent === 'Invite' && !el.disabled);
    assert(inviteBtns.length === 2, 'Invite buttons re-enabled after expiry');
    NTHCard.hide();
  });
});

test('invite: updateLobby replaces players and preserves typed friend code', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    NTHCard.show(lobbyConfig());
    findById(doc.body, 'gm-join-code').value = 'XYZ';
    const ok = NTHCard.updateLobby({
      players: [{ id: 'u9', username: 'Zoe', status: 'available', waitSeconds: 9, wins: 1, losses: 0 }]
    });
    assert(ok === true, 'updateLobby returns true');
    assert(collectText(doc.body).indexOf('Zoe') >= 0, 'new player row rendered');
    assert(collectText(doc.body).indexOf('Ada') < 0, 'old rows replaced');
    assert(findById(doc.body, 'gm-join-code').value === 'XYZ', 'typed friend code preserved');
  });
});

/* --- 6. Find a match / friend code wiring ------------------------------ */
test('find match: tap calls onFindMatch and shows searching state', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    let calls = 0;
    const cfg = lobbyConfig();
    cfg.lobby.onFindMatch = () => { calls++; };
    cfg.lobby.onCancelSearch = function () {};
    NTHCard.show(cfg);
    clickById(doc, 'gm-find-match');
    assert(calls === 1, 'onFindMatch called once');
    const btn = findById(doc.body, 'gm-find-match');
    assert(btn.disabled && btn.textContent.indexOf('Searching') >= 0, 'searching state shown');
    assert(findById(doc.body, 'gm-cancel-search'), 'cancel search offered');
    clickById(doc, 'gm-cancel-search');
    assert(!findById(doc.body, 'gm-find-match').disabled, 'cancel returns to Find a match');
  });
});

test('friend code: join validates 6 letters, then delegates upper-cased', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const joined = [];
    const cfg = lobbyConfig();
    cfg.lobby.onJoinCode = (code) => joined.push(code);
    NTHCard.show(cfg);
    findById(doc.body, 'gm-join-code').value = 'abc';
    clickById(doc, 'gm-join');
    assert(joined.length === 0, 'short code must not call onJoinCode');
    const err = findById(doc.body, 'gm-join-error');
    assert(err.hidden === false && err.textContent.indexOf('6 letters') >= 0,
      'inline error explains the 6-letter rule');
    findById(doc.body, 'gm-join-code').value = 'abcdef';
    clickById(doc, 'gm-join');
    assert(joined.length === 1 && joined[0] === 'ABCDEF', 'join delegates upper-cased code');
  });
});

test('friend code: create button renders only with the callback and delegates', () => {
  const NTHCard = freshCard();
  assert(NTHCard.renderHTML(lobbyConfig()).indexOf('gm-create-code') < 0,
    'no create button without onCreateFriendCode');
  withDoc(NTHCard, (doc) => {
    let calls = 0;
    const cfg = lobbyConfig();
    cfg.lobby.onCreateFriendCode = () => { calls++; };
    NTHCard.show(cfg);
    clickById(doc, 'gm-create-code');
    assert(calls === 1, 'onCreateFriendCode called');
  });
});

/* --- 7. Sign-in + username gate ---------------------------------------- */
test('sign-in: signed-out lobby shows sign-in; tap delegates and lobby opens', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    let signedIn = false;
    const cfg = lobbyConfig({
      lobbyState: { signedIn: false, players: [] }
    });
    cfg.lobby.isSignedIn = () => signedIn;
    cfg.lobby.signIn = () => { signedIn = true; };
    cfg.lobby.getState = () => ({
      signedIn: signedIn, username: 'Cleveland',
      players: [{ id: 'u1', username: 'Ada', status: 'available', waitSeconds: 3 }]
    });
    NTHCard.show(cfg);
    assert(findById(doc.body, 'gm-signin'), 'sign-in button while signed out');
    assert(findById(doc.body, 'gm-user-chip') === null, 'no chip while signed out');
    clickById(doc, 'gm-signin');
    assert(signedIn === true, 'signIn hook called');
    assert(findById(doc.body, 'gm-user-chip'), 'chip appears after sign-in');
    assert(collectText(doc.body).indexOf('Ada') >= 0, 'lobby rows appear after sign-in');
  });
});

test('username gate: claim panel renders, validates, and delegates', () => {
  const NTHCard = freshCard();
  const gateCfg = lobbyConfig({
    lobbyState: { signedIn: true, needsUsername: true, usernameSuggestion: 'Cleveland2', players: [] }
  });
  const html = NTHCard.renderHTML(gateCfg);
  assert(html.indexOf('id="gm-username-gate"') >= 0, 'claim panel renders');
  assert(html.indexOf('Choose a username to play online') >= 0, 'gate copy');
  assert(html.indexOf('value="Cleveland2"') >= 0, 'suggestion prefilled');
  assert(html.indexOf('gm-players') < 0, 'no lobby rows behind the gate');
  withDoc(NTHCard, (doc) => {
    const claimed = [];
    const cfg = lobbyConfig({
      lobbyState: { signedIn: true, needsUsername: true, players: [] }
    });
    cfg.lobby.onClaimUsername = (name) => claimed.push(name);
    NTHCard.show(cfg);
    findById(doc.body, 'gm-username-input').value = '1bad';
    clickById(doc, 'gm-claim-username');
    assert(claimed.length === 0, 'invalid username must not delegate');
    assert(collectText(doc.body).indexOf('3\u201320 characters') >= 0, 'inline validation message');
    findById(doc.body, 'gm-username-input').value = 'Cleveland2';
    clickById(doc, 'gm-claim-username');
    assert(claimed.length === 1 && claimed[0] === 'Cleveland2', 'valid username delegates');
  });
});

/* --- 8. Joiner screen --------------------------------------------------- */
test('joiner: renders host, record, Accept/Decline and expiry only', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderJoinerHTML({
    hostUsername: 'Ada', wins: 12, losses: 3, secondsLeft: 47
  });
  assert(html.indexOf('Ada invited you to play') >= 0, 'host named');
  assert(html.indexOf('12\u20133 W\u2013L') >= 0, 'host record shown');
  assert(html.indexOf('id="gm-joiner-accept"') >= 0 && html.indexOf('>Accept</button>') >= 0, 'Accept button');
  assert(html.indexOf('id="gm-joiner-decline"') >= 0 && html.indexOf('>Decline</button>') >= 0, 'Decline button');
  assert(html.indexOf('Invite expires in') >= 0, 'expiry shown');
  assert(html.indexOf('id="gm-joiner-countdown">0:47<') >= 0, 'expiry countdown value');
  assert(!/reconnect|disconnect|settings|undo|white|black/i.test(html.replace(/<svg[\s\S]*?<\/svg>/g, '')),
    'no reconnect/warning/settings/undo/colour rows');
  assert(html.indexOf('gm-player') < 0, 'no player rows on the joiner screen');
  assertThrows(() => NTHCard.renderJoinerHTML({}), 'hostUsername');
});

test('joiner: Accept and Decline delegate; decline returns to the lobby card', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const calls = [];
    NTHCard.show(lobbyConfig());
    NTHCard.showJoiner({
      hostUsername: 'Ada', wins: 12, losses: 3, secondsLeft: 60,
      onAccept: () => calls.push('accept'),
      onDecline: () => calls.push('decline')
    });
    assert(NTHCard._test.screen === 'joiner', 'joiner screen active');
    clickById(doc, 'gm-joiner-decline');
    assert(calls.join(',') === 'decline', 'onDecline called');
    assert(NTHCard._test.screen === 'card', 'decline returns to the card/lobby');
    assert(findById(doc.body, 'gm-panel-online'), 'lobby visible again');
    NTHCard.showJoiner({
      hostUsername: 'Ada', secondsLeft: 60,
      onAccept: () => calls.push('accept'),
      onDecline: () => calls.push('decline')
    });
    clickById(doc, 'gm-joiner-accept');
    assert(calls.join(',') === 'decline,accept', 'onAccept called');
    NTHCard.hide();
  });
});

test('joiner: incomingInvite in lobby state switches to the joiner screen', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const calls = [];
    const cfg = lobbyConfig();
    cfg.lobby.onAcceptInvite = () => calls.push('accept');
    cfg.lobby.onDeclineInvite = () => calls.push('decline');
    NTHCard.show(cfg);
    NTHCard.updateLobby({ incomingInvite: { hostUsername: 'Ben', wins: 4, losses: 9, secondsLeft: 60 } });
    assert(NTHCard._test.screen === 'joiner', 'joiner screen from state');
    assert(collectText(doc.body).indexOf('Ben invited you to play') >= 0, 'host shown');
    clickById(doc, 'gm-joiner-accept');
    assert(calls.join(',') === 'accept', 'state-driven accept delegates to lobby callback');
    NTHCard.updateLobby({ incomingInvite: null });
    assert(NTHCard._test.screen === 'card', 'clearing the invite returns to the card');
    NTHCard.hide();
  });
});

test('joiner: expiry disables Accept and fires onExpire once', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    let now = 2000000;
    const cfg = lobbyConfig();
    cfg.lobby.now = () => now;
    NTHCard.show(cfg);
    let expired = 0;
    NTHCard.showJoiner({
      hostUsername: 'Ada', expiresAt: now + 60000,
      onAccept: function () {}, onDecline: function () {},
      onExpire: () => { expired++; }
    });
    now += 30000;
    assert(NTHCard._test.refreshCountdown(now) === 30, '30s left halfway');
    assert(findById(doc.body, 'gm-joiner-countdown').textContent === '0:30', 'DOM updated');
    now += 30000;
    NTHCard._test.refreshCountdown(now);
    assert(expired === 1, 'onExpire fired');
    assert(findById(doc.body, 'gm-joiner-accept').disabled === true, 'Accept disabled after expiry');
    assert(!findById(doc.body, 'gm-joiner-decline').disabled, 'Decline still available to leave');
    NTHCard.hide();
  });
});

/* --- 9. Decline screen -------------------------------------------------- */
test('decline: renders "<user> declined your invite" + Find a match / Back to lobby', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderDeclineHTML({ username: 'Ada' });
  assert(html.indexOf('Ada declined your invite') >= 0, 'decline copy names the user');
  assert(html.indexOf('id="gm-decline-find"') >= 0 && html.indexOf('>Find a match</button>') >= 0,
    'Find a match button');
  assert(html.indexOf('id="gm-decline-back"') >= 0 && html.indexOf('>Back to lobby</button>') >= 0,
    'Back to lobby button');
  assertThrows(() => NTHCard.renderDeclineHTML({}), 'username');
});

test('decline: buttons delegate; Back to lobby returns to the card', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const calls = [];
    NTHCard.show(lobbyConfig());
    NTHCard.showDecline({
      username: 'Ada',
      onFindMatch: () => calls.push('find'),
      onBackToLobby: () => calls.push('back')
    });
    assert(NTHCard._test.screen === 'decline', 'decline screen active');
    clickById(doc, 'gm-decline-back');
    assert(calls.join(',') === 'back', 'onBackToLobby called');
    assert(NTHCard._test.screen === 'card', 'back returns to the card/lobby');
    assert(findById(doc.body, 'gm-panel-online'), 'lobby visible again');
    NTHCard.showDecline({
      username: 'Ada',
      onFindMatch: () => calls.push('find'),
      onBackToLobby: () => calls.push('back')
    });
    clickById(doc, 'gm-decline-find');
    assert(calls.join(',') === 'back,find', 'onFindMatch called');
    assert(NTHCard._test.screen === 'card', 'find returns to the card in searching state');
    assert(findById(doc.body, 'gm-find-match').disabled, 'searching state after decline Find a match');
    NTHCard.hide();
  });
});

/* --- 10. v1.0.0 invariants carried over -------------------------------- */
test('daily: show() renders nothing when isDaily() is true', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const shown = NTHCard.show(lobbyConfig({ isDaily: function () { return true; } }));
    assert(shown === false, 'show() returns false in daily mode');
    assert(doc.body.children.length === 0, 'no overlay appended in daily mode');
    assert(NTHCard.isShown() === false, 'isShown false in daily mode');
  });
});

test('wiring: Solo and Same start immediately; launch-once and postgame rules hold', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const calls = [];
    const cfg = lobbyConfig({
      onSolo: () => calls.push('solo'),
      onSame: () => calls.push('same')
    });
    assert(NTHCard.show(cfg) === true, 'first launch show renders');
    assert(NTHCard.show(cfg) === false, 'second launch show is a no-op');
    clickById(doc, 'gm-solo');
    assert(calls.join(',') === 'solo', 'Solo tap calls only onSolo');
    assert(NTHCard.isShown() === false, 'card hides after Solo');
    assert(NTHCard.show(lobbyConfig({
      context: 'postgame', onBack: () => calls.push('back'),
      onSame: () => calls.push('same')
    })) === true, 'postgame show renders after launch');
    clickById(doc, 'gm-same');
    assert(calls.join(',') === 'solo,same', 'Same tap calls only onSame');
    NTHCard.resetLaunch();
    assert(NTHCard.show(lobbyConfig()) === true, 'resetLaunch re-enables launch show');
    NTHCard.hide();
  });
});

test('wiring: deeplink and inline variants still work as in v1.0.0', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const calls = [];
    NTHCard.show(deeplinkConfig({ onOnline: () => calls.push('online') }));
    clickById(doc, 'gm-online');
    assert(calls.join(',') === 'online', 'deeplink Online calls onOnline');
    assert(NTHCard.isShown() === false, 'card hides on deeplink');
  });
  const NTHCard2 = freshCard();
  withDoc(NTHCard2, (doc) => {
    let signedIn = false;
    const cfg = deeplinkConfig({
      onlineVariant: 'inline',
      online: {
        isSignedIn: () => signedIn,
        signIn: () => { signedIn = true; },
        createRoom: function () {},
        joinRoom: function () {},
        getUserLabel: () => 'Ada'
      }
    });
    delete cfg.onOnline;
    NTHCard2.show(cfg);
    const panel = findById(doc.body, 'gm-panel-online');
    assert(panel.hidden === true, 'inline panel starts closed');
    clickById(doc, 'gm-online');
    assert(panel.hidden === false, 'Online tap opens inline panel');
    clickById(doc, 'gm-signin');
    assert(findById(doc.body, 'gm-online-lobby').hidden === false, 'inline lobby after sign-in');
    NTHCard2.hide();
  });
});

test('formatting: countdown, wait and record helpers', () => {
  const t = freshCard()._test;
  assert(t.formatCountdown(60) === '1:00', '60s -> 1:00');
  assert(t.formatCountdown(47) === '0:47', '47s -> 0:47');
  assert(t.formatCountdown(0) === '0:00', '0s -> 0:00');
  assert(t.formatWait(40) === 'waiting 40s', 'wait seconds');
  assert(t.formatWait(125) === 'waiting 2m', 'wait minutes');
  assert(t.formatWait(3900) === 'waiting 1h 5m', 'wait hours');
  assert(t.formatWait(null) === '', 'unknown wait omitted');
  assert(t.formatRecord({ wins: 12, losses: 3 }) === '12\u20133 W\u2013L', 'record format');
  assert(t.formatRecord(null) === '', 'unknown record omitted, never fabricated');
});

/* --- Summary ---------------------------------------------------------- */
console.log('---');
console.log(passed + '/' + (passed + failed) + ' tests passed');
if (failed > 0) {
  console.log('Failures:');
  failures.forEach((f) => console.log('  - ' + f));
  process.exit(1);
}
process.exit(0);
