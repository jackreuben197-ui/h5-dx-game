import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CardSqueezeState,
  decodeCardValue,
  SQUEEZE_DURATION_MS,
  SQUEEZE_REVEAL_THRESHOLD,
} from '../.test-build/logic/CardSqueezeState.js';

function makeSnapshot(overrides = {}) {
  return {
    roomID: 1001,
    matchID: 0,
    handNum: 1,
    revision: 1,
    presentation: 'deal',
    name: 'Test Table',
    mySeat: 1,
    seatCount: 6,
    pot: 30,
    community: [],
    actions: ['fold', 'call', 'raise'],
    players: [
      {
        seat: 1,
        userRid: 101,
        name: 'Hero',
        chips: 1000,
        cards: [29, 40], // A♥ 10♣
        action: '',
      },
      {
        seat: 2,
        userRid: 102,
        name: 'Villain',
        chips: 1000,
        cards: [0, 0],
        action: '',
      },
    ],
    ...overrides,
  };
}

test('decodeCardValue decodes all four suits, face ranks, and rejects invalid values', () => {
  assert.deepEqual(decodeCardValue(29), {
    value: 29,
    suit: 1,
    rank: 'A',
    suitSymbol: '♥',
    colorClassic: '#D92638',
    colorFour: '#D92638',
  });
  assert.deepEqual(decodeCardValue(40), {
    value: 40,
    suit: 2,
    rank: '10',
    suitSymbol: '♣',
    colorClassic: '#181B22',
    colorFour: '#1A8F4B',
  });
  assert.equal(decodeCardValue(13)?.rank, 'K');
  assert.equal(decodeCardValue(13)?.suitSymbol, '♠');
  assert.equal(decodeCardValue(57)?.rank, 'Q');
  assert.equal(decodeCardValue(57)?.suitSymbol, '♦');
  assert.equal(decodeCardValue(57)?.colorFour, '#1D64D6');
  assert.equal(decodeCardValue(0), null);
  assert.equal(decodeCardValue(-1), null);
  assert.equal(decodeCardValue(999), null);
});

test('triggers immediately on deal for delayed card look in locked mode and unlocks on turn', () => {
  const squeeze = new CardSqueezeState();

  // Delayed card look: cards are face-down [0, 0] on deal -> pops up in locked mode
  const hidden = makeSnapshot({
    presentation: 'deal',
    players: [
      { seat: 1, userRid: 101, name: 'Hero', chips: 1000, cards: [0, 0], action: '' },
      { seat: 2, userRid: 102, name: 'Villain', chips: 1000, cards: [0, 0], action: '' },
    ],
  });
  let res = squeeze.sync(hidden);
  assert.equal(res.started, true);
  assert.equal(res.locked, true);
  assert.equal(squeeze.phase, 'squeezing');
  assert.equal(squeeze.locked, true);
  assert.equal(squeeze.hasTimer, false);
  // Dragging and clicking "打开" are blocked while locked
  assert.equal(squeeze.pointerDown(1, 150, 180, 100), false);
  assert.equal(squeeze.finish('open'), false);
  assert.equal(squeeze.phase, 'squeezing');

  // First turn reveals positive cards with action timer -> unlocks immediately
  const revealed = makeSnapshot({ presentation: 'live', revision: 2, actingSeat: 1 });
  res = squeeze.sync(revealed, { actionRemainingMs: 18500 });
  assert.equal(res.started, false);
  assert.equal(res.locked, false);
  assert.equal(squeeze.phase, 'squeezing');
  assert.equal(squeeze.locked, false);
  assert.equal(squeeze.hasTimer, true);
  assert.equal(squeeze.remainingSeconds, 19);
  assert.deepEqual(squeeze.cards, [29, 40]);

  // Completing squeeze prevents re-trigger on subsequent updates of the same hand
  assert.equal(squeeze.finish('open'), true);
  squeeze.markClosed();
  assert.equal(squeeze.phase, 'idle');
  res = squeeze.sync(makeSnapshot({ presentation: 'live', revision: 3, pot: 60 }));
  assert.equal(res.started, false);
  assert.equal(squeeze.phase, 'idle');

  // Next hand triggers again
  res = squeeze.sync(makeSnapshot({ handNum: 2, revision: 4, presentation: 'deal' }));
  assert.equal(res.started, true);
  assert.equal(squeeze.phase, 'squeezing');
  assert.equal(squeeze.locked, false);
});

