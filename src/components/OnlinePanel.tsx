import React from 'react';
import { Radio, Users } from 'lucide-react';
import { RemotePlayer } from '../types';
import { nameColorForId } from '../game/nameGenerator';
import { PANEL } from './ui';

interface OnlinePanelProps {
  status: 'disconnected' | 'connecting' | 'connected';
  roomId: string;
  remotePlayers: RemotePlayer[];
}

/** Комната по умолчанию не имеет имени для игрока: «default» показывать незачем. */
export const DEFAULT_ROOM_ID = 'default';

const MAX_LISTED = 6;

/**
 * Always-visible multiplayer status: who is in the room right now. Chat lines
 * used to show up only as short-lived toasts, so nothing on screen told a new
 * player the game is a shared live world. The chat button itself lives in the
 * top bar (with the unread badge); a second copy here only repeated it.
 */
export const OnlinePanel: React.FC<OnlinePanelProps> = ({
  status, roomId, remotePlayers,
}) => {
  const connected = status === 'connected';
  const total = remotePlayers.length + 1;
  const listed = remotePlayers.slice(0, MAX_LISTED);

  return (
    <div
      id="online-panel"
      className={`pointer-events-auto flex w-44 max-w-[calc(100vw-1.5rem)] flex-col gap-1.5 p-2 text-[11px] ${PANEL}`}
    >
      <div className="flex items-center gap-1.5">
        <span className={`h-2 w-2 shrink-0 rounded-full ${connected ? 'bg-emerald-400' : status === 'connecting' ? 'bg-amber-400' : 'bg-slate-600'}`} aria-hidden="true" />
        <span className="font-semibold text-slate-200">
          {connected ? 'Онлайн' : status === 'connecting' ? 'Подключение…' : 'Нет связи'}
        </span>
      </div>

      {connected && (
        <div className="flex flex-col gap-1 border-t border-white/10 pt-1.5">
          <div className="flex min-w-0 items-center gap-1.5 text-slate-300">
            <Users className="h-3 w-3 shrink-0 text-slate-500" />
            <span>{total} в комнате</span>
          </div>
          {roomId !== DEFAULT_ROOM_ID && (
            <div className="flex min-w-0 items-center gap-1.5 text-slate-400" title={`Комната ${roomId}`}>
              <Radio className="h-3 w-3 shrink-0 text-slate-500" />
              <span className="truncate">{roomId}</span>
            </div>
          )}
          {listed.map((p) => (
            <span key={p.id} className="truncate pl-[18px] font-bold" style={{ color: nameColorForId(p.id) }}>{p.name}</span>
          ))}
          {remotePlayers.length > MAX_LISTED && <span className="pl-[18px] text-slate-500">+{remotePlayers.length - MAX_LISTED}</span>}
        </div>
      )}
    </div>
  );
};
