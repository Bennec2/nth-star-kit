# CHANGELOG — NTH STAR Online SDK (nth-star-kit)

## online-1.2.0 + card-1.1.0 — 2026-12-12 (Regicide online pilot)

SDK 1.2.0 (copy-forward of 1.1.0; 1.1.0 unchanged): username gate
(canonical profiles/usernames, mandatory before online, no Google or
Player-XXXX fallback), per-game lobby presence with visibility toggle,
public matchmaking queue with 60s fallback signal, invites (60s expiry,
decline + same-pair cooldown), reconnect 60/90/120/no-limit (default 90,
host-set, logic only — no lobby/joiner UI), disconnect claim transition,
one-game lock (heartbeat 120s), generic quota message. Registry adds
regicide; generated allowlist ['regicide','tap-tap','tic-tac-triumph'].
Tests: online-1.2.0 27/27, online-core 16/16.

Card 1.1.0 (copy-forward of 1.0.0; 1.0.0 unchanged): accepted chunky
cream/navy design, lobby expanded under Online, icons per mode, Solo no
subtext, actual sticker logo artwork byte-identical, signed-in username
chip, wait + W-L rows, visibility toggle, invite countdown, joiner and
decline screens (no reconnect/settings rows or warning). Tests:
card-1.1.0 40/40, card-core 32/32.

NOT live in any game yet: Firestore rules (Stage A+B) must publish
before Regicide deploys; two-device proof owed.

## card-1.0.0 — 2026-12-01 (shared global mode card, Phase 1)

The shared game mode card: one module every game loads instead of
each game hand-rolling its own picker. Exposes `window.NTHCard`.
See `CARD-CONTRACT.md` for the frozen contract.

