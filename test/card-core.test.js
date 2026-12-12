/* NTH STAR global game mode card — Node unit tests for card-1.0.0.js.
 *
 * No browser, no network, no DOM in the real sense: the tests run
 * renderHTML/renderCSS as pure string builders, and drive show() with
 * a minimal in-file DOM shim (FakeDocument/FakeElement) that implements
 * exactly the DOM surface the module uses. Exit code 0 = all tests
 * passed; non-zero = at least one failure. Each test prints PASS / FAIL
 * on its own line so the parent can report per-test results.
 *
 * Live verification is NOT done here: a local build is not proof the
 * card works in a game. The module is unproven on a live game until
 * the Push Battle pilot.
 *
 * Run from this folder: node card-core.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const CARD_PATH = path.join(__dirname, '..', 'src', 'card-1.0.0.js');
const MOCKUP_PATH = path.join(__dirname, '..', '..', 'nth-star-website', 'mockups', 'sticker-logo.svg');
const CONFIG_PATH = path.join(__dirname, '..', 'generated', 'card-config.js');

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
function baseConfig(overrides) {
  const cfg = {
    gameId: 'push-battle',
    modes: {
      solo: { live: true },
      online: { live: true },
      same: { live: true }
    },
    onlineVariant: 'deeplink',
    onSolo: function () {},
    onOnline: function () {},
    onSame: function () {},
    isDaily: function () { return false; }
  };
  if (overrides) {
    Object.keys(overrides).forEach((k) => { cfg[k] = overrides[k]; });
  }
  return cfg;
}

function inlineConfig(overrides) {
  const cfg = baseConfig({
    onlineVariant: 'inline',
    online: {
      isSignedIn: function () { return false; },
      signIn: function () {},
      createRoom: function () {},
      joinRoom: function () {},
      getUserLabel: function () { return 'friend'; }
    }
  });
  delete cfg.onOnline;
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

/* --- 1. Config validation -------------------------------------------- */
test('validation: missing config throws', () => {
  const NTHCard = freshCard();
  assertThrows(() => NTHCard.show(), 'config must be an object');
  assertThrows(() => NTHCard.show(null), 'config must be an object');
  assertThrows(() => NTHCard.show('tap-tap'), 'config must be an object');
});

test('validation: gameId must be a non-empty string', () => {
  const NTHCard = freshCard();
  assertThrows(() => NTHCard.show(baseConfig({ gameId: '' })), 'gameId');
  assertThrows(() => NTHCard.show(baseConfig({ gameId: 42 })), 'gameId');
  const cfg = baseConfig();
  delete cfg.gameId;
  assertThrows(() => NTHCard.show(cfg), 'gameId');
});

test('validation: modes must carry all three keys with boolean live', () => {
  const NTHCard = freshCard();
  assertThrows(() => NTHCard.show(baseConfig({ modes: { solo: { live: true } } })), 'modes.online');
  assertThrows(() => NTHCard.show(baseConfig({
    modes: { solo: { live: true }, online: { live: 'yes' }, same: { live: true } }
  })), 'modes.online.live');
  assertThrows(() => NTHCard.show(baseConfig({
    modes: { solo: { live: true }, online: { live: false }, same: { live: true, sub: 7 } }
  })), 'modes.same.sub');
});

test('validation: live mode without its hook throws', () => {
  const NTHCard = freshCard();
  const noSolo = baseConfig();
  delete noSolo.onSolo;
  assertThrows(() => NTHCard.show(noSolo), 'onSolo');
  const noSame = baseConfig();
  delete noSame.onSame;
  assertThrows(() => NTHCard.show(noSame), 'onSame');
  const noOnline = baseConfig();
  delete noOnline.onOnline;
  assertThrows(() => NTHCard.show(noOnline), 'onOnline');
});

