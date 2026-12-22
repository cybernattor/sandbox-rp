// Звук игры на Web Audio API: записи из public/audio (см. SOURCES.md) и синтез
// там, где записи нет или она ещё не загрузилась. Чистая логика — в soundMath.ts.
import {
  DEFAULT_SOUND_MIX, HEAVY_CRASH_FORCE, METAL_RING_GAIN, METAL_RING_RATIOS, REVERSE_BEEP_HARMONIC, REVERSE_BEEP_LENGTH, SIREN,
  SOUND_BUSES, SoundBus, SoundMix, VoiceLimiter, ambienceGain, asymmetricTriangleWave, crashSample, engineLoadMix,
  engineSampleParams, makeLoopAfterHead, makeSeamlessLoop, metalRingParams, scheduleReverseBeeps, sirenPitchCurve,
} from './soundMath';
import { SOUND_SAMPLES, SampleAsset, SampleName } from './soundAssets';
import type { SoundEvent } from './soundEvents';
import type { VehicleSoundProfile } from '../types';

type EngineSound = VehicleSoundProfile['engine'];
/** Один голос сирены: gain — громкость, stop плавно гасит и разбирает узлы. */
interface SirenVoice { gain: GainNode; stop: () => void }
/** Состояние мотора из `drivetrain.ts`: доля оборотов, нагрузка, идёт ли переключение. */
export interface EngineDrive { rpmFraction: number; load: number; shifting: boolean }

/** Запись гудка по профилю машины: пневмогудок грузовика или гудок легковушки. */
const HORN_SAMPLE: Record<VehicleSoundProfile['horn'], SampleName> = { air: 'diesel-air-horn', car: 'car-horn' };
type HornSound = VehicleSoundProfile['horn'];

/** Плавное затухание перед остановкой разового звука: обрыв посреди волны щёлкает. */
const STOP_FADE = 0.03;

/**
 * Переводит параметр к value за duration секунд от текущего значения.
 * linearRampToValueAtTime без опорной точки в now начинает рампу от прошлого
 * события (иногда секунды назад), и громкость скачком падает почти в ноль: щелчок.
 */
