import { VEHICLE_CONFIGS } from '../src/game/vehicleConfigs';
import {
  createDrivetrain, drivetrainSpec, EngineKind, rpmFraction, SHIFT_SECONDS, selectGear, stepDrivetrain,
} from '../src/game/drivetrain';

const fail = (msg: string): never => { console.error(`drivetrain: FAIL - ${msg}`); process.exit(1); };
const KINDS: EngineKind[] = ['diesel', 'petrol', 'sport'];

// Каждая машина получает осмысленную коробку: передачи растут, последняя заканчивается на
// максимальной скорости машины, обороты в пределах.
for (const [id, config] of Object.entries(VEHICLE_CONFIGS)) {
  const kind = config.sound.engine === 'synth' ? 'petrol' : config.sound.engine;
  const spec = drivetrainSpec(kind, config.maxSpeed);
  for (let i = 1; i < spec.gearTops.length; i++) if (!(spec.gearTops[i] > spec.gearTops[i - 1])) fail(`${id}: передачи не растут`);
  if (Math.abs(spec.gearTops[spec.gearTops.length - 1] - config.maxSpeed) > 1e-9) fail(`${id}: верхняя передача не на максимальной скорости`);
  if (!(spec.idleRpm > 0 && spec.redlineRpm > spec.idleRpm)) fail(`${id}: обороты`);
}
for (const [id, config] of Object.entries(VEHICLE_CONFIGS)) {
  if (!['diesel', 'petrol', 'sport'].includes(config.sound.engine)) fail(`${id}: у машины не осталось синтеза, а модуль его не знает`);
}

for (const kind of KINDS) {
  const spec = drivetrainSpec(kind, 140);
  const dt = 1 / 60;

  // Разгон с газом: в передаче обороты растут, на переключении падают, передач не пропускаем.
  const state = createDrivetrain();
  let speed = 0;
  let lastGear = 0;
  let upshifts = 0;
  let sawShifting = false;
  let lastRpm = state.rpm;
  for (let t = 0; t < 40; t += dt) {
    speed = Math.min(140, speed + 14 * dt);
    stepDrivetrain(state, spec, speed, true, dt);
    if (state.gear < lastGear) fail(`${kind}: передача упала на разгоне (${speed.toFixed(0)} км/ч)`);
    if (state.gear > lastGear) {
      if (state.gear !== lastGear + 1) fail(`${kind}: пропущена передача`);
      upshifts++;
      lastGear = state.gear;
    }
    if (state.shiftLeft > 0) {
      sawShifting = true;
      if (state.load > 0.9) fail(`${kind}: на переключении мотор остался под полной нагрузкой`);
    }
    if (state.rpm < spec.idleRpm - 1e-6 || state.rpm > spec.redlineRpm + 1e-6) fail(`${kind}: обороты вне диапазона`);
    lastRpm = state.rpm;
  }
  if (upshifts !== spec.gearTops.length - 1) fail(`${kind}: переключений ${upshifts}, ждали ${spec.gearTops.length - 1}`);
  if (!sawShifting) fail(`${kind}: переключение не помечено`);
  if (rpmFraction(spec, lastRpm) < 0.9) fail(`${kind}: на максимальной скорости обороты не в красной зоне (${lastRpm.toFixed(0)})`);

  // Обороты падают после переключения вверх.
  const shift = createDrivetrain();
  let s = 0;
  let before = 0;
  let after = 0;
  for (let t = 0; t < 20 && !after; t += dt) {
    s += 12 * dt;
    const g = shift.gear;
    stepDrivetrain(shift, spec, s, true, dt);
    if (shift.gear > g) before = shift.rpm;
    if (before && !after && shift.shiftLeft === 0) after = shift.rpm;
  }
  if (!(after < before)) fail(`${kind}: после переключения вверх обороты не упали (${before.toFixed(0)} -> ${after.toFixed(0)})`);

  // Стоим с газом: мотор взвывает выше холостых; отпустили — возвращается.
  const idle = createDrivetrain();
  for (let t = 0; t < 1; t += dt) stepDrivetrain(idle, spec, 0, true, dt);
  if (rpmFraction(spec, idle.rpm) < 0.3) fail(`${kind}: на месте с газом обороты не поднялись (${idle.rpm.toFixed(0)})`);
  for (let t = 0; t < 3; t += dt) stepDrivetrain(idle, spec, 0, false, dt);
  if (rpmFraction(spec, idle.rpm) > 0.02) fail(`${kind}: отпустили газ, а обороты не вернулись к холостым`);

  // Накатом без газа обороты следуют за колёсами, нагрузка нулевая.
  const coast = createDrivetrain();
  coast.gear = 3;
  for (let t = 0; t < 2; t += dt) stepDrivetrain(coast, spec, 70, false, dt);
  if (coast.load > 0.05) fail(`${kind}: накатом нагрузка ${coast.load}`);
  if (!(coast.rpm > spec.idleRpm * 1.3)) fail(`${kind}: накатом обороты не держатся колёсами`);

  // Торможение до остановки сбрасывает передачи до первой.
  const stop = createDrivetrain();
  stop.gear = spec.gearTops.length - 1;
  for (let t = 0; t < 1; t += dt) stepDrivetrain(stop, spec, 0, false, dt);
  if (stop.gear !== 0) fail(`${kind}: после остановки не первая передача`);

  // Гистерезис: у границы вверх передача не дребезжит.
  const edge = spec.gearTops[0] * 0.92;
  const up = selectGear(spec, 0, edge + 0.5);
  if (up !== 1 || selectGear(spec, up, edge - 0.5) !== 1) fail(`${kind}: передача дребезжит у границы`);

  // Задний ход помечается.
  const rev = createDrivetrain();
  stepDrivetrain(rev, spec, -8, true, dt);
  if (!rev.reverse) fail(`${kind}: задний ход не помечен`);
}

if (!(SHIFT_SECONDS > 0.1 && SHIFT_SECONDS < 1)) fail('время переключения неправдоподобно');
console.log('drivetrain: OK - передачи и обороты по скорости и газу для всех машин');
