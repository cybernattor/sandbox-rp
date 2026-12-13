import { resolveRemoteContact, SERVER_CONTACT_FACTOR } from '../src/game/remoteContact';
import { VEHICLE_CONFIGS } from '../src/game/vehicleConfigs';

/**
 * Два клиента на 60 к/с, у каждого свой газ в сторону другого. Друг видит нашу
 * машину с задержкой (интерполяция 100 мс + пинг). Раньше клиент въезжал в чужую
 * машину, и сервер откатывал обоих на каждом тике: машина пульсировала.
 * Проверяем, что машины встают, не пересекают серверную границу и не дёргаются.
 */
const failures: string[] = [];
const FPS = 60;
const DELAY_FRAMES = 12; // ~200 мс: интерполяция + пинг
const ACCEL = 14;
const TOP = 9;

interface Car { x: number; y: number; angle: number; speed: number; type: string; id: string }
const make = (id: string, x: number, angle: number): Car => ({ id, x, y: 1000, angle, speed: 0, type: 'sports' });
const a = make('a', 1000, 0);
const b = make('b', 1100, Math.PI);

const historyA: Array<{ x: number; y: number }> = [];
const historyB: Array<{ x: number; y: number }> = [];
const seen = (history: Array<{ x: number; y: number }>) => history[Math.max(0, history.length - 1 - DELAY_FRAMES)];

const step = (me: Car, other: Car, otherHistory: Array<{ x: number; y: number }>) => {
  const dt = 1 / FPS;
  me.speed = Math.min(TOP, me.speed + ACCEL * dt); // игрок держит газ в сторону друга
  me.x += Math.cos(me.angle) * me.speed * dt;
  me.y += Math.sin(me.angle) * me.speed * dt;
  const shown = seen(otherHistory) ?? other;
  const contact = resolveRemoteContact(
    { x: me.x, y: me.y, angle: me.angle, speed: me.speed, type: me.type },
    { x: shown.x, y: shown.y, angle: other.angle, speed: other.speed, type: other.type },
    me.id < other.id
  );
  if (contact) {
    me.x += contact.pushX;
    me.y += contact.pushY;
    if (contact.closing) me.speed *= Math.exp(-8 * dt);
  }
};

const minimum = (VEHICLE_CONFIGS.sports.length * 2) * SERVER_CONTACT_FACTOR;
let worstGap = Infinity;
let maxJump = 0;
for (let frame = 0; frame < FPS * 6; frame += 1) {
  const before = { x: a.x, y: a.y };
  step(a, b, historyB);
  step(b, a, historyA);
  historyA.push({ x: a.x, y: a.y });
  historyB.push({ x: b.x, y: b.y });
  if (frame > FPS * 3) {
    worstGap = Math.min(worstGap, Math.hypot(a.x - b.x, a.y - b.y));
    maxJump = Math.max(maxJump, Math.hypot(a.x - before.x, a.y - before.y));
  }
}

if (worstGap < minimum) failures.push(`машины зашли за серверную границу: зазор ${worstGap.toFixed(1)} < ${minimum.toFixed(1)}, сервер начнёт их откатывать`);
if (maxJump > 0.5) failures.push(`машина дёргается в упоре: сдвиг ${maxJump.toFixed(2)} за кадр`);

// Лёгкое касание не должно ломать машины; сильный удар даёт урон.
const soft = resolveRemoteContact({ x: 0, y: 0, angle: 0, speed: 2, type: 'sedan' }, { x: 30, y: 0, angle: 0, speed: 0, type: 'sedan' }, true);
if (!soft || soft.damage !== 0) failures.push('лёгкое касание не должно наносить урон');
const hard = resolveRemoteContact({ x: 0, y: 0, angle: 0, speed: 20, type: 'sedan' }, { x: 30, y: 0, angle: 0, speed: 0, type: 'sedan' }, true);
if (!hard || hard.damage < 4) failures.push('сильный удар не нанёс урон');

if (failures.length > 0) {
  console.error(failures.map((f) => `FAIL: ${f}`).join('\n'));
  process.exit(1);
}
console.log('multiplayer vehicle contact: OK');
