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
export type SoundBus = 'engine' | 'effects' | 'ambience' | 'interface';
export type SoundMix = Record<SoundBus, number>;
export const SOUND_BUSES: readonly SoundBus[] = ['engine', 'effects', 'ambience', 'interface'];
export const DEFAULT_SOUND_MIX: SoundMix = { engine: 1, effects: 1, ambience: 1, interface: 1 };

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

/**
 * Петля с сохранённым началом: data[0, start) играет один раз (атака гудка),
 * затем крутится [start, end). Шов сглаживается в конце петли: последние fade
 * сэмплов переходят в сэмплы перед start, поэтому конец петли стыкуется и с её
 * началом, и с атакой без скачка. Нужно start >= fade. Возвращает весь буфер;
 * петля в нём начинается с индекса floor(start).
 */
export function makeLoopAfterHead(data: Float32Array, start: number, end: number, fade: number): Float32Array {
  const from = Math.max(0, Math.floor(start));
  const to = Math.min(data.length, Math.floor(end));
  const out = data.slice(0, to);
  const blend = Math.min(fade, from, to - from);
  for (let i = 0; i < blend; i += 1) {
    const t = ((i + 1) / blend) * (Math.PI / 2);
    out[to - blend + i] = data[to - blend + i] * Math.cos(t) + data[from - blend + i] * Math.sin(t);
  }
  return out;
}

/** Какой записью звучит мотор: дизель, бензин или синтез (пока нет записи). */
export type EngineSoundKind = 'diesel' | 'petrol' | 'sport' | 'synth';

/** Предел ускорения записи: дальше дизель превращается в «бурундука». */
export const ENGINE_MAX_RATE: Record<Exclude<EngineSoundKind, 'synth'>, number> = { diesel: 1.35, petrol: 1.7, sport: 1.6 };

/** Холостой тон записи (скорость воспроизведения) каждого мотора. */
export const ENGINE_IDLE_RATE: Record<Exclude<EngineSoundKind, 'synth'>, number> = { diesel: 0.82, petrol: 0.9, sport: 0.6 };

/**
 * Предельная скорость (км/ч) в каждой передаче: КАМАЗ — шесть, легковушка — пять.
 * Передача берётся по скорости: пока физика не знает про коробку, звук её изображает.
 */
export const GEAR_TOPS: Record<Exclude<EngineSoundKind, 'synth'>, number[]> = {
  diesel: [14, 28, 45, 65, 90, 130],
  petrol: [35, 60, 90, 125, 170],
  // Спорткар: шесть передач; запись V8 на ~1950 об/мин, на холостых тянем вниз (0,6).
  sport: [40, 70, 105, 145, 190, 250],
};

/** Вверх — на 92% предела передачи, вниз — когда скорость упала до 55% предела нижней. */
export function nextGear(kind: Exclude<EngineSoundKind, 'synth'>, gear: number, speedKmH: number) {
  const tops = GEAR_TOPS[kind];
  const speed = Math.abs(speedKmH);
  let next = Math.min(Math.max(gear, 0), tops.length - 1);
  while (next < tops.length - 1 && speed > tops[next] * 0.92) next++;
  while (next > 0 && speed < tops[next - 1] * 0.55) next--;
  return next;
}

/**
 * Звук мотора: тон, громкость и «открытость» (частота среза фильтра). Обороты
 * считаются внутри передачи: растут с разгоном и падают при переключении, поэтому
 * тон идёт пилой, а не одной линией. Газ открывает звук (фильтр шире, громче),
 * отпущенная педаль глушит. На переключении гудит тише (shifting).
 * Запись одна, холостого хода: это имитация нагрузки, не настоящий рёв под нагрузкой.
 */
