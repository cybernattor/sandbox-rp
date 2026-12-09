import { VehicleSoundProfile } from '../types';

/**
 * Силовая передача игрока: передача и обороты мотора, считанные из скорости и газа.
 * Физику разгона и торможения модуль не трогает: ускорение по-прежнему задаёт
 * `vehicleDynamics`, а обороты — производная величина для звука и тахометра.
 * Если когда-нибудь момент мотора начнёт вести разгон, этот модуль станет его основой.
 */

export type EngineKind = Exclude<VehicleSoundProfile['engine'], 'synth'>;

export interface DrivetrainSpec {
  /** Скорость (км/ч), на которой передача доходит до красной зоны. Возрастает. */
  gearTops: number[];
  idleRpm: number;
  redlineRpm: number;
}

export interface DrivetrainState {
  /** Индекс передачи с нуля: 0 — первая. */
  gear: number;
  rpm: number;
  /** Сколько секунд ещё идёт переключение (момент прерван). */
  shiftLeft: number;
  /** Нагрузка мотора 0..1: газ и нет переключения. */
  load: number;
  reverse: boolean;
}

/**
 * Доли максимальной скорости, на которых заканчивается каждая передача. Верхняя
 * передача кончается на максимальной скорости машины: красная зона там же.
 */
const GEAR_FRACTIONS: Record<EngineKind, number[]> = {
  diesel: [0.12, 0.24, 0.38, 0.55, 0.76, 1],
  petrol: [0.22, 0.38, 0.58, 0.8, 1],
  sport: [0.17, 0.3, 0.46, 0.64, 0.82, 1],
};

const RPM_RANGE: Record<EngineKind, { idle: number; redline: number }> = {
  diesel: { idle: 650, redline: 2400 },
  petrol: { idle: 800, redline: 6200 },
  sport: { idle: 900, redline: 7600 },
};

export const SHIFT_SECONDS = 0.35;
/** Вверх переключаемся на этой доле предела передачи, вниз — на этой доле предела нижней. */
export const UPSHIFT_AT = 0.92;
export const DOWNSHIFT_AT = 0.55;
/** С места с газом обороты поднимаются до этой доли диапазона (пробуксовка сцепления). */
const LAUNCH_REV = 0.45;
const RPM_UP_SECONDS = 0.12;
const RPM_DOWN_SECONDS = 0.3;
const LOAD_SECONDS = 0.15;

export function drivetrainSpec(kind: EngineKind, maxSpeedKmH: number): DrivetrainSpec {
  const range = RPM_RANGE[kind];
  return {
    gearTops: GEAR_FRACTIONS[kind].map((fraction) => fraction * Math.max(1, maxSpeedKmH)),
    idleRpm: range.idle,
    redlineRpm: range.redline,
  };
}

export function createDrivetrain(): DrivetrainState {
  return { gear: 0, rpm: RPM_RANGE.petrol.idle, shiftLeft: 0, load: 0, reverse: false };
}

/** Передача по скорости с гистерезисом: у границы не дребезжит. */
export function selectGear(spec: DrivetrainSpec, gear: number, speedKmH: number) {
  const tops = spec.gearTops;
  const speed = Math.abs(speedKmH);
  let next = Math.min(Math.max(gear, 0), tops.length - 1);
  while (next < tops.length - 1 && speed > tops[next] * UPSHIFT_AT) next++;
  while (next > 0 && speed < tops[next - 1] * DOWNSHIFT_AT) next--;
  return next;
}

/** Доля диапазона оборотов 0..1 (0 — холостые, 1 — красная зона). */
export function rpmFraction(spec: DrivetrainSpec, rpm: number) {
  return Math.min(1, Math.max(0, (rpm - spec.idleRpm) / (spec.redlineRpm - spec.idleRpm)));
}

const approach = (value: number, target: number, seconds: number, dt: number) =>
  value + (target - value) * (1 - Math.exp(-dt / seconds));

/** Один шаг передачи и оборотов. speedKmH со знаком: минус — задний ход. */
export function stepDrivetrain(
  state: DrivetrainState,
  spec: DrivetrainSpec,
  speedKmH: number,
  throttle: boolean,
  dt: number,
): DrivetrainState {
  const step = Math.min(0.1, Math.max(0, dt));
  const speed = Math.abs(speedKmH);
  const span = spec.redlineRpm - spec.idleRpm;
  const gear = selectGear(spec, state.gear, speed);
  if (gear !== state.gear && speed > 1) state.shiftLeft = SHIFT_SECONDS;
  state.gear = gear;
  state.shiftLeft = Math.max(0, state.shiftLeft - step);
  state.reverse = speedKmH < -0.5;

  const wheel = spec.idleRpm + span * Math.min(1, speed / spec.gearTops[gear]);
  let target = wheel;
  // С места с газом сцепление проскальзывает: мотор взвывает, а не сидит на холостых.
  if (throttle && gear === 0) {
    const launch = spec.idleRpm + span * LAUNCH_REV;
    const blend = Math.min(1, speed / (spec.gearTops[0] * 0.5));
    target = Math.max(wheel, launch + (wheel - launch) * blend);
  }
  state.rpm = approach(state.rpm, target, target > state.rpm ? RPM_UP_SECONDS : RPM_DOWN_SECONDS, step);
  state.rpm = Math.min(spec.redlineRpm, Math.max(spec.idleRpm, state.rpm));
  state.load = approach(state.load, throttle && state.shiftLeft === 0 ? 1 : 0, LOAD_SECONDS, step);
  return state;
}
