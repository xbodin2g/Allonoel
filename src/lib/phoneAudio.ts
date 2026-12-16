// Web Audio utilities for telephone DTMF, ringing, chimes, IVR WAV playback,
// and real-time 16kHz PCM capture / 24kHz PCM gapless playback for Gemini Live.

const DTMF_FREQS: Record<string, [number, number]> = {
  "1": [697, 1209],
  "2": [697, 1336],
  "3": [697, 1477],
  "4": [770, 1209],
  "5": [770, 1336],
  "6": [770, 1477],
  "7": [852, 1209],
  "8": [852, 1336],
  "9": [852, 1477],
  "*": [941, 1209],
  "0": [941, 1336],
  "#": [941, 1477],
};

export function playDtmfTone(digit: string, ctx?: AudioContext | null) {
  const pair = DTMF_FREQS[digit];
  if (!pair) return;

  const audioCtx =
    ctx ??
    new (window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext)();
  if (audioCtx.state === "suspended") {
    void audioCtx.resume();
  }

  const now = audioCtx.currentTime;
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.08, now + 0.015);
  gain.gain.setValueAtTime(0.08, now + 0.11);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
  gain.connect(audioCtx.destination);

  const osc1 = audioCtx.createOscillator();
  const osc2 = audioCtx.createOscillator();
  osc1.type = "sine";
  osc2.type = "sine";
  osc1.frequency.setValueAtTime(pair[0], now);
  osc2.frequency.setValueAtTime(pair[1], now);

  osc1.connect(gain);
  osc2.connect(gain);

  osc1.start(now);
  osc2.start(now);
  osc1.stop(now + 0.16);
  osc2.stop(now + 0.16);

  if (!ctx) {
    setTimeout(() => {
      void audioCtx.close().catch(() => {});
    }, 300);
  }
}

export function playMagicTransferChime(ctx: AudioContext) {
  if (ctx.state === "suspended") {
    void ctx.resume();
  }
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
  const base = ctx.currentTime;

  notes.forEach((freq, idx) => {
    const start = base + idx * 0.085;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.09, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.48);
  });
}

export function startRingtoneLoop(
  ctx: AudioContext,
  isSpeaker: () => boolean
): () => void {
  let stopped = false;
  let timer: number | null = null;
  let currentNodes: {
    osc1: OscillatorNode;
    osc2: OscillatorNode;
    gain: GainNode;
  } | null = null;

  const stopCurrentNodes = () => {
    if (!currentNodes) return;
    const { osc1, osc2, gain } = currentNodes;
    currentNodes = null;
    try {
      osc1.stop();
    } catch {
      // ignore
    }
    try {
      osc2.stop();
    } catch {
      // ignore
    }
    try {
      osc1.disconnect();
      osc2.disconnect();
      gain.disconnect();
    } catch {
      // ignore
    }
  };

  const playOneRing = () => {
    if (stopped) return;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    stopCurrentNodes();

    const now = ctx.currentTime;
    const volume = isSpeaker() ? 0.11 : 0.055;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.03);
    gain.gain.setValueAtTime(volume, now + 0.85);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.92);
    gain.connect(ctx.destination);

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = "sine";
    osc2.type = "sine";
    osc1.frequency.setValueAtTime(440, now);
    osc2.frequency.setValueAtTime(480, now);

    osc1.connect(gain);
    osc2.connect(gain);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.95);
    osc2.stop(now + 0.95);

    currentNodes = { osc1, osc2, gain };
    timer = window.setTimeout(playOneRing, 1850);
  };

  playOneRing();

  return () => {
    stopped = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    stopCurrentNodes();
  };
}