test('validation: online live needs inline or deeplink variant', () => {
  const NTHCard = freshCard();
  const cfg = baseConfig();
  delete cfg.onlineVariant;
  assertThrows(() => NTHCard.show(cfg), 'onlineVariant');
  assertThrows(() => NTHCard.show(baseConfig({ onlineVariant: 'popup' })), 'onlineVariant');
  assertThrows(() => NTHCard.show(baseConfig({ onlineVariant: 'disabled' })), 'onlineVariant');
});

test('validation: inline variant needs the full online object', () => {
  const NTHCard = freshCard();
  const cfg = inlineConfig();
  delete cfg.online;
  assertThrows(() => NTHCard.show(cfg), 'config.online must be an object');
  ['isSignedIn', 'signIn', 'createRoom', 'joinRoom', 'getUserLabel'].forEach((fnName) => {
    const bad = inlineConfig();
    delete bad.online[fnName];
    assertThrows(() => NTHCard.show(bad), 'config.online.' + fnName);
  });
});

test('validation: postgame needs onBack, context must be launch/postgame', () => {
  const NTHCard = freshCard();
  assertThrows(() => NTHCard.show(baseConfig({ context: 'postgame' })), 'onBack');
  assertThrows(() => NTHCard.show(baseConfig({ context: 'middle' })), 'context');
  assertThrows(() => NTHCard.show(baseConfig({ isDaily: 'yes' })), 'isDaily');
});

test('validation: disabled online tolerates a missing onOnline hook', () => {
  const NTHCard = freshCard();
  const cfg = baseConfig({
    modes: { solo: { live: true }, online: { live: false }, same: { live: true } },
    onlineVariant: 'disabled'
  });
  delete cfg.onOnline;
  const html = NTHCard.renderHTML(cfg);
  assert(html.indexOf('id="gm-online"') >= 0, 'disabled Online button still renders');
});

/* --- 2. Rendered output (pure string builders) ----------------------- */
test('render: tagline exactly once, no heading, no note, no How-to', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(baseConfig());
  assert(countSub(html, 'Choose how to play.') === 1, 'tagline must appear exactly once (got ' + countSub(html, 'Choose how to play.') + ')');
  assert(countSub(html, 'Select game mode') === 0, '"Select game mode" must appear 0 times');
  assert(html.indexOf('<h1') < 0 && html.indexOf('<h2') < 0, 'no heading element on the card');
  assert(html.indexOf('How to Play') < 0, 'no "How to Play" text on the card');
  assert(html.indexOf('modeHowto') < 0, 'no #modeHowto button');
});

test('render: three mode buttons with frozen ids and labels', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(baseConfig());
  ['gm-solo', 'gm-online', 'gm-same'].forEach((id) => {
    assert(countSub(html, 'id="' + id + '"') === 1, id + ' must appear exactly once');
  });
  assert(html.indexOf('<strong>Solo</strong>') >= 0, 'Solo label');
  assert(html.indexOf('<strong>Online</strong>') >= 0, 'Online label');
  assert(html.indexOf('<strong>Same device</strong>') >= 0, 'Same device label');
  assert(countSub(html, 'class="gm-mode"') === 3, 'exactly three mode buttons');
});

test('render: disabled buttons carry the frozen gm-state span', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(baseConfig({
    modes: { solo: { live: true }, online: { live: false }, same: { live: false } },
    onlineVariant: 'disabled'
  }));
  assert(countSub(html, '<span class="gm-state">Not available for this game</span>') === 2,
    'gm-state span on exactly the two disabled buttons');
  assert(html.indexOf('id="gm-online" type="button" disabled') >= 0 ||
    /id="gm-online"[^>]*disabled/.test(html), 'Online button carries the disabled attribute');
  assert(/id="gm-same"[^>]*disabled/.test(html), 'Same button carries the disabled attribute');
  assert(!/id="gm-solo"[^>]*disabled/.test(html), 'live Solo button is not disabled');
  assert(html.indexOf('Not available for this game') >= 0, 'disabled label text present');
});

