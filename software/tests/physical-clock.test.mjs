import assert from 'node:assert/strict';
import test from 'node:test';
import {boardTime, liveBoardFrame, offlineAfterMs, physicalPhase} from '../web/recorder/physical-clock.mjs';

const board = {top:0,bottom:0,step:7,stepAt:1000,seen:1150,bpm:50};
test('idle LEDs follow the physical edge, wrapping despite a late Wi-Fi poll', () => {
  assert.deepEqual(physicalPhase(board,1510),{step:7,next:1600});
  assert.deepEqual(physicalPhase(board,1600),{step:0,next:2200});
});
test('a new knob setting replaces both the tempo and the phase', () => {
  const changed={...board,step:3,bpm:170,stepAt:1800,seen:1900};
  assert.deepEqual(physicalPhase(changed,2152),{step:5,next:2328});
});
test('old firmware and disconnected boards supply no projected clock', () => {
  assert.equal(physicalPhase({...board,step:null,stepAt:null},1200),null);
  assert.equal(physicalPhase(board,board.seen+offlineAfterMs),null);
});

test('asymmetric network delay does not shift a synchronized browser clock, and a skewed laptop uses server time', () => {
  const clock={ready:true,now:()=>10000,errorMs:65};
  assert.equal(boardTime(clock,9955),9955);
  assert.equal(boardTime(clock,60000),10000);
});

test('a delayed take cannot overwrite a placement or restore a lifted block in the live grid', () => {
  const snapshot = {...board, stream:'board-a', top:64, bottom:0, kit:1};
  const previous = {stream:'board-a', top:8, bottom:64, step:6, hits:3, ms:800, kit:0};
  assert.deepEqual(liveBoardFrame(snapshot, previous), snapshot);
  const cleared = {...snapshot, top:0};
  assert.deepEqual(liveBoardFrame(cleared, {...previous, top:64, bottom:0}), cleared);
});

test('only a matching live event contributes its elapsed time and hit position', () => {
  const snapshot = {...board, stream:'new', top:8, bottom:0, kit:0};
  const current = {stream:'new', top:8, bottom:0, step:3, hits:1, ms:750, kit:0};
  const frame = liveBoardFrame(snapshot,current);
  assert.equal(frame.ms,750);
  assert.equal(frame.hits,1);
  assert.equal(frame.hitStep,3);
  assert.equal(frame.step,7);
  assert.deepEqual(liveBoardFrame(snapshot,{...current,stream:'old'}),snapshot);
  assert.equal(liveBoardFrame(null,current),null);
});

test('a delayed event from the previous row assignment cannot light an active row', () => {
  const current = {...board, stream:'a', kit:0, top:1, bottom:0, topSound:2, bottomSound:4};
  const event = {stream:'a', kit:0, top:1, bottom:0, topSound:2, bottomSound:3, step:0, hits:1, ms:40};
  assert.deepEqual(liveBoardFrame(current, event), current);
  assert.deepEqual(liveBoardFrame(current, {...event, topSound:null, bottomSound:null}), current);
  assert.equal(liveBoardFrame(current, {...event, bottomSound:4}).hits, 1);
});
