/* NTH STAR global game mode card — shared module v1.0.0 (2026-12-01).
 *
 * ONE card for every game. A game adds one <script> tag and calls
 *   NTHCard.show({ gameId, modes, onlineVariant, onSolo, onOnline, onSame, ... })
 * The module renders the frozen card (CARD-SPEC.md, frozen 2026-11-27 from
 * the three live builds) and calls back into the game. It never implements
 * game logic: Solo/Same just call the game's hooks; Online either toggles
 * an inline panel that delegates to the game's existing sign-in /
 * create / join functions, or deep-links via onOnline() to the game's
 * existing lobby. The module NEVER rebuilds a lobby and NEVER hooks
 * newGame() or any game start function.
 *
 * Baseline: Tap TaP PR #3 file
 *   ~/workspace/global-game-mode-taptap-tweaks/index.html
 * (168,736 bytes) — the only live build with all three modes live.
 * Generalised from it, with the frozen differences from the other two
 * verified builds folded in:
 *   - Simp Math (Solo live, Online+Same disabled): the frozen disabled
 *     markup <span class="gm-state">Not available for this game</span>
 *     and the frozen disabled grey #E8E8E8/#888888/#D9D9D9.
 *   - Tic Tac Triumph (Solo+Online live, Same disabled): the deep-link
 *     Online variant, the postgame context with the
 *     "← Back to the finished game" button, and the launch-only session
 *     flag (gmSeen).
 * Frozen divergences resolved here: D4 grey wins over TTT's lavender;
 * D5 gm-state span wins over TTT's sub-line text; D10 Solo tap starts
 * immediately (PR #3), no Solo panel, no level picker, no Start button.
 *
 * The sticker logo artwork below is byte-identical to
 * ~/workspace/nth-star-website/mockups/sticker-logo.svg (4,368 bytes
 * on disk = 4,367 content bytes + trailing newline). Never redraw,
 * recolour, crop, or re-show a superseded mockup. Only the opening
 * <svg> tag attributes differ from Tap TaP's copy (D9, cosmetic).
 *
 * React consumers — HOOK PLACEMENT (frozen, CARD-SPEC §1.3): place
 * every hook above any screen-decision early return. A hook placed
 * after an early return blanks the screen with a React hook-order
 * error (Regicide went blank live on the picker rollout for this).
 * The module itself is framework-free and holds no React state.
 *
 * Daily exclusion (frozen, CARD-SPEC §1.5): the card is standalone-only
 * and never appears in daily mode. Two lines of defence: (1) the game
 * gates daily itself and never calls show() in daily mode; (2) the
 * module renders nothing when config.isDaily() returns true.
 *
 * Do-not-touch (frozen, CARD-SPEC §1.6): the module never touches the
 * tutorial modal, the How to Play overlay, or the end-of-game summary
 * popup. Post-game Change mode is the GAME's button on its own popup;
 * the game calls NTHCard.show({context:'postgame'}) — and must cancel
 * its auto-launch countdown and leave its online room FIRST (TTT
 * lesson: local flags cleared BEFORE leaveRoom()).
 *
 * Versioning: this file is immutable once released (kit rule 1). A fix
 * ships as a NEW versioned file (card-1.1.0.js), never as an edit here.
 * Games pin a version; there is no `latest` alias in production.
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0';

  /* Sticker logo, byte-identical artwork to the mockup. Injected from
   * the mockup file at build time — do not hand-edit this string. */
  var LOGO_SVG = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 550 290\" width=\"550\" height=\"290\" role=\"img\" aria-label=\"NTH Star logo\">\n  <g transform=\"translate(0,30) rotate(-4 275 100)\">\n    <g transform=\"translate(4,7)\" opacity=\"0.18\" fill=\"none\" stroke=\"#000000\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <path d=\"M143 81V31L205 81V31M244 31H306M275 31V81M345 31V81M407 31V81M345 56H407\" stroke-width=\"50\" />\n      <path d=\"M174 124C172 111 146 111 146 127C146 141 174 136 174 152C174 166 148 166 144 156M209 115H243M226 115V165M373 165V115H391C410 115 410 142 391 142H373M389 142L407 165\" stroke-width=\"50\" />\n      <polygon points=\"0,-40 11.17,-15.37 38.04,-12.36 18.07,5.87 23.51,32.36 0,19 -23.51,32.36 -18.07,5.87 -38.04,-12.36 -11.17,-15.37\" transform=\"translate(308,140)\" stroke-width=\"50\" />\n      <rect x=\"150\" y=\"186\" width=\"250\" height=\"46\" rx=\"23\" stroke-width=\"50\" />\n    </g>\n    <g fill=\"none\" stroke=\"#C9C4E8\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <path d=\"M143 81V31L205 81V31M244 31H306M275 31V81M345 31V81M407 31V81M345 56H407\" stroke-width=\"51\" />\n      <path d=\"M174 124C172 111 146 111 146 127C146 141 174 136 174 152C174 166 148 166 144 156M209 115H243M226 115V165M373 165V115H391C410 115 410 142 391 142H373M389 142L407 165\" stroke-width=\"51\" />\n      <polygon points=\"0,-40 11.17,-15.37 38.04,-12.36 18.07,5.87 23.51,32.36 0,19 -23.51,32.36 -18.07,5.87 -38.04,-12.36 -11.17,-15.37\" transform=\"translate(308,140)\" stroke-width=\"51\" />\n      <rect x=\"147.5\" y=\"183.5\" width=\"255\" height=\"51\" rx=\"25.5\" stroke-width=\"51\" />\n    </g>\n    <g fill=\"none\" stroke=\"#FFFFFF\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n      <path d=\"M143 81V31L205 81V31M244 31H306M275 31V81M345 31V81M407 31V81M345 56H407\" stroke-width=\"46\" />\n      <path d=\"M174 124C172 111 146 111 146 127C146 141 174 136 174 152C174 166 148 166 144 156M209 115H243M226 115V165M373 165V115H391C410 115 410 142 391 142H373M389 142L407 165\" stroke-width=\"46\" />\n      <polygon points=\"0,-40 11.17,-15.37 38.04,-12.36 18.07,5.87 23.51,32.36 0,19 -23.51,32.36 -18.07,5.87 -38.04,-12.36 -11.17,-15.37\" transform=\"translate(308,140)\" stroke-width=\"46\" />\n      <rect x=\"150\" y=\"186\" width=\"250\" height=\"46\" rx=\"23\" stroke-width=\"46\" />\n    </g>\n    <path d=\"M143 81V31L205 81V31M244 31H306M275 31V81M345 31V81M407 31V81M345 56H407\" fill=\"none\" stroke=\"#7B68D9\" stroke-width=\"18\" stroke-linecap=\"round\" stroke-linejoin=\"round\" />\n    <path d=\"M174 124C172 111 146 111 146 127C146 141 174 136 174 152C174 166 148 166 144 156M209 115H243M226 115V165M373 165V115H391C410 115 410 142 391 142H373M389 142L407 165\" fill=\"none\" stroke=\"#3B2A8F\" stroke-width=\"18\" stroke-linecap=\"round\" stroke-linejoin=\"round\" />\n    <g fill=\"#FFFFFF\">\n      <circle cx=\"144\" cy=\"62\" r=\"3.2\" /><circle cx=\"205\" cy=\"45\" r=\"2.4\" /><circle cx=\"173\" cy=\"57\" r=\"2.8\" />\n      <circle cx=\"258\" cy=\"32\" r=\"2.6\" /><circle cx=\"276\" cy=\"67\" r=\"3.4\" /><circle cx=\"297\" cy=\"30\" r=\"1.8\" />\n      <circle cx=\"345\" cy=\"41\" r=\"2.6\" /><circle cx=\"407\" cy=\"72\" r=\"3\" /><circle cx=\"377\" cy=\"57\" r=\"2.2\" />\n      <circle cx=\"408\" cy=\"39\" r=\"1.8\" /><circle cx=\"159\" cy=\"115\" r=\"2.4\" /><circle cx=\"161\" cy=\"139\" r=\"2.8\" />\n      <circle cx=\"159\" cy=\"163\" r=\"2.6\" /><circle cx=\"216\" cy=\"116\" r=\"2.4\" /><circle cx=\"226\" cy=\"148\" r=\"3.2\" />\n      <circle cx=\"373\" cy=\"130\" r=\"2.8\" /><circle cx=\"374\" cy=\"156\" r=\"2\" /><circle cx=\"405\" cy=\"128\" r=\"2.4\" />\n      <circle cx=\"398\" cy=\"153\" r=\"2.6\" />\n    </g>\n    <g transform=\"translate(308,140)\">\n      <clipPath id=\"nthstar-clip\">\n        <polygon points=\"0,-40 11.17,-15.37 38.04,-12.36 18.07,5.87 23.51,32.36 0,19 -23.51,32.36 -18.07,5.87 -38.04,-12.36 -11.17,-15.37\" />\n      </clipPath>\n      <polygon points=\"0,-40 11.17,-15.37 38.04,-12.36 18.07,5.87 23.51,32.36 0,19 -23.51,32.36 -18.07,5.87 -38.04,-12.36 -11.17,-15.37\" fill=\"#FFC93C\" stroke=\"#FFC93C\" stroke-width=\"8\" stroke-linejoin=\"round\" />\n      <g clip-path=\"url(#nthstar-clip)\">\n        <polygon points=\"0,-40 -11.17,-15.37 -38.04,-12.36 -18.07,5.87 -23.51,32.36 0,19\" fill=\"#E5A100\" />\n      </g>\n      <ellipse cx=\"14\" cy=\"-14\" rx=\"5\" ry=\"3\" transform=\"rotate(-35 14 -14)\" fill=\"#FFFFFF\" opacity=\"0.6\" />\n    </g>\n    <text x=\"275\" y=\"216\" text-anchor=\"middle\" font-family=\"sans-serif\" font-size=\"22\" font-weight=\"500\" letter-spacing=\"1.5\" fill=\"#3B2A8F\">Cleveland Bennett</text>\n  </g>\n</svg>";

  var TAGLINE = 'Choose how to play.';
  var DISABLED_LABEL = 'Not available for this game';
  var BACK_LABEL = '\u2190 Back to the finished game';

  var DEFAULT_SUBS = {
    solo: 'Play alone \u2014 you vs the AI',
    online: 'Play with others online',
    same: 'Pass and play on this device'
  };

  var MODE_ORDER = ['solo', 'online', 'same'];
  var MODE_IDS = { solo: 'gm-solo', online: 'gm-online', same: 'gm-same' };
  var MODE_LABELS = { solo: 'Solo', online: 'Online', same: 'Same device' };

  /* Session state. _launchShown is the launch-only session flag
   * (TTT gmSeen, same pattern as a tutorial-seen flag). */
  var _launchShown = false;
  var _shown = false;
  var _overlay = null;
  var _current = null; /* { cfg, refs } of the visible card, if any */

  /* ------------------------------------------------------------------ */
  /* Config validation — fail loudly with a named error, never render   */
  /* a dead or half-wired button.                                       */
  /* ------------------------------------------------------------------ */
  function _fail(msg) { throw new TypeError('NTHCard: ' + msg); }

  function _isFn(v) { return typeof v === 'function'; }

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
      modes[key] = { live: m.live, sub: m.sub !== undefined ? m.sub : DEFAULT_SUBS[key] };
    });
    var variant = cfg.onlineVariant;
    if (modes.online.live) {
      if (variant !== 'inline' && variant !== 'deeplink') {
        _fail('config.onlineVariant must be "inline" or "deeplink" when modes.online.live is true');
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
      isDaily: cfg.isDaily || null,
      context: context,
      onBack: cfg.onBack || null
    };
  }

  /* ------------------------------------------------------------------ */
  /* Frozen CSS. Merged from the three verified builds, Tap TaP first   */
  /* (baseline), Simp Math's tagline/logo/disabled rules, TTT's        */
  /* flex-column gap and gm-back rule. Scoped under #nthcard-overlay   */
  /* so the module never leaks styles into the game.                    */
  /*                                                                    */
  /* XACT LESSON (frozen): the disabled grey MUST be declared on the   */
  /* mode-button IDs too, not just the .gm-mode:disabled class —       */
  /* per-mode ID backgrounds otherwise beat the class grey and a       */
  /* disabled button renders in colour. The rule below lists the       */
  /* class AND all three IDs.                                           */
  /* ------------------------------------------------------------------ */
  var CSS_LINES = [
    '#nthcard-overlay{position:fixed;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(35,21,7,.85);box-sizing:border-box}',
    '#nthcard-overlay[hidden]{display:none}',
    '#nthcard-overlay,#nthcard-overlay *{box-sizing:border-box}',
    '#nthcard-overlay .nthcard-panel{background:#FAF9F6;border:3px solid #3B2A8F;border-radius:12px;padding:16px;width:min(400px,100%);max-height:85vh;max-height:85dvh;overflow:auto}',
    '#nthcard-overlay .gm-logo svg{display:block;margin:0 auto 8px;width:230px;max-width:100%;height:auto}',
    '#nthcard-overlay .gm-tagline{margin:6px 0 14px;text-align:center;font-size:16px;font-weight:700;color:#3B2A8F}',
    '#nthcard-overlay .gm-modes{display:flex;flex-direction:column;gap:10px}',
    '#nthcard-overlay .gm-mode{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;width:100%;font:inherit;border-radius:16px;padding:14px 16px;font-weight:bold;border:2px solid;cursor:pointer}',
    '#nthcard-overlay .gm-mode strong{font-size:17px}',
    '#nthcard-overlay .gm-mode .gm-sub{font-size:13px;font-weight:normal}',
    '#nthcard-overlay .gm-mode .gm-state{font-size:12px;font-weight:bold}',
    '#nthcard-overlay #gm-solo{background:#3B2A8F;color:#FFFFFF;border-color:#3B2A8F}',
    '#nthcard-overlay #gm-online{background:#7B68D9;color:#FFFFFF;border-color:#7B68D9}',
    '#nthcard-overlay #gm-same{background:#FFC93C;color:#111111;border-color:#E5A100}',
    '#nthcard-overlay .gm-mode:disabled,#nthcard-overlay #gm-solo:disabled,#nthcard-overlay #gm-online:disabled,#nthcard-overlay #gm-same:disabled{background:#E8E8E8;color:#888888;border-color:#D9D9D9;cursor:not-allowed}',
    '#nthcard-overlay .gm-action{border-top:1px solid #C9C4E8;margin-top:12px;padding-top:12px}',
    '#nthcard-overlay .gm-action h3{margin:0 0 6px;font-size:16px}',
    '#nthcard-overlay .gm-action p{margin:6px 0}',
    '#nthcard-overlay .gm-stickybar{position:sticky;bottom:0;z-index:2;background:#FAF9F6;border-top:1px solid #C9C4E8;margin-top:12px;padding:12px 0 2px;box-shadow:0 -8px 12px rgba(250,249,246,.95)}',
    '#nthcard-overlay .gm-row{display:flex;gap:6px}',
    '#nthcard-overlay #gm-join-code{flex:1;min-width:0;padding:10px;border:2px solid #3B2A8F;border-radius:8px;font:inherit}',
    '#nthcard-overlay .gm-primary{background:#FFC93C;color:#3B2A8F;border:2px solid #3B2A8F;border-radius:10px;padding:10px 14px;font-weight:bold;cursor:pointer}',
    '#nthcard-overlay .gm-back{margin-top:12px;background:none;border:none;color:#3B2A8F;font-weight:800;font-size:14px;cursor:pointer;font-family:inherit}',
    '#nthcard-overlay .gm-back[hidden]{display:none}',
    '#nthcard-overlay .gm-action[hidden]{display:none}'
  ];

  function renderCSS() { return CSS_LINES.join('\n'); }

  /* ------------------------------------------------------------------ */
  /* Card tree — one builder, two renderers (HTML string and live DOM). */
  /* A tree node is { tag, attrs, text, html, children, onClick }.      */
  /* `html` is raw inner markup (the logo SVG only — never user text).  */
  /* Keeping a single builder means the tested markup and the shipped   */
  /* markup cannot drift apart.                                         */
  /* ------------------------------------------------------------------ */
  function _el(tag, attrs, children) {
    return { tag: tag, attrs: attrs || {}, children: children || [], text: null, html: null, onClick: null };
  }
  function _text(tag, attrs, text) {
    var n = _el(tag, attrs, []);
    n.text = text;
    return n;
  }

  function buildCardTree(cfg) {
    var buttons = MODE_ORDER.map(function (key) {
      var m = cfg.modes[key];
      var btn = _el('button', {
        'class': 'gm-mode',
        id: MODE_IDS[key],
        type: 'button'
      }, [
        _text('strong', {}, MODE_LABELS[key]),
        _text('span', { 'class': 'gm-sub' }, m.sub)
      ]);
      if (!m.live) {
        btn.attrs.disabled = true;
        btn.children.push(_text('span', { 'class': 'gm-state' }, DISABLED_LABEL));
      }
      return btn;
    });

    var children = [
      (function () { var d = _el('div', { 'class': 'gm-logo' }, []); d.html = LOGO_SVG; return d; })(),
      _text('p', { 'class': 'gm-tagline' }, TAGLINE),
      _el('div', { 'class': 'gm-modes' }, buttons)
    ];

    if (cfg.onlineVariant === 'inline') {
      var panel = _el('div', { 'class': 'gm-action', id: 'gm-panel-online', hidden: true }, [
        _text('h3', {}, 'Play online'),
        _text('p', { id: 'gm-online-status' }, 'Sign in with Google to play online'),
        _el('div', { id: 'gm-online-signin' }, [
          _el('div', { 'class': 'gm-stickybar' }, [
            (function () {
              var b = _text('button', { 'class': 'gm-primary', id: 'gm-signin', type: 'button' }, 'Sign in with Google');
              b.onClick = 'signin';
              return b;
            })()
          ])
        ]),
        _el('div', { id: 'gm-online-lobby', hidden: true }, [
          _el('div', { 'class': 'gm-stickybar' }, [
            (function () {
              var b = _text('button', { 'class': 'gm-primary', id: 'gm-create', type: 'button' }, 'Create room');
              b.onClick = 'create';
              return b;
            })(),
            _el('div', { 'class': 'gm-row', style: 'margin-top:8px' }, [
              (function () {
                var inp = _el('input', { id: 'gm-join-code', type: 'text', placeholder: 'Friend code (6 letters)', autocomplete: 'off' }, []);
                return inp;
              })(),
              (function () {
                var b = _text('button', { 'class': 'gm-primary', id: 'gm-join', type: 'button' }, 'Join');
                b.onClick = 'join';
                return b;
              })()
            ])
          ])
        ])
      ]);
      children.push(panel);
    }

    var back = _text('button', { 'class': 'gm-back', id: 'gm-back', type: 'button' }, BACK_LABEL);
    if (cfg.context !== 'postgame') { back.attrs.hidden = true; }
    back.onClick = 'back';
    children.push(back);

    var panelNode = _el('div', { 'class': 'nthcard-panel', role: 'dialog', 'aria-label': 'Game mode selection' }, children);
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
    var voidTags = { input: true };
    if (voidTags[node.tag]) { return '<' + node.tag + attrs + '>'; }
    return '<' + node.tag + attrs + '>' + inner + '</' + node.tag + '>';
  }

  function renderHTML(rawCfg) {
    var cfg = validateConfig(rawCfg);
    return treeToHTML(buildCardTree(cfg));
  }

  /* ------------------------------------------------------------------ */
  /* Live DOM layer. The tree is rendered imperatively so the module    */
  /* keeps direct references (no querySelector needed at runtime).      */
  /* ------------------------------------------------------------------ */
  function treeToDOM(doc, node) {
    var el = doc.createElement(node.tag);
    Object.keys(node.attrs).forEach(function (k) {
      var v = node.attrs[k];
      if (k === 'hidden' || k === 'disabled') { el[k] = !!v; return; }
      if (v === true) { el.setAttribute(k, ''); return; }
      if (v !== false && v !== null && v !== undefined) { el.setAttribute(k, String(v)); }
    });
    if (node.html !== null && node.html !== undefined) { el.innerHTML = node.html; }
    if (node.text !== null && node.text !== undefined) { el.textContent = node.text; }
    node.children.forEach(function (c) { el.appendChild(treeToDOM(doc, c)); });
    return el;
  }

  function _findById(root, id) {
    if (root.id === id) { return root; }
    var kids = root.children || [];
    for (var i = 0; i < kids.length; i++) {
      var found = _findById(kids[i], id);
      if (found) { return found; }
    }
    return null;
  }

  function _eachButton(root, fn) {
    ['gm-solo', 'gm-online', 'gm-same'].forEach(function (id) {
      var b = _findById(root, id);
      if (b) { fn(b, id); }
    });
  }

  function ensureStyle(doc) {
    if (doc.getElementById && doc.getElementById('nthcard-style')) { return; }
    var style = doc.createElement('style');
    style.setAttribute('id', 'nthcard-style');
    style.textContent = renderCSS();
    doc.head.appendChild(style);
  }

  function _renderOnlinePanel(refs, cfg) {
    /* Tap TaP gmRender: signed-in shows the lobby, signed-out shows
     * the sign-in block; the status line names the signed-in user. */
    var signed = cfg.online.isSignedIn();
    refs.signin.hidden = signed;
    refs.lobby.hidden = !signed;
    var label = '';
    if (signed) {
      try { label = cfg.online.getUserLabel() || 'friend'; } catch (e) { label = 'friend'; }
      refs.status.textContent = 'Signed in as ' + label + ' \u2014 Create a game or Join with a friend code to start.';
    } else {
      refs.status.textContent = 'Sign in with Google to play online';
    }
  }

  function _maybePromise(value, after) {
    if (value && typeof value.then === 'function') {
      value.then(function () { after(); }, function () { after(); });
    } else {
      after();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */
  function show(rawCfg) {
    var cfg = validateConfig(rawCfg);
    /* Daily exclusion, second line of defence (CARD-SPEC §1.5). The
     * game gates daily itself and never calls show() in daily mode;
     * the module renders nothing if isDaily() is true. */
    if (cfg.isDaily && cfg.isDaily()) { return false; }
    /* Launch-only session flag (TTT gmSeen). A launch show is a no-op
     * once shown this page load. Postgame (Change mode) always shows. */
    if (cfg.context === 'launch' && _launchShown) { return false; }
    if (typeof document === 'undefined') {
      throw new TypeError('NTHCard.show: no document — use NTHCard.renderHTML(cfg) in Node, or load the module in a browser');
    }
    var doc = document;
    ensureStyle(doc);
    if (_overlay && _overlay.parentNode) { _overlay.parentNode.removeChild(_overlay); }
    var tree = buildCardTree(cfg);
    var overlay = treeToDOM(doc, tree);
    var refs = {
      overlay: overlay,
      solo: _findById(overlay, 'gm-solo'),
      online: _findById(overlay, 'gm-online'),
      same: _findById(overlay, 'gm-same'),
      back: _findById(overlay, 'gm-back'),
      panel: _findById(overlay, 'gm-panel-online'),
      status: _findById(overlay, 'gm-online-status'),
      signin: _findById(overlay, 'gm-online-signin'),
      lobby: _findById(overlay, 'gm-online-lobby'),
      signinBtn: _findById(overlay, 'gm-signin'),
      createBtn: _findById(overlay, 'gm-create'),
      joinBtn: _findById(overlay, 'gm-join'),
      joinCode: _findById(overlay, 'gm-join-code')
    };
    var onlineOpen = false;

    function closeCard() {
      overlay.hidden = true;
      _shown = false;
    }

    /* Disabled buttons get no listener at all: a real browser never
     * dispatches a click on a disabled button, and the module does not
     * rely on that — the behaviour is absent by construction. */
    if (refs.solo && !refs.solo.disabled) {
      refs.solo.addEventListener('click', function () {
        /* Solo starts immediately (frozen D10): no panel, no level
         * picker, no Start button. The AI-level rule (Auto, first
         * game Easy then randomised) is the GAME's business. */
        closeCard();
        cfg.onSolo();
      });
    }
    if (refs.same && !refs.same.disabled) {
      refs.same.addEventListener('click', function () {
        closeCard();
        cfg.onSame();
      });
    }
    if (refs.online && !refs.online.disabled) {
      if (cfg.onlineVariant === 'deeplink') {
        refs.online.addEventListener('click', function () {
          /* Deep-link (TTT): hide the card, hand over to the game's
           * existing lobby. The module never duplicates lobby UI. */
          closeCard();
          cfg.onOnline();
        });
      } else if (cfg.onlineVariant === 'inline') {
        refs.online.addEventListener('click', function () {
          /* Inline panel (Tap TaP): tap toggles the panel, tap again
           * closes it. Solo/Same keep starting immediately. */
          onlineOpen = !onlineOpen;
          if (refs.panel) {
            refs.panel.hidden = !onlineOpen;
            if (onlineOpen) { _renderOnlinePanel(refs, cfg); }
          }
        });
      }
      /* Disabled Online has no listener: the disabled attribute blocks
       * the click, and the gm-state span says why. */
    }
    if (refs.signinBtn) {
      refs.signinBtn.addEventListener('click', function () {
        _maybePromise(cfg.online.signIn(), function () { _renderOnlinePanel(refs, cfg); });
      });
    }
    if (refs.createBtn) {
      refs.createBtn.addEventListener('click', function () {
        /* The game owns room creation; the module only delegates.
         * The game hides the card (NTHCard.hide()) when its online
         * flow takes over. */
        cfg.online.createRoom();
      });
    }
    if (refs.joinBtn) {
      refs.joinBtn.addEventListener('click', function () {
        var code = ((refs.joinCode && refs.joinCode.value) || '').trim().toUpperCase();
        if (code.length !== 6) {
          refs.status.textContent = 'Friend codes are 6 letters \u2014 check the code and try again.';
          return;
        }
        cfg.online.joinRoom(code);
      });
    }
    if (refs.back) {
      refs.back.addEventListener('click', function () {
        /* Postgame only. The game must have cancelled its auto-launch
         * countdown and left its online room BEFORE calling show()
         * with context 'postgame' (TTT lesson). */
        closeCard();
        cfg.onBack();
      });
    }

    doc.body.appendChild(overlay);
    overlay.hidden = false;
    if (cfg.onlineVariant === 'inline' && refs.panel) { _renderOnlinePanel(refs, cfg); }
    if (cfg.context === 'launch') { _launchShown = true; }
    _overlay = overlay;
    _shown = true;
    _current = { cfg: cfg, refs: refs };
    return true;
  }

  function hide() {
    if (_overlay) { _overlay.hidden = true; }
    _shown = false;
    return true;
  }

  function resetLaunch() {
    /* Tap TaP pattern: the game re-shows the card on New Game. Call
     * this from the game's New Game path before show({context:'launch'})
     * to clear the launch-only session flag for this page load. */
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
    /* Test-only introspection (not part of the game contract). */
    _test: {
      get launchShown() { return _launchShown; },
      get overlay() { return _overlay; },
      LOGO_SVG: LOGO_SVG,
      TAGLINE: TAGLINE,
      DISABLED_LABEL: DISABLED_LABEL
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = NTHCard;
  }
  global.NTHCard = NTHCard;

})(typeof window !== 'undefined' ? window : this);