test('render: all-live card has no gm-state span', () => {
  const NTHCard = freshCard();
  const html = NTHCard.renderHTML(baseConfig());
  assert(countSub(html, 'gm-state') === 0, 'no gm-state span when every mode is live');
  assert(countSub(html, 'disabled') === 0, 'no disabled attribute when every mode is live');
});

test('render: logo artwork is byte-identical to the mockup', () => {
  const NTHCard = freshCard();
  const mockup = fs.readFileSync(MOCKUP_PATH, 'utf8').replace(/\n$/, '');
  assert(NTHCard._test.LOGO_SVG === mockup, 'embedded logo must equal the mockup file bytes');
  const artOf = (svg) => {
    const m = svg.match(/<svg[^>]*>([\s\S]*)<\/svg>/);
    return m ? m[1] : null;
  };
  assert(artOf(NTHCard._test.LOGO_SVG) === artOf(mockup), 'logo artwork (inside the svg tag) must match the mockup');
  const html = NTHCard.renderHTML(baseConfig());
  assert(html.indexOf('Cleveland Bennett') >= 0, 'logo text present in rendered card');
  assert(countSub(html, 'width:230px') === 0, 'logo width comes from CSS, not an inline width on the svg');
});

test('render: colours exact, no gradients, no new colours', () => {
  const NTHCard = freshCard();
  const css = NTHCard.renderCSS();
  const html = NTHCard.renderHTML(baseConfig());
  ['#3B2A8F', '#7B68D9', '#FFC93C', '#FAF9F6', '#E8E8E8', '#888888', '#D9D9D9'].forEach((c) => {
    assert(css.indexOf(c) >= 0, 'CSS must contain frozen colour ' + c);
  });
  assert(css.indexOf('linear-gradient') < 0 && css.indexOf('radial-gradient') < 0, 'no gradients in card CSS');
  assert(!/#gm-(solo|online|same):disabled\s*\{[^}]*#C9C4E8/.test(css), 'disabled rule must not use lavender');
  /* #C9C4E8 also appears inside the sticker logo artwork (its outline
   * strokes) — that is the frozen logo, not a button colour. Strip the
   * SVG and assert nothing else in the markup uses lavender. */
  const withoutLogo = html.replace(/<svg[\s\S]*?<\/svg>/, '');
  assert(withoutLogo.indexOf('#C9C4E8') < 0, 'no lavender outside the logo in rendered card HTML');
});

test('render: layout rules — 10px gap, 400px panel, sticky bar, no-overflow guards', () => {
  const NTHCard = freshCard();
  const css = NTHCard.renderCSS();
  assert(css.indexOf('.gm-modes{display:flex;flex-direction:column;gap:10px}') >= 0, 'modes stack with gap 10px');
  assert(css.indexOf('width:min(400px,100%)') >= 0, 'panel width min(400px,100%)');
  assert(css.indexOf('max-height:85dvh') >= 0, 'panel max-height 85dvh');
  assert(css.indexOf('box-sizing:border-box') >= 0, 'border-box guards against horizontal overflow');
  assert(css.indexOf('.gm-stickybar{position:sticky;bottom:0') >= 0, 'sticky action bar rule present');
  assert(css.indexOf('overflow:auto') >= 0, 'panel scrolls instead of overflowing');
});

test('render: disabled grey is declared on the mode-button IDs (Xact lesson)', () => {
  const NTHCard = freshCard();
  const css = NTHCard.renderCSS();
  ['#gm-solo:disabled', '#gm-online:disabled', '#gm-same:disabled'].forEach((sel) => {
    assert(css.indexOf(sel) >= 0, 'CSS must declare the disabled grey on ' + sel);
  });
  const m = css.match(/#nthcard-overlay #gm-solo:disabled[^{]*\{([^}]*)\}/);
  assert(m && m[1].indexOf('#E8E8E8') >= 0, 'ID disabled rule must set background #E8E8E8');
  assert(css.indexOf('.gm-mode:disabled') >= 0, 'class disabled rule also present (Simp Math pattern)');
});

test('render: postgame shows the back button, launch hides it', () => {
  const NTHCard = freshCard();
  const launchHtml = NTHCard.renderHTML(baseConfig());
  const postHtml = NTHCard.renderHTML(baseConfig({ context: 'postgame', onBack: function () {} }));
  assert(launchHtml.indexOf('id="gm-back"') >= 0, 'back button exists at launch');
  assert(/id="gm-back"[^>]*hidden/.test(launchHtml), 'back button hidden at launch');
  assert(!/id="gm-back"[^>]*hidden/.test(postHtml), 'back button visible postgame');
  assert(postHtml.indexOf('Back to the finished game') >= 0, 'back button label present postgame');
});

/* --- 3. Daily exclusion ----------------------------------------------- */
test('daily: show() renders nothing when isDaily() is true', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const before = doc.body.children.length;
    const shown = NTHCard.show(baseConfig({ isDaily: function () { return true; } }));
    assert(shown === false, 'show() must return false in daily mode');
    assert(doc.body.children.length === before, 'no overlay appended in daily mode');
    assert(NTHCard.isShown() === false, 'isShown() false in daily mode');
  });
});

