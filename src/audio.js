// Sons da partida gerados no próprio navegador (Web Audio): sem arquivos de áudio nem direitos de terceiros.
const KEY = 'appfoot.som';
let ctx = null, noise = null;

export function soundOn() {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}
export function setSound(on) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* sem armazenamento: vale só nesta sessão */ }
}

// Deve ser chamado dentro de um toque/clique; navegadores só liberam o áudio após um gesto do usuário.
export function unlockAudio() {
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Ctx) return;
  try {
    ctx ||= new Ctx();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch { ctx = null; }
}

function ready() { return soundOn() && ctx && ctx.state === 'running' ? ctx : null; }

function noiseBuffer(c) {
  if (noise) return noise;
  noise = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}

function blast(c, start, length) {
  const osc = c.createOscillator(), vibrato = c.createOscillator(), depth = c.createGain(), out = c.createGain();
  osc.type = 'sine'; osc.frequency.value = 2850;
  vibrato.frequency.value = 32; depth.gain.value = 120; // trinado da bolinha do apito
  vibrato.connect(depth).connect(osc.frequency);
  const air = c.createBufferSource(), band = c.createBiquadFilter(), airGain = c.createGain();
  air.buffer = noiseBuffer(c); band.type = 'bandpass'; band.frequency.value = 3200; band.Q.value = 2; airGain.gain.value = .25;
  air.connect(band).connect(airGain).connect(out);
  out.gain.setValueAtTime(0, start);
  out.gain.linearRampToValueAtTime(.22, start + .02);
  out.gain.setValueAtTime(.22, start + length - .04);
  out.gain.linearRampToValueAtTime(0, start + length);
  osc.connect(out); out.connect(c.destination);
  for (const n of [osc, vibrato, air]) { n.start(start); n.stop(start + length + .05); }
}

// 2 apitos no intervalo, 3 no fim (curto, curto, longo).
export function whistle(times = 1) {
  const c = ready(); if (!c) return;
  const t = c.currentTime + .05;
  const pattern = times >= 3 ? [[0, .35], [.55, .35], [1.1, .9]] : times === 2 ? [[0, .4], [.6, .4]] : [[0, .5]];
  for (const [at, len] of pattern) blast(c, t + at, len);
}

// Torcida: ruído filtrado que sobe, segura e some em 2 s.
export function goalCheer() {
  const c = ready(); if (!c) return;
  const t = c.currentTime + .02, src = c.createBufferSource(), band = c.createBiquadFilter(), low = c.createBiquadFilter(), out = c.createGain();
  src.buffer = noiseBuffer(c); src.loop = true;
  band.type = 'bandpass'; band.Q.value = .8;
  band.frequency.setValueAtTime(700, t); band.frequency.linearRampToValueAtTime(1500, t + .5); band.frequency.linearRampToValueAtTime(900, t + 1.9);
  low.type = 'lowpass'; low.frequency.value = 3500;
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(.55, t + .3);
  out.gain.setValueAtTime(.45, t + .9);
  out.gain.exponentialRampToValueAtTime(.001, t + 2);
  // Ondulação lenta, como gritos que vêm em ondas.
  const wave = c.createOscillator(), waveDepth = c.createGain();
  wave.frequency.value = 3.2; waveDepth.gain.value = .12;
  wave.connect(waveDepth).connect(out.gain);
  src.connect(band).connect(low).connect(out).connect(c.destination);
  src.start(t); wave.start(t); src.stop(t + 2.1); wave.stop(t + 2.1);
}
