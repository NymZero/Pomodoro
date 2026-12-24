export const MINUTE = 60_000;

export const PHASES = {
  work: { label: 'Lavoro', max: 99 },
  rest: { label: 'Pausa', max: 60 },
  longRest: { label: 'Pausa lunga', max: 90 },
};

export const FIELDS = {
  ...PHASES,
  rounds: { label: 'Pomodori per ciclo', max: 8 },
};

export const PRESETS = {
  classic: { work: 25, rest: 5, longRest: 15, rounds: 4 },
  long: { work: 50, rest: 10, longRest: 20, rounds: 3 },
  short: { work: 15, rest: 3, longRest: 10, rounds: 4 },
  test: { work: 1, rest: 1, longRest: 1, rounds: 2 },
};

export const DEFAULT_SETTINGS = { ...PRESETS.classic, autoBreak: false };

export function readySession(settings, phase = 'work', completed = 0) {
  const duration = settings[phase] * MINUTE;
  return { phase, duration, remaining: duration, deadline: null, status: 'ready', completed };
}

export function remainingTime(session, now) {
  return session.status === 'running'
    ? Math.min(session.duration, Math.max(0, session.deadline - now))
    : session.remaining;
}

export function startSession(session, now) {
  return { ...session, status: 'running', deadline: now + session.remaining };
}

export function pauseSession(session, now) {
  return { ...session, status: 'paused', deadline: null, remaining: remainingTime(session, now) };
}

export function advanceSession(session, settings, finished = false) {
  if (session.phase === 'work') {
    const completed = Math.min(8, session.completed + Number(finished));
    const phase = completed >= settings.rounds ? 'longRest' : 'rest';
    return readySession(settings, phase, completed);
  }

  return readySession(settings, 'work', session.phase === 'longRest' ? 0 : session.completed);
}

export function settleSession(session, settings, now) {
  if (session.status !== 'running' || now < session.deadline) return session;

  if (!settings.autoBreak) return advanceSession(session, settings, true);

  // Keep the stored autoBreak preference. Anchor each new phase to the
  // previous deadline so a suspended tab catches up without drifting.
  let current = session;
  while (now >= current.deadline) {
    let start = current.deadline;
    if (current.phase === 'longRest') {
      // The next phase starts a fresh cycle. Skip whole cycles in one step.
      const cycle = (settings.rounds * settings.work
        + (settings.rounds - 1) * settings.rest + settings.longRest) * MINUTE;
      start += Math.floor((now - start) / cycle) * cycle;
    }
    current = startSession(advanceSession(current, settings, true), start);
  }
  return current;
}

export function restoreState(saved) {
  const settings = { ...DEFAULT_SETTINGS };
  const savedSettings = saved?.settings;
  for (const [key, { max }] of Object.entries(FIELDS)) {
    const value = savedSettings?.[key];
    if (Number.isInteger(value) && value >= 1 && value <= max) settings[key] = value;
  }
  settings.autoBreak = savedSettings?.autoBreak === true;

  const session = saved?.session;
  const phaseExists = session && Object.hasOwn(PHASES, session.phase);
  const completed = Number.isInteger(session?.completed) && session.completed >= 0 && session.completed <= 8
    ? session.completed
    : 0;
  if (!phaseExists) return { settings, session: readySession(settings, 'work', completed) };

  const validDuration = Number.isInteger(session.duration)
    && session.duration >= MINUTE
    && session.duration <= PHASES[session.phase].max * MINUTE;
  const validRemaining = Number.isFinite(session.remaining)
    && session.remaining > 0
    && session.remaining <= session.duration;
  const running = session.status === 'running' && Number.isFinite(session.deadline) && session.deadline > 0;
  const paused = session.status === 'paused' && session.deadline === null;
  if (!validDuration || !validRemaining || (!running && !paused)) {
    return { settings, session: readySession(settings, session.phase, completed) };
  }

  return { settings, session: { ...session, completed } };
}
