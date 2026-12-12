# nth-star-kit — the canonical shared kit for Nth Star games

One home for the code every Nth Star game shares, so a fix lands once
instead of once per game. First resident: the online-play SDK
(`src/online-1.1.0.js`). Second resident: the global game mode card
(`src/card-1.0.0.js`). The mode script (`nthstar-play.js`) has the
same copy-per-game disease and is the next candidate — it is NOT in
this kit yet.

## Contents

- `src/online-1.1.0.js` — the canonical online-play SDK v1.1.0
  (`window.NTHOnline`). Baseline: the Tap TaP online.js copy, incl. the
  Nov 22 redirect-first mobile sign-in fix and the SSO custom-token
  sign-in. See `CHANGELOG.md`.
- `src/online-1.2.0.js` — online SDK v1.2.0 (lobby/queue/invites/reconnect/username gate; Regicide pilot, rules publish pending)
- `src/card-1.1.0.js` — mode card v1.1.0 (lobby-expanded, accepted Dec 12 design)
- `src/card-1.0.0.js` — the canonical global game mode card v1.0.0
  (`window.NTHCard`). Baseline: the Tap TaP PR #3 card (all three modes
  live), with the frozen disabled markup from Simp Math and the
  deep-link Online variant + postgame Change mode from Tic Tac Triumph.
  See `CARD-CONTRACT.md` and `CHANGELOG.md`.
- `CARD-CONTRACT.md` — the frozen v1.0 card contract: the exact config
  shape, hook signatures, disabled-state rules, daily-exclusion
  contract, do-not-touch list, and placement invariants.
- `card-overrides.json` — per-game card modes (live/disabled), derived
  ONLY from verified evidence (player-modes sheet Pattern column +
  CARD-SPEC §2 + Dec 1 live-bundle checks). The generator reads this.
- `generate_card_config.py` — emits `generated/card-config.js`
  (`NTH_CARD_CONFIG`, slug -> { modes, onlineVariant, evidence }) from
  `card-overrides.json`. It refuses to emit a config that contradicts
  the three frozen card games (CARD-SPEC §2).
- `test/card-core.test.js` — the Node harness for the card (no browser,
  no network; a minimal in-file DOM shim). Run from `test/`:
  `node card-core.test.js` — expect 32/32.
- `test/online-core.test.js` — the Node harness (MockTransport, no
  Firebase, no browser). Kit copy of
  `tic-tac-whoa/prototype/online-core.test.js`; the only change is the
  require line, which loads the canonical file. Run from `test/`:
  `node online-core.test.js` — expect 16/16.
- `ADAPTER-CONTRACT.md` — the frozen v1.1 adapter contract: the exact
  interface a game implements, the room/lock/result doc shapes, and the
  boundary (turn-based, 2-player, perfect-information only).
- `CHANGELOG.md` — what changed in each version, with file/line
  evidence.

## Versioning rules (frozen — do not bend these)

1. **Released versions are immutable.** Never overwrite a released
   file. A fix or feature ships as a NEW versioned file
   (`online-1.2.0.js`), never as an edit to `online-1.1.0.js`.
2. **Games pin a version.** A game loads one versioned file by URL
   (e.g. `nthstar-online-1.1.0.js`) and changes version only by an
   explicit deploy. No `latest` alias in production — a silent upgrade
   is how a bad release reaches every game at once.
3. **Bump VERSION only with a matching rules + registry update.** The
   SDK header says this and it is load-bearing: room creation writes
   `version: VERSION`, the rules check it, and join rejects a version
   mismatch. A version bump without the rules update strands the new
   clients; a rules update without the SDK bump strands the old ones.
   Ship them together.
4. **Canary on one game first.** A new SDK version goes live on ONE
   game (Tap TaP first — it is the baseline and the most-tested online
   game), proved by a real two-device game, before any other game
   adopts it.
5. **The version tells the truth.** The v1.0.0 drift — two different
   files both claiming `1.0.0` — is what this kit exists to prevent.
   If two files disagree, they are two versions, full stop.