test('daily: show() renders when isDaily() is false', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const shown = NTHCard.show(baseConfig({ isDaily: function () { return false; } }));
    assert(shown === true, 'show() must return true in standalone mode');
    assert(NTHCard.isShown() === true, 'isShown() true after show()');
    assert(doc.body.children.length === 1, 'exactly one overlay appended');
  });
});

/* --- 4. Mode-callback wiring (DOM shim) -------------------------------- */
function clickById(doc, id) {
  const el = findById(doc.body, id);
  assert(el, 'element #' + id + ' must exist');
  el.click();
  return el;
}

test('wiring: Solo tap calls only onSolo and hides the card', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const calls = [];
    NTHCard.show(baseConfig({
      onSolo: () => calls.push('solo'),
      onOnline: () => calls.push('online'),
      onSame: () => calls.push('same')
    }));
    clickById(doc, 'gm-solo');
    assert(calls.length === 1 && calls[0] === 'solo', 'Solo tap must call exactly onSolo (got: ' + calls.join(',') + ')');
    assert(NTHCard.isShown() === false, 'card hides after Solo tap');
  });
});

test('wiring: Same tap calls only onSame', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const calls = [];
    NTHCard.show(baseConfig({
      onSolo: () => calls.push('solo'),
      onOnline: () => calls.push('online'),
      onSame: () => calls.push('same')
    }));
    clickById(doc, 'gm-same');
    assert(calls.length === 1 && calls[0] === 'same', 'Same tap must call exactly onSame (got: ' + calls.join(',') + ')');
  });
});

test('wiring: deeplink Online tap calls only onOnline', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const calls = [];
    NTHCard.show(baseConfig({
      onSolo: () => calls.push('solo'),
      onOnline: () => calls.push('online'),
      onSame: () => calls.push('same')
    }));
    clickById(doc, 'gm-online');
    assert(calls.length === 1 && calls[0] === 'online', 'Online tap must call exactly onOnline (got: ' + calls.join(',') + ')');
    assert(NTHCard.isShown() === false, 'card hides after Online tap (deep-link hands over)');
  });
});

test('wiring: disabled button click calls nothing', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const calls = [];
    NTHCard.show(baseConfig({
      modes: { solo: { live: true }, online: { live: false }, same: { live: false } },
      onlineVariant: 'disabled',
      onSolo: () => calls.push('solo'),
      onSame: () => calls.push('same')
    }));
    const onlineBtn = findById(doc.body, 'gm-online');
    assert(onlineBtn.disabled === true, 'Online button must be disabled');
    onlineBtn.click();
    const sameBtn = findById(doc.body, 'gm-same');
    sameBtn.click();
    assert(calls.length === 0, 'disabled taps must call no hook (got: ' + calls.join(',') + ')');
    assert(NTHCard.isShown() === true, 'card stays shown after disabled taps');
  });
});

