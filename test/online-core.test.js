/* NTH STAR Online SDK — Node unit tests for the transport-agnostic core.
 *
 * Kit copy of tic-tac-whoa/prototype/online-core.test.js (the v1.0.0
 * harness). The ONLY change from that file is the require line below:
 * it loads the canonical src/online-1.1.0.js instead of a per-game copy.
 * Run from this folder: node online-core.test.js
 *
 * Runs against MockTransport (in-memory, same interface as
 * FirebaseTransport). No network, no Firebase project, no browser.
 * Exit code 0 = all tests passed; non-zero = at least one failure.
 * Each test prints PASS / FAIL on its own line so the parent can report
 * per-test results. Live Firestore (real nth-star project) is NOT tested
 * here — that needs the Firebase Console steps first.
 */
'use strict';

const {
  VERSION,
  normalizeRoomCode,
  NTHOnlineCore,
  MockTransport,
} = require('../src/online-1.1.0.js');

const ALREADY_IN_GAME_MSG = 'you are already in a game, finish or leave it first';

// --- Test adapter: a trivial counting game -------------------------------
// state {count}. A move {add:1} increments. First to 3 wins. A move with
// bonus:true keeps the turn (bonus-turn path). A move with draw:true
// ends the game as a draw. Mirrors the adapter contract Tic Tac Triumph
// must satisfy (bonusTurn / winner / draw returns from applyMove).
const adapter = {
  gameId: 'tic-tac-triumph',
  createInitialState: () => ({ count: 0 }),
  isLegalMove: (state, move, side) =>
    !!move && move.add === 1 && state.count < 3 && (side === 0 || side === 1),
  applyMove: (state, move, side) => {
    const next = { count: state.count + 1 };
    if (move.draw) return { state: next, bonusTurn: false, winner: null, draw: true };
    return {
      state: next,
      bonusTurn: !!move.bonus,
      winner: next.count >= 3 ? side : null,
      draw: false,
    };
  },
};

const USER_A = { uid: 'user-a', displayName: 'Alice', email: 'a@example.com' };
const USER_B = { uid: 'user-b', displayName: 'Bob', email: 'b@example.com' };
const USER_C = { uid: 'user-c', displayName: 'Carol', email: 'c@example.com' };

function makeCore(transport, user) {
  const core = new NTHOnlineCore({ transport });
  core.setUser(user);
  core.setAdapter(adapter);
  return core;
}

// Two players in a fresh playing room. Returns {transport, p1, p2, code}.
async function twoPlayerRoom() {
  const transport = new MockTransport();
  const p1 = makeCore(transport, USER_A);
  const p2 = makeCore(transport, USER_B);
  const room = await p1.createRoom();
  await p2.joinRoom(room.code);
  return { transport, p1, p2, code: room.code };
}

// Play until someone wins (3 counting moves, alternating, P1 starts).
// Returns the finished room as seen by p1.
async function playToWin(p1, p2) {
  await p1.submitMove({ add: 1 }); // count 1
  await p2.submitMove({ add: 1 }); // count 2
  const finished = await p1.submitMove({ add: 1 }); // count 3, P1 wins
  await tick();
  return finished;
}

function tick(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms || 10));
}

async function expectReject(promise, code, label) {
  try {
    await promise;
  } catch (err) {
    if (code && err.code !== code) {
      throw new Error(`${label}: rejected with code ${err.code}, expected ${code} (${err.message})`);
    }
    return err;
  }
  throw new Error(`${label}: expected rejection (${code || 'any'}), but it resolved`);
}

