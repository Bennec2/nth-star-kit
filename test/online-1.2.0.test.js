/* NTH STAR Online SDK 1.2.0 — Node tests (MockTransport, no Firebase).
 * Run: node test/online-1.2.0.test.js
 * Covers: existing 1.1.0 behaviour preserved (adapted for the username
 * gate + 19-field rooms), username gate, lobby presence/visibility,
 * queue claim race + 60s fallback, invite accept/decline/expiry/
 * cooldown, reconnect claim + no-limit, one-game lock, quota message.
 */
'use strict';

const sdk = require('../src/online-1.2.0.js');
const { VERSION, APPROVED_GAME_IDS, QUOTA_MESSAGE, normalizeRoomCode,
  validateUsername, NTHOnlineCore, MockTransport } = sdk;

const ALREADY_IN_GAME_MSG = 'you are already in a game, finish or leave it first';
const QUOTA_EXACT = 'Sorry — our online features are temporarily unavailable due to high traffic. You can still play, and your progress on this device is safe. Please try again later.';

const adapter = {
  gameId: 'regicide',
  createInitialState: (settings) => ({ count: 0, settings: settings || null }),
  isLegalMove: (state, move, side) =>
    !!move && move.add === 1 && state.count < 3 && (side === 0 || side === 1),
  applyMove: (state, move, side) => {
    const next = { count: state.count + 1, settings: state.settings };
    if (move.draw) return { state: next, bonusTurn: false, winner: null, draw: true };
    return { state: next, bonusTurn: !!move.bonus,
      winner: next.count >= 3 ? side : null, draw: false };
  },
};

function tick(ms) { return new Promise((r) => setTimeout(r, ms || 15)); }
function assert(cond, msg) { if (!cond) throw new Error(msg); }
async function expectReject(promise, code, label) {
  try { await promise; } catch (err) {
    if (code && err.code !== code) {
      throw new Error(`${label}: code ${err.code}, expected ${code} (${err.message})`);
    }
    return err;
  }
  throw new Error(`${label}: expected rejection (${code}), resolved`);
}

// Core with a claimed username (Google name deliberately different).
async function makePlayer(transport, uid, username, coreOpts) {
  const core = new NTHOnlineCore(Object.assign({ transport }, coreOpts));
  core.setUser({ uid, displayName: 'Google ' + username, email: uid + '@example.com' });
  core.setAdapter(adapter);
  if (username) await core.claimUsername(username);
  return core;
}
async function twoPlayerRoom(opts) {
  const transport = new MockTransport();
  const p1 = await makePlayer(transport, 'user-a', 'Alice1');
  const p2 = await makePlayer(transport, 'user-b', 'Bob22');
  const room = await p1.createRoom(null, opts);
  await p2.joinRoom(room.code);
  await tick();
  return { transport, p1, p2, code: room.code };
}
async function playToWin(p1, p2) {
  await p1.submitMove({ add: 1 });
  await p2.submitMove({ add: 1 });
  const finished = await p1.submitMove({ add: 1 });
  await tick(25);
  return finished;
}

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, pass: true });
    console.log(`PASS  ${name}`);
  } catch (err) {
    results.push({ name, pass: false, error: err });
    console.log(`FAIL  ${name} — ${err.message}`);
  }
}