6. **The allowlist is generated, never hand-edited.**
   `APPROVED_GAME_IDS` in the SDK and `approvedGame()` in the Firestore
   rules both come from the registry (`nth-star-registry/
   generate_online_lists.py`). To put a game online: add its slug to
   `online-overrides.json`, run `build_registry.py`, run the generator,
   paste the fragments into their two homes.
7. **The card follows the same rules, with its own version line.**
   Card versions are independent of SDK versions (`card-1.0.0` is not
   tied to `online-1.1.0`). A card fix ships as a NEW versioned file,
   games pin a version, no `latest` alias. The card has no Firestore
   rules gate; its per-game config is generated, never hand-edited
   (`card-overrides.json` -> `generate_card_config.py` ->
   `generated/card-config.js`). A config change is not a module
   version bump; a module behaviour change is.

## Release process (plain steps)

1. Copy the current file to the new version name
   (`src/online-1.2.0.js`). Never edit a released file in place.
2. Make the change. Update the header comment, the `VERSION` var, and
   `CHANGELOG.md` (what changed vs the previous version, with
   file/line evidence; what did NOT change).
3. Run the kit harness: `cd test && node online-core.test.js`
   (must be 16/16). Add tests for any new behavior; do not ship a
   version whose harness is red.
4. If the release changes the allowlist, update the registry
   (`online-overrides.json` → `build_registry.py` →
   `generate_online_lists.py`) and confirm the emitted fragments match.
5. Publish the versioned file to the hosted location (OPEN QUESTION —
   see below), and publish the matching Firestore rules.
   The rules publish MUST happen before any game ships the new version.
6. Canary: point ONE game (Tap TaP) at the new version, prove it with
   a real two-device game, then roll out game by game.
7. Record the rollout: which games run which version, and the date.

**Card releases follow the same steps**, with two differences: the
harness is `cd test && node card-core.test.js` (must be 32/32), and
there is no Firestore rules step — step 5 for the card is updating
`card-overrides.json` and re-running `generate_card_config.py` when a
game's verified modes change. A card canary is the same shape as an
SDK canary: one game first, proved live, then the next game.

## ⚠️ Known blocker before any game ships v1.1.0

The currently published Firestore rules require room
`version == '1.0.0'` (`firestore-online.rules`, line 98). The v1.1.0
SDK writes `version: '1.1.0'`, so the CURRENT rules will REJECT every
v1.1.0 room creation until the rules are updated to accept `'1.1.0'`
(or both versions during migration). That rules update is a Phase 2
step (Firebase Console publish) — it is NOT done by this kit, and no
game must point at v1.1.0 until it is. Also note: v1.1.0 clients cannot
join v1.0.0 rooms and vice versa (by design — the version check), so
the cutover must be coordinated per game, not flipped globally.
In-flight friend-code rooms at cutover are short-lived (6-letter codes,
10-min lock TTL), so the blast radius is small, but a game mid-match
during its own swap will see the room end.

## Open questions (for Cleveland — not decided here)

1. **Hosting location.** Where does the versioned file live? The
   architecture pick says "one canonical hosted versioned SDK", but no
   host was chosen. Candidates: the nthstargames.com site project
   (e.g. `https://nthstargames.com/nthstar-online-1.1.0.js`), or a
   dedicated nth-star-kit repo + Vercel project. This decides the URL
   games load — do not point any game at a URL until it is picked.
2. **Kit repo.** Does this folder become a GitHub repo (e.g.
   `Bennec2/nth-star-kit`), or does it live inside the site repo? Same
   decision as (1) in practice; not made here.
3. **Rules versioning.** Should the rules accept a SET of versions
   (`version in ['1.0.0', '1.1.0']`) during migration, or a hard cutover
   per game? Recommend the set during migration — it lets games move one
   at a time — but that is a Phase 2 call, made when the rules are
   published.