function rampTo(param: AudioParam, value: number, now: number, duration: number) {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(value, now + duration);
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private isMuted: boolean = false;
  private volume: number = 1;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private buses: Partial<Record<SoundBus, GainNode>> = {};
  private mix: SoundMix = { ...DEFAULT_SOUND_MIX };
  // Не больше трёх ударов одновременно и не чаще раза в 80 мс.
  private crashLimiter = new VoiceLimiter(3, 0.08);
  private pageHidden = false;
  
  // Continuous sound nodes
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineSample: AudioBufferSourceNode | null = null;
  private engineSampleGain: GainNode | null = null;
  private engineSampleName: SampleName | null = null;
  private engineSampleFilter: BiquadFilterNode | null = null;
  /** Слой под нагрузкой (пока только дизель) и громкости обоих слоёв перед общим фильтром. */
  private engineLoadSample: AudioBufferSourceNode | null = null;
  private engineIdleMix: GainNode | null = null;
  private engineLoadMixGain: GainNode | null = null;
  private audioSamples = new Map<SampleName, AudioBuffer>();
  /** Начало петли в буферах с сохранённой атакой (гудок); у остальных петля — весь буфер. */
  private loopStarts = new WeakMap<AudioBuffer, number>();
  
  private sirenVoice: SirenVoice | null = null;
  private sirenWave: PeriodicWave | null = null;
  private sirenCurve: Float32Array | null = null;
  /** Общее эхо улицы для всех сирен: один конвольвер, а не по одному на голос. */
  private sirenReverb: ConvolverNode | null = null;
  
  private hornOsc1: OscillatorNode | null = null;
  private hornOsc2: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;
  private hornSample: AudioBufferSourceNode | null = null;
  private hornSampleGain: GainNode | null = null;

  private ambienceSource: AudioBufferSourceNode | null = null;
  private ambienceGainNode: GainNode | null = null;
  private nextReverseBeep: number | null = null;

  private skidSource: AudioBufferSourceNode | null = null;
  private skidGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Spatialized horns/sirens for remote multiplayer vehicles, keyed by player id.
  // Kept separate from the local player's own horn/siren nodes above so several
  // remote players can honk or run their siren at once, each at its own
  // distance-based volume.
  private remoteHorns: Map<string, { gain: GainNode; stop: () => void }> = new Map();
  private remoteSirens: Map<string, SirenVoice> = new Map();

  private initialized: boolean = false;

  public init() {
    if (this.initialized) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.isMuted ? 0 : 0.35 * this.volume, this.ctx.currentTime);
      // Лимитер на выходе: при цепной аварии удары, гудки и мотор складываются.
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-12, this.ctx.currentTime);
      this.compressor.knee.setValueAtTime(6, this.ctx.currentTime);
      this.compressor.ratio.setValueAtTime(8, this.ctx.currentTime);
      this.compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
      this.compressor.release.setValueAtTime(0.25, this.ctx.currentTime);
      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
      for (const kind of SOUND_BUSES) {
        const bus = this.ctx.createGain();
        bus.gain.setValueAtTime(this.mix[kind], this.ctx.currentTime);
        bus.connect(this.masterGain);
        this.buses[kind] = bus;
      }

      // Create white noise buffer for tire squeals, crashes, and hydrants
      const bufferSize = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      this.initialized = true;
      void this.loadAudioSamples();
    } catch (e) {
      console.warn('AudioContext not allowed yet or not supported:', e);
    }
  }

  private async loadAudioSamples() {
    if (!this.ctx) return;
    await Promise.all((Object.entries(SOUND_SAMPLES) as Array<[SampleName, SampleAsset]>).map(async ([name, asset]) => {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}audio/${asset.file}`);
        if (!response.ok) return;
        const buffer = await this.ctx!.decodeAudioData(await response.arrayBuffer());
        this.audioSamples.set(name, this.prepareSample(asset, buffer));
      } catch (error) {
        console.warn(`Could not load audio sample ${name}:`, error);
      }
    }));
  }

  /**
   * Зацикленные записи режутся до ровного участка (soundAssets.ts) и
   * склеиваются заранее: без этого на шве петли щелчок или провал громкости.
   * С keepHead атака остаётся, а петля начинается с loop.start (loopStarts).
   */
  private prepareSample(asset: SampleAsset, buffer: AudioBuffer): AudioBuffer {
    const loop = asset.loop;
    if (!this.ctx || !loop || loop.end > buffer.duration + 0.05 || loop.end - loop.start <= loop.fade * 2) return buffer;
    const rate = buffer.sampleRate;
    const fade = Math.round(loop.fade * rate);
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => (loop.keepHead
      ? makeLoopAfterHead(buffer.getChannelData(c), loop.start * rate, loop.end * rate, fade)
      : makeSeamlessLoop(buffer.getChannelData(c), loop.start * rate, loop.end * rate, fade)));
    const prepared = this.ctx.createBuffer(buffer.numberOfChannels, channels[0].length, rate);
    channels.forEach((data, c) => prepared.copyToChannel(data, c));
    if (loop.keepHead) this.loopStarts.set(prepared, Math.floor(loop.start * rate) / rate);
    return prepared;
  }

  /** Сворачивание вкладки или приложения: иначе зацикленный мотор гудит в фоне. */
  public setPageHidden(hidden: boolean) {
    this.pageHidden = hidden;
    if (!this.ctx) return;
    if (hidden) {
      void this.ctx.suspend().catch(() => {});
    } else if (this.ctx.state !== 'running') {
      void this.ctx.resume().catch(() => {});
    }
  }

  /**
   * Разовый звук из записи. С duration звук сам затухает к концу (STOP_FADE)
   * и останавливается, а не обрывается посреди волны.
   */
  private playSample(name: SampleName, volume: number, playbackRate = 1, offset = 0, duration?: number, destination?: AudioNode, loop = false) {
    if (!this.ctx || !this.masterGain || this.isMuted) return null;
    const buffer = this.audioSamples.get(name);
    if (!buffer) return null;
    const source = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    source.buffer = buffer;
    if (loop) {
      // Петля уже склеена в prepareSample: весь буфер или участок после атаки.
      source.loop = true;
      source.loopStart = this.loopStarts.get(buffer) ?? 0;
      source.loopEnd = buffer.duration;
    }
    source.playbackRate.setValueAtTime(playbackRate, now);
    gain.gain.setValueAtTime(volume, now);
    source.connect(gain);
    gain.connect(destination ?? this.bus('effects'));
    source.start(now, Math.min(offset, Math.max(0, buffer.duration - 0.05)));
    if (duration !== undefined) {
      const fadeStart = now + Math.max(0, duration - STOP_FADE);
      gain.gain.setValueAtTime(volume, fadeStart);
      gain.gain.linearRampToValueAtTime(0, fadeStart + STOP_FADE);
      source.stop(fadeStart + STOP_FADE + 0.01);
    }
    return { source, gain };
  }

  /** Шина громкости (мотор, эффекты, интерфейс); до init её нет, но и звуков тоже. */
  private bus(kind: SoundBus): AudioNode {
    return this.buses[kind] ?? this.masterGain!;
  }

  /** Громкость по шинам из настроек; можно звать до init, применится при создании. */
  public setMix(mix: SoundMix) {
    this.mix = { ...mix };
    if (!this.ctx) return;
    for (const kind of SOUND_BUSES) {
      this.buses[kind]?.gain.setTargetAtTime(mix[kind], this.ctx.currentTime, 0.03);
    }
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(muted ? 0 : 0.35 * this.volume, this.ctx.currentTime);
    }
  }

  public setVolume(volume: number) {
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.isMuted ? 0 : 0.35 * this.volume,
        this.ctx.currentTime,
        0.03,
      );
    }
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  // Update vehicle engine sound pitch and volume dynamically based on speed and throttle
  public updateEngine(speedKmH: number, isThrottle: boolean, engine: EngineSound, drive: EngineDrive) {
    if (!this.initialized || this.isMuted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended' && !this.pageHidden) {
      void this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    const speedRatio = Math.min(Math.abs(speedKmH) / 100, 1.5);
    const sampleName: SampleName | null = engine === 'diesel' ? 'truck-diesel-idle' : engine === 'petrol' ? 'car-petrol-idle' : engine === 'sport' ? 'sport-v8' : null;
    // Пересел в машину с другим мотором: прежняя запись затихает, новая стартует.
    if (this.engineSample && this.engineSampleName !== sampleName) this.fadeOutEngineSample(now);
    if (sampleName && engine !== 'synth' && this.audioSamples.has(sampleName)) {
      if (this.engineGain) this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      if (!this.engineSample) {
        this.engineSample = this.ctx.createBufferSource();
        this.engineSample.buffer = this.audioSamples.get(sampleName)!;
        this.engineSample.loop = true; // буфер уже склеен в prepareSample
        this.engineSampleGain = this.ctx.createGain();
        this.engineSampleGain.gain.setValueAtTime(0, now);
        this.engineSampleFilter = this.ctx.createBiquadFilter();
        this.engineSampleFilter.type = 'lowpass';
        this.engineSampleFilter.frequency.setValueAtTime(1300, now);
        this.engineIdleMix = this.ctx.createGain();
        this.engineSample.connect(this.engineIdleMix);
        this.engineIdleMix.connect(this.engineSampleFilter);
        this.engineSampleFilter.connect(this.engineSampleGain);
        this.engineSampleGain.connect(this.bus('engine'));
        this.engineSample.start(now);
        this.engineSampleName = sampleName;
      }
      // Запись под нагрузкой могла загрузиться позже холостой: добавляется, когда готова.
      const loadBuffer = engine === 'diesel' ? this.audioSamples.get('truck-diesel-load') : undefined;
      if (loadBuffer && !this.engineLoadSample && this.engineSampleFilter) {
        this.engineLoadSample = this.ctx.createBufferSource();
        this.engineLoadSample.buffer = loadBuffer;
        this.engineLoadSample.loop = true;
        this.engineLoadMixGain = this.ctx.createGain();
        this.engineLoadMixGain.gain.setValueAtTime(0, now);
        this.engineLoadSample.connect(this.engineLoadMixGain);
        this.engineLoadMixGain.connect(this.engineSampleFilter);
        this.engineLoadSample.start(now);
      }
      const { rate, gain, cutoff } = engineSampleParams(engine, drive.rpmFraction, drive.load, drive.shifting);
      // Тон реагирует быстро, иначе провал оборотов на переключении сглаживается в ноль.
      this.engineSample.playbackRate.setTargetAtTime(rate, now, 0.1);
      if (this.engineLoadSample) {
        const mix = engineLoadMix(drive.load);
        this.engineLoadSample.playbackRate.setTargetAtTime(rate, now, 0.1);
        this.engineIdleMix?.gain.setTargetAtTime(mix.idle, now, 0.12);
        this.engineLoadMixGain?.gain.setTargetAtTime(mix.load, now, 0.12);
      }
      this.engineSampleGain?.gain.setTargetAtTime(gain, now, 0.08);
      this.engineSampleFilter?.frequency.setTargetAtTime(cutoff, now, 0.12);
      return;
    }
    const isKamaz = engine === 'diesel';

    if (this.engineSample) this.fadeOutEngineSample(now);

    if (!this.engineOsc1) {
      // Create Engine Synthesizer
      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc2 = this.ctx.createOscillator();
      this.engineGain = this.ctx.createGain();
      this.engineFilter = this.ctx.createBiquadFilter();

      this.engineOsc1.type = isKamaz ? 'sawtooth' : 'triangle';
      this.engineOsc2.type = 'square';

      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.setValueAtTime(450, this.ctx.currentTime);

      this.engineOsc1.connect(this.engineFilter);
      this.engineOsc2.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.bus('engine'));

      this.engineGain.gain.setValueAtTime(0.08, this.ctx.currentTime);
      this.engineOsc1.start();
      this.engineOsc2.start();
    }

    const baseFreq = isKamaz ? 38 : 55;
    const throttleBoost = isThrottle ? 25 : 0;
    const targetFreq1 = baseFreq + speedRatio * 85 + throttleBoost;
    const targetFreq2 = (baseFreq * 1.5) + speedRatio * 110 + (throttleBoost * 0.8);

    this.engineOsc1.frequency.setTargetAtTime(targetFreq1, now, 0.08);
    this.engineOsc2.frequency.setTargetAtTime(targetFreq2, now, 0.08);

    const targetGain = 0.05 + (isThrottle ? 0.07 : 0.02) + (speedRatio * 0.06);
    this.engineGain?.gain.setTargetAtTime(targetGain, now, 0.08);
  }

  private fadeOutEngineSample(now: number) {
    this.engineSampleGain?.gain.setTargetAtTime(0, now, 0.08);
    const oldSample = this.engineSample;
    const oldLoad = this.engineLoadSample;
    setTimeout(() => { try { oldSample?.stop(); oldLoad?.stop(); } catch (_) {} }, 400);
    this.engineLoadSample = null;
    this.engineIdleMix = null;
    this.engineLoadMixGain = null;
    this.engineSample = null;
    this.engineSampleGain = null;
    this.engineSampleFilter = null;
    this.engineSampleName = null;
  }

  public stopEngine() {
    if (this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    }
    if (this.engineSample && this.ctx) this.fadeOutEngineSample(this.ctx.currentTime);
  }

  /** Пауза Карьеры: глушит мотор, шины, писк заднего хода и фон улицы. */
  public silenceGameplay() {
    this.stopEngine();
    this.updateSkid(false);
    this.updateReverseBeep(false);
    this.updateAmbience(false, false, false);
  }

  /**
   * Фон улицы: петля записи на своей шине. Играет, пока идёт игра; ночью и из
   * кабины тише. Узел создаётся один раз и дальше только меняет громкость.
   */
  public updateAmbience(active: boolean, isNight: boolean, inVehicle: boolean) {
    if (!this.ctx || !this.masterGain) return;
    const target = ambienceGain(active, isNight, inVehicle);
    if (!this.ambienceSource) {
      if (target === 0 || !this.audioSamples.has('city-street')) return;
      const sound = this.playSample('city-street', 0, 1, Math.random() * 10, undefined, this.bus('ambience'), true);
      if (!sound) return;
      this.ambienceSource = sound.source;
      this.ambienceGainNode = sound.gain;
    }
    // Постоянная 0,6 с: фон наплывает и уходит, а не включается рывком.
    this.ambienceGainNode?.gain.setTargetAtTime(target, this.ctx.currentTime, 0.6);
  }

  /**
   * Писк заднего хода у грузовиков и автобуса: синус около 1,1 кГц, ритм
   * планируется заранее, чтобы не дрожать вместе с кадрами. Уже стоящий в
   * очереди писк доигрывает после выключения заднего хода, как у настоящего.
   */
  public updateReverseBeep(active: boolean) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const { starts, nextAt } = scheduleReverseBeeps(this.nextReverseBeep, now, active && !this.isMuted, 0.15);
    this.nextReverseBeep = nextAt;
    for (const start of starts) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1120, start);
      // Вторая гармоника: на динамике телефона писк слышнее, чем чистый синус.
      const harmonic = this.ctx.createOscillator();
      const harmonicGain = this.ctx.createGain();
      harmonic.type = 'sine';
      harmonic.frequency.setValueAtTime(2240, start);
      harmonicGain.gain.setValueAtTime(REVERSE_BEEP_HARMONIC, start);
      // Короткие склоны: прямоугольный обрыв синуса щёлкает.
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.04, start + 0.012);
      gain.gain.setValueAtTime(0.04, start + REVERSE_BEEP_LENGTH - 0.02);
      gain.gain.linearRampToValueAtTime(0, start + REVERSE_BEEP_LENGTH);
      osc.connect(gain);
      harmonic.connect(harmonicGain);
      harmonicGain.connect(gain);
      gain.connect(this.bus('effects'));
      osc.start(start);
      harmonic.start(start);
      osc.stop(start + REVERSE_BEEP_LENGTH + 0.02);
      harmonic.stop(start + REVERSE_BEEP_LENGTH + 0.02);
    }
  }

  // KAMAZ Air Brake Release Hiss
  public playAirBrake() {
    if (!this.initialized || this.isMuted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const sample = this.audioSamples.get('air-brake-release');
    if (sample) {
      const maxOffset = Math.max(0, sample.duration - 0.55);
      this.playSample('air-brake-release', 0.18, 0.9 + Math.random() * 0.2, Math.random() * maxOffset, 0.5);
      return;
    }
    const now = this.ctx.currentTime;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800, now);
    filter.Q.setValueAtTime(3, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.25, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.bus('effects'));

    source.start(now);
    source.stop(now + 0.4);
  }

  // Horn (Heavy Truck or Standard)
  public startHorn(horn: HornSound) {
    const isKamaz = horn === 'air';
    if (!this.initialized || this.isMuted || !this.ctx || !this.masterGain) return;
    if (this.hornOsc1 || this.hornSample) return; // already active

    // Запись по профилю: пневмогудок играет целиком (20 с), гудок легковушки
    // после атаки крутит ровный тон, пока кнопка держится.
    if (this.audioSamples.has(HORN_SAMPLE[horn])) {
      const sound = this.playSample(HORN_SAMPLE[horn], 0.28, 1, 0, undefined, undefined, horn === 'car');
      if (sound) {
        this.hornSample = sound.source;
        this.hornSampleGain = sound.gain;
        sound.source.onended = () => {
          if (this.hornSample === sound.source) {
            this.hornSample = null;
            this.hornSampleGain = null;
          }
        };
        return;
      }
    }

    const now = this.ctx.currentTime;
    this.hornOsc1 = this.ctx.createOscillator();
    this.hornOsc2 = this.ctx.createOscillator();
    this.hornGain = this.ctx.createGain();

    if (isKamaz) {
      // Deep resonant double truck air horn
      this.hornOsc1.type = 'sawtooth';
      this.hornOsc2.type = 'triangle';
      this.hornOsc1.frequency.setValueAtTime(164.8, now); // E3
      this.hornOsc2.frequency.setValueAtTime(220.0, now); // A3
    } else {
      // Standard car horn (F4 + A4)
      this.hornOsc1.type = 'sawtooth';
      this.hornOsc2.type = 'triangle';
      this.hornOsc1.frequency.setValueAtTime(349.23, now);
      this.hornOsc2.frequency.setValueAtTime(440.0, now);
    }

    this.hornGain.gain.setValueAtTime(0, now);
    this.hornGain.gain.linearRampToValueAtTime(0.28, now + 0.05);

    this.hornOsc1.connect(this.hornGain);
    this.hornOsc2.connect(this.hornGain);
    this.hornGain.connect(this.bus('effects'));

    this.hornOsc1.start(now);
    this.hornOsc2.start(now);
  }

  public stopHorn() {
    if (this.hornSample && this.ctx) {
      this.hornSampleGain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      const sample = this.hornSample;
      setTimeout(() => { try { sample.stop(); } catch (_) {} }, 180);
      this.hornSample = null;
      this.hornSampleGain = null;
    }
    if (this.hornGain && this.ctx && this.hornOsc1 && this.hornOsc2) {
      const now = this.ctx.currentTime;
      rampTo(this.hornGain.gain, 0, now, 0.08);
      setTimeout(() => {
        try {
          this.hornOsc1?.stop();
          this.hornOsc2?.stop();
          this.hornOsc1?.disconnect();
          this.hornOsc2?.disconnect();
        } catch (_) {
          // ignore
        }
        this.hornOsc1 = null;
        this.hornOsc2 = null;
        this.hornGain = null;
      }, 100);
    }
  }

  // Spatialized horn for a remote multiplayer vehicle. `volume` is the
  // distance-attenuated gain (0 = inaudible, computed by the caller from
  // distance to the local player) rather than a fixed level like the local horn.
  public updateRemoteHorn(id: string, active: boolean, horn: HornSound, volume: number) {
    const isKamaz = horn === 'air';
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const existing = this.remoteHorns.get(id);

    if (!active || this.isMuted || volume <= 0.001) {
      if (existing) {
        rampTo(existing.gain.gain, 0, now, 0.08);
        setTimeout(existing.stop, 100);
        this.remoteHorns.delete(id);
      }
      return;
    }

    if (existing) {
      existing.gain.gain.setTargetAtTime(volume, now, 0.05);
      return;
    }

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.05);
    gain.connect(this.bus('effects'));

    // Чужая машина гудит той же записью, что и своя такого же типа.
    if (this.audioSamples.has(HORN_SAMPLE[horn])) {
      const sound = this.playSample(HORN_SAMPLE[horn], 1, 1, 0, undefined, gain, horn === 'car');
      if (sound) {
        this.remoteHorns.set(id, {
          gain,
          stop: () => { try { sound.source.stop(); sound.gain.disconnect(); gain.disconnect(); } catch (_) {} },
        });
        return;
      }
    }

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(isKamaz ? 164.8 : 349.23, now);
    osc2.frequency.setValueAtTime(isKamaz ? 220.0 : 440.0, now);
    osc1.connect(gain);
    osc2.connect(gain);
    osc1.start(now);
    osc2.start(now);
    this.remoteHorns.set(id, {
      gain,
      stop: () => {
        try {
          osc1.stop();
          osc2.stop();
          osc1.disconnect();
          osc2.disconnect();
          gain.disconnect();
        } catch (_) {
          // ignore
        }
      },
    });
  }

  // Spatialized siren for a remote emergency vehicle. Same volume contract as
  // updateRemoteHorn above.
  public updateRemoteSiren(id: string, active: boolean, volume: number) {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const existing = this.remoteSirens.get(id);

    if (!active || this.isMuted || volume <= 0.001) {
      if (existing) {
        existing.stop();
        this.remoteSirens.delete(id);
      }
      return;
    }

    // Громкость удалённой сирены считается от прежней пилы (0,18), новый голос тише по выходу.
    const level = volume * (SIREN.level / SIREN.legacyLevel);
    if (!existing) {
      this.remoteSirens.set(id, this.createSirenVoice(level));
    } else {
      existing.gain.gain.setTargetAtTime(level, now, 0.1);
    }
  }

  // Stop and clean up any remote horn/siren nodes for a player who left
  // (disconnected, or otherwise dropped out of range permanently).
  public clearRemotePlayerSounds(id: string) {
    this.updateRemoteHorn(id, false, 'car', 0);
    this.updateRemoteSiren(id, false, 0);
  }

  // Stop every remote player's horn/siren, e.g. when the whole multiplayer
  // session drops (the server connection resets, or the socket closes).
  public clearAllRemoteSounds() {
    Array.from(this.remoteHorns.keys()).forEach((id) => this.updateRemoteHorn(id, false, 'car', 0));
    Array.from(this.remoteSirens.keys()).forEach((id) => this.updateRemoteSiren(id, false, 0));
  }

  // Siren for Emergency Vehicles
  public setSiren(active: boolean) {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    if (this.isMuted || !active) {
      this.sirenVoice?.stop();
      this.sirenVoice = null;
      return;
    }
    if (!this.sirenVoice) this.sirenVoice = this.createSirenVoice(SIREN.level);
  }

  /**
   * Голос сирены (22.12.2026): пила и квадрат на октаву выше качаются по экспоненте
   * между SIREN.lo и SIREN.hi, подъём медленнее спада; два медленных «дрожания»,
   * срез низа и резонансы «рупора», лёгкая «жесть» (короткая линия задержки) и общее
   * эхо улицы. Подобрано на странице прослушивания, числа — в `SIREN` (soundMath.ts).
   */
  private createSirenVoice(volume: number): SirenVoice {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    if (!this.sirenWave) {
      const { real, imag } = asymmetricTriangleWave(SIREN.rise);
      this.sirenWave = ctx.createPeriodicWave(real, imag);
      this.sirenCurve = sirenPitchCurve(SIREN.lo, SIREN.hi);
    }
    const lfo = ctx.createOscillator();
    lfo.setPeriodicWave(this.sirenWave);
    lfo.frequency.setValueAtTime(SIREN.rate, now);
    const mapper = ctx.createWaveShaper();
    mapper.curve = this.sirenCurve;

    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(0, now);
    const square = ctx.createOscillator();
    square.type = 'square';
    square.frequency.setValueAtTime(0, now);
    const octave = ctx.createGain();
    octave.gain.setValueAtTime(2, now);
    lfo.connect(mapper);
    mapper.connect(saw.frequency);
    mapper.connect(octave);
    octave.connect(square.frequency);

    // Дрожание: два медленных синуса несоизмеримой частоты; сирена не бьёт ровно в одну точку.
    const drift: OscillatorNode[] = [];
    for (const [rate, depth] of [[0.73, 2.2], [1.91, 1.2]] as const) {
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(rate, now);
      const amount = ctx.createGain();
      amount.gain.setValueAtTime(depth * SIREN.jitter * 3, now);
      const amountOctave = ctx.createGain();
      amountOctave.gain.setValueAtTime(2, now);
      osc.connect(amount);
      amount.connect(saw.frequency);
      amount.connect(amountOctave);
      amountOctave.connect(square.frequency);
      drift.push(osc);
    }

    const sawGain = ctx.createGain();
    sawGain.gain.setValueAtTime(0.55 - 0.1 * SIREN.hardness, now);
    const squareGain = ctx.createGain();
    squareGain.gain.setValueAtTime(0.05 + 0.5 * SIREN.hardness, now);
    const sum = ctx.createGain();
    saw.connect(sawGain);
    square.connect(squareGain);
    sawGain.connect(sum);
    squareGain.connect(sum);

    const clip = ctx.createWaveShaper();
    const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh((i / (curve.length - 1) * 2 - 1) * 1.8);
    clip.curve = curve;
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.setValueAtTime(380, now);
    highpass.Q.setValueAtTime(0.7, now);
    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    mid.frequency.setValueAtTime(950, now);
    mid.Q.setValueAtTime(1.4, now);
    mid.gain.setValueAtTime(9 * SIREN.horn, now);
    const high = ctx.createBiquadFilter();
    high.type = 'peaking';
    high.frequency.setValueAtTime(2400, now);
    high.Q.setValueAtTime(2, now);
    high.gain.setValueAtTime(7 * SIREN.horn, now);
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(4200, now);
    lowpass.Q.setValueAtTime(0.7, now);
    sum.connect(clip);
    clip.connect(highpass);
    highpass.connect(mid);
    mid.connect(high);
    high.connect(lowpass);

    // «Жесть рупора»: короткая линия задержки с обратной связью добавляется к сухому звуку.
    const delay = ctx.createDelay(0.05);
    delay.delayTime.setValueAtTime(0.0011, now);
    const feedback = ctx.createGain();
    feedback.gain.setValueAtTime(0.15 + 0.35 * SIREN.horn, now);
    const tin = ctx.createGain();
    tin.gain.setValueAtTime(0.5 * SIREN.horn, now);
    lowpass.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(tin);

    const out = ctx.createGain();
    out.gain.setValueAtTime(volume, now);
    lowpass.connect(out);
    tin.connect(out);
    out.connect(this.bus('effects'));
    out.connect(this.getSirenReverb());

    const sources: OscillatorNode[] = [lfo, saw, square, ...drift];
    sources.forEach((osc) => osc.start(now));
    return {
      gain: out,
      stop: () => {
        rampTo(out.gain, 0, ctx.currentTime, 0.1);
        setTimeout(() => {
          for (const osc of sources) {
            try { osc.stop(); } catch (_) { /* уже остановлен */ }
          }
          out.disconnect();
        }, 150);
      },
    };
  }

  /** Эхо улицы для сирен: шум с затуханием около 0,22 с, смешивается в шину эффектов. */
  private getSirenReverb(): ConvolverNode {
    if (this.sirenReverb) return this.sirenReverb;
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * 0.9);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.22));
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = impulse;
    const wet = ctx.createGain();
    wet.gain.setValueAtTime(0.9 * SIREN.room, ctx.currentTime);
    convolver.connect(wet);
    wet.connect(this.bus('effects'));
    this.sirenReverb = convolver;
    return convolver;
  }

  // Tire Skid / Drift screech
  public updateSkid(isSkidding: boolean, intensity: number = 0.5) {
    if (!this.initialized || this.isMuted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    if (isSkidding && intensity > 0.15) {
      const sample = this.audioSamples.get('tire-screech');
      if (sample) {
        if (!this.skidSource) {
          this.skidSource = this.ctx.createBufferSource();
          this.skidSource.buffer = sample;
          this.skidSource.loop = true;
          this.skidGain = this.ctx.createGain();
          this.skidGain.gain.setValueAtTime(0.001, now);
          this.skidSource.connect(this.skidGain);
          this.skidGain.connect(this.bus('effects'));
          this.skidSource.start(now);
        }
        this.skidSource.playbackRate.setTargetAtTime(0.9 + Math.min(0.35, intensity * 0.25), now, 0.1);
        // Ровный участок петли громче прежнего среднего по записи в ~1,5 раза.
        this.skidGain?.gain.setTargetAtTime(Math.min(0.09, intensity * 0.1), now, 0.08);
        return;
      }
      if (!this.skidGain) {
        this.skidSource = this.ctx.createBufferSource();
        this.skidSource.buffer = this.noiseBuffer;
        this.skidSource.loop = true;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1100, now);
        filter.Q.setValueAtTime(5, now);

        this.skidGain = this.ctx.createGain();
        this.skidGain.gain.setValueAtTime(0.01, now);

        this.skidSource.connect(filter);
        filter.connect(this.skidGain);
        this.skidGain.connect(this.bus('effects'));

        this.skidSource.start(now);
      }
      const targetGain = Math.min(0.2, intensity * 0.22);
      this.skidGain.gain.setTargetAtTime(targetGain, now, 0.05);
    } else if (this.skidGain) {
      this.skidGain.gain.setTargetAtTime(0.001, now, 0.08);
      if (this.skidSource) {
        const source = this.skidSource;
        // 0.08 с — постоянная времени: через 400 мс остаётся меньше 1%, без щелчка.
        setTimeout(() => { try { source.stop(); } catch (_) {} }, 400);
        this.skidSource = null;
        this.skidGain = null;
      }
    }
  }

  // Crash / Impact Sound (Metal/Thud)
  /** Событие симуляции; gain — слышимость по расстоянию (eventAudibility). */
  public playEvent(event: SoundEvent, gain: number) {
    if (gain <= 0.01) return;
    if (event.kind === 'impact') this.playCrash(event.force, gain);
    else if (event.kind === 'wood_break') this.playCrateBreak(gain);
    else this.playHydrantSplash(gain);
  }

  public playCrash(impactForce: number, gain = 1) {
    if (!this.initialized || this.isMuted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const volume = Math.min(0.6, Math.max(0.1, impactForce * 0.4)) * gain;
    const crash = crashSample(impactForce);
    const hasSample = this.audioSamples.has(crash.name);
    if (!this.crashLimiter.tryStart(now, hasSample ? crash.duration : 0.32)) return;
    // Лёгкий удар: поверх кланка звенит жесть. Тяжёлая авария остаётся записью.
    if (impactForce < HEAVY_CRASH_FORCE) this.playMetalRing(impactForce, volume);

    if (hasSample) {
      // Небольшой разброс тона: одинаковые удары подряд звучат не копией.
      this.playSample(crash.name, volume * crash.gain, 0.94 + Math.random() * 0.12, 0, crash.duration);
      return;
    }

    // Low thud
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.25);

    oscGain.gain.setValueAtTime(volume * 0.8, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

    osc.connect(oscGain);
    oscGain.connect(this.bus('effects'));
    osc.start(now);
    osc.stop(now + 0.26);

    // Metal crunch noise
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(800, now);
    filter.Q.setValueAtTime(2, now);

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(volume, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.bus('effects'));
    noise.start(now);
    noise.stop(now + 0.32);
  }

  /**
   * Звон жести (модальный синтез): набор затухающих синусов на негармонических частотах.
   * Чем выше мода, тем быстрее она гаснет; частоты слегка разнятся от удара к удару.
   */
  private playMetalRing(force: number, volume: number) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const ring = metalRingParams(force);
    const out = this.ctx.createGain();
    out.gain.setValueAtTime(volume * ring.strength * METAL_RING_GAIN, now);
    const tone = this.ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(9000 - 7000 * ring.dullness, now);
    out.connect(tone);
    tone.connect(this.bus('effects'));
    METAL_RING_RATIOS.forEach((ratio, i) => {
      const osc = this.ctx!.createOscillator();
      const mode = this.ctx!.createGain();
      const decay = ring.ringSeconds / (1 + i * 0.9);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(ring.baseHz * ratio * (1 + (Math.random() - 0.5) * 0.02), now);
      mode.gain.setValueAtTime(0, now);
      mode.gain.linearRampToValueAtTime(0.6 / (1 + i * 0.55), now + 0.002);
      mode.gain.setTargetAtTime(0, now + 0.004, decay / 3);
      osc.connect(mode);
      mode.connect(out);
      osc.start(now);
      osc.stop(now + ring.ringSeconds * 2 + 0.3);
    });
  }

  // Wood / Fence / Crate destruction
  public playCrateBreak(volume = 1) {
    if (!this.initialized || this.isMuted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(1200, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.3 * volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.bus('effects'));
    noise.start(now);
    noise.stop(now + 0.2);
  }

  // Water Hydrant Gush
  public playHydrantSplash(volume = 1) {
    if (!this.initialized || this.isMuted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.35 * volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.bus('effects'));
    noise.start(now);
    noise.stop(now + 0.65);
  }

  // Mission Complete / Reward Cash Sound
  public playReward() {
    if (!this.initialized || this.isMuted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const freqs = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.08);

      gain.gain.setValueAtTime(0, now + idx * 0.08);
      gain.gain.linearRampToValueAtTime(0.2, now + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.35);

      osc.connect(gain);
      gain.connect(this.bus('interface'));
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.4);
    });
  }

  // Car Door Enter/Exit Click
  public playDoor() {
    if (!this.initialized || this.isMuted || !this.ctx || !this.masterGain) return;
    // Запись хлопка двери; пока она не загрузилась — прежний синтезированный «тук».
    if (this.playSample('car-door-close', 0.3)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(50, now + 0.08);

    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(this.bus('effects'));
    osc.start(now);
    osc.stop(now + 0.1);
  }

  // Turn signal click-clack
  public playBlinkerClick() {
    if (!this.initialized || this.isMuted || !this.ctx || !this.masterGain) return;
    // Пока запись не загрузилась, щёлкает прежний синтез.
    if (this.playSample('blinker-click', 0.15)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1200, now);
    osc.frequency.exponentialRampToValueAtTime(800, now + 0.03);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);

    osc.connect(gain);
    gain.connect(this.bus('effects'));
    osc.start(now);
    osc.stop(now + 0.04);
  }

  // Soft two-note chime for the on-screen network feed (chat lines, players
  // joining/leaving). Direction of the interval hints at what happened without
  // needing to glance at the toast: rising for someone arriving, falling for
  // someone leaving, a flat neutral blip for a chat message.
  // 'incoming' is a message from another player: a brighter, louder
  // three-note ding that stands out from the quiet system blip.
  public playNotification(kind: 'chat' | 'incoming' | 'join' | 'leave' | 'notice' = 'chat') {
    if (!this.initialized || this.isMuted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const [f1, f2] =
      kind === 'join' ? [523.25, 783.99] // C5 -> G5, rising
      : kind === 'leave' ? [659.25, 440.0] // E5 -> A4, falling
      : kind === 'notice' ? [493.88, 392.0] // B4 -> G4, a sober warning
      : kind === 'incoming' ? [987.77, 1318.51] // B5 -> E6
      : [740.0, 740.0]; // F#5, flat

    const peak = kind === 'incoming' ? 0.2 : 0.12;
    const notes = [
      { freq: f1, at: 0 },
      { freq: f2, at: 0.09 },
    ];
    if (kind === 'incoming') notes.push({ freq: f2, at: 0.2 });

    notes.forEach(({ freq, at }) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + at);

      gain.gain.setValueAtTime(0, now + at);
      gain.gain.linearRampToValueAtTime(peak, now + at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + at + 0.18);

      osc.connect(gain);
      gain.connect(this.bus('interface'));
      osc.start(now + at);
      osc.stop(now + at + 0.2);
    });
  }
}

export const sound = new SoundEngine();
