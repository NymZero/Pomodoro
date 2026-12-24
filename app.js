import {
  DEFAULT_SETTINGS, FIELDS, PHASES, PRESETS, advanceSession, pauseSession, readySession,
  remainingTime, restoreState, settleSession, startSession,
} from './timer.js?v=2';
import { enableSound, playSound } from './suoni.js';
import { createRadio } from './radio.js?v=3';

const STORAGE_KEY = 'tempo-pomodoro-v1';
const DECORATIONS_KEY = 'tempo-decorazioni';
const STATUS = { ready: 'Pronto', running: 'In corso', paused: 'In pausa' };
const ACTION = { ready: 'Avvia', running: 'Pausa', paused: 'Riprendi' };
const SEGMENTS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
const byId = (id) => document.getElementById(id);
const phaseButtons = [...document.querySelectorAll('[data-phase]')];
const presetButtons = [...document.querySelectorAll('[data-preset]')];
const settingsDialog = byId('settings');
const settingsForm = byId('settings-form');
const autoBreak = byId('auto-break');
const storageMessage = byId('storage-message');
const screen = document.querySelector('.screen');
const decorations = byId('decorations');
const digits = [];
const fields = {};
let tick;
let lastSecond;
let lastStatus;
let lastCycle;
let noticeTimeout;

function notify(text) {
  const notice = byId('notice');
  notice.textContent = text;
  notice.hidden = false;
  clearTimeout(noticeTimeout);
  noticeTimeout = setTimeout(() => { notice.hidden = true; }, 8000);
}

function unlockSound() {
  enableSound().then(() => {
    byId('enable-sound').hidden = true;
  }).catch(() => notify('Audio non disponibile. Riprova da Durate.'));
}

document.addEventListener('click', unlockSound, { capture: true });
document.querySelectorAll('[data-sound]').forEach(button => {
  button.addEventListener('click', async () => {
    const status = byId('sound-status');
    status.hidden = true;
    try {
      await enableSound();
      if (await playSound(button.dataset.sound)) return;
    } catch {
      // The visual timer remains available if audio is blocked.
    }
    status.textContent = 'Suono non disponibile. Riprova a toccare il pulsante.';
    status.hidden = false;
  });
});

function showDecorations(enabled) {
  decorations.setAttribute('aria-pressed', String(enabled));
  document.body.classList.toggle('decorated', enabled);
}

function restoreDecorations() {
  try {
    showDecorations(localStorage.getItem(DECORATIONS_KEY) === 'on');
  } catch {
    // The switch also works in a tab with storage disabled.
  }
}

restoreDecorations();
decorations.addEventListener('click', () => {
  const enabled = decorations.getAttribute('aria-pressed') !== 'true';
  showDecorations(enabled);
  try {
    localStorage.setItem(DECORATIONS_KEY, enabled ? 'on' : 'off');
  } catch {
    byId('announcement').textContent = 'Preferenza valida solo per questa pagina.';
  }
});

function readState() {
  let raw;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    storageMessage.hidden = false;
    return null;
  }
  if (raw === null) return null;
  try {
    return restoreState(JSON.parse(raw));
  } catch {
    return null;
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    storageMessage.hidden = true;
  } catch {
    storageMessage.hidden = false;
  }
}

let state = readState() ?? restoreState({ settings: DEFAULT_SETTINGS });
const radio = createRadio({ refresh: () => sync(true), setRunning, notify });
if (state.session.status === 'running' && state.session.deadline > Date.now()) {
  byId('enable-sound').hidden = false;
}

byId('digits').replaceChildren();
for (let index = 0; index < 4; index++) {
  if (index === 2) {
    const colon = document.createElement('span');
    colon.className = 'colon';
    byId('digits').append(colon);
  }
  const digit = document.createElement('span');
  digit.className = 'digit';
  const segments = [...'abcdefg'].map((name) => {
    const segment = document.createElement('i');
    segment.className = 'segment ' + name;
    return segment;
  });
  digit.append(...segments);
  byId('digits').append(digit);
  digits.push(segments);
}

