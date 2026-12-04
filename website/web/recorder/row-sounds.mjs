import {INSTRUMENTS, instrumentsFor} from '../../lib/sound-catalog.mjs';

export function createRowSoundEditor(postSounds, render) {
  let board, online = false, draft, request, refreshAfter, feedback = '';
  let view;

  function refresh() {
    const active = instrumentsFor(board);
    const supported = Number.isInteger(board?.soundRevision);
    const queued = supported && board.desiredSoundRevision > board.soundRevision;
    if (request) {
      const matches = board.topSound === request.topSound && board.bottomSound === request.bottomSound;
      // The physical board can acknowledge a command before its HTTP response reaches this browser.
      const acknowledged = request.revision == null ? matches && board.soundRevision > request.expectedRevision
        : board.soundRevision >= request.revision;
      if (acknowledged) {
        feedback = matches ? 'Applied on board.' : '';
        request = draft = null;
      } else if (request.revision != null && board.desiredSoundRevision > request.revision) request = null;
    }
    const pair = request ?? (queued ? {topSound:board.desiredTopSound, bottomSound:board.desiredBottomSound} : draft);
    const topSound = pair?.topSound ?? active[0].id;
    const bottomSound = pair?.bottomSound ?? active[1].id;
    const editable = Boolean(online && supported && !request && !queued && refreshAfter == null);
    const changed = topSound !== active[0].id || bottomSound !== active[1].id;
    let message = feedback;
    if (!board) message = 'Connect a board to choose sounds.';
    else if (!online) message = 'Board offline. Reconnect to change sounds.';
    else if (!supported) message = 'Update board firmware to choose sounds for each row.';
    else if (request && request.revision == null) message = 'Sending sounds…';
    else if (queued || request) message = 'Waiting for next loop';
    view = {topSound, bottomSound, editable, canApply:editable && changed, message};
    render(view);
  }

  function update(snapshot, connected, pollStartedAt) {
    if (snapshot?.stream !== board?.stream || snapshot?.soundRevision == null) {
      draft = request = refreshAfter = null;
      feedback = '';
    } else if (board) {
      if (board.topSound !== snapshot.topSound || board.bottomSound !== snapshot.bottomSound) feedback = '';
      // Adopt another player's change to any row this draft left alone.
      if (draft) {
        for (const row of ['topSound', 'bottomSound']) {
          if (draft[row] === board[row]) draft[row] = snapshot[row];
        }
      }
    }
    board = snapshot;
    online = connected;
    if (refreshAfter != null && pollStartedAt >= refreshAfter) {
      refreshAfter = null;
      feedback = '';
    }
    if (draft && draft.topSound === board.topSound && draft.bottomSound === board.bottomSound) draft = null;
    refresh();
  }

  function select(topSound, bottomSound) {
    if (!view.editable) return;
    draft = topSound === board.topSound && bottomSound === board.bottomSound ? null : {topSound, bottomSound};
    feedback = '';
    refresh();
  }

  async function apply() {
    if (!view.canApply) return;
    const submission = {stream:board.stream, expectedRevision:board.desiredSoundRevision ?? board.soundRevision, ...draft};
    request = submission;
    feedback = '';
    refresh();
    try {
      const {revision} = await postSounds(submission);
      if (request !== submission) return;
      request = {...submission, revision};
      draft = null;
    } catch (error) {
      if (request !== submission) return;
      request = null;
      feedback = error.message;
      if (error.status === 409) refreshAfter = performance.now();
    }
    refresh();
  }

  update(null, false);
  return {update, select, apply};
}

export function setupRowSounds(form, postSounds) {
  const {topSound, bottomSound, applySounds} = form.elements;
  const feedback = form.querySelector('[role="status"]');
  for (const select of [topSound, bottomSound]) {
    for (const instrument of INSTRUMENTS) select.add(new Option(instrument.name, String(instrument.id)));
  }
  const editor = createRowSoundEditor(postSounds, view => {
    for (const select of [topSound, bottomSound]) {
      const value = String(view[select.name]);
      if (select.value !== value) select.value = value;
      select.disabled = !view.editable;
    }
    applySounds.disabled = !view.canApply;
    if (feedback.textContent !== view.message) feedback.textContent = view.message;
  });
  form.addEventListener('change', () => editor.select(Number(topSound.value), Number(bottomSound.value)));
  form.addEventListener('submit', event => { event.preventDefault(); void editor.apply(); });
  return editor;
}
