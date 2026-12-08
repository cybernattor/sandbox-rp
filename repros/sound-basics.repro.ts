import {
  AIR_BRAKE_COOLDOWN,
  VoiceLimiter,
  createAirBrakeState,
  distanceVolume,
  makeSeamlessLoop,
  stepAirBrake,
} from '../src/audio/soundMath';

const fail = (message: string): never => { throw new Error(message); };
const DT = 1 / 60;

/** Громкость чужого гудка: полная рядом, ноль на границе и дальше, без роста с расстоянием. */
if (distanceVolume(0, 900, 0.28) !== 0.28) fail('гудок вплотную не на базовой громкости');
if (distanceVolume(900, 900, 0.28) !== 0 || distanceVolume(5000, 900, 0.28) !== 0) fail('гудок слышен за пределом');
for (let d = 0; d < 900; d += 50) {
  if (distanceVolume(d + 50, 900, 0.28) > distanceVolume(d, 900, 0.28)) fail(`гудок громче на ${d + 50}, чем на ${d}`);
}

/** Цепная авария: десять ударов в одном кадре дают один звук, а не перегруз. */
{
  const limiter = new VoiceLimiter(3, 0.08);
  const started = Array.from({ length: 10 }, () => limiter.tryStart(5, 1.2)).filter(Boolean).length;
  if (started !== 1) fail(`в одном кадре запущено ${started} ударов`);
}
/** Удары каждые 0,1 с: одновременно звучат не больше трёх, после затухания снова можно. */
{
  const limiter = new VoiceLimiter(3, 0.08);
  const started = [0, 0.1, 0.2, 0.3, 0.4].filter((t) => limiter.tryStart(t, 1.2)).length;
  if (started !== 3) fail(`внахлёст звучит ${started} ударов вместо 3`);
  if (!limiter.tryStart(1.25, 1.2)) fail('после затухания первого удара новый не запускается');
}

/** Пневмотормоз: шаги по 1/60 с. Возвращает число шипений. */
function hisses(steps: Array<[braking: boolean, speed: number, seconds: number]>, state = createAirBrakeState()) {
  let count = 0;
  for (const [braking, speed, seconds] of steps) {
    for (let t = 0; t < seconds; t += DT) if (stepAirBrake(state, braking, speed, DT)) count += 1;
  }
  return count;
}

// Тапы по кнопке тормоза на телефоне: раньше шипело каждое нажатие.
const taps = Array.from({ length: 10 }, () => [[true, 8, 0.2], [false, 8, 0.2]] as Array<[boolean, number, number]>).flat();
if (hisses(taps) !== 0) fail('короткие тапы тормоза шипят');
// Притормозил на ходу и отпустил: одно шипение при отпускании.
if (hisses([[true, 8, 1], [false, 8, 0.5]]) !== 1) fail('нет шипения при отпускании после торможения');
// Затормозил до остановки и держит: одно шипение в момент остановки, отпускание не дублирует.
{
  const state = createAirBrakeState();
  if (hisses([[true, 6, 0.6], [true, 0, 0.1]], state) !== 1) fail('нет шипения при остановке на тормозе');
  if (hisses([[true, 0, 2], [false, 0, 0.5]], state) !== 0) fail('шипение повторилось при удержании или отпускании');
}
// Два торможения подряд быстрее паузы: второе молчит, после паузы снова шипит.
{
  const state = createAirBrakeState();
  const first = hisses([[true, 8, 0.5], [false, 8, 0.1]], state);
  const second = hisses([[true, 8, 0.5], [false, 8, 0.1]], state);
  if (first !== 1 || second !== 0) fail(`подряд шипений ${first}+${second}, ожидалось 1+0`);
  const third = hisses([[false, 8, AIR_BRAKE_COOLDOWN], [true, 8, 0.5], [false, 8, 0.1]], state);
  if (third !== 1) fail('после паузы торможение не шипит');
}

/** Петля записи: на шве нет скачка больше, чем между соседними сэмплами внутри. */
{
  const rate = 8000;
  const data = new Float32Array(rate * 3);
  let seed = 7;
  for (let i = 0; i < data.length; i += 1) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    data[i] = 0.5 * Math.sin(i * 0.0371) + 0.2 * (seed / 2147483648 - 0.5);
  }
  const fade = Math.round(0.25 * rate);
  const loop = makeSeamlessLoop(data, 0.1 * rate, 2.9 * rate, fade);
  if (loop.length !== Math.floor(2.9 * rate) - Math.floor(0.1 * rate) - fade) fail(`длина петли ${loop.length}`);
  let maxStep = 0;
  for (let i = 1; i < loop.length; i += 1) maxStep = Math.max(maxStep, Math.abs(loop[i] - loop[i - 1]));
  const seam = Math.abs(loop[0] - loop[loop.length - 1]);
  const rawSeam = Math.abs(data[Math.floor(0.1 * rate)] - data[Math.floor(2.9 * rate) - 1]);
  if (seam > maxStep) fail(`скачок на шве ${seam.toFixed(3)} больше обычного шага ${maxStep.toFixed(3)}`);
  if (rawSeam <= maxStep) fail('исходный отрезок уже бесшовный: тест ничего не проверяет');
}

console.log('sound basics ok');
