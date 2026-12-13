import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Короткое сообщение «тест» рисовалось длинной плашкой: строка чата растягивалась
 * на всю панель, а пузырь над машиной получал ширину wordWrapWidth (у Text.width
 * при переносе и выравнивании по центру она всегда равна ей). Ширина должна
 * следовать за текстом. Pixi в Node не измерить, поэтому проверяем исходники.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const ui = readFileSync(join(root, 'components', 'ui.ts'), 'utf8');
const labels = readFileSync(join(root, 'game', 'pixiLabels.ts'), 'utf8');

const chatLine = ui.match(/export const CHAT_LINE = '([^']*)'/)?.[1] ?? '';
if (!/\bw-fit\b/.test(chatLine)) throw new Error('CHAT_LINE растягивается на всю панель: нужен w-fit');
if (!/\bmax-w-full\b/.test(chatLine)) throw new Error('CHAT_LINE без max-w-full: длинный текст вылезет за панель');
if (/const w = view\.text\.width/.test(labels)) throw new Error('ширина пузыря берётся из Text.width, она равна wordWrapWidth');
if (!/measureText\([^)]*\)\.maxLineWidth/.test(labels)) throw new Error('пузырь не измеряет самую длинную строку');

console.log('chat-width-hugs-text: OK');
