# CARD-CONTRACT.md — frozen v1.0 contract for the shared game mode card

**Status:** frozen 2026-12-01 with `src/card-1.0.0.js`. The module is the
implementation; this file is the contract a game implements against.
Source of truth for the visuals and rules: `CARD-SPEC.md` (frozen
2026-11-27 from the three live builds). If this contract and the spec
ever disagree, the spec wins and the module ships a new version.

## 1. What the module is

`window.NTHCard` (`src/card-1.0.0.js`, `VERSION '1.0.0'`). One
self-contained file: it injects its own CSS, so a game adds one
`<script>` tag. No dependencies, no network, no framework. It renders
the frozen card and calls back into the game. It never implements game
logic, never rebuilds a lobby, never hooks `newGame()` or any game
start function, and never touches the tutorial, How to Play, or
game-over summary screens.

## 2. Config shape (exact)

```js
NTHCard.show({
  gameId: 'push-battle',              // required, non-empty string
  modes: {
    solo:   { live: true,  sub: 'Play alone — you vs the AI' },  // sub optional
    online: { live: false, sub: 'Play with others online' },
    same:   { live: true,  sub: 'Pass and play on this device' }
  },                                 // required, all three keys, live is boolean
  onlineVariant: 'deeplink',         // required when modes.online.live:
                                     //   'inline' | 'deeplink'
                                     // 'disabled' (or omitted) when online is not live
  onSolo: function () { /* start Solo immediately */ },
  onOnline: function () { /* deep-link: showScreen('settings'); tapOnlinePlay(); */ },
  onSame: function () { /* start Same device immediately */ },
  online: {                          // required when onlineVariant is 'inline'
    isSignedIn: function () { /* boolean */ },
    signIn:     function () { /* returns void or a Promise */ },
    createRoom: function () { /* returns void or a Promise */ },
    joinRoom:   function (code) { /* 6-letter code, returns void or a Promise */ },
    getUserLabel: function () { /* display name for the status line */ }
  },
  isDaily: function () { return false; },  // optional, default () => false
  context: 'launch',                  // optional, 'launch' | 'postgame', default 'launch'
  onBack: function () { /* return to the finished board */ }
                                      // required when context is 'postgame'
});
```

Defaults: `sub` falls back to the Tap TaP copy (Solo "Play alone —
you vs the AI", Online "Play with others online", Same device "Pass
and play on this device"). `context` defaults to `'launch'`.

### Hook signatures and who owns what

| Hook | Called when | Owner |
|---|---|---|
| `onSolo()` | Solo tapped (live only) | Game starts Solo immediately — no panel, no level picker, no Start button on the card. The AI-level rule (Auto, first game Easy then randomised) is the game's business. |
| `onSame()` | Same device tapped (live only) | Game starts pass-and-play immediately, handover overlay preserved. |
| `onOnline()` | Online tapped, variant `'deeplink'` | Game deep-links to its existing lobby (TTT: `showScreen('settings')` + `tapOnlinePlay()`). The module hides the card first. |
| `online.signIn()` | Sign in button tapped, variant `'inline'` | Game signs in (or reuses the session). The module re-renders the panel afterwards. |
| `online.createRoom()` | Create room tapped, variant `'inline'` | Game creates the room. The game hides the card (`NTHCard.hide()`) when its online flow takes over — the module never guesses. |
| `online.joinRoom(code)` | Join tapped with a 6-letter code, variant `'inline'` | Game joins. The module validates length 6 first and shows "Friend codes are 6 letters — check the code and try again." |
| `online.isSignedIn()` / `getUserLabel()` | Panel render, variant `'inline'` | Game reports sign-in state and display name for the status line. |
| `isDaily()` | Every `show()` call | Game reports daily mode. If true, the module renders nothing. |
| `onBack()` | Back button tapped, context `'postgame'` | Game returns to the finished board. |

### Validation — fail loudly, never render a dead button

`show()` (and `renderHTML()`) throw `TypeError` with a named message
on: missing/non-object config; missing/empty `gameId`; missing
`modes` or any of the three mode keys; non-boolean `live`; non-string
`sub`; online live without `onlineVariant` `'inline'`/`'deeplink'`;
online not live with variant `'inline'`/`'deeplink'`; live mode
without its hook (`onSolo`/`onSame`, `onOnline` for `'deeplink'`);
`'inline'` without a complete `online` object (all five functions);
non-function `isDaily`; `context` other than `'launch'`/`'postgame'`;
`'postgame'` without `onBack`.

## 3. Rendered card (frozen)

- Sticker logo, artwork byte-identical to
  `~/workspace/nth-star-website/mockups/sticker-logo.svg`, 230px wide,
  centred. The module embeds it; games never supply their own copy.
  (Known constraint: the SVG carries `clipPath id="nthstar-clip"`.
  The game's own card copy must be removed on adoption, so no second
  copy with the same id remains on the page.)
- Tagline `Choose how to play.` — exactly once, centred, 16px bold
  `#3B2A8F`. No heading, no note card, no card How to Play button.
  "Select game mode" appears 0 times.
- Three stacked full-width buttons, gap 10px, panel `#FAF9F6`,
  `width:min(400px,100%)`, `max-height:85vh/85dvh`, `overflow:auto` —
  no horizontal overflow at 390px.
- Colours, solid only: Solo `#3B2A8F` (white text), Online `#7B68D9`
  (white text), Same device `#FFC93C` (ink `#111111` text).
- Disabled buttons: `disabled` attribute + frozen markup
  `<span class="gm-state">Not available for this game</span>` inside
  the button, grey background `#E8E8E8`, text `#888888`, border
  `#D9D9D9`, `cursor:not-allowed`. The grey is declared on the
  mode-button IDs (`#gm-solo:disabled`, `#gm-online:disabled`,
  `#gm-same:disabled`) as well as the `.gm-mode:disabled` class —
  per-mode ID backgrounds otherwise beat the class grey and a disabled
  button renders in colour (Xact lesson).
- Online `'inline'` panel: `Play online` heading, status line, sign-in
  block (signed out) / lobby block (signed in: Create room + friend
  code input + Join). Action buttons sit in a sticky footer
  (`.gm-stickybar`: `position:sticky; bottom:0`) so they stay visible
  with zero scrolling at 390×844.
- Postgame context only: `← Back to the finished game` button under
  the modes. At launch it is hidden — there is nothing to go back to.

## 4. Behaviour invariants

- **Solo starts immediately on tap.** No intermediate panel, no Start
  button, no level picker on the card.
- **Online never rebuilds a lobby.** `'inline'` delegates to the
  game's existing sign-in/create/join functions; `'deeplink'` hands
  over to the game's existing lobby screen. Recommendation (CARD-SPEC
  D2): deep-link when the game already has a lobby screen; inline only
  when there is nowhere to link to.