export function startJingleBellsBackdrop(
  ctx: AudioContext,
  destination: AudioNode
): () => void {
  const E5 = 659.25;
  const G5 = 783.99;
  const C5 = 523.25;
  const D5 = 587.33;
  const F5 = 698.46;

  const melody: Array<[number, number]> = [
    [E5, 0.28],
    [E5, 0.28],
    [E5, 0.56],
    [E5, 0.28],
    [E5, 0.28],
    [E5, 0.56],
    [E5, 0.28],
    [G5, 0.28],
    [C5, 0.38],
    [D5, 0.18],
    [E5, 0.95],
    [F5, 0.28],
    [F5, 0.28],
    [F5, 0.42],
    [F5, 0.16],
    [F5, 0.28],
    [E5, 0.28],
    [E5, 0.28],
    [E5, 0.28],
    [E5, 0.28],
    [D5, 0.28],
    [D5, 0.28],
    [E5, 0.28],
    [D5, 0.55],
    [G5, 0.55],
  ];

  let stopped = false;
  let stepIdx = 0;
  let timer: number | null = null;

  const scheduleNext = () => {
    if (stopped) return;
    const [freq, dur] = melody[stepIdx % melody.length];
    stepIdx += 1;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.045, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.92);

    osc.connect(gain);
    gain.connect(destination);
    osc.start(now);
    osc.stop(now + dur);

    timer = window.setTimeout(scheduleNext, dur * 1000);
  };

  timer = window.setTimeout(scheduleNext, 2600);

  return () => {
    stopped = true;
    if (timer !== null) {
      clearTimeout(timer);
    }
  };
}

export function encodeFloat32ToPcm16Buffer(
  input: Float32Array,
  inputSampleRate: number
): ArrayBuffer {
  const targetRate = 16000;
  let samples: Float32Array;

  if (inputSampleRate === targetRate) {
    samples = input;
  } else {
    const ratio = inputSampleRate / targetRate;
    const newLength = Math.max(1, Math.round(input.length / ratio));
    samples = new Float32Array(newLength);
    for (let i = 0; i < newLength; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = input[Math.min(idx, input.length - 1)];
      const s1 = input[Math.min(idx + 1, input.length - 1)];
      samples[i] = s0 + (s1 - s0) * frac;
    }
  }

  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return buffer;
}

