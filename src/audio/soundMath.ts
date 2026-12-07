// Чистая логика звука без Web Audio: её можно проверять в Node (repros/sound-basics.repro.ts).

/** Громкость удалённого источника: квадратичное затухание до нуля на maxDist. */
export function distanceVolume(dist: number, maxDist: number, baseVolume: number): number {
  const falloff = Math.max(0, 1 - dist / maxDist);
  return baseVolume * falloff * falloff;
}

/**
 * Ограничитель одновременных голосов для разовых звуков (удары). Цепная авария
 * вызывает playCrash из нескольких мест в один кадр; без лимита удары
 * складываются и перегружают выход.
 */
export class VoiceLimiter {
  private endTimes: number[] = [];
  private lastStart = -Infinity;

  constructor(private readonly maxVoices: number, private readonly minGapSeconds: number) {}

  /** true, если голос можно запустить в момент now длительностью duration. */
  tryStart(now: number, duration: number): boolean {
    this.endTimes = this.endTimes.filter((end) => end > now);
    if (this.endTimes.length >= this.maxVoices) return false;
    if (now - this.lastStart < this.minGapSeconds) return false;
    this.endTimes.push(now + duration);
    this.lastStart = now;
    return true;
  }
}

export interface AirBrakeState {
  heldSeconds: number;
  hissedThisHold: boolean;
  cooldown: number;
}

export const AIR_BRAKE_MIN_HOLD = 0.35;
export const AIR_BRAKE_COOLDOWN = 1.2;
/** Скорость в единицах физики (v.speed), ниже которой машина считается вставшей. */
export const AIR_BRAKE_STOP_SPEED = 0.5;

export function createAirBrakeState(): AirBrakeState {
  return { heldSeconds: 0, hissedThisHold: false, cooldown: 0 };
}

/**
 * Пневмотормоз шипит, когда воздух стравливается: при остановке на тормозе или
 * при отпускании педали после заметного торможения. Короткие тапы (кнопка на
 * телефоне) не шипят, а повтор глушится паузой. Возвращает true, если пора шипеть.
 */
export function stepAirBrake(state: AirBrakeState, braking: boolean, speed: number, dt: number): boolean {
  state.cooldown = Math.max(0, state.cooldown - dt);
  let hiss = false;
  if (braking) {
    state.heldSeconds += dt;
    const stopped = Math.abs(speed) < AIR_BRAKE_STOP_SPEED;
    if (stopped && state.heldSeconds >= AIR_BRAKE_MIN_HOLD && !state.hissedThisHold && state.cooldown <= 0) {
      hiss = true;
      state.hissedThisHold = true;
    }
  } else {
    if (state.heldSeconds >= AIR_BRAKE_MIN_HOLD && !state.hissedThisHold && state.cooldown <= 0) hiss = true;
    state.heldSeconds = 0;
    state.hissedThisHold = false;
  }
  if (hiss) state.cooldown = AIR_BRAKE_COOLDOWN;
  return hiss;
}

/**
 * Делает отрезок [start, end) записи бесшовной петлёй: хвост длиной fade
 * равномощно (sin/cos) вмешивается в начало, и последний сэмпл петли
 * переходит прямо в первый без скачка. Длина результата (end - start - fade).
 */
export function makeSeamlessLoop(data: Float32Array, start: number, end: number, fade: number): Float32Array {
  const from = Math.max(0, Math.floor(start));
  const to = Math.min(data.length, Math.floor(end));
  const length = to - from - fade;
  if (fade <= 0 || length <= fade) return data.slice(from, to);
  const out = data.slice(from, from + length);
  for (let i = 0; i < fade; i += 1) {
    const t = (i / fade) * (Math.PI / 2);
    out[i] = data[from + i] * Math.sin(t) + data[from + length + i] * Math.cos(t);
  }
  return out;
}

/** Ближе этого расстояния (единицы мира) событие звучит в полную силу. */
export const EVENT_FULL_DISTANCE = 250;
/** Дальше этого расстояния событие не слышно: экран при обычном масштабе уже. */
export const EVENT_MAX_DISTANCE = 1100;

/**
 * Громкость события симуляции (удар, поломка) у слушателя: 1 рядом, дальше
 * квадратичное затухание до нуля. Раньше удар NPC о стену на другом конце
 * карты звучал так же громко, как свой.
 */
export function eventAudibility(dist: number): number {
  if (dist <= EVENT_FULL_DISTANCE) return 1;
  return distanceVolume(dist - EVENT_FULL_DISTANCE, EVENT_MAX_DISTANCE - EVENT_FULL_DISTANCE, 1);
}

/** Шины громкости: у каждой свой регулятор в настройках, все идут в общую громкость. */
export type SoundBus = 'engine' | 'effects' | 'interface';
export type SoundMix = Record<SoundBus, number>;
export const SOUND_BUSES: readonly SoundBus[] = ['engine', 'effects', 'interface'];
export const DEFAULT_SOUND_MIX: SoundMix = { engine: 1, effects: 1, interface: 1 };

/** Сохранённая смесь из настроек: недостающее и мусор — по умолчанию, значения в 0..1. */
export function normalizeSoundMix(value: unknown): SoundMix {
  const source = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
  const mix = { ...DEFAULT_SOUND_MIX };
  for (const bus of SOUND_BUSES) {
    const level = source[bus];
    if (typeof level === 'number' && Number.isFinite(level)) mix[bus] = Math.min(1, Math.max(0, level));
  }
  return mix;
}
