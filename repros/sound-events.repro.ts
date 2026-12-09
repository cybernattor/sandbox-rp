// Звук из симуляции: физика отдаёт события с координатами, а не играет звук сама.
// Удар NPC вдалеке не слышен, свой — в полную силу; у каждой машины есть
// звуковой профиль, и пневмо (гудок, тормоз) только у грузовиков КАМАЗ.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SoundEvent } from '../src/audio/soundEvents';
import {
  AMBIENCE_DAY_GAIN, EVENT_FULL_DISTANCE, EVENT_MAX_DISTANCE, REVERSE_BEEP_LENGTH, REVERSE_BEEP_PERIOD,
  HEAVY_CRASH_FORCE, ambienceGain, crashSample, eventAudibility, reverseBeepOn, scheduleReverseBeeps,
} from '../src/audio/soundMath';
import { resolveKeyboardPedals } from '../src/game/vehicleDynamics';
import type { Building } from '../src/game/cityMap';
import { PhysicsEngine } from '../src/game/physics';
import { SOUND_SAMPLES } from '../src/audio/soundAssets';
import { VEHICLE_CONFIGS } from '../src/game/vehicleConfigs';
import type { DestructibleObject, VehicleCategory, VehicleInstance } from '../src/types';

const fail = (message: string): never => { throw new Error(message); };
const DELTA = 1 / 30;

const vehicle = (id: string, isPlayer: boolean, x: number, y: number, angle: number, speed: number): VehicleInstance => ({
  id, type: 'sedan', x, y, angle, speed, steeringAngle: 0, angularVelocity: 0,
  color: '#fff', health: 100, maxHealth: 100, headlights: 0, turnSignal: 'none', isBraking: false,
  isReversing: false, isHonking: false, isSiren: false, isPlayer, smokeTimer: 0,
});

/** Слышимость: полная рядом, ноль за пределом, не растёт с расстоянием. */
if (eventAudibility(0) !== 1 || eventAudibility(EVENT_FULL_DISTANCE) !== 1) fail('удар рядом звучит не в полную силу');
if (eventAudibility(EVENT_MAX_DISTANCE) !== 0 || eventAudibility(3000) !== 0) fail('удар за пределом слышен');
for (let d = 0; d < EVENT_MAX_DISTANCE; d += 25) {
  if (eventAudibility(d + 25) > eventAudibility(d)) fail(`удар на ${d + 25} громче, чем на ${d}`);
}

/** NPC врезается в стену на другом конце карты: событие есть, у игрока его не слышно. */
{
  const wall = [{ id: 'house', x: 3000, y: 2900, width: 150, height: 150 } as Building];
  const physics = new PhysicsEngine();
  const events: SoundEvent[] = [];
  physics.onSound = (event) => events.push(event);
  const player = vehicle('player', true, 300, 300, 0, 0);
  const npc = vehicle('npc', false, 3075, 3110, -Math.PI / 2, 12);
  for (let i = 0; i < 30 && events.length === 0; i += 1) {
    npc.x += Math.cos(npc.angle) * npc.speed;
    npc.y += Math.sin(npc.angle) * npc.speed;
    physics.resolveAllCollisions([player, npc], [], [], wall, undefined, DELTA);
  }
  const impact = events.find((event) => event.kind === 'impact') ?? fail('удар NPC о стену не дал события звука');
  if (Math.hypot(impact.x - npc.x, impact.y - npc.y) > 80) fail('событие удара без координат места удара');
  const heard = eventAudibility(Math.hypot(impact.x - player.x, impact.y - player.y));
  if (heard !== 0) fail(`удар NPC за ${Math.round(Math.hypot(impact.x - player.x, impact.y - player.y))} единиц слышен на ${heard}`);
}

/** Игрок сносит ящик: событие поломки рядом, слышно в полную силу. */
{
  const physics = new PhysicsEngine();
  const events: SoundEvent[] = [];
  physics.onSound = (event) => events.push(event);
  const player = vehicle('player', true, 1000, 1000, 0, 14);
  const crate: DestructibleObject = {
    id: 'crate', type: 'crate', x: 1030, y: 1000, angle: 0, width: 16, height: 16,
    health: 1, maxHealth: 1, isDestroyed: false, respawnTime: 0,
  };
  physics.resolveAllCollisions([player], [crate], [], [], undefined, DELTA);
  const broken = events.find((event) => event.kind === 'wood_break') ?? fail('снесённый ящик не дал события звука');
  if (eventAudibility(Math.hypot(broken.x - player.x, broken.y - player.y)) !== 1) fail('свой ящик звучит тише полного');
}

/** Визг шин игрока: физика выставляет силу, сама не играет звук. */
{
  const physics = new PhysicsEngine();
  const car = vehicle('player', true, 1000, 1000, 0, 25);
  car.type = 'sports';
  const idle = { throttle: false, brake: false, reverse: false, steerLeft: false, steerRight: false, handbrake: false };
  physics.updatePlayerVehicle(car, { ...idle, brake: true }, 1 / 60);
  if (!(physics.playerSkid > 0)) fail('жёсткое торможение спорткара без визга шин');
  car.speed = 5;
  physics.updatePlayerVehicle(car, idle, 1 / 60);
  if (physics.playerSkid !== 0) fail('визг шин не стих после торможения');
}