test('respects squeeze enabled toggle and aborts when disabled mid-squeeze', () => {
  const squeeze = new CardSqueezeState();
  const disabled = squeeze.sync(makeSnapshot(), { enabled: false });
  assert.equal(disabled.started, false);
  assert.equal(squeeze.phase, 'idle');
  assert.equal(squeeze.reopen(makeSnapshot(), { enabled: false }), false);

  // Enable on next hand -> starts squeezing, then disabling aborts immediately
  const enabled = squeeze.sync(makeSnapshot({ handNum: 2, revision: 2 }), { enabled: true });
  assert.equal(enabled.started, true);
  assert.equal(squeeze.phase, 'squeezing');
  const aborted = squeeze.sync(makeSnapshot({ handNum: 2, revision: 3 }), { enabled: false });
  assert.equal(aborted.aborted, true);
  assert.equal(squeeze.phase, 'idle');
});

test('skips squeeze on mid-hand sync reconnect', () => {
  const squeeze = new CardSqueezeState();
  const reconnect = makeSnapshot({
    presentation: 'sync',
    community: [18, 20, 36],
  });
  const res = squeeze.sync(reconnect);
  assert.equal(res.started, false);
  assert.equal(squeeze.phase, 'idle');

  const actedSync = new CardSqueezeState();
  const res2 = actedSync.sync(
    makeSnapshot({
      presentation: 'sync',
      players: [
        { seat: 1, userRid: 101, name: 'Hero', chips: 1000, cards: [29, 40], roundActioned: true, action: '跟注' },
      ],
    }),
  );
  assert.equal(res2.started, false);
  assert.equal(actedSync.phase, 'idle');
});

test('tracks drag progress, falls back below threshold, and completes on release above threshold', () => {
  const squeeze = new CardSqueezeState();
  squeeze.sync(makeSnapshot({ actingSeat: 1 }), { actionRemainingMs: 15000 });
  assert.equal(squeeze.phase, 'squeezing');
  assert.equal(squeeze.hasTimer, true);
  assert.equal(squeeze.remainingSeconds, 15);

  // Partial drag below threshold -> fallback, action timer keeps ticking without 5s auto-close
  assert.equal(squeeze.pointerDown(1, 150, 180, 100), true);
  assert.equal(squeeze.dragging, true);
  squeeze.pointerMove(1, 150, 140); // dy = 40 -> progress 0.4 < 0.62
  assert.ok(squeeze.progress > 0.35 && squeeze.progress < SQUEEZE_REVEAL_THRESHOLD);
  assert.equal(squeeze.canReleaseToOpen, false);
  assert.equal(squeeze.pointerUp(1), 'fallback');
  assert.equal(squeeze.phase, 'squeezing');
  assert.equal(squeeze.dragging, false);

  // Action countdown continues past 5s without force-closing squeeze
  assert.equal(squeeze.tick(6200), false);
  assert.equal(squeeze.phase, 'squeezing');
  assert.equal(squeeze.remainingSeconds, 9);

  // Full drag past threshold -> release completes squeeze
  assert.equal(squeeze.pointerDown(2, 150, 180, 100), true);
  squeeze.pointerMove(2, 150, 100); // dy = 80 -> progress 0.8 >= 0.62
  assert.equal(squeeze.canReleaseToOpen, true);
  assert.equal(squeeze.pointerUp(2), 'complete');
  assert.equal(squeeze.phase, 'closing');
});