test('wiring: launch-once flag, postgame override, resetLaunch', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const cfg = baseConfig();
    assert(NTHCard.show(cfg) === true, 'first launch show renders');
    assert(NTHCard.show(cfg) === false, 'second launch show is a no-op');
    assert(NTHCard.show(baseConfig({ context: 'postgame', onBack: function () {} })) === true,
      'postgame show still renders after launch');
    NTHCard.hide();
    NTHCard.resetLaunch();
    assert(NTHCard.show(cfg) === true, 'resetLaunch re-enables the launch show');
  });
});

test('wiring: postgame back button calls onBack and hides the card', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const calls = [];
    NTHCard.show(baseConfig({ context: 'postgame', onBack: () => calls.push('back') }));
    clickById(doc, 'gm-back');
    assert(calls.length === 1 && calls[0] === 'back', 'back tap must call exactly onBack');
    assert(NTHCard.isShown() === false, 'card hides after back tap');
  });
});

test('wiring: hide() hides the card without clearing the launch flag', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    NTHCard.show(baseConfig());
    assert(NTHCard.isShown() === true, 'shown after show()');
    NTHCard.hide();
    assert(NTHCard.isShown() === false, 'hidden after hide()');
    assert(NTHCard.show(baseConfig()) === false, 'launch flag still set after hide()');
    assert(NTHCard._test.launchShown === true, 'launchShown still true');
  });
});

test('wiring: inline panel toggles, signs in, creates and joins', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    let signedIn = false;
    const calls = [];
    const cfg = inlineConfig({
      online: {
        isSignedIn: () => signedIn,
        signIn: () => { signedIn = true; },
        createRoom: () => calls.push('create'),
        joinRoom: (code) => calls.push('join:' + code),
        getUserLabel: () => 'Ada'
      }
    });
    NTHCard.show(cfg);
    const panel = findById(doc.body, 'gm-panel-online');
    assert(panel.hidden === true, 'inline panel starts closed');
    clickById(doc, 'gm-online');
    assert(panel.hidden === false, 'Online tap opens the inline panel');
    assert(findById(doc.body, 'gm-online-signin').hidden === false, 'sign-in block visible while signed out');
    assert(findById(doc.body, 'gm-online-lobby').hidden === true, 'lobby hidden while signed out');
    clickById(doc, 'gm-signin');
    assert(signedIn === true, 'sign-in hook called');
    assert(findById(doc.body, 'gm-online-signin').hidden === true, 'sign-in block hides after sign-in');
    assert(findById(doc.body, 'gm-online-lobby').hidden === false, 'lobby shows after sign-in');
    assert(findById(doc.body, 'gm-online-status').textContent.indexOf('Ada') >= 0,
      'status line names the signed-in user');
    clickById(doc, 'gm-create');
    assert(calls.indexOf('create') >= 0, 'Create button delegates to createRoom');
    const input = findById(doc.body, 'gm-join-code');
    input.value = 'abcdef';
    clickById(doc, 'gm-join');
    assert(calls.indexOf('join:ABCDEF') >= 0, 'Join delegates with the upper-cased code (got: ' + calls.join(',') + ')');
    clickById(doc, 'gm-online');
    assert(panel.hidden === true, 'second Online tap closes the inline panel');
  });
});

test('wiring: inline join rejects a short code and calls nothing', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    const calls = [];
    const cfg = inlineConfig({
      online: {
        isSignedIn: () => true,
        signIn: () => {},
        createRoom: () => {},
        joinRoom: (code) => calls.push(code),
        getUserLabel: () => 'friend'
      }
    });
    NTHCard.show(cfg);
    clickById(doc, 'gm-online');
    const input = findById(doc.body, 'gm-join-code');
    input.value = 'abc';
    clickById(doc, 'gm-join');
    assert(calls.length === 0, 'short code must not call joinRoom');
    assert(findById(doc.body, 'gm-online-status').textContent.indexOf('6 letters') >= 0,
      'status line explains the 6-letter rule');
  });
});