function showClock(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const time = String(minutes).padStart(2, '0') + String(rest).padStart(2, '0');
  digits.forEach((segments, index) => {
    segments.forEach((segment, bit) => {
      segment.classList.toggle('lit', SEGMENTS[Number(time[index])].includes('abcdefg'[bit]));
    });
  });
  const minuteLabel = minutes === 1 ? ' minuto' : ' minuti';
  const secondLabel = rest === 1 ? ' secondo' : ' secondi';
  byId('clock-text').textContent = minutes + minuteLabel + ' e ' + rest + secondLabel;
}

function render(now = Date.now()) {
  const { session, settings } = state;
  const remaining = remainingTime(session, now);
  const seconds = Math.ceil(remaining / 1000);
  const phaseLabel = PHASES[session.phase].label;
  const progress = 1 - remaining / session.duration;
  const sunPosition = session.phase === 'work' ? progress : 1 - progress;
  if (seconds !== lastSecond) {
    showClock(seconds);
    lastSecond = seconds;
  }
  screen.style.setProperty('--progress', String(progress));
  screen.style.setProperty('--sun-shift', (sunPosition * 37).toFixed(2) + 'cqh');
  document.body.dataset.currentPhase = session.phase;
  screen.dataset.running = String(session.status === 'running');
  const statusText = phaseLabel + ' · ' + STATUS[session.status];
  if (statusText !== lastStatus) {
    lastStatus = statusText;
    byId('phase-label').textContent = phaseLabel;
    byId('timer-status').textContent = STATUS[session.status];
    byId('announcement').textContent = statusText;
    byId('start-label').textContent = ACTION[session.status];
    byId('start').classList.toggle('is-running', session.status === 'running');
    byId('settings-note').hidden = session.status === 'ready';
    phaseButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.phase === session.phase));
    });
  }

  const completed = Math.min(session.completed, settings.rounds);
  const cycle = completed + ' / ' + settings.rounds;
  if (cycle !== lastCycle) {
    lastCycle = cycle;
    byId('reset-cycle').disabled = completed === 0;
    byId('cycle-total').textContent = cycle;
    byId('cycle-marks').replaceChildren(...Array.from({ length: settings.rounds }, (_, index) => {
      const mark = document.createElement('span');
      mark.className = index < completed ? 'cycle-mark filled' : 'cycle-mark';
      return mark;
    }));
  }

  radio.sync(state);
  clearTimeout(tick);
  if (session.status === 'running' && !document.hidden) {
    const untilNextSecond = remaining % 1000 || 1000;
    tick = setTimeout(sync, untilNextSecond);
  }
}

function sync(refresh = false) {
  const now = Date.now();
  if (refresh === true || (state.session.deadline !== null && now >= state.session.deadline)) {
    state = readState() ?? state;
  }
  const previous = state.session;
  const next = settleSession(previous, state.settings, now);
  const advanced = next !== previous;
  if (advanced) {
    byId('enable-sound').hidden = true;
    state.session = next;
    persist();
    const automatic = next.status === 'running';
    const transition = automatic ? next.deadline - next.duration : previous.deadline;
    if (automatic) {
      const phase = next.phase === 'work'
        ? 'Pomodoro ' + (next.completed + 1) + ' di ' + state.settings.rounds
        : PHASES[next.phase].label;
      notify(phase + ' in corso.');
    } else {
      notify(next.phase === 'work' ? 'Pausa finita. Si riparte?' : 'Lavoro finito. È ora della pausa.');
    }
    const recent = now - transition < 5000;
    const finished = next.phase === 'work' ? 'rest' : 'work';
    const onRadio = recent && radio.signal(finished, state);
    if (recent && !onRadio && !document.hidden) {
      playSound(finished).then(played => {
        if (!played) byId('enable-sound').hidden = false;
      }).catch(() => notify('Audio non disponibile. Riprova da Durate.'));
    }
  }
  render(now);
  return advanced;
}

function changeSession(change) {
  const phaseBefore = state.session.phase;
  if (sync(true) || state.session.phase !== phaseBefore) return;
  state.session = change(state.session, state.settings);
  persist();
  render();
}

