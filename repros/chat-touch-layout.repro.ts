import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChatOverlay } from '../src/components/ChatOverlay';

// На телефоне чат закреплён вверху (клавиатура его не закроет), есть «Отправить» и «Закрыть»
// и нет подсказки про Esc. На десктопе всё как было.
const failures: string[] = [];
const check = (ok: boolean, msg: string) => { if (!ok) failures.push(msg); };
const noop = () => {};
const render = (isTouchDevice: boolean) => renderToStaticMarkup(
  React.createElement(ChatOverlay, {
    status: 'connected', onlineCount: 1, chatMessages: [], remotePlayers: [], playerName: 'Игрок',
    onSendChat: noop, onClose: noop, onOpenNetworkSettings: noop, isTouchDevice,
  }),
);

const touch = render(true);
check(touch.includes('id="chat-overlay-send"'), 'на телефоне нет кнопки «Отправить»');
check(touch.includes('id="chat-overlay-close"'), 'на телефоне нет кнопки «Закрыть»');
check(!touch.includes('Esc'), 'на телефоне подсказка про Esc, которой нет на клавиатуре');
check(touch.includes('position:fixed') || touch.includes('fixed'), 'чат на телефоне не закреплён');
check(/top:max\(env\(safe-area-inset-top\)/.test(touch), 'чат на телефоне не у верхнего края');
check(touch.includes('enterKeyHint="send"'), 'у поля нет enterKeyHint=send');

const desktop = render(false);
check(!desktop.includes('chat-overlay-send') && !desktop.includes('chat-overlay-close'), 'на десктопе появились тач-кнопки');
check(desktop.includes('Esc'), 'на десктопе пропала подсказка про Esc');

if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log('FIXED: чат на телефоне вверху, с кнопками отправки и закрытия; десктоп не изменился.');