/**
 * Профили: пневмо только у КАМАЗов; дизель у них и автобуса, синтез у спорткара,
 * у остальных бензин; писк заднего хода у грузовиков и автобуса.
 */
for (const [type, config] of Object.entries(VEHICLE_CONFIGS) as Array<[VehicleCategory, typeof VEHICLE_CONFIGS[VehicleCategory]]>) {
  const truck = type.startsWith('kamaz');
  const engine = truck || type === 'bus' ? 'diesel' : type === 'sports' ? 'sport' : 'petrol';
  if ((config.sound.horn === 'air') !== truck || config.sound.airBrake !== truck || config.sound.engine !== engine
    || config.sound.reverseBeep !== (truck || type === 'bus')) {
    fail(`${type}: звуковой профиль ${JSON.stringify(config.sound)}, ожидался мотор ${engine}`);
  }
}

/** Писк заднего хода: первый сразу, дальше ровно раз в период, без дублей между кадрами. */
{
  let nextAt: number | null = null;
  const starts: number[] = [];
  for (let frame = 0; frame <= 180; frame += 1) {
    const now = 10 + frame / 60;
    const step = scheduleReverseBeeps(nextAt, now, frame < 150, 0.15);
    nextAt = step.nextAt;
    starts.push(...step.starts);
  }
  if (starts[0] !== 10) fail('задний ход включили, а первый писк не сразу');
  for (let i = 1; i < starts.length; i += 1) {
    if (Math.abs(starts[i] - starts[i - 1] - REVERSE_BEEP_PERIOD) > 1e-9) fail(`писки ${i - 1} и ${i} не через период: ${starts}`);
  }
  // Задний ход до 12,48 с, очередь на 0,15 с вперёд (до 12,63): писки в 10; 10,9; 11,8.
  if (starts.length !== 3 || nextAt !== null) fail(`за 2,5 с заднего хода ${starts.length} писков, после выключения очередь ${nextAt}`);
  if (REVERSE_BEEP_LENGTH >= REVERSE_BEEP_PERIOD) fail('писк длиннее периода: сливается в сплошной тон');
}

/** Писк от заднего хода, а не от отката: катится назад без педали — тишина. */
{
  const truck = VEHICLE_CONFIGS.kamaz_dump.sound;
  const coasting = resolveKeyboardPedals(-3, false, false, false);
  if (reverseBeepOn(truck, coasting.reverse)) fail('КАМАЗ катится назад без педали, а писк включён');
  const backing = resolveKeyboardPedals(-3, false, true, false);
  if (!reverseBeepOn(truck, backing.reverse)) fail('КАМАЗ едет назад на педали без писка');
  if (!reverseBeepOn(truck, resolveKeyboardPedals(0, false, true, false).reverse)) fail('задний ход включён на месте без писка');
  if (reverseBeepOn(truck, resolveKeyboardPedals(5, false, true, false).reverse)) fail('тормоз на ходу вперёд пищит как задний ход');
  if (reverseBeepOn(VEHICLE_CONFIGS.sedan.sound, backing.reverse)) fail('у седана писк заднего хода');
}

/**
 * Удар: сильный — запись аварии, слабый (сбитый пешеход 0,35) — короткий удар
 * кузова. Хвост аварии короче у слабых ударов и не длиннее самой записи.
 */
{
  if (crashSample(0.35).name !== 'crash-light' || crashSample(0.2).name !== 'crash-light') fail('слабый удар звучит аварией');
  if (crashSample(HEAVY_CRASH_FORCE).name !== 'crash-heavy' || crashSample(0.9).name !== 'crash-heavy') fail('сильный удар звучит кланком');
  if (!(crashSample(HEAVY_CRASH_FORCE).duration < crashSample(1).duration)) fail('хвост аварии не короче у слабого удара');
  if (crashSample(5).duration > 2.75) fail('удар длиннее записи аварии (2,75 с)');
  for (const force of [0.1, 0.5, 1]) {
    if (!(crashSample(force).name in SOUND_SAMPLES)) fail(`запись удара ${crashSample(force).name} не в списке звуков`);
  }
}

/** Фон улицы: молчит вне игры, ночью и из кабины тише, но не пропадает. */
if (ambienceGain(false, false, false) !== 0) fail('фон улицы играет вне игры');
if (ambienceGain(true, false, false) !== AMBIENCE_DAY_GAIN) fail('днём на улице фон не в полную силу');
const nightCabin = ambienceGain(true, true, true);
if (!(nightCabin > 0 && nightCabin < ambienceGain(true, true, false) && ambienceGain(true, true, false) < AMBIENCE_DAY_GAIN)) {
  fail('ночью или в кабине фон не тише дневного');
}

/** Симуляция не тянет Web Audio: звук знает только App.tsx. */
const here = dirname(fileURLToPath(import.meta.url));
for (const file of ['physics.ts', 'trafficAI.ts', 'pedestrianAI.ts']) {
  if (readFileSync(join(here, '../src/game', file), 'utf8').includes('audio/soundEngine')) fail(`${file} импортирует soundEngine`);
}

console.log('sound events ok');
