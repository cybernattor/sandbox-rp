// Записи звука: всё, что грузит движок, лежит в public/audio и указано в
// SOURCES.md (авторство и лицензия), лишних файлов в public/audio нет, участки
// петель осмысленны. Мотор: дизель КАМАЗа звучит как раньше, бензиновый
// раскручивается сильнее, но не выше предела.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOUND_CREDITS_URL, SOUND_SAMPLES } from '../src/audio/soundAssets';
import type { SampleAsset } from '../src/audio/soundAssets';
import { ENGINE_MAX_RATE, engineSampleParams, makeLoopAfterHead } from '../src/audio/soundMath';

const fail = (message: string): never => { throw new Error(message); };
const audioDir = join(dirname(fileURLToPath(import.meta.url)), '../public/audio');
const sources = readFileSync(join(audioDir, 'SOURCES.md'), 'utf8');
const assets = Object.entries(SOUND_SAMPLES) as Array<[string, SampleAsset]>;
const used = new Set(assets.map(([, asset]) => asset.file));

for (const [name, asset] of assets) {
  if (!existsSync(join(audioDir, asset.file))) fail(`${name}: нет файла public/audio/${asset.file}`);
  if (!sources.includes(`\`${asset.file}\``)) fail(`${asset.file} не указан в SOURCES.md (автор и лицензия)`);
  const loop = asset.loop;
  if (loop) {
    if (!(loop.start >= 0 && loop.end > loop.start)) fail(`${name}: участок петли ${loop.start}..${loop.end}`);
    if (loop.end - loop.start <= loop.fade * 2) fail(`${name}: петля короче двух сглаживаний шва`);
    if (loop.keepHead && loop.start < loop.fade) fail(`${name}: атака короче сглаживания шва`);
  }
}
for (const file of readdirSync(audioDir)) {
  if (file !== 'SOURCES.md' && !used.has(file)) fail(`public/audio/${file} лежит, но не используется`);
}
for (const [, file] of sources.matchAll(/^\| `([^`]+)`/gm)) {
  if (!used.has(file)) fail(`SOURCES.md описывает ${file}, которого нет в игре`);
}

/** Петля после атаки: стык атаки и петли и шов самой петли без скачка. */
{
  const data = new Float32Array(4000);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.sin(i * 0.0713) * (i < 600 ? i / 600 : 1);
  const start = 1000;
  const end = 3700;
  const out = makeLoopAfterHead(data, start, end, 300);
  if (out.length !== end) fail(`длина буфера с атакой ${out.length}`);
  let maxStep = 0;
  for (let i = 1; i < out.length; i += 1) maxStep = Math.max(maxStep, Math.abs(out[i] - out[i - 1]));
  const seam = Math.abs(out[start] - out[out.length - 1]);
  if (seam > maxStep * 1.01) fail(`скачок на шве петли после атаки ${seam.toFixed(3)} > ${maxStep.toFixed(3)}`);
  for (let i = 0; i < start; i += 1) if (out[i] !== data[i]) fail('атака изменилась');
  const raw = Math.abs(data[start] - data[end - 1]);
  if (raw <= maxStep) fail('исходный участок уже бесшовный: тест ничего не проверяет');
}

/** Дизель — прежняя формула КАМАЗа; оба мотора растут со скоростью и упираются в предел. */
{
  const diesel = engineSampleParams('diesel', 50, true);
  if (Math.abs(diesel.rate - Math.min(1.35, 0.82 + 0.5 * 0.2 + 0.16)) > 1e-9) fail(`дизель на 50 км/ч: ${diesel.rate}`);
  for (const kind of ['diesel', 'petrol'] as const) {
    let last = 0;
    for (let kmh = 0; kmh <= 250; kmh += 10) {
      const { rate, gain } = engineSampleParams(kind, kmh, true);
      if (rate < last) fail(`${kind}: тон падает на ${kmh} км/ч`);
      if (rate > ENGINE_MAX_RATE[kind]) fail(`${kind}: тон ${rate} выше предела`);
      if (!(gain > 0 && gain < 0.25)) fail(`${kind}: громкость ${gain}`);
      last = rate;
    }
    if (engineSampleParams(kind, 40, true).gain <= engineSampleParams(kind, 40, false).gain) fail(`${kind}: газ не громче`);
  }
  if (engineSampleParams('petrol', 120, true).rate <= engineSampleParams('diesel', 120, true).rate) {
    fail('легковушка на скорости раскручивается не выше грузовика');
  }
}

/** Только MP3: Ogg не играет Safari на iPhone старше iOS 17. */
for (const [name, asset] of assets) {
  if (!asset.file.endsWith('.mp3')) fail(`${name}: ${asset.file} не MP3, на старых iPhone не заиграет`);
}

/** CC BY-SA требует автора в игре: ссылка из главного меню ведёт на этот SOURCES.md. */
if (!SOUND_CREDITS_URL.endsWith('/blob/main/public/audio/SOURCES.md')) fail(`ссылка на авторов звуков ведёт не на SOURCES.md: ${SOUND_CREDITS_URL}`);
const mainMenu = readFileSync(join(audioDir, '../../src/components/MainMenu.tsx'), 'utf8');
if (!mainMenu.includes('href={SOUND_CREDITS_URL}')) fail('в главном меню нет ссылки на авторов звуков');

console.log('sound assets ok');