(async () => {
  /* ---------- version / registry allowlist / constants ---------- */
  await test('version 1.2.0, generated allowlist incl regicide, constants', async () => {
    assert(VERSION === '1.2.0', 'VERSION ' + VERSION);
    assert(JSON.stringify(APPROVED_GAME_IDS) ===
      JSON.stringify(['regicide', 'tap-tap', 'tic-tac-triumph']),
      'allowlist ' + APPROVED_GAME_IDS);
    assert(sdk.DEFAULT_RECONNECT_SECONDS === 90, 'default reconnect');
    assert(JSON.stringify(sdk.RECONNECT_OPTIONS) === '[60,90,120,null]', 'reconnect options');
    assert(sdk.INVITE_TTL_MS === 60000, 'invite ttl');
    assert(sdk.QUEUE_FALLBACK_MS === 60000, 'queue fallback');
    assert(sdk.LOBBY_HEARTBEAT_MS === 120000, 'lobby heartbeat');
    assert(sdk.LOBBY_PRESENCE_CAP === 25, 'lobby cap');
    assert(sdk.ROOM_PRESENCE_HEARTBEAT_MS === 20000, 'room presence heartbeat');
    assert(sdk.LOCK_HEARTBEAT_MS === 120000, 'lock heartbeat 120s');
    assert(QUOTA_MESSAGE === QUOTA_EXACT, 'quota message exact');
  });

  /* ---------- existing behaviour preserved ---------- */
  await test('existing: out-of-turn + illegal moves rejected', async () => {
    const { p1, p2 } = await twoPlayerRoom();
    await expectReject(p2.submitMove({ add: 1 }), 'NOT_YOUR_TURN', 'early move');
    await expectReject(p1.submitMove({ add: 99 }), 'ILLEGAL_MOVE', 'illegal');
    await expectReject(p1.submitMove(null), 'ILLEGAL_MOVE', 'null move');
    assert(p1.room.moveCount === 0, 'moveCount changed');
    p1.dispose(); p2.dispose();
  });

  await test('existing: double-submit applies once', async () => {
    const { transport, p1, p2, code } = await twoPlayerRoom();
    const settled = await Promise.allSettled([
      p1.submitMove({ add: 1 }), p1.submitMove({ add: 1 })]);
    assert(settled.filter((r) => r.status === 'fulfilled').length === 1, 'one applied');
    assert(settled.filter((r) => r.status === 'rejected').length === 1, 'one rejected');
    const room = await transport.getRoom(code);
    assert(room.moveCount === 1 && room.state.count === 1, 'applied once');
    p1.dispose(); p2.dispose();
  });

  await test('existing: full/finished/version-mismatch joins rejected', async () => {
    const { transport, p1, p2, code } = await twoPlayerRoom();
    const p3 = await makePlayer(transport, 'user-c', 'Carol3');
    await expectReject(p3.joinRoom(code), 'ROOM_FULL', 'third join');
    await playToWin(p1, p2);
    await expectReject(p3.joinRoom(code), 'ROOM_FINISHED', 'finished join');
    const host = await makePlayer(transport, 'user-d', 'Dave44');
    const waiting = await host.createRoom();
    transport.rooms.get(waiting.code).version = '1.1.0';
    const joiner = await makePlayer(transport, 'user-e', 'Eve555');
    const err = await expectReject(joiner.joinRoom(waiting.code),
      'VERSION_MISMATCH', 'old version');
    assert(/update your game/i.test(err.message), 'update message');
    [p1, p2, p3, host, joiner].forEach((c) => c.dispose());
  });

  await test('existing: code normalisation + lower-case join', async () => {
    assert(normalizeRoomCode(' ab-cdef ') === 'ABCDEF', 'normalize');
    const transport = new MockTransport();
    const host = await makePlayer(transport, 'user-a', 'Alice1');
    const room = await host.createRoom();
    const joiner = await makePlayer(transport, 'user-b', 'Bob22');
    const joined = await joiner.joinRoom('  ' + room.code.toLowerCase() + ' ');
    assert(joined.status === 'playing', 'joined');
    host.dispose(); joiner.dispose();
  });

  await test('existing: room code collision does not overwrite', async () => {
    const transport = new MockTransport();
    transport.rooms.set('AAAAAA', {
      gameId: 'regicide', version: VERSION, status: 'waiting',
      players: [{ uid: 'someone', displayName: 'Seed1', side: 0 }],
      turn: 0, state: { count: 99 }, moveCount: 0,
      createdAt: Date.now(), updatedAt: Date.now(), winnerSide: null,
      winnerUid: null, forfeit: false, gameNo: 1, starterSide: 0,
      rematchRequestedBy: null, lastMoveId: null,
      visibility: 'private', reconnectSeconds: 90,
      waitingExpiresAt: Date.now() + 60000,
    });
    const realCrypto = globalThis.crypto;
    let calls = 0;
    const stub = Object.create(realCrypto);
    stub.getRandomValues = (arr) => {
      calls++;
      if (arr.length === 6 && calls === 1) { arr.fill(0); return arr; }
      return realCrypto.getRandomValues(arr);
    };
    Object.defineProperty(globalThis, 'crypto', { value: stub, configurable: true });
    try {
      const creator = await makePlayer(transport, 'user-a', 'Alice1');
      const room = await creator.createRoom();
      assert(room.code !== 'AAAAAA', 'overwrote collision');
      assert(transport.rooms.get('AAAAAA').state.count === 99, 'seed modified');
      creator.dispose();
    } finally {
      Object.defineProperty(globalThis, 'crypto',
        { value: realCrypto, configurable: true });
    }
  });

  await test('existing: rematch, draw, bonus turn, forfeit, results', async () => {
    const { transport, p1, p2, code } = await twoPlayerRoom(
      { settings: { gameLength: 50 } });
    const after = await p1.submitMove({ add: 1, bonus: true });
    assert(after.turn === 0, 'bonus keeps turn');
    await p1.submitMove({ add: 1 });
    const finished = await p2.submitMove({ add: 1 }); // count 3, p2 wins
    await tick(25);
    assert(finished.winnerSide === 1, 'p2 wins');
    const result = transport.results.get(code + '-1');
    assert(result && result.winnerDisplayName === 'Bob22' &&
      result.loserDisplayName === 'Alice1', 'result usernames');
    const next = await p1.rematch();
    assert(next.gameNo === 2 && next.turn === 1, 'winner starts rematch');
    assert(next.state.settings.gameLength === 50, 'settings carried to rematch');
    assert(next.visibility === 'private' && next.reconnectSeconds === 90,
      'visibility/reconnect carried');
    await tick(25);
    assert(await transport.getLock('user-a'), 'lock a after rematch');
    assert(await transport.getLock('user-b'), 'lock b after rematch');
    await p2.leaveRoom(); // forfeit game 2
    await tick(25);
    const room = await transport.getRoom(code);
    assert(room.status === 'finished' && room.forfeit && room.winnerSide === 0,
      'forfeit');
    p1.dispose(); p2.dispose();

    const d = await twoPlayerRoom();
    await d.p1.submitMove({ add: 1 });
    await d.p2.submitMove({ add: 1 });
    const draw = await d.p1.submitMove({ add: 1, draw: true });
    await tick(25);
    assert(draw.winnerSide === null, 'draw winner null');
    const dres = d.transport.results.get(d.code + '-1');
    assert(dres.draw === true && dres.winnerUid === null, 'draw result');
    const dnext = await d.p2.rematch();
    assert(dnext.turn === 0, 'draw rematch keeps starter');
    d.p1.dispose(); d.p2.dispose();
  });

  await test('rooms: 19 fields, visibility/reconnect/expiry defaults + opts', async () => {
    const transport = new MockTransport();
    const host = await makePlayer(transport, 'user-a', 'Alice1');
    const room = await host.createRoom();
    const stored = transport.rooms.get(room.code);
    assert(Object.keys(stored).length === 19,
      'field count ' + Object.keys(stored).length + ' ' + Object.keys(stored));
    assert(stored.visibility === 'private', 'default private');
    assert(stored.reconnectSeconds === 90, 'default 90');
    assert(stored.waitingExpiresAt > Date.now(), 'waiting expiry future');
    assert(stored.players[0].displayName === 'Alice1', 'displayName=username');
    await host.closeRoom();
    const pub = await host.createRoom(null,
      { visibility: 'public', reconnectSeconds: null });
    assert(pub.visibility === 'public' && pub.reconnectSeconds === null,
      'public + no limit');
    await host.closeRoom();
    await expectReject(host.createRoom(null, { reconnectSeconds: 45 }),
      'BAD_RECONNECT', 'bad reconnect');
    await expectReject(host.createRoom(null, { visibility: 'open' }),
      'BAD_VISIBILITY', 'bad visibility');
    host.dispose();
  });

  /* ---------- username gate ---------- */
  await test('username gate: no username blocks create/join/lobby/queue/invite', async () => {
    const transport = new MockTransport();
    const host = await makePlayer(transport, 'user-a', 'Alice1');
    const room = await host.createRoom();
    const anon = await makePlayer(transport, 'user-b', null);
    let required = 0;
    anon.onUsernameRequired(() => { required++; });
    await expectReject(anon.joinRoom(room.code), 'USERNAME_REQUIRED', 'join gate');
    await expectReject(anon.createRoom(), 'USERNAME_REQUIRED', 'create gate');
    await expectReject(anon.enterLobby(), 'USERNAME_REQUIRED', 'lobby gate');
    await expectReject(anon.findMatch(), 'USERNAME_REQUIRED', 'queue gate');
    await expectReject(anon.invitePlayer('user-a'), 'USERNAME_REQUIRED', 'invite gate');
    assert(required > 0, 'panel hook fired');
    assert(anon.getUsernameState().needsUsername === true, 'needsUsername');
    assert(anon.user.displayName === null, 'no Google-name fallback');
    assert(transport.lobbyPresence.size === 0, 'no presence written');
    host.dispose(); anon.dispose();
  });

  await test('username gate: claim opens online, name is username everywhere', async () => {
    const transport = new MockTransport();
    const p1 = await makePlayer(transport, 'user-a', null);
    const state = await p1.claimUsername('Alice1');
    assert(state.username === 'Alice1' && !state.needsUsername, 'claimed');
    const p2 = await makePlayer(transport, 'user-b', 'Bob22');
    await p1.enterLobby();
    const rows = [...transport.lobbyPresence.values()];
    assert(rows[0].username === 'Alice1', 'presence username');
    const room = await p1.createRoom();
    assert(room.players[0].displayName === 'Alice1', 'room username');
    const joined = await p2.joinRoom(room.code);
    assert(joined.players[1].displayName === 'Bob22', 'joiner username');
    const blob = JSON.stringify([...transport.rooms.values()]) +
      JSON.stringify(rows);
    assert(!/Google/.test(blob), 'Google name leaked');
    assert(!/Player-/.test(blob), 'Player-XXXX leaked');
    p1.dispose(); p2.dispose();
  });

  await test('username gate: existing profile resolves straight through', async () => {
    const transport = new MockTransport();
    transport.profiles.set('user-a',
      { username: 'Alice1', usernameLower: 'alice1', createdAt: 1 });
    transport.usernames.set('alice1', { uid: 'user-a' });
    const core = new NTHOnlineCore({ transport });
    core.setUser({ uid: 'user-a', displayName: 'Google Alice' });
    core.setAdapter(adapter);
    const state = await core.resolveUsername();
    assert(state.username === 'Alice1', 'resolved');
    assert(core.user.displayName === 'Alice1', 'displayName=username');
    const room = await core.createRoom();
    assert(room.players[0].displayName === 'Alice1', 'room name');
    core.dispose();
  });

  await test('username claim: taken/case-variant/invalid/reserved/permanent', async () => {
    const transport = new MockTransport();
    const a = await makePlayer(transport, 'user-a', 'Alice1');
    const b = await makePlayer(transport, 'user-b', null);
    await expectReject(b.claimUsername('alice1'), 'username-taken', 'case variant');
    await expectReject(b.claimUsername('ab'), 'username-invalid', 'too short');
    await expectReject(b.claimUsername('1abc'), 'username-invalid', 'starts digit');
    await expectReject(b.claimUsername('has space'), 'username-invalid', 'space');
    await expectReject(b.claimUsername('admin'), 'username-invalid', 'reserved');
    await expectReject(b.claimUsername('f_u_c_k'), 'username-invalid', 'profane');
    assert(validateUsername('Good_Name9').ok, 'valid name');
    await b.claimUsername('Bob22');
    await expectReject(b.claimUsername('Other3'), 'username-permanent', 'permanent');
    a.dispose(); b.dispose();
  });

  /* ---------- lobby presence / visibility ---------- */
  await test('lobby: presence, cap 25, expiry filter, wait/W-L passthrough', async () => {
    const transport = new MockTransport();
    const now = Date.now();
    for (let i = 0; i < 30; i++) {
      transport.lobbyPresence.set('regicide_seed' + i, {
        gameId: 'regicide', uid: 'seed' + i, username: 'Seed' + i,
        status: i === 0 ? 'inGame' : 'available',
        updatedAt: now + i, expiresAt: now + 300000 });
    }
    transport.lobbyPresence.set('regicide_stale', {
      gameId: 'regicide', uid: 'stale', username: 'Stale1',
      status: 'available', updatedAt: now - 999999, expiresAt: now - 1 });
    const me = await makePlayer(transport, 'user-a', 'Alice1');
    const { rows } = await me.enterLobby(null,
      { wins: 7, losses: 2, waitingSince: now - 45000 });
    assert(rows.length === 25, 'cap 25, got ' + rows.length);
    assert(!rows.some((r) => r.uid === 'stale'), 'expired filtered');
    const mine = transport.lobbyPresence.get('regicide_user-a');
    assert(mine.wins === 7 && mine.losses === 2 &&
      mine.waitingSince === now - 45000, 'wait/W-L passthrough');
    assert(mine.username === 'Alice1' && mine.status === 'available', 'presence doc');
    await tick(25);
    const lobbyRows = me.getState().lobby.rows;
    const inGame = lobbyRows.find((r) => r.uid === 'seed0');
    assert(inGame && inGame.inviteable === false, 'in-game not inviteable');
    await me.leaveLobby();
    assert(!transport.lobbyPresence.has('regicide_user-a'), 'presence deleted');
    me.dispose();
  });

  await test('lobby: hidden = no presence write, can still invite/find match', async () => {
    const transport = new MockTransport();
    const hidden = await makePlayer(transport, 'user-a', 'Alice1');
    const visible = await makePlayer(transport, 'user-b', 'Bob22');
    await hidden.enterLobby(null, { visible: false });
    await visible.enterLobby();
    assert(!transport.lobbyPresence.has('regicide_user-a'), 'hidden not listed');
    assert(transport.lobbyPresence.has('regicide_user-b'), 'visible listed');
    const invite = await hidden.invitePlayer('user-b');
    assert(invite.status === 'pending', 'hidden can invite');
    await hidden.cancelInvite();
    await tick(25);
    const found = await hidden.findMatch();
    assert(found.status === 'waiting', 'hidden can find match');
    await hidden.cancelQueue();
    await hidden.setLobbyVisibility(true);
    assert(transport.lobbyPresence.has('regicide_user-a'), 'toggle visible writes');
    await hidden.setLobbyVisibility(false);
    assert(!transport.lobbyPresence.has('regicide_user-a'), 'toggle hidden deletes');
    hidden.dispose(); visible.dispose();
  });

  /* ---------- queue ---------- */
  await test('queue: oldest non-own unexpired claimed, settings shown first', async () => {
    const transport = new MockTransport();
    const older = await makePlayer(transport, 'user-a', 'Alice1');
    const newer = await makePlayer(transport, 'user-b', 'Bob22');
    const seeker = await makePlayer(transport, 'user-c', 'Carol3');
    const r1 = await older.findMatch(null,
      { settings: { gameLength: 50 }, reconnectSeconds: 120 });
    // Backdate older room so FIFO order is unambiguous.
    transport.rooms.get(r1.room.code).createdAt = Date.now() - 10000;
    const r2 = await newer.findMatch(null, { settings: { gameLength: 50 } });
    assert(r2.status === 'match-found' && r2.room.code === r1.room.code,
      'newer sees older first');
    await newer.declineMatch(r1.room.code); // newer creates own public room
    const mf = await seeker.findMatch();
    assert(mf.status === 'match-found', 'match found');
    assert(mf.room.code === r1.room.code, 'oldest claimed first');
    assert(mf.room.reconnectSeconds === 120, 'reconnect shown pre-accept');
    assert(mf.room.state.settings.gameLength === 50, 'settings shown pre-accept');
    const matched = await seeker.acceptMatch(mf.room.code);
    assert(matched.status === 'matched' && matched.room.status === 'playing',
      'accepted');
    assert(matched.room.players[0].uid === 'user-a' &&
      matched.room.players[1].uid === 'user-c', 'host White, joiner Black');
    [older, newer, seeker].forEach((c) => c.dispose());
  });

  await test('queue: claim race — one joins, other plain message, no stuck lock', async () => {
    const transport = new MockTransport();
    const host = await makePlayer(transport, 'user-a', 'Alice1');
    await host.findMatch();
    const b = await makePlayer(transport, 'user-b', 'Bob22');
    const c = await makePlayer(transport, 'user-c', 'Carol3');
    const mfB = await b.findMatch();
    const mfC = await c.findMatch();
    assert(mfB.room.code === mfC.room.code, 'same candidate');
    const won = await b.acceptMatch(mfB.room.code);
    assert(won.status === 'matched', 'winner matched');
    const err = await expectReject(c.acceptMatch(mfC.room.code),
      'QUEUE_RACE', 'loser race');
    assert(/just taken/.test(err.message), 'plain race message');
    assert(!(await transport.getLock('user-c')), 'loser lock not stuck');
    assert(c.room === null, 'loser not in room');
    [host, b, c].forEach((x) => x.dispose());
  });

  await test('queue: autoAccept claims; expired/own rooms skipped', async () => {
    const transport = new MockTransport();
    const host = await makePlayer(transport, 'user-a', 'Alice1');
    const waiting = await host.findMatch();
    transport.rooms.get(waiting.room.code).waitingExpiresAt = Date.now() - 1;
    const seeker = await makePlayer(transport, 'user-b', 'Bob22');
    const res = await seeker.findMatch(null, { autoAccept: true });
    assert(res.status === 'waiting', 'expired room skipped, own room created');
    assert(res.room.code !== waiting.room.code, 'new room');
    const third = await makePlayer(transport, 'user-c', 'Carol3');
    const matched = await third.findMatch(null, { autoAccept: true });
    assert(matched.status === 'matched', 'autoAccept matched');
    [host, seeker, third].forEach((x) => x.dispose());
  });

  await test('queue: 60s fallback offer, keep waiting re-arms, cancel frees', async () => {
    const transport = new MockTransport();
    const seeker = await makePlayer(transport, 'user-a', 'Alice1',
      { queueFallbackMs: 40 });
    let offer = null;
    seeker.onQueueFallback((o) => { offer = o; });
    const res = await seeker.findMatch();
    assert(res.status === 'waiting', 'waiting');
    await tick(70);
    assert(offer && offer.options.join(',') === 'play-ai,friend-code,keep-waiting',
      'fallback offer');
    assert(seeker.getState().queue.fallbackOffered, 'fallback state');
    offer = null;
    await seeker.keepWaiting();
    await tick(70);
    assert(offer, 'keep waiting re-armed');
    const code = seeker.room.code;
    await seeker.cancelQueue();
    assert(seeker.room === null, 'cancel leaves room');
    assert(!transport.rooms.has(code), 'waiting room deleted');
    assert(!(await transport.getLock('user-a')), 'lock freed');
    seeker.dispose();
  });

  /* ---------- invites ---------- */
  await test('invite: accept joins invite room, usernames/settings/reconnect', async () => {
    const transport = new MockTransport();
    const host = await makePlayer(transport, 'user-a', 'Alice1');
    const guest = await makePlayer(transport, 'user-b', 'Bob22');
    await host.enterLobby();
    await guest.enterLobby();
    let event = null;
    host.onInviteEvent((e) => { event = e; });
    const invite = await host.invitePlayer('user-b', null,
      { reconnectSeconds: 60, settings: { gameLength: 50 } });
    assert(invite.status === 'pending' && invite.fromUsername === 'Alice1',
      'invite doc');
    assert(invite.expiresAt - invite.createdAt === 60000, '60s expiry');
    await tick(25);
    assert(guest.getState().incomingInvites.length === 1, 'invitee sees invite');
    const { room } = await guest.acceptInvite(invite);
    await tick(25);
    assert(room.status === 'playing' && room.visibility === 'invite', 'playing');
    assert(room.reconnectSeconds === 60, 'host reconnect carried');
    assert(room.players[0].displayName === 'Alice1' &&
      room.players[1].displayName === 'Bob22', 'usernames in room');
    assert(event && event.type === 'accepted', 'host accepted event');
    assert(transport.lobbyPresence.size === 0, 'presence deleted on match start');
    host.dispose(); guest.dispose();
  });

  await test('invite: decline frees host, cooldown blocks same-pair re-invite', async () => {
    const transport = new MockTransport();
    const host = await makePlayer(transport, 'user-a', 'Alice1',
      { inviteCooldownMs: 60 });
    const guest = await makePlayer(transport, 'user-b', 'Bob22');
    const other = await makePlayer(transport, 'user-c', 'Carol3');
    let event = null;
    host.onInviteEvent((e) => { event = e; });
    await host.enterLobby();
    await guest.enterLobby();
    await tick(25);
    const invite = await host.invitePlayer('user-b');
    await guest.declineInvite(invite);
    await tick(30);
    assert(event && event.type === 'declined' && event.toUid === 'user-b',
      'decline event');
    assert(event.message === 'Bob22 declined your invite',
      'decline copy: ' + event.message);
    assert(host.room === null, 'host room closed');
    assert(!(await transport.getLock('user-a')), 'host lock released');
    await expectReject(host.invitePlayer('user-b'), 'INVITE_COOLDOWN', 'cooldown');
    const inv2 = await host.invitePlayer('user-c'); // different pair OK
    assert(inv2.status === 'pending', 'other pair not cooled down');
    await expectReject(host.invitePlayer('user-b'), 'ALREADY_IN_GAME',
      'one pending / lock');
    await host.cancelInvite();
    await tick(30);
    assert(host.room === null && !(await transport.getLock('user-a')),
      'cancel frees host');
    await tick(80); // cooldown lapses
    const inv3 = await host.invitePlayer('user-b');
    assert(inv3.status === 'pending', 're-invite after cooldown');
    await host.cancelInvite();
    [host, guest, other].forEach((c) => c.dispose());
  });

  await test('invite: expiry frees both sides, accept after expiry rejected', async () => {
    const transport = new MockTransport();
    const host = await makePlayer(transport, 'user-a', 'Alice1',
      { inviteTtlMs: 40 });
    const guest = await makePlayer(transport, 'user-b', 'Bob22');
    let event = null;
    host.onInviteEvent((e) => { event = e; });
    const invite = await host.invitePlayer('user-b');
    await tick(90);
    assert(event && event.type === 'expired', 'host expiry event');
    assert(host.room === null && !(await transport.getLock('user-a')),
      'host freed on expiry');
    await expectReject(guest.acceptInvite(invite), 'INVITE_NOT_PENDING',
      'accept expired');
    assert(!(await transport.getLock('user-b')), 'guest never locked');
    host.dispose(); guest.dispose();

    // Accept attempted after expiresAt but before host timer fires.
    const t2 = new MockTransport();
    const h2 = await makePlayer(t2, 'user-a', 'Alice1');
    const g2 = await makePlayer(t2, 'user-b', 'Bob22');
    const inv2 = await h2.invitePlayer('user-b');
    t2.invites.get(inv2.id).expiresAt = Date.now() - 1;
    await expectReject(g2.acceptInvite(inv2), 'INVITE_EXPIRED', 'late accept');
    assert(t2.invites.get(inv2.id).status === 'expired', 'marked expired');
    h2.dispose(); g2.dispose();
  });

  await test('invite: only invitee answers, only host cancels', async () => {
    const transport = new MockTransport();
    const host = await makePlayer(transport, 'user-a', 'Alice1');
    const guest = await makePlayer(transport, 'user-b', 'Bob22');
    const invite = await host.invitePlayer('user-b');
    await expectReject(host.declineInvite(invite), 'INVITE_FORBIDDEN',
      'host cannot decline');
    await expectReject(guest.cancelInvite(), 'NO_PENDING_INVITE',
      'guest has no outgoing');
    await expectReject(
      transport.transitionInvite(invite.id, 'cancelled', 'user-b'),
      'INVITE_FORBIDDEN', 'invitee cannot cancel');
    await host.cancelInvite();
    host.dispose(); guest.dispose();
  });

  /* ---------- reconnect / disconnect ---------- */
  await test('reconnect: presence heartbeat docs, countdown, claim after limit', async () => {
    const { transport, p1, p2, code } = await twoPlayerRoom(
      { reconnectSeconds: 60 });
    await tick(25);
    assert(transport.roomPresence.has(code + '_user-a'), 'host presence');
    assert(transport.roomPresence.has(code + '_user-b'), 'guest presence');
    assert(p1.getOpponentPresence().connected, 'connected initially');
    // Opponent last seen 45s ago: disconnected chip, ~15s remaining.
    const stale = Date.now() - 45000;
    transport.roomPresence.get(code + '_user-b').lastSeen = stale;
    p1._opponentPresence = { roomCode: code, uid: 'user-b', lastSeen: stale };
    const mid = p1.getOpponentPresence();
    assert(mid.disconnected && mid.secondsRemaining >= 14 &&
      mid.secondsRemaining <= 16, 'countdown ' + mid.secondsRemaining);
    assert(!mid.claimable, 'not claimable yet');
    await expectReject(p1.claimDisconnectWin(), 'RECONNECT_NOT_EXPIRED',
      'claim before limit');
    // Past the limit: claim wins by forfeit, result + locks cleaned.
    transport.roomPresence.get(code + '_user-b').lastSeen = Date.now() - 61000;
    const claimed = await p1.claimDisconnectWin();
    await tick(25);
    assert(claimed.status === 'finished' && claimed.winnerSide === 0 &&
      claimed.forfeit === true, 'claim finished');
    const result = transport.results.get(code + '-1');
    assert(result && result.winnerDisplayName === 'Alice1' &&
      result.loserDisplayName === 'Bob22', 'claim result usernames');
    assert(!(await transport.getLock('user-a')), 'claimer lock freed');
    p1.dispose(); p2.dispose();
  });

  await test('reconnect: no-limit has no claim path, waiting state', async () => {
    const { transport, p1, p2, code } = await twoPlayerRoom(
      { reconnectSeconds: null });
    const stale = Date.now() - 3600000;
    transport.roomPresence.get(code + '_user-b').lastSeen = stale;
    p1._opponentPresence = { roomCode: code, uid: 'user-b', lastSeen: stale };
    const state = p1.getOpponentPresence();
    assert(state.disconnected && state.waiting, 'waiting, no countdown');
    assert(state.secondsRemaining === null && !state.claimable, 'no claim');
    await expectReject(p1.claimDisconnectWin(), 'NO_RECONNECT_LIMIT',
      'no-limit claim');
    const room = await transport.getRoom(code);
    assert(room.status === 'playing', 'game still waits');
    p1.dispose(); p2.dispose();
  });

  await test('reconnect: slow connected play never claimable (no move clock)', async () => {
    const { transport, p1, p2, code } = await twoPlayerRoom(
      { reconnectSeconds: 60 });
    // Long think, but presence fresh.
    transport.roomPresence.get(code + '_user-b').lastSeen = Date.now();
    await expectReject(p1.claimDisconnectWin(), 'RECONNECT_NOT_EXPIRED',
      'slow move claim');
    assert(p1.getOpponentPresence().connected, 'connected chip');
    p1.dispose(); p2.dispose();
  });

  /* ---------- one-game lock ---------- */
  await test('lock: second create/join/queue/invite blocked, exact message', async () => {
    const transport = new MockTransport();
    const p1 = await makePlayer(transport, 'user-a', 'Alice1');
    const room = await p1.createRoom();
    const p1b = new NTHOnlineCore({ transport });
    p1b.setUser({ uid: 'user-a', displayName: 'Google Alice1' });
    p1b.setAdapter(adapter);
    await p1b.resolveUsername();
    const err = await expectReject(p1b.createRoom(), 'ALREADY_IN_GAME', '2nd create');
    assert(err.message === ALREADY_IN_GAME_MSG, 'exact lock message');
    const host2 = await makePlayer(transport, 'user-b', 'Bob22');
    const room2 = await host2.createRoom();
    await expectReject(p1b.joinRoom(room2.code), 'ALREADY_IN_GAME', 'join locked');
    await expectReject(p1b.findMatch(), 'ALREADY_IN_GAME', 'queue locked');
    await expectReject(p1b.invitePlayer('user-b'), 'ALREADY_IN_GAME', 'invite locked');
    const status = await p1.getLockStatus();
    assert(status.locked && status.activeRoomCode === room.code, 'lock status');
    // Stale lock reclaimable.
    await p1.leaveRoom();
    transport.locks.set('user-a', { uid: 'user-a', activeRoomCode: 'ZZZZZZ',
      gameId: 'regicide', updatedAt: Date.now() - 11 * 60 * 1000 });
    const reclaimed = await p1b.createRoom();
    assert(reclaimed.code !== 'ZZZZZZ', 'stale lock reclaimed');
    [p1, p1b, host2].forEach((c) => c.dispose());
  });

  /* ---------- quota ---------- */
  await test('quota: resource-exhausted anywhere -> exact generic message', async () => {
    const quotaErr = () => {
      const e = new Error('RESOURCE_EXHAUSTED: Quota exceeded.');
      e.code = 'resource-exhausted';
      return e;
    };
    // Profile read
    const t1 = new MockTransport();
    const c1 = new NTHOnlineCore({ transport: t1 });
    c1.setUser({ uid: 'user-a', displayName: 'Google A' });
    c1.setAdapter(adapter);
    t1.getProfile = () => Promise.reject(quotaErr());
    let err = await expectReject(c1.resolveUsername(), 'QUOTA_UNAVAILABLE', 'profile quota');
    assert(err.message === QUOTA_EXACT, 'exact quota message');
    assert(!/RESOURCE_EXHAUSTED|Quota exceeded/.test(err.message), 'no raw text');
    // Room create
    const t2 = new MockTransport();
    const c2 = await makePlayer(t2, 'user-a', 'Alice1');
    t2.atomicCreateRoom = () => Promise.reject(quotaErr());
    err = await expectReject(c2.createRoom(), 'QUOTA_UNAVAILABLE', 'create quota');
    assert(err.message === QUOTA_EXACT, 'create quota exact');
    // Move
    const { transport, p1, p2 } = await twoPlayerRoom();
    transport.runRoomTransaction = () => Promise.reject(quotaErr());
    err = await expectReject(p1.submitMove({ add: 1 }), 'QUOTA_UNAVAILABLE', 'move quota');
    assert(err.message === QUOTA_EXACT, 'move quota exact');
    // Lobby + queue query + invite create
    const t3 = new MockTransport();
    const c3 = await makePlayer(t3, 'user-a', 'Alice1');
    t3.setLobbyPresence = () => Promise.reject(quotaErr());
    err = await expectReject(c3.enterLobby(), 'QUOTA_UNAVAILABLE', 'lobby quota');
    assert(err.message === QUOTA_EXACT, 'lobby quota exact');
    const t4 = new MockTransport();
    const c4 = await makePlayer(t4, 'user-a', 'Alice1');
    t4.queryPublicWaitingRooms = () => Promise.reject(quotaErr());
    err = await expectReject(c4.findMatch(), 'QUOTA_UNAVAILABLE', 'queue quota');
    assert(err.message === QUOTA_EXACT, 'queue quota exact');
    [c1, c2, p1, p2, c3, c4].forEach((c) => c.dispose());
  });

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} tests passed.`);
  if (passed !== results.length) {
    console.log('Failed: ' + results.filter((r) => !r.pass)
      .map((r) => r.name).join(' | '));
    process.exit(1);
  }
  process.exit(0);
})();
