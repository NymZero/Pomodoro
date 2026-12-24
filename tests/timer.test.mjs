import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS, MINUTE, pauseSession, readySession, remainingTime,
  restoreState, settleSession, startSession,
} from '../timer.js';

const settings = { ...DEFAULT_SETTINGS, autoBreak: true };
const start = startSession(readySession(settings), 0);

test('the existing automatic setting runs all four Pomodoros and starts the next cycle', () => {
  let session = start;
  for (const [minute, phase, completed, deadline] of [
    [25, 'rest', 1, 30], [30, 'work', 1, 55],
    [55, 'rest', 2, 60], [60, 'work', 2, 85],
    [85, 'rest', 3, 90], [90, 'work', 3, 115],
    [115, 'longRest', 4, 130], [130, 'work', 0, 155],
  ]) {
    const saved = restoreState({ session, settings });
    session = settleSession(saved.session, saved.settings, minute * MINUTE);
    assert.deepEqual([session.phase, session.completed, session.status, session.deadline],
      [phase, completed, 'running', deadline * MINUTE]);
    assert.deepEqual(session, settleSession(start, settings, minute * MINUTE));
  }
});

test('returning after many cycles preserves the original schedule to the millisecond', () => {
  const now = (130 * 10000 + 62) * MINUTE + 375;
  const session = settleSession(start, settings, now);
  assert.equal(session.phase, 'work');
  assert.equal(session.completed, 2);
  assert.equal(remainingTime(session, now), 23 * MINUTE - 375);
  assert.equal(settleSession(session, settings, now), session);
});

test('manual mode waits after every phase and a paused timer stays paused', () => {
  for (const phase of ['work', 'rest', 'longRest']) {
    const running = startSession(readySession(settings, phase), 0);
    const paused = pauseSession(running, 1500);
    assert.equal(settleSession(paused, settings, 999 * MINUTE), paused);
    const next = settleSession(running, DEFAULT_SETTINGS, 999 * MINUTE);
    assert.equal(next.status, 'ready');
    assert.equal(next.deadline, null);
    assert.equal(next.phase, phase === 'work' ? 'rest' : 'work');
  }
});

test('custom cycles respect current deadlines and use new durations for future phases', () => {
  const custom = { ...settings, rounds: 1, work: 3, longRest: 2 };
  const rest = settleSession(start, custom, 25 * MINUTE);
  assert.equal(rest.phase, 'longRest');
  assert.equal(rest.deadline, 27 * MINUTE);
  assert.deepEqual(settleSession(start, custom, 32 * MINUTE), startSession(readySession(custom), 32 * MINUTE));
});