export function encodeFloat32ToPcm16Base64(
  input: Float32Array,
  inputSampleRate: number
): string {
  const buffer = encodeFloat32ToPcm16Buffer(input, inputSampleRate);
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export class PhoneOutputPlayer {
  public readonly ctx: AudioContext;
  public readonly masterGain: GainNode;
  private readonly santaLowShelf: BiquadFilterNode;
  private readonly santaChestPeak: BiquadFilterNode;
  private readonly santaHighShelf: BiquadFilterNode;
  private readonly analyser: AnalyserNode;
  private readonly analyserData: Uint8Array<ArrayBuffer>;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private ivrSource: AudioBufferSourceNode | null = null;
  private stopMusicBox: (() => void) | null = null;
  private ivrLoadToken = 0;
  private urlBufferCache = new Map<string, AudioBuffer>();

  constructor(speakerOn = true) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    let ctx: AudioContext;
    try {
      ctx = new AudioCtx({ sampleRate: 24000 });
    } catch {
      ctx = new AudioCtx();
    }
    this.ctx = ctx;
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = speakerOn ? 1.0 : 0.35;

    // Natural chest resonance for Santa's deep storyteller voice without slowing down speed
    this.santaLowShelf = this.ctx.createBiquadFilter();
    this.santaLowShelf.type = "lowshelf";
    this.santaLowShelf.frequency.value = 180;
    this.santaLowShelf.gain.value = 3.6;

    this.santaChestPeak = this.ctx.createBiquadFilter();
    this.santaChestPeak.type = "peaking";
    this.santaChestPeak.frequency.value = 280;
    this.santaChestPeak.Q.value = 1.1;
    this.santaChestPeak.gain.value = 2.0;

    this.santaHighShelf = this.ctx.createBiquadFilter();
    this.santaHighShelf.type = "highshelf";
    this.santaHighShelf.frequency.value = 4600;
    this.santaHighShelf.gain.value = -1.6;

    this.santaLowShelf.connect(this.santaChestPeak);
    this.santaChestPeak.connect(this.santaHighShelf);
    this.santaHighShelf.connect(this.masterGain);

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyserData = new Uint8Array(
      new ArrayBuffer(this.analyser.frequencyBinCount)
    );

    this.masterGain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);
  }

  public async ensureResumed() {
    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
    }
  }

  public setSpeaker(on: boolean) {
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(on ? 1.0 : 0.35, now, 0.04);
  }

  public isPlayingPcmOrIvr(): boolean {
    return (
      this.ivrSource !== null ||
      this.activeSources.size > 0 ||
      this.nextStartTime > this.ctx.currentTime + 0.05
    );
  }

  public getOutputLevel(): number {
    this.analyser.getByteTimeDomainData(this.analyserData);
    let sum = 0;
    for (let i = 0; i < this.analyserData.length; i++) {
      const v = (this.analyserData[i] - 128) / 128;
      sum += v * v;
    }
    return Math.min(1, Math.sqrt(sum / this.analyserData.length) * 3.2);
  }

  public enqueuePcm24k(base64Pcm: string, santaTone = true) {
    const bytes = base64ToUint8Array(base64Pcm);
    const sampleCount = Math.floor(bytes.byteLength / 2);
    if (sampleCount === 0) return;

    const dataView = new DataView(
      bytes.buffer,
      bytes.byteOffset,
      sampleCount * 2
    );
    const float32 = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      float32[i] = dataView.getInt16(i * 2, true) / 32768;
    }

    const buffer = this.ctx.createBuffer(1, sampleCount, 24000);
    buffer.getChannelData(0).set(float32);

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(santaTone ? this.santaLowShelf : this.masterGain);

    const now = this.ctx.currentTime;
    if (this.nextStartTime < now + 0.015) {
      this.nextStartTime = now + 0.02;
    }
    source.start(this.nextStartTime);
    this.nextStartTime += buffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
    };
  }

  public startMusicBackdrop() {
    this.stopMusicBackdrop();
    this.stopMusicBox = startJingleBellsBackdrop(this.ctx, this.masterGain);
  }

  public stopMusicBackdrop() {
    if (this.stopMusicBox) {
      this.stopMusicBox();
      this.stopMusicBox = null;
    }
  }

  public clearPcmQueue() {
    this.activeSources.forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    });
    this.activeSources.clear();
    this.nextStartTime = 0;
    this.stopMusicBackdrop();
  }

  public async playAudioUrl(
    url: string,
    options?: {
      withSongBackdrop?: boolean;
      santaTone?: boolean;
      onEnded?: () => void;
    }
  ) {
    this.stopIvr();
    const token = ++this.ivrLoadToken;
    await this.ensureResumed();
    if (this.ivrLoadToken !== token) return;

    let decoded = this.urlBufferCache.get(url);
    if (!decoded) {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Impossible de charger l'audio (${res.status}).`);
      }
      const arrayBuffer = await res.arrayBuffer();
      if (this.ivrLoadToken !== token) return;
      decoded = await this.ctx.decodeAudioData(arrayBuffer);
      this.urlBufferCache.set(url, decoded);
    }

    if (this.ivrLoadToken !== token) return;

    const source = this.ctx.createBufferSource();
    source.buffer = decoded;
    source.connect(options?.santaTone ? this.santaLowShelf : this.masterGain);

    if (options?.withSongBackdrop) {
      this.startMusicBackdrop();
    }

    this.ivrSource = source;
    source.onended = () => {
      if (this.ivrSource === source) {
        this.ivrSource = null;
      }
      this.stopMusicBackdrop();
      if (this.ivrLoadToken === token) {
        options?.onEnded?.();
      }
    };
    source.start(0);
  }

  public async playWavBase64(
    base64Wav: string,
    options?: {
      withSongBackdrop?: boolean;
      santaTone?: boolean;
      onEnded?: () => void;
    }
  ) {
    this.stopIvr();
    const token = ++this.ivrLoadToken;
    await this.ensureResumed();
    if (this.ivrLoadToken !== token) return;

    const bytes = base64ToUint8Array(base64Wav);
    const arrayBuffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer;
    const decoded = await this.ctx.decodeAudioData(arrayBuffer);
    if (this.ivrLoadToken !== token) return;

    const source = this.ctx.createBufferSource();
    source.buffer = decoded;
    source.connect(options?.santaTone ? this.santaLowShelf : this.masterGain);

    if (options?.withSongBackdrop) {
      this.startMusicBackdrop();
    }

    this.ivrSource = source;
    source.onended = () => {
      if (this.ivrSource === source) {
        this.ivrSource = null;
      }
      this.stopMusicBackdrop();
      if (this.ivrLoadToken === token) {
        options?.onEnded?.();
      }
    };
    source.start(0);
  }

  public stopIvr() {
    this.ivrLoadToken += 1;
    if (this.ivrSource) {
      try {
        this.ivrSource.onended = null;
        this.ivrSource.stop();
        this.ivrSource.disconnect();
      } catch {
        // ignore
      }
      this.ivrSource = null;
    }
    this.stopMusicBackdrop();
  }

  public close() {
    this.stopIvr();
    this.clearPcmQueue();
    void this.ctx.close().catch(() => {});
  }
}