Baseline evidence (all read 2026-12-01, frozen spec
`~/workspace/goals/unify-play-modes-across-games/CARD-SPEC.md`, Nov 27):
- Tap TaP card — `~/workspace/global-game-mode-taptap-tweaks/index.html`
  (168,736 bytes; Tap TaP PR #3). The only live build with all three
  modes live; baseline for the markup, overlay/panel, inline online
  panel, and the launch-only session flag (`gmSeen`).
- Simp Math card — `~/workspace/simp-math-card-pilot/index.html`
  (52,996). The frozen disabled markup: `<span class="gm-state">Not
  available for this game</span>` inside disabled buttons, grey
  #E8E8E8 / #888888 / #D9D9D9, tagline and logo rules.
- Tic Tac Triumph card — `~/workspace/tic-tac-triumph-card/index.html`
  (24,452) + `style.css` (25,500) + `game.js` (66,776). The deep-link
  Online variant (card hides, game opens its Settings lobby) and the
  postgame Change mode button (cancels the countdown, leaves the room
  first when online).
- Sticker logo — `~/workspace/nth-star-website/mockups/sticker-logo.svg`
  (4,368 bytes on disk; 4,367 content bytes + trailing newline;
  md5 94c87db83dd1c630c342e7fa5fe62135). Artwork is byte-identical in
  the module; the module's logo SVG was injected from the file, never
  hand-edited.

What was generalized:
- The three live variants collapsed into one config-driven module:
  `modes` (each live/disabled), `onlineVariant` ('inline' | 'deeplink'
  | 'disabled'), `onSolo` / `onOnline` / `onSame` / `onBack` hooks,
  `online` delegation object (isSignedIn / signIn / createRoom /
  joinRoom / getUserLabel), `isDaily`, `context` ('launch' |
  'postgame').
- The module NEVER rebuilds a lobby: inline delegates to the game's
  existing create/join functions; deeplink delegates to the game's
  existing lobby screen. Solo tap starts immediately.
- One tree builder serves both the HTML-string renderer
  (`renderHTML()`) and the live-DOM renderer (`show()`), so the two
  cannot drift apart.

What was frozen (from CARD-SPEC §2 and the live builds):
- Sticker logo byte-identical, 230px, centred. Tagline "Choose how to
  play." exactly once, centred, no heading, no note card, no card
  How to Play button. Panel #FAF9F6, three stacked full-width buttons,
  gap 10px. Solo #3B2A8F, Online #7B68D9, Same #FFC93C, solid colours
  only. Disabled grey #E8E8E8 / #888888 / #D9D9D9 — declared on the
  `#gm-solo` / `#gm-online` / `#gm-same` IDs AND the class (Xact
  lesson: per-mode ID backgrounds otherwise beat the class grey).
  Sticky action bar on the inline panel. Launch-only session flag;
  never hooks `newGame()`; never renders when `isDaily()` is true
  (second line of defence). Hooks must sit above any screen-decision
  early return in React consumers (Regicide lesson).

- `card-overrides.json` (59 games) + `generate_card_config.py` ->
  `generated/card-config.js` (`NTH_CARD_CONFIG`). Per-game modes are
  derived ONLY from verified evidence (player-modes sheet Pattern
  column + CARD-SPEC §2 + Dec 1 live-bundle checks). The generator
  refuses to emit a config that contradicts the three frozen card
  games. Counts: 25 games Solo+Same live; 5 Solo-only; 4 Online live
  today (tap-tap inline, tic-tac-triumph + rotator + domino-pull
  deeplink); 25 games all-disabled — 23 "Not checked" (discovery owed,
  no live mode invented) + chomp-run/global-dash (no live Play link,
  out of scope). Nitton + Altar Rings show an Online button but it is
  WIRED-UNPROVEN, so Online stays disabled until a real two-device
  room proves it.

Verification (2026-12-01, local only):
- `node --check src/card-1.0.0.js` — pass.
- `node test/card-core.test.js` — **32/32 pass** (config validation 8,
  rendered output 9, daily exclusion 2, mode-callback wiring 10,
  generated config 2).
- Independent checks: rendered HTML carries the frozen strings
  (tagline x1, "Select game mode" x0, no h1/h2, all three frozen ids,
  inline panel, sticky bar); logo bytes identical to the mockup
  (4,367 chars); disabled grey declared on all three mode-button IDs;
  daily exclusion proven via `show()` in the harness.
- `node test/online-core.test.js` — still 16/16 (no regression; no
  released kit file was touched).
- NOT live-verified: the module is unproven on a live game until the
  Push Battle pilot (needs its own Implement). A local build is not
  live verification.

## v1.1.0 — 2026-12-01 (canonical SDK, Phase 1)

Baseline: the Tap TaP `online.js` copy
(`~/workspace/global-game-mode-taptap-pilot/repo-main/online.js` —
1,442 lines, 60,320 bytes, md5 `75781b97`). This is the FIRST canonical
version: before v1.1.0 there was no canonical copy — Tap TaP and Tic
Tac Triumph each shipped their own `online.js`, both claiming
`VERSION = '1.0.0'`.

### Changed vs the v1.0.0 Tic Tac Triumph copy (1,354 lines, 56,056 bytes, md5 `e4a116eb`)

`diff` between the two copies: 100 lines present only in the Tap TaP
copy, 12 lines only in the TTT copy. Every Tap TaP-only line belongs
to one of two Nov 22 fixes. Nothing else differs.

**1. Redirect-first mobile sign-in fix (Nov 22).** The TTT copy's
`signInGoogle()` is popup-first with a redirect fallback only when the
popup is blocked — and on iOS Safari the popup can open and never
settle, hanging sign-in forever with no timeout. The v1.1.0 code:

- `isMobileRedirectBrowser()` — redirect-first on iPhone/iPad/iPod,
  iPadOS 13+ (MacIntel + touch), and Android Mobile; popup on desktop.
- `markRedirectSignIn()` — writes the `taptap_signin_redirect` session
  marker so the game's boot adopt picks the session up on return.
- `SIGNIN_TIMEOUT_MS = 30000` + `withSignInTimeout()` — BOTH paths race
  a 30s timeout; a sign-in that never settles returns `{timedOut:true}`
  instead of hanging the UI.
- `adoptRedirectUser()` — called at the top of `createRoom`/`joinRoom`
  on the browser singleton so a redirect return is adopted even in
  Vs Computer mode.
- Header doc updated: `signInGoogle()` now returns
  `{user}|{cancelled:true}|{redirecting:true}|{timedOut:true}`.

Evidence: canonical file lines ~1241–1284 (`signInGoogle`), header
lines 29–45. Markers in the canonical file: `SIGNIN_TIMEOUT_MS` ×2,
`isMobileRedirectBrowser` ×2, `REDIRECT_SIGNIN_KEY` ×2, `timedOut` ×4.
Same markers in the TTT copy: 0 occurrences each — the fix was never
ported there.

**2. SSO custom-token sign-in (Nov 22, SSO pilot).** NEW public API
method `signInWithCustomToken(token)` — silent sign-in with a Firebase
custom token minted server-side by the site (`/api/auth/token`) for
the already-signed-in site user, handed to the game through the
`/auth-bridge` postMessage handoff, NEVER in a URL. Never opens a
popup or redirect; never throws for a missing/expired token (the caller
falls back to per-game sign-in). On success the core user is set exactly
as `signInGoogle`/`adoptSignedInUser` do. Exported on
`window.NTHOnline` (canonical file, `signInWithCustomToken` ×3;
TTT copy ×0).

**3. Version bump.** `VERSION` `'1.0.0'` → `'1.1.0'` (var, canonical
file line 173; header lines 3, 29, 111). Room docs now carry
`version: '1.1.0'` (written from the `VERSION` var — no other code
change needed). `FIREBASE_CDN_VERSION` stays `'11.0.2'` (that is the
Firebase CDN version, not the SDK version — untouched).

**4. Allowlist marker.** `APPROVED_GAME_IDS` value UNCHANGED:
`['tic-tac-triumph', 'tap-tap']`. Only the comment changed — it now
says GENERATED from the registry and names
`nth-star-registry/generate_online_lists.py`. The generator owns the
list from here on.

### What did NOT change

- **Adapter contract:** identical in both copies (header sections
  "ADAPTER INTERFACE", "ROOM DOC", "LOCK DOC", "RESULT DOC",
  "TRANSPORT INTERFACE", "VERSIONING" — zero diff hunks). The 16-test
  MockTransport harness passes unchanged against v1.1.0 (16/16).
- **Room / lock / result doc schemas:** identical. No field added,
  removed, or renamed.
- **Transport interface:** `MockTransport` and `FirebaseTransport`
  unchanged; the core never knows which transport it runs on.
- **Game-facing behavior for Tic Tac Triumph and Tap TaP** beyond the
  two fixes above: `createRoom` / `joinRoom` / `leaveRoom` /
  `rematch` / `submitMove` / `onRoom` / `getState` / locks / heartbeat
  are byte-identical logic to the v1.0.0 copies (the only code hunks
  are the sign-in fix and the SSO method).

### Correction to the Phase 1 brief (recorded honestly)

The brief said v1.1.0 changes "what did NOT change (adapter contract,
room schema, public API)". The evidence shows the public API DOES gain
one method: `signInWithCustomToken` (3 occurrences in the canonical
file, 0 in the TTT copy). It is additive and opt-in — no existing
caller is affected, and games that never call it behave exactly as on
v1.0.0. The adapter contract and room schema genuinely did not change.

### Known blocker (not fixed in this release)

The currently published Firestore rules require room `version ==
'1.0.0'` (`firestore-online.rules`, line 98). The v1.1.0 SDK writes
`version: '1.1.0'`, so the current rules will REJECT v1.1.0 room
creation until the rules are updated. See README.md — this is a Phase 2
(Firebase Console) step, and no game may point at v1.1.0 until it is done.

## v1.0.0 — 2026-11-06 (Tic Tac Triumph pilot; Tap TaP rollout)

Not a kit release — the two per-game copies that v1.1.0
canonicalizes. Phase 0 + Phase 1: transport-agnostic core (rooms,
turns, moves, locks, rematch, results) + FirebaseTransport +
MockTransport. Pilot game Tic Tac Triumph; Tap TaP rollout added the
Nov 22 sign-in fix and SSO method in its own copy only, which is the
drift v1.1.0 exists to end.
