import React from 'react';
import { SOUND_BUSES, SoundBus, SoundMix } from '../audio/soundMath';

// Громкость по шинам: мотор, эффекты, фон улицы, интерфейс. Общая громкость и кнопка
// «без звука» остаются в меню отдельно: это множители поверх неё.

const LABELS: Record<SoundBus, string> = {
  engine: 'Мотор',
  effects: 'Эффекты',
  ambience: 'Окружение',
  interface: 'Интерфейс',
};

interface SoundMixSlidersProps {
  mix: SoundMix;
  onChange: (mix: SoundMix) => void;
  /** Префикс id полей: в главном меню и в паузе регуляторы не должны совпадать. */
  idPrefix: string;
  className?: string;
  labelClassName?: string;
}

export const SoundMixSliders: React.FC<SoundMixSlidersProps> = ({ mix, onChange, idPrefix, className = '', labelClassName = '' }) => (
  <div className={`space-y-2 ${className}`}>
    {SOUND_BUSES.map((bus) => (
      <div key={bus} className="flex items-center gap-3">
        <label htmlFor={`${idPrefix}-${bus}`} className={`shrink-0 ${labelClassName || 'w-24'}`}>
          {LABELS[bus]} <span className="font-mono text-slate-400">{Math.round(mix[bus] * 100)}%</span>
        </label>
        <input
          id={`${idPrefix}-${bus}`}
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={mix[bus]}
          onChange={(event) => onChange({ ...mix, [bus]: Number(event.target.value) })}
          className="min-w-0 flex-1 accent-cyan-400"
        />
      </div>
    ))}
  </div>
);
