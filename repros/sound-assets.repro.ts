// Записи звука: всё, что грузит движок, лежит в public/audio и указано в
// SOURCES.md (авторство и лицензия), лишних файлов в public/audio нет, участки
// петель осмысленны. Мотор: дизель КАМАЗа звучит как раньше, бензиновый
// раскручивается сильнее, но не выше предела.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOUND_CREDITS_URL, SOUND_SAMPLES } from '../src/audio/soundAssets';
import type { SampleAsset } from '../src/audio/soundAssets';
import { ENGINE_IDLE_RATE, ENGINE_MAX_RATE, engineLoadMix, engineSampleParams, makeLoopAfterHead } from '../src/audio/soundMath';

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

/** Звук мотора по оборотам: тон растёт с оборотами в пределах, газ открывает звук, на переключении провал. */
{
  for (const kind of ['diesel', 'petrol', 'sport'] as const) {
    let last = -1;
    for (let rev = 0; rev <= 1.0001; rev += 0.05) {
      const { rate, gain, cutoff } = engineSampleParams(kind, rev, 1);
      if (rate < last) fail(`${kind}: тон падает с ростом оборотов (${rev.toFixed(2)})`);
      if (rate > ENGINE_MAX_RATE[kind] + 1e-9) fail(`${kind}: тон ${rate} выше предела`);
      if (!(gain > 0 && gain < 0.5) || !(cutoff > 500)) fail(`${kind}: громкость ${gain}, срез ${cutoff}`);
      last = rate;
    }
    if (Math.abs(engineSampleParams(kind, 0, 0).rate - ENGINE_IDLE_RATE[kind]) > 1e-9) fail(`${kind}: на холостых тон не холостой`);
    if (Math.abs(engineSampleParams(kind, 1, 1).rate - ENGINE_MAX_RATE[kind]) > 1e-9) fail(`${kind}: в красной зоне тон не предельный`);
    if (engineSampleParams(kind, 0.5, 1).gain <= engineSampleParams(kind, 0.5, 0).gain) fail(`${kind}: нагрузка не громче`);
    if (engineSampleParams(kind, 0.5, 1).cutoff <= engineSampleParams(kind, 0.5, 0).cutoff) fail(`${kind}: нагрузка не открывает звук`);
    if (!(engineSampleParams(kind, 0.5, 1, true).gain < engineSampleParams(kind, 0.5, 1).gain * 0.9)) fail(`${kind}: на переключении нет просадки`);
    if (!(engineSampleParams(kind, 0.5, 1, true).gain >= engineSampleParams(kind, 0.5, 1).gain * 0.7)) fail(`${kind}: на переключении звук глохнет`);
  }
  for (const kind of ['diesel', 'petrol', 'sport'] as const) {
    const full = engineSampleParams(kind, 0.7, 0).gain;
    const shift = engineSampleParams(kind, 0.7, 0, true).gain;
    if (!(shift < full && shift >= full * 0.7)) fail(`${kind}: на переключении звук глохнет или не проседает вовсе`);
  }
  if (!(engineSampleParams('petrol', 0.8, 1).rate > ENGINE_IDLE_RATE.petrol + 0.3)) fail('легковушка на высоких оборотах почти не раскручивается');
}

/** Переход «холостой — нагрузка»: на краях одна запись, в середине мощность не проседает. */
{
  if (engineLoadMix(0).idle !== 1 || engineLoadMix(0).load !== 0) fail('без газа слышна запись под нагрузкой');
  if (engineLoadMix(1).load !== 1 || engineLoadMix(1).idle > 1e-9) fail('на полном газу слышна холостая запись');
  for (let load = 0; load <= 1.0001; load += 0.1) {
    const mix = engineLoadMix(load);
    if (Math.abs(mix.idle ** 2 + mix.load ** 2 - 1) > 1e-9) fail(`на газу ${load.toFixed(1)} мощность перехода не 1`);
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
