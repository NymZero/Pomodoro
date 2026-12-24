const clips = new Map();
let context;
let playing;

function loadClip(phase) {
  const key = phase === 'work' ? 'lavoro' : 'pausa';
  if (!clips.has(key)) {
    const clip = fetch('./fine-' + key + '.wav')
      .then(response => {
        if (!response.ok) throw new Error('Suono non disponibile');
        return response.arrayBuffer();
      })
      .then(data => context.decodeAudioData(data))
      .catch(error => {
        clips.delete(key);
        throw error;
      });
    clips.set(key, clip);
  }
  return clips.get(key);
}

// Safari requires the context to be started directly by a user gesture.
export async function enableSound() {
  context ??= new AudioContext();
  if (context.state !== 'running') await context.resume();
  await Promise.all([loadClip('work'), loadClip('rest')]);
}

export async function playSound(phase) {
  if (!context || context.state !== 'running') return false;
  const buffer = await loadClip(phase);
  playing?.stop();
  playing = context.createBufferSource();
  playing.buffer = buffer;
  playing.connect(context.destination);
  playing.start();
  return true;
}