// --- Tiny runner ---------------------------------------------------------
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
  await test('1. out-of-turn move is rejected', async () => {
    const { p1, p2 } = await twoPlayerRoom();
    // P2 moves first: it is P1's turn (side 0 starts).
    const err = await expectReject(p2.submitMove({ add: 1 }), 'NOT_YOUR_TURN', 'p2 early move');
    if (!/not your turn/i.test(err.message)) throw new Error('wrong message: ' + err.message);
    if (p1.room.moveCount !== 0) throw new Error('moveCount changed on rejected move');
  });

  await test('2. double-submit applies once (concurrent identical moves)', async () => {
    const { transport, p1, p2, code } = await twoPlayerRoom();
    const [r1, r2] = await Promise.allSettled([
      p1.submitMove({ add: 1 }),
      p1.submitMove({ add: 1 }),
    ]);
    const settled = [r1, r2];
    const fulfilled = settled.filter((r) => r.status === 'fulfilled');
    const rejected = settled.filter((r) => r.status === 'rejected');
    if (fulfilled.length !== 1 || rejected.length !== 1) {
      throw new Error(`expected 1 applied + 1 rejected, got ${fulfilled.length} + ${rejected.length}`);
    }
    if (rejected[0].reason.code !== 'NOT_YOUR_TURN' && rejected[0].reason.code !== 'STALE_STATE') {
      throw new Error('second submit rejected with unexpected code: ' + rejected[0].reason.code);
    }
    const room = await transport.getRoom(code);
    if (room.moveCount !== 1) throw new Error('moveCount is ' + room.moveCount + ', expected 1');
    if (room.state.count !== 1) throw new Error('state.count is ' + room.state.count + ', expected 1');
    if (!room.lastMoveId) throw new Error('lastMoveId was not recorded');
    void p2;
  });

  await test('3. invalid move is rejected', async () => {
    const { p1 } = await twoPlayerRoom();
    await expectReject(p1.submitMove({ add: 99 }), 'ILLEGAL_MOVE', 'illegal move');
    await expectReject(p1.submitMove(null), 'ILLEGAL_MOVE', 'null move');
    if (p1.room.moveCount !== 0) throw new Error('moveCount changed on illegal move');
  });

  await test('4. full room rejects a third join', async () => {
    const { transport, p1, p2, code } = await twoPlayerRoom();
    const p3 = makeCore(transport, USER_C);
    await expectReject(p3.joinRoom(code), 'ROOM_FULL', 'third join');
    void p1; void p2;
  });

  await test('5. finished room rejects join', async () => {
    const { transport, p1, p2, code } = await twoPlayerRoom();
    await playToWin(p1, p2);
    const p3 = makeCore(transport, USER_C);
    const err = await expectReject(p3.joinRoom(code), 'ROOM_FINISHED', 'join finished room');
    if (!/already finished/i.test(err.message)) throw new Error('wrong message: ' + err.message);
  });

  await test('6. version mismatch rejects join with update message', async () => {
    const transport2 = new MockTransport();
    const host = makeCore(transport2, USER_A);
    const waiting = await host.createRoom();
    // Simulate an old-client room: rewrite its version in the store.
    transport2.rooms.get(waiting.code).version = '0.9.0';
    const joiner = makeCore(transport2, USER_B);
    const err = await expectReject(joiner.joinRoom(waiting.code), 'VERSION_MISMATCH', 'old version join');
    if (!/update your game/i.test(err.message)) {
      throw new Error('version message must tell the user to update: ' + err.message);
    }
  });

  await test('7. code normalisation (lower-case, spaces, hyphens)', async () => {
    const { p1, p2, code } = await twoPlayerRoom();
    void p1; void p2;
    if (normalizeRoomCode(' ' + code.toLowerCase() + ' ') !== code) {
      throw new Error('lower-case + spaces did not normalise to ' + code);
    }
    const dashed = (code.slice(0, 3) + '-' + code.slice(3)).toLowerCase();
    if (normalizeRoomCode(dashed) !== code) {
      throw new Error('hyphenated lower-case did not normalise to ' + code);
    }
    if (normalizeRoomCode('ABCDEF') !== 'ABCDEF') throw new Error('plain code changed');
  });

  await test('7b. join works with lower-case code with spaces', async () => {
    const transport = new MockTransport();
    const host = makeCore(transport, USER_A);
    const room = await host.createRoom();
    const joiner = makeCore(transport, USER_B);
    const joined = await joiner.joinRoom('  ' + room.code.toLowerCase() + ' ');
    if (joined.status !== 'playing') throw new Error('join did not start the game');
  });

  await test('8. room code collision does not overwrite', async () => {
    const transport = new MockTransport();
    // Seed a room at code AAAAAA.
    const seeded = {
      gameId: 'tic-tac-triumph', version: VERSION, status: 'waiting',
      players: [{ uid: 'someone-else', displayName: 'Seed', side: 0 }],
      turn: 0, state: { count: 99 }, moveCount: 0,
      createdAt: Date.now(), updatedAt: Date.now(),
      winnerSide: null, winnerUid: null, forfeit: false, gameNo: 1,
      starterSide: 0, rematchRequestedBy: null, lastMoveId: null,
    };
    transport.rooms.set('AAAAAA', seeded);
    // Force the first generated code to be AAAAAA (bytes 0 -> 'A'), then
    // let the real crypto take over for the retry. globalThis.crypto is
    // getter-only in Node, so replace it via defineProperty.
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
      const creator = makeCore(transport, USER_A);
      const room = await creator.createRoom();
      if (room.code === 'AAAAAA') throw new Error('create overwrote the colliding room');
      const after = transport.rooms.get('AAAAAA');
      if (!after || after.state.count !== 99 || after.players[0].uid !== 'someone-else') {
        throw new Error('seeded room was modified by the colliding create');
      }
      if (!transport.rooms.get(room.code)) throw new Error('new room was not stored');
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: realCrypto, configurable: true });
    }
  });

  await test('9. lock: create-if-absent, second create/join blocked (exact message)', async () => {
    const transport = new MockTransport();
    const p1 = makeCore(transport, USER_A);
    const room = await p1.createRoom();
    const lock = await transport.getLock(USER_A.uid);
    if (!lock || lock.activeRoomCode !== room.code) throw new Error('lock was not created with the room');
    // Second create while locked, same user, fresh core.
    const p1b = makeCore(transport, USER_A);
    const err = await expectReject(p1b.createRoom(), 'ALREADY_IN_GAME', 'second create');
    if (err.message !== ALREADY_IN_GAME_MSG) {
      throw new Error('lock message must be exact; got: ' + err.message);
    }
    // Second join while locked.
    const host2 = makeCore(transport, USER_B);
    const room2 = await host2.createRoom();
    const err2 = await expectReject(p1b.joinRoom(room2.code), 'ALREADY_IN_GAME', 'join while locked');
    if (err2.message !== ALREADY_IN_GAME_MSG) {
      throw new Error('join lock message must be exact; got: ' + err2.message);
    }
    const status = await p1.getLockStatus();
    if (!status.locked || status.activeRoomCode !== room.code) {
      throw new Error('getLockStatus did not report the live lock');
    }
  });

  await test('10. stale lock (>10 min) is reclaimed, fresh lock is not', async () => {
    const transport = new MockTransport();
    const p1 = makeCore(transport, USER_A);
    await p1.createRoom();
    await p1.leaveRoom(); // clean leave so only a hand-made stale lock remains
    // Hand-place a stale lock (11 min old).
    transport.locks.set(USER_A.uid, {
      uid: USER_A.uid, activeRoomCode: 'ZZZZZZ',
      gameId: 'tic-tac-triumph', updatedAt: Date.now() - 11 * 60 * 1000,
    });
    const p1b = makeCore(transport, USER_A);
    const room = await p1b.createRoom(); // must succeed via reclamation
    const lock = await transport.getLock(USER_A.uid);
    if (!lock || lock.activeRoomCode !== room.code) {
      throw new Error('stale lock was not replaced by the new room lock');
    }
    const status = await p1b.getLockStatus();
    if (status.stale) throw new Error('fresh lock reported as stale');
    // Fresh lock blocks again.
    const p1c = makeCore(transport, USER_A);
    await expectReject(p1c.createRoom(), 'ALREADY_IN_GAME', 'fresh lock blocks');
  });

  await test('11. rematch increments gameNo, winner starts next game', async () => {
    const { transport, p1, p2, code } = await twoPlayerRoom();
    const finished = await playToWin(p1, p2);
    if (finished.status !== 'finished' || finished.winnerSide !== 0) {
      throw new Error('expected P1 (side 0) to win; got ' + JSON.stringify(finished.winnerSide));
    }
    // Result write: one doc, deterministic id, winner fields set.
    await tick(20);
    const result = transport.results.get(code + '-1');
    if (!result) throw new Error('no gameResults doc written for game 1');
    if (result.winnerSide !== 0 || result.winnerUid !== USER_A.uid) {
      throw new Error('result winner fields wrong: ' + JSON.stringify(result));
    }
    if (result.players.join(',') !== [USER_A.uid, USER_B.uid].join(',')) {
      throw new Error('result players wrong');
    }
    // Rematch by the winner: new game, winner starts.
    const next = await p1.rematch();
    if (next.gameNo !== 2) throw new Error('gameNo is ' + next.gameNo + ', expected 2');
    if (next.status !== 'playing' || next.moveCount !== 0) {
      throw new Error('rematch did not reset to a fresh playing game');
    }
    if (next.turn !== 0) throw new Error('winner (side 0) should start game 2, turn is ' + next.turn);
    if (next.state.count !== 0) throw new Error('rematch state was not fresh');
    // Second rematch initiation for the same finished game is rejected
    // (the game is playing now, so rematch is not available).
    await expectReject(p2.rematch(), 'NOT_FINISHED', 'second rematch');
    // Both players' locks were re-created for game 2 (opponent via snapshot).
    await tick(20);
    const lockA = await transport.getLock(USER_A.uid);
    const lockB = await transport.getLock(USER_B.uid);
    if (!lockA || lockA.activeRoomCode !== code) throw new Error('P1 lock missing after rematch');
    if (!lockB || lockB.activeRoomCode !== code) throw new Error('P2 lock missing after rematch');
  });

  await test('12. draw result: winnerSide null, winnerUid null, draw:true', async () => {
    const { transport, p1, p2, code } = await twoPlayerRoom();
    await p1.submitMove({ add: 1 }); // count 1
    await p2.submitMove({ add: 1 }); // count 2
    const finished = await p1.submitMove({ add: 1, draw: true });
    if (finished.status !== 'finished') throw new Error('draw move did not finish the game');
    if (finished.winnerSide !== null) throw new Error('draw must have winnerSide null');
    await tick(20);
    const result = transport.results.get(code + '-1');
    if (!result) throw new Error('no gameResults doc for the draw');
    if (result.winnerSide !== null || result.winnerUid !== null || result.draw !== true) {
      throw new Error('draw result fields wrong: ' + JSON.stringify(result));
    }
    if (result.winnerDisplayName !== null || result.loserUid !== null) {
      throw new Error('draw result must null out winner/loser names: ' + JSON.stringify(result));
    }
  });

  await test('13. bonus turn keeps the same turn (Roll-a-Six path)', async () => {
    const { p1, p2 } = await twoPlayerRoom();
    const after = await p1.submitMove({ add: 1, bonus: true });
    if (after.turn !== 0) throw new Error('bonus turn must keep turn at 0, got ' + after.turn);
    if (after.moveCount !== 1) throw new Error('bonus move must still count, moveCount ' + after.moveCount);
    // P1 moves again (still their turn), then it flips to P2.
    const after2 = await p1.submitMove({ add: 1 });
    if (after2.turn !== 1) throw new Error('turn should flip to 1 after a normal move, got ' + after2.turn);
    void p2;
  });

  await test('14. draw rematch keeps the same starter as last game', async () => {
    const { p1, p2 } = await twoPlayerRoom();
    await p1.submitMove({ add: 1 });
    await p2.submitMove({ add: 1 });
    await p1.submitMove({ add: 1, draw: true });
    await tick(10);
    const next = await p2.rematch(); // loser initiates; starter stays side 0
    if (next.turn !== 0) throw new Error('draw rematch must keep starter 0, turn is ' + next.turn);
    if (next.gameNo !== 2) throw new Error('gameNo should be 2, got ' + next.gameNo);
  });

  await test('15. leave mid-game forfeits (other player wins), lock deleted', async () => {
    const { transport, p1, p2, code } = await twoPlayerRoom();
    await p1.submitMove({ add: 1 });
    await p2.leaveRoom(); // P2 forfeits; P1 wins
    await tick(20);
    const room = await transport.getRoom(code);
    if (!room || room.status !== 'finished') throw new Error('room was not finished by the forfeit');
    if (room.winnerSide !== 0 || room.forfeit !== true) {
      throw new Error('forfeit fields wrong: ' + JSON.stringify({ w: room.winnerSide, f: room.forfeit }));
    }
    const result = transport.results.get(code + '-1');
    if (!result || result.forfeit !== true || result.winnerUid !== USER_A.uid) {
      throw new Error('forfeit result missing or wrong: ' + JSON.stringify(result));
    }
    const lockB = await transport.getLock(USER_B.uid);
    if (lockB) throw new Error('forfeiting player lock was not deleted');
    void p1;
  });

  const passed = results.filter((r) => r.pass).length;
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${passed}/${results.length} tests passed.`);
  if (failed.length) {
    console.log('Failed: ' + failed.map((r) => r.name).join(' | '));
    process.exit(1);
  }
  // Heartbeat timers keep the event loop alive; exit explicitly.
  process.exit(0);
})();
