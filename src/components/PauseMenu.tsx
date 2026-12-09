import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Gauge, LogOut, Moon, Play, Settings, SlidersHorizontal, Sun, Volume2, VolumeX } from 'lucide-react';
import { MenuTab, MenuTabBar } from './MenuTabBar';
import { KeyHints } from './MenuPage';
import { SoundMix } from '../audio/soundMath';
import { SoundMixSliders } from './SoundMixSliders';
import { CONTROL_HELP } from '../game/controlHelp';
import { TOOL_KEY } from './ui';

// Esc menu: same fullscreen shell and top tabs as the map (M), so the two
// read as pages of one menu. The game stays visible, dimmed, behind it.

interface PauseMenuProps {
  modeTitle: string;
  /** Career stops the world while the menu is open; the shared sandbox cannot. */
  paused: boolean;
  economy: boolean;
  multiplayer: boolean;
  isMuted: boolean;
  volume: number;
  soundMix: SoundMix;
  onSoundMixChange: (mix: SoundMix) => void;
  showFps: boolean;
  isNight: boolean;
  /** Сенсорное управление настраивается только там, где оно есть. */
  touchControls: boolean;
  onToggleMute: () => void;
  onVolumeChange: (volume: number) => void;
  onToggleFps: () => void;
  onToggleDayNight: () => void;
  onOpenControlSettings: () => void;
  onSelectTab: (tab: MenuTab) => void;
  onClose: () => void;
  /** Back to the start screen (mode choice); the sandbox room is left. */
  onExitToMenu: () => void;
}

const ROW = 'flex w-full items-center gap-3 border-l-2 px-4 py-3 text-left text-sm font-bold uppercase tracking-widest transition-colors';
const ROW_IDLE = 'border-transparent text-slate-300 hover:border-cyan-400 hover:bg-white/5 hover:text-white';

export const PauseMenu: React.FC<PauseMenuProps> = ({
  modeTitle, paused, economy, multiplayer, isMuted, volume, soundMix, showFps, isNight, touchControls,
  onToggleMute, onVolumeChange, onSoundMixChange, onToggleFps, onToggleDayNight, onOpenControlSettings, onSelectTab, onClose, onExitToMenu,
}) => {
  const resumeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { resumeRef.current?.focus(); }, []);
  // Пауза остаётся короткой (продолжить, настройки, выход), всё настраиваемое
  // живёт на втором экране: так «В главное меню» не уезжает за край телефона.
  const [view, setView] = useState<'main' | 'settings'>('main');

  return (
    <div
      id="pause-menu"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-menu-title"
      className="fixed inset-0 z-50 select-none bg-slate-950/80 text-slate-100 backdrop-blur-sm"
    >
      <MenuTabBar
        active="pause"
        economy={economy}
        multiplayer={multiplayer}
        onSelect={onSelectTab}
        onClose={onClose}
        closeLabel="Закрыть меню"
      />

      {/* Прокрутка между вкладками и подсказками, как в MenuPage: на телефоне
          в горизонтали центрированный блок раньше заезжал под вкладки. */}
      <div className="absolute inset-x-0 bottom-10 top-16 overflow-y-auto px-4 sm:px-16 pointer-coarse:bottom-0">
        <div className="flex min-h-full flex-col justify-center py-4">
        <div className="w-full max-w-sm">
          <h2 id="pause-menu-title" className="font-display text-3xl font-bold uppercase tracking-widest text-white">
            {view === 'settings' ? 'Настройки' : paused ? 'Пауза' : 'Меню'}
          </h2>
          <p className="mb-6 mt-1 text-xs text-slate-400">
            {modeTitle} · {paused ? 'мир остановлен, пока открыто меню' : 'мир продолжает жить: это общая комната'}
          </p>

          {view === 'main' ? (
            <div className="space-y-0.5">
              <button ref={resumeRef} id="btn-pause-resume" onClick={onClose} className={`${ROW} border-cyan-400 bg-cyan-400/10 text-white hover:bg-cyan-400/20`}>
                <Play className="h-4 w-4" /> Продолжить
              </button>
              <button id="btn-pause-settings" onClick={() => setView('settings')} className={`${ROW} ${ROW_IDLE}`}>
                <Settings className="h-4 w-4" /> Настройки
              </button>
              <button id="btn-pause-exit" onClick={onExitToMenu} className={`${ROW} ${ROW_IDLE} mt-3 hover:border-rose-400`}>
                <LogOut className="h-4 w-4" />
                <span className="flex-1 whitespace-nowrap">В главное меню</span>
                {multiplayer && <span className="text-xs text-slate-400">выход из комнаты</span>}
              </button>
            </div>
          ) : (
            <div id="pause-settings" className="space-y-0.5">
              <button id="btn-pause-back" onClick={() => setView('main')} className={`${ROW} ${ROW_IDLE}`}>
                <ArrowLeft className="h-4 w-4" /> Назад
              </button>
              <div className={`${ROW} border-transparent text-slate-300`}>
                <button
                  id="btn-pause-mute"
                  onClick={onToggleMute}
                  aria-label={isMuted ? 'Включить звук' : 'Выключить звук'}
                  className="rounded p-0.5 hover:text-white"
                >
                  {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <span className="flex-1">Громкость</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    onVolumeChange(next);
                    if (isMuted && next > 0) onToggleMute();
                  }}
                  aria-label="Громкость"
                  className="w-28 accent-cyan-400"
                />
              </div>
              <SoundMixSliders
                mix={soundMix}
                onChange={onSoundMixChange}
                idPrefix="pause-mix"
                className="pb-2 pl-11 pr-4"
                labelClassName="w-36 whitespace-nowrap text-xs font-bold uppercase tracking-widest text-slate-400"
              />
              <button id="btn-pause-daynight" onClick={onToggleDayNight} className={`${ROW} ${ROW_IDLE}`}>
                {isNight ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
                <span className="flex-1">Время суток</span>
                <span className="text-xs text-slate-400">{isNight ? 'ночь' : 'день'}</span>
              </button>
              <button id="btn-pause-fps" onClick={onToggleFps} aria-pressed={showFps} className={`${ROW} ${ROW_IDLE}`}>
                <Gauge className="h-4 w-4" />
                <span className="flex-1">Счётчик FPS</span>
                <span className="text-xs text-slate-400">{showFps ? 'вкл' : 'выкл'}</span>
              </button>
              {!touchControls && (
                <details id="pause-controls-help" className="border-l-2 border-transparent px-4 py-3 text-sm text-slate-300">
                  <summary className="cursor-pointer text-sm font-bold uppercase tracking-widest hover:text-white">Клавиши управления</summary>
                  <dl className="mt-3 grid grid-cols-1 gap-y-1.5 text-xs">
                    {CONTROL_HELP.map(([key, label]) => (
                      <div key={key} className="flex items-center gap-2">
                        <dt className="w-28 shrink-0"><kbd className={TOOL_KEY}>{key}</kbd></dt>
                        <dd>{label}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              )}
              {touchControls && (
                <button id="btn-pause-controls" onClick={onOpenControlSettings} className={`${ROW} ${ROW_IDLE}`}>
                  <SlidersHorizontal className="h-4 w-4" /> Сенсорное управление
                </button>
              )}
            </div>
          )}
        </div>
        </div>
      </div>

      <KeyHints
        hints={[['Esc', 'продолжить'], ['M', 'карта'], ['G', 'гараж'], ...(economy ? [['J', 'задания'] as [string, string]] : [])]}
      />
    </div>
  );
};