- **Launch-only session flag.** `show({context:'launch'})` renders
  once per page load; a second launch call is a no-op and returns
  `false`. `show({context:'postgame'})` always renders (Change mode).
  `NTHCard.resetLaunch()` clears the flag — call it from the game's
  New Game path only if the game re-shows the card on New Game
  (Tap TaP pattern). `NTHCard.hide()` hides the card without clearing
  the flag. `NTHCard.show()` returns `true` when the card rendered,
  `false` when suppressed (daily, or launch already shown).
- **Daily exclusion.** The module renders nothing when `isDaily()`
  returns true. This is the second line of defence: the game gates
  daily itself and never calls `show()` in daily mode (first line).
- **Never hooks `newGame()`.** The card is a launch step / postgame
  step only. Routing `newGame()` through the card would interrupt
  every rematch (tutorial Start, How to Play Start, Settings New Game,
  "Play again now", auto-launch countdown).
- **Change mode ordering (game's job).** Before calling
  `show({context:'postgame'})` from a game-over popup, the game must
  cancel its auto-launch countdown and leave its online room FIRST
  (TTT lesson: clear local flags BEFORE `leaveRoom()`, or the
  room-null callback starts a Vs AI game behind the card).

## 5. Do-not-touch list

The module never touches: the tutorial modal, the How to Play overlay,
the end-of-game summary popup (markup, copy, or existing buttons).
Post-game Change mode is the game's own button on its own popup; the
module only renders the card when the game asks for it.

## 6. Placement invariants (per-game, decided at discovery)

- The card is a launch step: start screen overlay, splash
  replacement, or a new step between splash and tutorial — the exact
  insertion point is a per-game decision locked at that game's
  discovery (CARD-SPEC D1). The module does not decide it.
- **React consumers — hook placement:** place every hook above any
  screen-decision early return. A hook after an early return blanks
  the screen with a React hook-order error (Regicide went blank live
  for this). The module is framework-free and holds no React state;
  the game's wrapper component owns the hook order.
- The game removes its own mode-picker UI on adoption (the card is
  the sole mode selector) and removes its own card CSS (the module
  injects its own, scoped under `#nthcard-overlay`).

## 7. Versioning

`card-1.0.0.js` is immutable once released (kit rule 1). A fix ships
as a NEW versioned file, never as an edit here. Games pin a version;
there is no `latest` alias in production. The card has no Firestore
rules gate (unlike the online SDK); the per-game config is generated
from the registry evidence by `generate_card_config.py` — see
`card-overrides.json`. A config change is not a module version bump;
a module behaviour change is.
