import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OnlinePanel } from '../src/components/OnlinePanel';
import { RemotePlayer } from '../src/types';

/**
 * Постоянная плашка «Онлайн» дублировала верхнюю панель: вторая кнопка «Чат ↵»
 * и техническое имя комнаты «default». Здесь остаётся только то, чего нет в
 * других местах: статус, число людей, имя нестандартной комнаты, список игроков.
 */
const failures: string[] = [];
const check = (ok: boolean, message: string) => { if (!ok) failures.push(message); };
const friend = { id: 'p2', name: 'Друг' } as RemotePlayer;
const render = (roomId: string, players: RemotePlayer[] = []) =>
  renderToStaticMarkup(React.createElement(OnlinePanel, { status: 'connected', roomId, remotePlayers: players }));

const alone = render('default');
check(!alone.includes('<button'), 'в плашке не должно быть кнопки: чат открывается из верхней панели');
check(!alone.includes('Чат'), 'слово «Чат» уже есть в верхней панели');
check(!alone.includes('default'), 'имя комнаты по умолчанию не показываем');
check(alone.includes('1 в комнате'), 'число людей должно остаться');

const custom = render('друзья', [friend]);
check(custom.includes('друзья'), 'имя выбранной комнаты нужно показать');
check(custom.includes('2 в комнате') && custom.includes('Друг'), 'число людей и список игроков должны остаться');

if (failures.length > 0) {
  console.error(failures.map((f) => `FAIL: ${f}`).join('\n'));
  process.exit(1);
}
console.log('online-panel-lean: OK');
