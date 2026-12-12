import React, { useEffect, useRef, useState } from 'react';
import { Send, Settings, X } from 'lucide-react';
import { ChatMessage, RemotePlayer } from '../types';
import { nameColorForId } from '../game/nameGenerator';
import { CHAT_MAX_LENGTH, submitChatLine } from '../game/chatInput';
import { CHAT_LINE, PANEL } from './ui';

interface ChatOverlayProps {
  status: 'disconnected' | 'connecting' | 'connected';
  onlineCount: number;
  chatMessages: ChatMessage[];
  remotePlayers: RemotePlayer[];
  playerName: string;
  onSendChat: (text: string) => void;
  onClose: () => void;
  onOpenNetworkSettings: () => void;
  /** Телефон: чат закреплён вверху (экранная клавиатура его не закрывает), есть кнопки отправки и закрытия. */
  isTouchDevice?: boolean;
}

/** How many past lines the open chat shows above the input. */
const HISTORY_LINES = 10;
const TOUCH_HISTORY_LINES = 4;

/**
 * Open chat: the recent history as small panels over the game and an input
 * panel under them (same look as the HUD, see ui.ts), in the same corner where
 * the closed chat's lines appear (HUD renders it in the feed slot). Enter
 * sends and closes; Esc closes.
 */
export const ChatOverlay: React.FC<ChatOverlayProps> = ({
  status, onlineCount, chatMessages, playerName, onSendChat, onClose, onOpenNetworkSettings, isTouchDevice = false,
}) => {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    historyRef.current?.scrollTo({ top: historyRef.current.scrollHeight });
  }, [chatMessages.length]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    submitChatLine(value, onSendChat, onClose);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  };

  // На телефоне экранная клавиатура съедает больше половины низкой горизонтали, поэтому
  // чат уезжает наверх и показывает меньше строк.
  const lines = chatMessages.slice(-(isTouchDevice ? TOUCH_HISTORY_LINES : HISTORY_LINES));

  return (
    <div
      id="chat-overlay"
      className={`pointer-events-auto flex flex-col ${
        isTouchDevice ? 'fixed z-40 w-auto text-sm' : 'w-full text-[13px] sm:max-w-md'
      }`}
      style={isTouchDevice ? {
        top: 'max(env(safe-area-inset-top), 0.5rem)',
        left: 'max(env(safe-area-inset-left), 0.5rem)',
        right: 'max(env(safe-area-inset-right), 0.5rem)',
      } : undefined}
    >
      <div ref={historyRef} className={`${isTouchDevice ? 'max-h-28' : 'max-h-60'} flex flex-col gap-1 overflow-y-auto`}>
        {lines.length === 0 ? (
          <div className={`${CHAT_LINE} text-slate-400`}>
            {status === 'connected' ? `В эфире ${onlineCount + 1}. Напишите первым.` : 'Нет связи с сервером.'}
          </div>
        ) : lines.map((message) => (
          <div key={message.id} className={CHAT_LINE}>
            <span className="font-semibold" style={{ color: nameColorForId(message.playerId) }}>{message.name}</span> {message.text}
          </div>
        ))}
      </div>
      <form onSubmit={submit} className={`mt-1 flex items-center ${PANEL} ${isTouchDevice ? 'min-h-11' : ''}`}>
        <input
          ref={inputRef}
          id="chat-overlay-input"
          value={value}
          maxLength={CHAT_MAX_LENGTH}
          autoComplete="off"
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={handleKeyDown}
          aria-label="Сообщение в чат"
          enterKeyHint="send"
          placeholder={isTouchDevice ? `${playerName}: сообщение` : `${playerName}: Enter — отправить, Esc — закрыть`}
          className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-slate-100 caret-cyan-400 outline-none placeholder:text-slate-500"
        />
        {isTouchDevice && (
          <>
            <button
              type="submit"
              id="chat-overlay-send"
              className="flex h-11 w-11 items-center justify-center text-cyan-300 active:bg-white/10"
              aria-label="Отправить"
            >
              <Send className="h-5 w-5" />
            </button>
            <button
              type="button"
              id="chat-overlay-close"
              onClick={onClose}
              className="flex h-11 w-11 items-center justify-center text-slate-400 active:bg-white/10"
              aria-label="Закрыть чат"
            >
              <X className="h-5 w-5" />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={onOpenNetworkSettings}
          className="px-2.5 text-slate-500 hover:text-slate-200"
          aria-label="Настройки рации"
          title="Комнаты и игроки"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
};