test('a fresh vertical grip preserves the curl and ignores horizontal motion', () => {
  const squeeze = new CardSqueezeState();
  squeeze.sync(makeSnapshot());
  squeeze.pointerDown(1, 150, 180, 100, 0);
  squeeze.pointerMove(1, 150, 150);
  assert.equal(squeeze.pointerUp(1), 'fallback');

  squeeze.pointerDown(2, 150, 150, 100, 0);
  squeeze.pointerMove(2, 180, 150);
  assert.equal(squeeze.progress, 0.3);
  assert.equal(squeeze.tilt, 0);
  squeeze.pointerMove(2, 180, 180);
  assert.equal(squeeze.progress, 0);
});

test('vertical dragging uses the displayed travel on compact tables', () => {
  const squeeze = new CardSqueezeState();
  squeeze.sync(makeSnapshot());
  squeeze.pointerDown(1, 120, 180, 42, 0);
  squeeze.pointerMove(1, 140, 159);
  assert.equal(squeeze.progress, 0.5);
  squeeze.pointerMove(1, 90, 168);
  assert.equal(squeeze.progress, 12 / 42);
  squeeze.pointerMove(1, 120, 138);
  assert.equal(squeeze.progress, 1);
});

test('a new hand without dealt cards aborts the previous handoff', () => {
  const squeeze = new CardSqueezeState();
  const previous = makeSnapshot();
  squeeze.sync(previous);
  squeeze.finish('open');

  const result = squeeze.sync(makeSnapshot({
    handNum: 2,
    players: previous.players.map(player => ({ ...player, cards: [] })),
  }));
  assert.equal(result.aborted, true);
  assert.equal(result.phase, 'idle');
  assert.deepEqual(result.cards, []);
});

test('aborting while holding finger swallows pointerUp to prevent misclick on bet buttons', () => {
  const squeeze = new CardSqueezeState();
  squeeze.sync(makeSnapshot({ actingSeat: 1 }), { actionRemainingMs: 2000 });
  squeeze.pointerDown(7, 120, 160, 100);
  squeeze.pointerMove(7, 120, 130);

  // Action timer reaching 0 does not auto-open cards; server auto-fold aborts squeeze
  assert.equal(squeeze.tick(2100), false);
  assert.equal(squeeze.phase, 'squeezing');
  assert.equal(squeeze.remainingSeconds, 0);

  const folded = makeSnapshot({
    players: [
      { seat: 1, userRid: 101, name: 'Hero', chips: 1000, cards: [29, 40], folded: true, action: '弃牌' },
    ],
  });
  const res = squeeze.sync(folded);
  assert.equal(res.aborted, true);
  assert.equal(squeeze.phase, 'idle');
  assert.equal(squeeze.swallowPointerId, 7);

  // Lifting pointer 7 is explicitly swallowed
  assert.equal(squeeze.pointerUp(7), 'swallowed');
  assert.equal(squeeze.swallowPointerId, null);
});

test('aborts cleanly on fold, hand end, or stand up, and supports reopen on multi-card hands', () => {
  const squeeze = new CardSqueezeState();
  const omaha = makeSnapshot({
    players: [
      { seat: 1, userRid: 101, name: 'Hero', chips: 1000, cards: [29, 40, 13, 57], action: '' },
    ],
  });
  squeeze.sync(omaha);
  assert.equal(squeeze.phase, 'squeezing');
  assert.equal(squeeze.cards.length, 4);

  // Fold aborts immediately
  const folded = makeSnapshot({
    players: [
      { seat: 1, userRid: 101, name: 'Hero', chips: 1000, cards: [29, 40, 13, 57], folded: true, action: '弃牌' },
    ],
  });
  const abortRes = squeeze.sync(folded);
  assert.equal(abortRes.aborted, true);
  assert.equal(squeeze.phase, 'idle');

  // Cannot reopen when folded
  assert.equal(squeeze.reopen(folded), false);

  // Can reopen on active hand (e.g. clicking "打开手牌" after "盖住手牌")
  assert.equal(squeeze.reopen(omaha), true);
  assert.equal(squeeze.phase, 'squeezing');
  assert.deepEqual(squeeze.cards, [29, 40, 13, 57]);
});
