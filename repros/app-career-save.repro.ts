// Обвязка сохранений в App.tsx проверяется по исходнику (как app-pause-menu): логика
// самих сохранений покрыта career-save и career-session, здесь — что App вызывает её
// там, где иначе прогресс потеряется.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importMessage, writeFailureMessage } from '../src/game/careerSession';

function fail(message: string): never { throw new Error(message); }
const read = (file: string) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', file), 'utf8').split('\r\n').join('\n');
const app = read('src/App.tsx');
const menu = read('src/components/MainMenu.tsx');

const persist = app.indexOf('const persistCareer = useCallback');
if (persist < 0) fail('нет persistCareer');
const persistBody = app.slice(persist, app.indexOf('}, [pushFeedEvent]);', persist));
if (!persistBody.includes('MODE_RULES[gameModeRef.current].persistence') || !persistBody.includes('gameStartedRef.current')) {
  fail('persistCareer не проверяет режим и «игра идёт»: Песочница или меню начнут писать сохранение');
}

const exit = app.slice(app.indexOf('const exitToMainMenu = useCallback'), app.indexOf('}, [persistCareer]);'));
if (exit.indexOf('persistCareer();') < 0 || exit.indexOf('persistCareer();') > exit.indexOf('setGameStarted(false)')) {
  fail('выход в меню не сохраняет до setGameStarted(false) (после него persistCareer уже ничего не пишет)');
}

const hidden = app.slice(app.indexOf('const handleVisibilityChange'), app.indexOf('window.addEventListener(\'keydown\''));
if (!/document\.hidden\) \{[\s\S]{0,200}persistCareer\(\)/.test(hidden)) fail('сворачивание вкладки не сохраняет');
if (!/handlePageHide = \(\) => \{\s*persistCareer\(\)/.test(hidden)) fail('pagehide не сохраняет');
if (!/setInterval\(persistCareer, AUTOSAVE_MS\)/.test(app)) fail('нет автосохранения по таймеру');

// События, после которых вкладку нельзя терять: задание, штраф, ремонт, выбор машины.
for (const [label, marker] of [
  ['задание', 'setTargetPoi(null);\n        persistCareer();'],
  ['штраф за пешехода', 'persistCareer();\n        }\n        );'],
  ['ремонт', 'sound.playReward();\n    persistCareer();'],
  ['выбор машины в гараже', 'setInVehicle(true);\n    persistCareer();'],
]) {
  if (!app.includes(marker)) fail(`после «${label}» нет сохранения`);
}

// «Продолжить», у которого не вышло, не должно стать «Новой игрой»: она затёрла бы битое или будущее сохранение.
const start = app.slice(app.indexOf('const startGame = '), app.indexOf('// Экспорт сохранения в файл'));
const resumeFailed = start.indexOf('if (!resumed.ok)');
if (resumeFailed < 0 || !/if \(!resumed\.ok\) \{[\s\S]{0,120}return false;/.test(start) || start.indexOf('session.startNew') < resumeFailed) {
  fail('неудачное «Продолжить» не прерывает старт: дальше стартует «Новая игра» и затирает сохранение');
}
if (!/choice === 'continue'/.test(start) || !start.includes('session.stop()')) fail('startGame не различает «Продолжить» и «Новая игра» или не закрывает запись в Песочнице');

// Меню: «Новая игра» только через подтверждение.
if (!menu.includes('id="btn-new-game-confirm"') || /id="btn-new-game"[\s\S]{0,200}onPlay\('new'\)/.test(menu)) {
  fail('«Новая игра» в меню запускается без подтверждения');
}

for (const reason of ['conflict', 'too-new', 'storage'] as const) {
  if (writeFailureMessage(reason).length < 10) fail(`нет сообщения для отказа записи ${reason}`);
}
for (const reason of ['too-big', 'corrupt', 'too-new', 'storage'] as const) {
  if (importMessage({ ok: false, reason }).length < 10) fail(`нет сообщения для отказа импорта ${reason}`);
}

console.log('app-career-save ok');
