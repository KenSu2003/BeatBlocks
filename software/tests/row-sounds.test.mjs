import assert from 'node:assert/strict';
import test from 'node:test';
import {createRowSoundEditor} from '../web/recorder/row-sounds.mjs';

const board = {
  stream:'a', kit:0, soundRevision:4, topSound:2, bottomSound:4,
  desiredSoundRevision:null, desiredTopSound:null, desiredBottomSound:null
};

function editor() {
  let view, resolve, reject, body;
  const edit = createRowSoundEditor(request => {
    body = request;
    return new Promise((yes, no) => { resolve = yes; reject = no; });
  }, value => { view = value; });
  return {edit, get view() { return view; }, get body() {return body;},
    resolve(value) {resolve(value);}, reject(error) {reject(error);}};
}

test('Apply sends both rows together and waits for physical acknowledgment across stale polls', async () => {
  const s = editor();
  s.edit.update(board, true);
  s.edit.select(2, 2);
  s.edit.update({...board}, true);
  assert.deepEqual([s.view.topSound,s.view.bottomSound,s.view.canApply], [2,2,true]);
  const done = s.edit.apply();
  assert.deepEqual(s.body,{stream:'a',expectedRevision:4,topSound:2,bottomSound:2});
  assert.equal(s.view.canApply,false);
  s.resolve({revision:5}); await done;
  s.edit.update({...board}, true);
  assert.match(s.view.message,/waiting for next loop/i);
  assert.deepEqual([s.view.topSound,s.view.bottomSound], [2,2]);
  s.edit.update({...board,soundRevision:5,bottomSound:2}, true);
  assert.equal(s.view.editable,true);
  assert.equal(s.view.canApply,false);
  assert.doesNotMatch(s.view.message,/waiting/i);
});

test('a second browser sees a queued pair, offline controls lock and late responses from a previous stream are ignored', async () => {
  const s = editor();
  s.edit.update({...board,desiredSoundRevision:5,desiredTopSound:8,desiredBottomSound:8},true);
  assert.deepEqual([s.view.topSound,s.view.bottomSound,s.view.editable],[8,8,false]);
  assert.match(s.view.message,/waiting for next loop/i);
  s.edit.update(board,false);
  assert.equal(s.view.editable,false);
  s.edit.update(board,true);
  s.edit.select(8,8);
  const done = s.edit.apply();
  s.edit.update({...board,stream:'b',topSound:0,bottomSound:1},true);
  s.resolve({revision:5}); await done;
  assert.deepEqual([s.view.topSound,s.view.bottomSound,s.view.editable],[0,1,true]);
  s.edit.update({...board,kit:2,topSound:null,bottomSound:null,soundRevision:null},true);
  assert.deepEqual([s.view.topSound,s.view.bottomSound,s.view.editable],[4,5,false]);
  assert.match(s.view.message,/firmware/i);
});

test('a rejected command preserves its draft and a conflict waits for a fresh poll before retry', async () => {
  const s = editor();
  s.edit.update(board,true,0);
  s.edit.select(10,9);
  const done = s.edit.apply();
  s.reject(Object.assign(new Error('Reload the current board.'), {status:409})); await done;
  s.edit.update({...board},true,0);
  assert.equal(s.view.canApply,false);
  s.edit.update({...board,soundRevision:5},true,performance.now()+1);
  assert.deepEqual([s.view.topSound,s.view.bottomSound,s.view.canApply],[10,9,true]);
  const retry = s.edit.apply();
  assert.equal(s.body.expectedRevision,5);
  s.resolve({revision:6}); await retry;
});

test('editing one row retains changes made to the other row on another browser', async () => {
  const s = editor();
  s.edit.update(board, true);
  s.edit.select(2, 10);
  s.edit.update({...board, soundRevision:5, topSound:6}, true);
  assert.deepEqual([s.view.topSound, s.view.bottomSound], [6, 10]);
  const done = s.edit.apply();
  assert.deepEqual(s.body, {stream:'a', expectedRevision:5, topSound:6, bottomSound:10});
  s.edit.update({...board, soundRevision:6, topSound:6, bottomSound:10}, true);
  s.resolve({revision:6}); await done;
  assert.match(s.view.message, /applied/i);
  s.edit.update({...board, soundRevision:7}, true);
  assert.doesNotMatch(s.view.message, /applied/i);
});

test('a newer queued assignment supersedes the pair waiting for device confirmation', async () => {
  const s = editor();
  s.edit.update(board, true);
  s.edit.select(7, 10);
  const done = s.edit.apply();
  s.resolve({revision:5}); await done;
  s.edit.update({...board, desiredSoundRevision:6, desiredTopSound:8, desiredBottomSound:9}, true);
  assert.deepEqual([s.view.topSound, s.view.bottomSound, s.view.canApply], [8, 9, false]);
  s.edit.update({...board, soundRevision:6, topSound:8, bottomSound:9}, true);
  assert.equal(s.view.editable, true);
  assert.doesNotMatch(s.view.message, /waiting/i);
});

test('a physical acknowledgment wins when the HTTP response is lost after delivery', async () => {
  const s = editor();
  s.edit.update(board, true);
  s.edit.select(6, 4);
  const done = s.edit.apply();
  s.edit.update({...board, soundRevision:5, topSound:6}, true);
  s.reject(new Error('Connection interrupted.')); await done;
  assert.match(s.view.message, /applied/i);
  assert.equal(s.view.canApply, false);
});
