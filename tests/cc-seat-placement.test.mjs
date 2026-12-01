import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultTableUi } from '../.test-build/assets/style1/table/layouts/DefaultTableUi.js';

test('original portrait seats match CC anchors for spectators and every rotated player seat', () => {
  // CSS-pixel coordinates captured from CC SeatManager + SeatPositionCaculator.
  // Keep these independent of MX's positioning helpers so extra offsets regress.
  const cases = [
    { width: 390, height: 844, scale: 0.2708333333333333, points: [
      [195, 739.729166667], [40.625, 519.408947173], [40.625, 381.501023065],
      [40.625, 243.593098958], [195, 77.1875], [349.375, 243.593098958],
      [349.375, 381.501023065], [349.375, 519.408947173],
    ] },
    { width: 375, height: 500, scale: 0.21417972101565846, points: [
      [187.5, 416.105918279], [32.126958152, 296.900382875], [32.126958152, 214.128088573],
      [32.126958152, 131.355794271], [187.5, 44.050331721], [342.873041848, 131.355794271],
      [342.873041848, 214.128088573], [342.873041848, 296.900382875],
    ] },
    { width: 390, height: 844, scale: 0.2708333333333333, points: [
      [195, 739.729166667], [40.625, 519.408947173], [40.625, 381.501023065],
      [40.625, 243.593098958], [138.125, 77.1875], [251.875, 77.1875],
      [349.375, 243.593098958], [349.375, 381.501023065], [349.375, 519.408947173],
    ] },
  ];
  for (const { width, height, scale, points } of cases) {
    const layout = defaultTableUi.createLayout('original');
    // Compare the seat frame without a footer; footer clipping has its own regression.
    layout.resize(width, height, false, height);
    const seatCount = points.length;
    for (let mySeat = 0; mySeat <= seatCount; mySeat++) {
      const positions = layout.positions({ seatCount, mySeat, players: [] });
      for (const [id, p] of positions) {
        const slot = (id - (mySeat || 1) + seatCount) % seatCount;
        const [x, y] = points[slot];
        assert.ok(Math.abs(p.x * layout.unit - x) < 1e-6, `seat ${id}: CC x`);
        assert.ok(Math.abs(p.y * layout.unit - y) < 1e-6, `seat ${id}: CC y`);
        assert.ok(Math.abs(p.scale * layout.unit - scale) < 1e-9, 'keep the current avatar size');
      }
    }
  }
});

test('9-player rotation preserves the own bet anchor and docks protruding side chips away from avatars',()=>{
 const layout=defaultTableUi.createLayout('original');layout.resize(398,724,false);
 const state={seatCount:9,mySeat:4,players:[]};const positions=layout.positions(state);
 const own=positions.get(4);
 assert.deepEqual([own.betX,own.betIconX],[207,-25]);
 assert.ok(Math.abs(own.y+own.betY*own.scale-((own.controlsY??own.y)-392*own.scale))<1e-9,'avatar lowering must not move the own bet');
 for(const id of [5,6,7]){const p=positions.get(id);assert.deepEqual([p.betAnchor,p.betY,p.betIconX],['left',70,-25]);assert.ok(p.betX>199/2,'left-row frame starts beyond the avatar');}
 for(const id of [1,2,3]){const p=positions.get(id);assert.deepEqual([p.betAnchor,p.betY,p.betIconX],['right',70,133]);assert.ok(p.betX< -199/2,'right-row frame ends before the avatar');}
 for(const [id,x,icon] of [[8,-65,-25],[9,-85,133]]){const p=positions.get(id);assert.deepEqual([p.betAnchor,p.betX,p.betIconX],['center',x,icon]);assert.ok(p.betY>=215,'top bets clear the nameplate and the larger chip');}
});

test('2–9-player layouts keep every seat finite and distinct before and after seating in both orientations', () => {
  for (let seatCount = 2; seatCount <= 9; seatCount++) {
    for (const landscape of [false, true]) {
      const layout = defaultTableUi.createLayout('original');
      layout.resize(landscape ? 1000 : 398, landscape ? 600 : 724, landscape);
      for (let mySeat = 0; mySeat <= seatCount; mySeat++) {
        const positions = layout.positions({ seatCount, mySeat, players: [] });
        assert.equal(positions.size, seatCount);
        const coordinates = new Set();
        for (const p of positions.values()) {
          for (const key of ['x', 'y', 'scale', 'cardsX', 'cardsY', 'betX', 'betY'])
            assert.ok(Number.isFinite(p[key]), `${seatCount} seats, landscape=${landscape}: ${key}`);
          assert.ok(p.scale > 0);
          coordinates.add(`${p.x},${p.y}`);
        }
        assert.equal(coordinates.size, seatCount);
      }
    }
  }
});
