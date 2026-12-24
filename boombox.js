// Display the spectrum of the actual MP3 at the player's current timestamp.
// Avoid routing playback through Web Audio: iOS can suspend that when locked.
export function createDisplay(audio, button) {
  const meter = button.querySelector('.equalizer');
  const bars = Array.from({length: 10}, () => document.createElement('i'));
  meter.append(...bars);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const levels = new Map();
  let station, offset, timer, last, visible = true;
  let playing = false;

  async function load(id) {
    levels.set(id, null);
    try {
      const response = await fetch('./livelli-' + id + '.txt');
      if (!response.ok) throw new Error();
      const bytes = atob(await response.text());
      if (!bytes.length || bytes.length % 5) throw new Error();
      levels.set(id, bytes);
      if (id === station) update();
    } catch {
      levels.delete(id); // A static lit display still works without the data.
    }
  }

  function draw() {
    // Each 48 ms window has five bytes containing two 4-bit bands each.
    const data = levels.get(station);
    const frame = Math.floor((offset + audio.currentTime * 1000) / 48) % (data.length / 5);
    if (frame !== last) {
      bars.forEach((bar, column) => {
        // Alternate frequency bands between the two colours, with bass
        // at the centre, so both sides respond even in a quiet section.
        const i = column < 5 ? (4 - column) * 2 : (column - 5) * 2 + 1;
        const pair = data.charCodeAt(frame * 5 + (i >> 1));
        const value = i % 2 ? pair & 15 : pair >> 4;
        bar.style.transform = 'scaleY(' + value / 15 + ')';
      });
      last = frame;
    }
    timer = setTimeout(draw, 42);
  }

  function update() {
    clearTimeout(timer);
    const lit = !!station && playing && !audio.paused && !audio.ended;
    button.toggleAttribute('data-playing', lit);
    const animate = lit && visible && !document.hidden && !reduce.matches
      && document.body.classList.contains('decorated');
    if (animate && !levels.has(station)) load(station);
    const active = animate && !!levels.get(station);
    meter.toggleAttribute('data-active', active);
    if (active) draw();
  }

  for (const event of ['pause','waiting','seeking','ended','emptied','error']) {
    audio.addEventListener(event, () => { playing = false; update(); });
  }
  // WebKit can finish a seek without another 'playing' event.
  function resume() {
    if (!playing && !audio.paused && !audio.seeking && !audio.ended && audio.readyState >= 2) {
      playing = true;
      update();
    }
  }
  for (const event of ['playing','seeked','timeupdate']) audio.addEventListener(event, resume);
  document.addEventListener('visibilitychange', update);
  reduce.addEventListener('change', update);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  }).observe(button);

  return (id, firstFrame = 0) => {
    station = id;
    offset = firstFrame * 24;
    playing = false;
    last = -1;
    update();
  };
}