test('wiring: show() without a document throws a clear error', () => {
  const NTHCard = freshCard();
  const prev = global.document;
  if (prev !== undefined) { delete global.document; }
  try {
    assertThrows(() => NTHCard.show(baseConfig()), 'no document');
  } finally {
    if (prev !== undefined) { global.document = prev; }
  }
});

test('wiring: style element is injected once and carries the frozen CSS', () => {
  const NTHCard = freshCard();
  withDoc(NTHCard, (doc) => {
    NTHCard.show(baseConfig());
    const style = doc.getElementById('nthcard-style');
    assert(style, 'style element must be injected');
    assert(style.textContent.indexOf('#3B2A8F') >= 0, 'injected style carries the frozen colours');
    NTHCard.hide();
    NTHCard.resetLaunch();
    NTHCard.show(baseConfig());
    let count = 0;
    const walk = (n) => {
      if (n.id === 'nthcard-style') { count++; }
      (n.children || []).forEach(walk);
    };
    walk(doc.head);
    assert(count === 1, 'style element must be injected exactly once');
  });
});

/* --- 5. Generated config matches the frozen live states ---------------- */
test('generated config: the three frozen card games match CARD-SPEC §2', () => {
  const cfg = require(CONFIG_PATH);
  const c = cfg.NTH_CARD_CONFIG || cfg;
  assert(c['tap-tap'], 'tap-tap must be in the generated config');
  assert(c['tap-tap'].modes.solo.live === true, 'tap-tap Solo live');
  assert(c['tap-tap'].modes.online.live === true, 'tap-tap Online live');
  assert(c['tap-tap'].modes.same.live === true, 'tap-tap Same device live');
  assert(c['tap-tap'].onlineVariant === 'inline', 'tap-tap onlineVariant inline (Tap TaP panel)');
  assert(c['tic-tac-triumph'].modes.solo.live === true, 'ttt Solo live');
  assert(c['tic-tac-triumph'].modes.online.live === true, 'ttt Online live');
  assert(c['tic-tac-triumph'].modes.same.live === false, 'ttt Same device disabled');
  assert(c['tic-tac-triumph'].onlineVariant === 'deeplink', 'ttt onlineVariant deeplink (Settings lobby)');
  assert(c['simp-math'].modes.solo.live === true, 'simp-math Solo live');
  assert(c['simp-math'].modes.online.live === false, 'simp-math Online disabled');
  assert(c['simp-math'].modes.same.live === false, 'simp-math Same device disabled');
  assert(c['simp-math'].onlineVariant === 'disabled', 'simp-math onlineVariant disabled');
});

test('generated config: no game invents a live mode without evidence', () => {
  const cfg = require(CONFIG_PATH);
  const c = cfg.NTH_CARD_CONFIG || cfg;
  Object.keys(c).forEach((slug) => {
    if (slug.charAt(0) === '_') { return; } /* _meta rides on the map; it is not a game */
    const entry = c[slug];
    ['solo', 'online', 'same'].forEach((mode) => {
      assert(entry.modes[mode].live === true || entry.modes[mode].live === false,
        slug + ' modes.' + mode + '.live must be boolean');
    });
    if (entry.modes.online.live === false) {
      assert(entry.onlineVariant === 'disabled',
        slug + ': online disabled must have variant "disabled"');
    } else {
      assert(entry.onlineVariant === 'inline' || entry.onlineVariant === 'deeplink',
        slug + ': online live must have variant inline/deeplink');
    }
    assert(typeof entry.evidence === 'string' && entry.evidence.length > 0,
      slug + ': every entry must name its evidence');
  });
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