export function engineSampleParams(
  kind: Exclude<EngineSoundKind, 'synth'>, speedKmH: number, throttle: boolean, gear = nextGear(kind, 0, speedKmH), shifting = false,
) {
  const tops = GEAR_TOPS[kind];
  const rpm = Math.min(1, Math.abs(speedKmH) / tops[Math.min(gear, tops.length - 1)]);
  const idle = ENGINE_IDLE_RATE[kind];
  const rate = Math.min(ENGINE_MAX_RATE[kind], idle + (ENGINE_MAX_RATE[kind] - idle) * rpm + (throttle ? 0.05 : 0));
  // Запись V8 «горячая»: файл держим без клипа (пик 0,85), недостающие ~7 дБ — здесь.
  const base = kind === 'petrol' ? 0.1 : kind === 'sport' ? 0.29 : 0.12;
  const load = (throttle ? 0.04 : 0) + rpm * 0.03;
  return {
    rate,
    gain: (base + load) * (shifting ? 0.3 : 1),
    cutoff: (throttle ? 3200 : 1300) + rpm * 2500,
  };
}

/** Сколько секунд мотор «проваливается» при переключении передачи. */
export const GEAR_SHIFT_SECONDS = 0.35;

/** Удар от этой силы (0..1) — запись аварии, слабее — короткий удар кузова. */
export const HEAVY_CRASH_FORCE = 0.5;

/**
 * Какой записью звучит удар. Сильный — авария с хрустом и обломками: чем слабее,
 * тем раньше обрезается хвост обломков (1,9 с на пороге, 2,75 с на полной силе).
 * Слабый — короткий «кланк». gain — множитель к громкости удара: файлы записаны
 * громче прежних, сильный выведен на 3 дБ выше прежнего удара по полосе выше 300 Гц,
 * слабый — вровень.
 */
export function crashSample(force: number) {
  if (force >= HEAVY_CRASH_FORCE) {
    return { name: 'crash-heavy' as const, gain: 0.28, duration: 1 + 1.75 * Math.min(1, force) };
  }
  return { name: 'crash-light' as const, gain: 0.38, duration: 0.6 };
}

/** Громкость фона улицы днём; ночью город тише, из кабины слышно глуше. */
export const AMBIENCE_DAY_GAIN = 0.16;
export const AMBIENCE_NIGHT_FACTOR = 0.5;
export const AMBIENCE_CABIN_FACTOR = 0.7;

/** Громкость фона улицы: 0, пока игра не идёт (меню, пауза Карьеры). */
export function ambienceGain(active: boolean, isNight: boolean, inVehicle: boolean): number {
  if (!active) return 0;
  return AMBIENCE_DAY_GAIN * (isNight ? AMBIENCE_NIGHT_FACTOR : 1) * (inVehicle ? AMBIENCE_CABIN_FACTOR : 1);
}

/**
 * Писк включается задним ходом (педаль назад нажата), а не движением назад:
 * машину, которая катится назад после удара или по инерции, слышно без писка.
 */
export function reverseBeepOn(profile: { reverseBeep: boolean }, reverseInput: boolean): boolean {
  return profile.reverseBeep && reverseInput;
}

/** Писк заднего хода: сигнал REVERSE_BEEP_LENGTH секунд раз в REVERSE_BEEP_PERIOD. */
export const REVERSE_BEEP_PERIOD = 0.9;
export const REVERSE_BEEP_LENGTH = 0.45;

/**
 * Какие писки пора поставить в очередь Web Audio. Звук планируется заранее
 * (lookahead), иначе ритм дрожит вместе с кадрами. nextAt — время следующего
 * писка или null, если задний ход только что включили: тогда писк сразу.
 * Возвращает моменты новых писков и новое nextAt (null, если задний ход выключен).
 */
export function scheduleReverseBeeps(nextAt: number | null, now: number, active: boolean, lookahead: number) {
  if (!active) return { starts: [] as number[], nextAt: null };
  let next = nextAt === null || nextAt < now ? now : nextAt;
  const starts: number[] = [];
  while (next < now + lookahead) {
    starts.push(next);
    next += REVERSE_BEEP_PERIOD;
  }
  return { starts, nextAt: next };
}