function setRunning(running) {
  changeSession((session) => {
    if ((session.status === 'running') === running) return session;
    const now = Date.now();
    if (session.status !== 'running') return startSession(session, now);
    return remainingTime(session, now) > 0
      ? pauseSession(session, now)
      : settleSession(session, state.settings, now);
  });
}

byId('start').addEventListener('click', () => setRunning(state.session.status !== 'running'));

byId('reset').addEventListener('click', () => changeSession((session, settings) =>
  readySession(settings, session.phase, session.completed)));

byId('reset-cycle').addEventListener('click', () => {
  changeSession(session => ({ ...session, completed: 0 }));
  if (state.session.completed === 0) byId('announcement').textContent = 'Ciclo azzerato';
});

byId('skip').addEventListener('click', () => changeSession((session, settings) =>
  advanceSession(session, settings)));

phaseButtons.forEach((button) => {
  button.addEventListener('click', () => changeSession((session, settings) => {
    const phase = button.dataset.phase;
    if (phase === session.phase) return session;
    const completed = session.phase === 'longRest' && phase === 'work' && session.completed >= settings.rounds
      ? 0
      : session.completed;
    return readySession(settings, phase, completed);
  }));
});

function markPreset() {
  presetButtons.forEach((button) => {
    const preset = PRESETS[button.dataset.preset];
    const matches = Object.entries(preset).every(([key, value]) => fields[key].valueAsNumber === value);
    button.setAttribute('aria-pressed', String(matches));
  });
}

function fillDurations(settings) {
  for (const [field, input] of Object.entries(fields)) input.value = settings[field];
  markPreset();
}

for (const [key, { label, max }] of Object.entries(FIELDS)) {
  const field = byId('duration-template').content.cloneNode(true);
  const input = field.querySelector('input');
  input.id = 'duration-' + key;
  input.min = 1;
  input.max = max;
  const fieldLabel = field.querySelector('label');
  fieldLabel.htmlFor = input.id;
  fieldLabel.textContent = key === 'rounds' ? label : label + ' (min)';
  fields[key] = input;
  input.addEventListener('input', markPreset);

  field.querySelectorAll('button').forEach((button) => {
    const step = Number(button.dataset.step);
    button.setAttribute('aria-label', (step < 0 ? 'Diminuisci ' : 'Aumenta ') + label.toLowerCase());
    button.addEventListener('click', () => {
      const value = input.valueAsNumber || 1;
      input.value = Math.max(1, Math.min(max, Math.round(value) + step));
      markPreset();
    });
  });
  byId('duration-fields').append(field);
}

presetButtons.forEach((button) => {
  button.addEventListener('click', () => fillDurations(PRESETS[button.dataset.preset]));
});

byId('open-settings').addEventListener('click', () => {
  sync(true);
  fillDurations(state.settings);
  autoBreak.checked = state.settings.autoBreak;
  settingsDialog.showModal();
  byId('settings-title').focus({ preventScroll: true });
});

byId('close-settings').addEventListener('click', () => settingsDialog.close());
settingsDialog.addEventListener('close', () => byId('open-settings').focus({ preventScroll: true }));

settingsForm.addEventListener('submit', (event) => {
  event.preventDefault();
  sync(true);
  const settings = { autoBreak: autoBreak.checked };
  for (const [key, input] of Object.entries(fields)) settings[key] = input.valueAsNumber;
  const { session } = state;
  state = {
    settings,
    session: session.status === 'ready'
      ? readySession(settings, session.phase, session.completed)
      : session,
  };
  persist();
  settingsDialog.close();
  render();
});

window.addEventListener('pageshow', (event) => {
  if (event.persisted) restoreDecorations();
  sync(true);
});
window.addEventListener('focus', () => sync(true));
document.addEventListener('visibilitychange', () => sync(true));
window.addEventListener('storage', (event) => {
  if (event.key === DECORATIONS_KEY || event.key === null) restoreDecorations();
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  state = readState() ?? restoreState();
  sync();
});

sync();
