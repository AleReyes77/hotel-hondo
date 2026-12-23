import { $, clamp } from "../lib/env.ts";

/**
 * El mar, sintetizado en el navegador: ruido filtrado que se apaga al bajar, un pulso grave
 * que crece y alguna burbuja. No descarga ningún archivo y empieza siempre en silencio.
 */
export function setupSound(): (depth: number) => void {
  const button = $<HTMLButtonElement>("[data-sound]");
  if (!button || !("AudioContext" in window)) return () => undefined;
  button.hidden = false;

  let depth = 0;
  let audio: AudioContext | null = null;
  let master: GainNode;
  let waves: BiquadFilterNode;
  let wavesGain: GainNode;
  let humGain: GainNode;
  let timer = 0;

  function build(): AudioContext {
    const context = new AudioContext();
    master = new GainNode(context, { gain: 0 });
    master.connect(context.destination);

    const buffer = context.createBuffer(1, context.sampleRate * 6, context.sampleRate);
    const data = buffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < data.length; i++) {
      brown = (brown + (Math.random() * 2 - 1) * 0.02) / 1.02;
      data[i] = brown * 3.2;
    }
    // Funde el final con el principio para que la repetición no se oiga.
    const seam = context.sampleRate / 2;
    for (let i = 0; i < seam; i++) {
      const t = i / seam;
      data[i] = data[i]! * t + data[data.length - seam + i]! * (1 - t);
    }
    const noise = new AudioBufferSourceNode(context, { buffer, loop: true, loopEnd: 5.5 });
    waves = new BiquadFilterNode(context, { type: "lowpass", frequency: 1400, Q: 0.4 });
    wavesGain = new GainNode(context, { gain: 0.5 });
    const swell = new OscillatorNode(context, { frequency: 0.11 });
    const swellDepth = new GainNode(context, { gain: 0.18 });
    swell.connect(swellDepth).connect(wavesGain.gain);
    noise.connect(waves).connect(wavesGain).connect(master);

    humGain = new GainNode(context, { gain: 0 });
    for (const frequency of [55, 55.4, 82.5]) {
      const tone = new OscillatorNode(context, { frequency });
      tone.connect(humGain);
      tone.start();
    }
    humGain.connect(master);
    noise.start();
    swell.start();
    return context;
  }

  function bubble(): void {
    if (!audio || audio.state !== "running") return;
    const start = audio.currentTime;
    const base = 260 + Math.random() * 420;
    const tone = new OscillatorNode(audio, { frequency: base });
    const gain = new GainNode(audio, { gain: 0 });
    tone.frequency.exponentialRampToValueAtTime(base * 2.1, start + 0.12);
    gain.gain.linearRampToValueAtTime(0.045, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
    tone.connect(gain).connect(master);
    tone.start(start);
    tone.stop(start + 0.18);
  }

  function mix(): void {
    if (!audio) return;
    const t = clamp(depth / 30);
    const soon = audio.currentTime + 0.4;
    waves.frequency.linearRampToValueAtTime(1500 * (1 - t) ** 2 + 130, soon);
    humGain.gain.linearRampToValueAtTime(0.012 + t * 0.05, soon);
  }

  button.addEventListener("click", async () => {
    const on = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(on));
    audio ??= build();
    await audio.resume();
    const at = audio.currentTime;
    master.gain.cancelScheduledValues(at);
    master.gain.setValueAtTime(master.gain.value, at);
    master.gain.linearRampToValueAtTime(on ? 0.7 : 0, at + 0.8);
    clearInterval(timer);
    if (on) {
      mix();
      timer = window.setInterval(() => {
        mix();
        if (Math.random() < 0.35) bubble();
      }, 700);
    } else {
      setTimeout(() => button.getAttribute("aria-pressed") !== "true" && audio?.suspend(), 900);
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!audio) return;
    if (document.hidden) void audio.suspend();
    else if (button.getAttribute("aria-pressed") === "true") void audio.resume();
  });
  return (value) => {
    depth = value;
  };
}
