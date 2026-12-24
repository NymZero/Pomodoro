import { PHASES, remainingTime } from './timer.js?v=2';
import { createDisplay } from './boombox.js';

// Keep the normal media element for iOS lock-screen playback. A scoped
// service worker handles phase-length streams when available.
const worker = new URL('./sw.js?v=4', import.meta.url);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register(worker.href, { updateViaCache: 'none' }).catch(() => {});
}

// Each local clip is a headerless 128 kb/s CBR MP3 with independent
// 48 kHz frames (384 bytes per 24 ms). Keep a single media timeline even
// when iOS suspends JS, without downloading a 25-minute file.
function phaseAudio(clip, durationMs) {
  const size = Math.round(durationMs / 24) * 384;
  const parts = Array(Math.floor(size / clip.size)).fill(clip);
  parts.push(clip.slice(0, size % clip.size));
  return new Blob(parts, { type: 'audio/mpeg' });
}

export function createRadio({ refresh, setRunning, notify }) {
  const dialog = document.getElementById('radio');
  const open = document.getElementById('open-radio');
  const off = document.getElementById('radio-off');
  const hint = document.getElementById('radio-hint');
  const message = document.getElementById('radio-status');
  const stations = [...dialog.querySelectorAll('[data-station]')];
  const localStations = stations.filter(button => button.dataset.station !== 'fm');
  const clips = new Map();
  const audio = new Audio();
  const boombox = document.getElementById('boombox');
  const display = createDisplay(audio, boombox);
  const media = navigator.mediaSession;
  const lastKey = 'pomodoro-ultima-radio';
  let lastStation = 'fm';
  try {
    const saved = localStorage.getItem(lastKey);
    if (stations.some(button => button.dataset.station === saved)) lastStation = saved;
  } catch { /* The in-memory choice is sufficient for this page. */ }
  let standalone = false;
  let direct = false;
  let playing = false;
  let station, session, rounds, source, track, title;
  let waiting = false;
  let playRequested = false;
  let endCheck, networkTimeout, signalTimeout;
  let signalFor = null;
  const breakCover = new URL('./pausa.png', import.meta.url).href;
  let upcomingCover;

  function cover(id) {
    return './' + (id === 'fm' ? 'synth' : id) + '.png';
  }

  function updatePanel() {
    const running = session.status === 'running';
    hint.textContent = standalone
      ? 'La radio è indipendente. Quando avvii il timer, seguirà la sessione.'
      : running
      ? 'Tocca una stazione per ascoltare. Spegnere la radio lascia il timer in corso.'
      : 'Scegli una stazione. La radio parte con il timer e si ferma quando lo metti in pausa.';
    off.disabled = !station;
    open.toggleAttribute('data-active', !!station);
    const active = !!station && (running || standalone) && !audio.paused && !signalFor;
    const loading = active && !playing;
    if (loading) hint.textContent = 'Carico ' + station.name + '…';
    open.toggleAttribute('data-playing', active && playing);
    open.toggleAttribute('data-loading', loading);
    boombox.setAttribute('aria-pressed', String(active && playing));
    boombox.setAttribute('aria-label', loading ? 'Annulla caricamento radio' :
      active ? 'Spegni la radio' : 'Accendi la radio');
    open.setAttribute('aria-label', loading ? hint.textContent : station ? 'Radio · ' + station.name : 'Radio');
    stations.forEach(button => button.setAttribute('aria-pressed', String(station?.id === button.dataset.station)));
  }

  async function load(button) {
    const id = button.dataset.station;
    if (clips.has(id)) return;
    try {
      const response = await fetch('./' + id + '.mp3');
      if (!response.ok) throw new Error();
      // Use in-memory bytes. Some WebKit versions fail to read a composite
      // blob when its parts still refer to the network response on disk.
      const clip = new Blob([await response.arrayBuffer()], { type: 'audio/mpeg' });
      if (!clip.size || clip.size % 384) throw new Error();
      clips.set(id, clip);
      button.disabled = false;
    } catch {
      message.hidden = false;
      message.textContent = 'Caricamento incompleto. Riapri la radio per riprovare.';
    }
  }

  open.addEventListener('click', async () => {
    refresh();
    updatePanel();
    dialog.showModal();
    document.getElementById('radio-title').focus({ preventScroll: true });
    if (waiting || clips.size === localStations.length) return;
    for (const button of stations) button.querySelector('img').src = cover(button.dataset.station);
    waiting = true;
    message.hidden = false;
    message.textContent = 'Carico Pioggia, Synthwave e Lo-Fi…';
    await Promise.all(localStations.map(load));
    message.hidden = clips.size === localStations.length;
    waiting = false;
  });
  document.getElementById('close-radio').onclick = () => dialog.close();

  function position() {
    return (session.duration - remainingTime(session, Date.now())) / 1000;
  }

  function align() {
    if (standalone || !source || !audio.readyState || audio.ended || session.status === 'ready') return;
    const elapsed = position();
    // Do not keep moving the seek target while Safari is buffering.
    const target = direct ? elapsed % audio.duration : elapsed;
    if (!signalFor && !audio.seeking && audio.readyState >= 2 &&
        audio.duration >= target && Math.abs(audio.currentTime - target) > 0.45) {
      audio.currentTime = target;
    }
    media?.setPositionState?.({ duration: session.duration / 1000, position: elapsed, playbackRate: 1 });
  }

  function actions(enabled) {
    if (!media) return;
    const handlers = {
      play: () => {
        if (standalone) return play();
        playRequested = true;
        setRunning(true);
      },
      pause: () => standalone ? audio.pause() : setRunning(false),
      stop: () => standalone ? turnOff() : setRunning(false),
      // Scrubbing a song must never change a Pomodoro deadline.
      seekto: align, seekforward: align, seekbackward: align,
    };
    for (const [action, handler] of Object.entries(handlers)) {
      try { media.setActionHandler(action, enabled ? handler : null); }
      catch { /* Older Safari supports only a subset of the actions. */ }
    }
  }

  function describe() {
    if (!source) return;
    align();
    if (!media) return;
    const index = Math.min(rounds, Math.max(1, session.completed + Number(session.phase === 'work')));
    const next = standalone ? 'Radio Pomodoro'
      : PHASES[session.phase].label + ' · Pomodoro ' + index + ' di ' + rounds;
    if (title !== next && window.MediaMetadata) {
      const onBreak = !standalone && (session.phase === 'rest' || session.phase === 'longRest');
      const artwork = onBreak ? breakCover : new URL(cover(station.id), location.href).href;
      media.metadata = new MediaMetadata({
        title: next, artist: station.name, album: 'Radio Pomodoro',
        artwork: [{ src: artwork, sizes: '1254x1254', type: 'image/png' }],
      });
      title = next;
    }
    media.playbackState = audio.paused ? 'paused' : 'playing';
  }

  function release() {
    playing = false;
    clearTimeout(endCheck);
    clearTimeout(networkTimeout);
    clearTimeout(signalTimeout);
    signalFor = null;
    if (!source) return;
    display(null);
    audio.pause();
    audio.loop = false;
    audio.removeAttribute('src');
    audio.load();
    if (source.startsWith('blob:')) URL.revokeObjectURL(source);
    source = track = title = null;
    if (media) {
      media.playbackState = 'none';
      media.metadata = null;
      media.setPositionState?.();
      actions(false);
    }
  }

  function turnOff() {
    standalone = false;
    playRequested = false;
    station = null;
    release();
    updatePanel();
  }

  function play() {
    const current = source;
    if (station.id === 'fm' && !signalFor) watchStartup();
    audio.play().catch(error => {
      if (current === source && error.name !== 'AbortError') failed(error);
    });
  }

  // Use the already unlocked media element for the entire handoff, including
  // when Web Audio is suspended. The next phase's clock is already running.
  function signal(finished, state) {
    if (!station || standalone || !source || session.status !== 'running') return false;
    release();
    session = state.session;
    rounds = state.settings.rounds;
    signalFor = { station, phase: session.phase, status: session.status, deadline: session.deadline };
    source = finished === 'work' ? './fine-lavoro.wav' : './fine-pausa.wav';
    audio.src = source;
    actions(true);
    // A stalled download must not leave the radio silent indefinitely.
    signalTimeout = setTimeout(finishSignal, 8000);
    play();
    updatePanel();
    describe();
    return true;
  }

  function finishSignal() {
    if (!signalFor) return;
    release();
    // Read the latest timer and station instead of resuming a stale track.
    refresh();
    updatePanel();
  }

  function failed(error) {
    if (!source) return;
    if (signalFor) {
      finishSignal();
      notify('Avviso audio non disponibile. Puoi provarlo in Durate.');
      return;
    }
    if (!direct && error.name !== 'NotAllowedError') {
      playing = false;
      if (source.startsWith('blob:')) URL.revokeObjectURL(source);
      direct = true;
      source = './' + station.id + '.mp3';
      audio.loop = true;
      display(station.id);
      audio.src = source;
      play();
      updatePanel();
      return;
    }
    if (station.id === 'fm' && error.name !== 'NotAllowedError' && clips.has('synth')) {
      release();
      station = { id: 'synth', name: 'Synthwave Chill' };
      refresh();
      updatePanel();
      notify('Streaming interrotto. Passo a Synthwave Chill. Puoi riprovare dalla radio.');
      return;
    }
    turnOff();
    notify('Radio interrotta. Riapri la radio per riprovare. Il timer continua.');
  }

  function sync({ session: next, settings }) {
    const previous = session;
    session = next;
    rounds = settings.rounds;
    if (!station) return;
    if (signalFor) {
      if (signalFor.station === station && signalFor.phase === session.phase
          && signalFor.status === session.status && signalFor.deadline === session.deadline) {
        describe();
        return;
      }
      // The user paused, skipped, reset or switched stations during the cue.
      release();
    }
    if (session.status === 'running') standalone = false;
    const key = standalone ? station.id + '/solo' : [station.id, session.phase, session.duration].join('/');
    // Safari can wake up in another work phase with the same duration.
    // A finished track must then be replaced even when its key matches.
    const crossedDeadline = previous?.status === 'running' && session.status === 'running'
      && previous.deadline !== session.deadline && previous.deadline <= Date.now();
    if ((!standalone && session.status === 'ready') || track !== key || crossedDeadline) release();
    const start = playRequested || !source || (!standalone && previous?.status !== 'running');
    playRequested = false;
    if (standalone || session.status === 'running') {
      if (!source) {
        track = key;
        const duration = standalone ? 25 * 60000 : session.duration;
        const firstFrame = station.id === 'fm'
          ? Math.floor((standalone ? Date.now() : session.deadline - session.duration) / 24)
          : 0;
        direct = false;
        // On install or update, keep the first tap usable even if an old
        // worker still controls the page. Direct playback starts at the head.
        const controller = navigator.serviceWorker?.controller;
        const streamed = station.id === 'fm' ? controller?.scriptURL === worker.href : controller && !standalone;
        if (streamed) {
          source = './radio/' + station.id + '/' + firstFrame + '/' + duration / 60000 + '.mp3';
        } else if (clips.has(station.id)) {
          const clip = clips.get(station.id);
          source = URL.createObjectURL(standalone ? clip : phaseAudio(clip, duration));
        } else {
          direct = true;
          source = './' + station.id + '.mp3';
        }
        display(station.id, direct ? 0 : firstFrame);
        audio.loop = standalone || direct;
        audio.src = source;
        actions(true);
      }
      if (start && audio.paused && !audio.ended) {
        // Keep play() on the same user gesture that selected the station or started the timer.
        play();
      }
    } else if (source) {
      audio.pause();
    }
    if (previous?.deadline !== session.deadline || previous?.status !== session.status || dialog.open) {
      updatePanel();
    }
    describe();
  }

  audio.addEventListener('timeupdate', () => {
    if (!signalFor && direct && !standalone && session.status === 'running' && Date.now() >= session.deadline) refresh();
  });
  audio.addEventListener('loadedmetadata', align);
  audio.addEventListener('durationchange', align);
  function watchStartup() {
    clearTimeout(networkTimeout);
    networkTimeout = setTimeout(() => {
      if (!signalFor && station?.id === 'fm' && !audio.paused && !playing) failed(new Error());
    }, 12000);
  }
  audio.addEventListener('waiting', () => {
    playing = false;
    updatePanel();
    if (!signalFor && station?.id === 'fm' && !audio.paused) watchStartup();
  });
  function started() {
    if (!source || playing || audio.paused || audio.ended || audio.seeking || audio.readyState < 2) return;
    playing = true;
    clearTimeout(networkTimeout);
    // Warm the next cover only after audio starts, before iOS suspends the page.
    if (media && !upcomingCover && !standalone && !signalFor && session.phase === 'work') {
      upcomingCover = new Image();
      upcomingCover.fetchPriority = 'low';
      upcomingCover.src = breakCover;
    }
    updatePanel();
    describe();
  }
  // WebKit can resume after a seek with only a timeupdate event.
  for (const event of ['playing', 'seeked', 'timeupdate']) audio.addEventListener(event, started);
  audio.addEventListener('pause', () => {
    if (audio.paused) {
      playing = false;
      clearTimeout(networkTimeout);
      updatePanel();
    }
  });
  audio.addEventListener('error', () => { if (audio.error && audio.src === new URL(source, location.href).href) failed(audio.error); });
  audio.addEventListener('ended', () => {
    if (!audio.ended) return;
    if (signalFor) return finishSignal();
    if (!source || session.status !== 'running') return;
    // The device audio clock can run a little ahead of the timer clock.
    const left = session.deadline - Date.now();
    if (left <= 0) refresh();
    else endCheck = setTimeout(refresh, left);
  });
  function choose(button) {
    station = { id: button.dataset.station, name: button.querySelector('strong').textContent };
    lastStation = station.id;
    try { localStorage.setItem(lastKey, lastStation); } catch { /* Private browsing. */ }
    playRequested = true;
    refresh();
    updatePanel();
  }
  boombox.addEventListener('click', () => {
    refresh();
    if (source && !audio.paused) return turnOff();
    standalone = session.status !== 'running';
    const button = stations.find(item => item.dataset.station === (station?.id ?? lastStation));
    choose(button);
    // Warm up the offline fallback without delaying the user-initiated play().
    if (lastStation === 'fm') load(stations.find(item => item.dataset.station === 'synth'));
  });
  stations.forEach(button => button.addEventListener('click', () => {
    dialog.close();
    choose(button);
  }));
  off.onclick = () => { turnOff(); dialog.close(); };
  return { sync, signal };
}
