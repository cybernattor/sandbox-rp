import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pause = readFileSync(join(root, 'src', 'components', 'PauseMenu.tsx'), 'utf8');
const app = readFileSync(join(root, 'src', 'App.tsx'), 'utf8');
const fail = (msg: string) => { console.error(`pause-settings-screen: FAIL - ${msg}`); process.exit(1); };

// Пауза коротка: продолжить, настройки, выход. Всё настраиваемое на втором экране.
const main = pause.slice(pause.indexOf("view === 'main'"), pause.indexOf('id="pause-settings"'));
for (const id of ['btn-pause-resume', 'btn-pause-settings', 'btn-pause-exit']) {
  if (!main.includes(`id="${id}"`)) fail(`в главном экране паузы нет #${id}`);
}
for (const id of ['btn-pause-mute', 'btn-pause-daynight', 'btn-pause-fps', 'btn-pause-controls']) {
  if (main.includes(`id="${id}"`)) fail(`#${id} должна жить на экране настроек, а не в паузе`);
}

const settings = pause.slice(pause.indexOf('id="pause-settings"'));
for (const id of ['btn-pause-back', 'btn-pause-mute', 'btn-pause-daynight', 'btn-pause-fps', 'btn-pause-controls']) {
  if (!settings.includes(`id="${id}"`)) fail(`на экране настроек нет #${id}`);
}
if (!settings.includes('<SoundMixSliders')) fail('на экране настроек нет громкости по шинам');

// Раньше «Управление» на компьютере была мёртвой кнопкой: панель рисуется только
// при сенсорных педалях. Теперь строка есть лишь там, где панель работает.
if (!/touchControls && \(\s*<button id="btn-pause-controls"/.test(settings)) fail('строка сенсорного управления должна зависеть от touchControls');
if (!/touchControls=\{isTouchDevice\}/.test(app)) fail('App должен передавать touchControls={isTouchDevice}');

console.log('pause-settings-screen: OK - пауза короткая, настройки на отдельном экране, мёртвой кнопки на компьютере нет');
