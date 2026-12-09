import React, { useEffect, useRef } from 'react';
import { VehicleInstance } from '../types';
import { VEHICLE_CONFIGS } from '../game/vehicleConfigs';
import { drivetrainSpec, rpmFraction } from '../game/drivetrain';
import { arcDash, gearLabel, REDLINE_START, rpmZone, speedLabel } from '../game/dashboardMath';

// Приборная панель по центру внизу: скорость, передача и обороты. HUD перерисовывается
// пять раз в секунду, для стрелки оборотов это рывки, поэтому панель крутит свой
// requestAnimationFrame и пишет прямо в DOM, не трогая React.

const ZONE_COLOR = { normal: '#22d3ee', warn: '#fbbf24', red: '#f43f5e' } as const;
const ARC = 'M 18 108 A 92 92 0 0 1 202 108';

interface DashboardProps {
  vehicleRef: React.MutableRefObject<VehicleInstance>;
}

export const Dashboard: React.FC<DashboardProps> = ({ vehicleRef }) => {
  const fill = useRef<SVGPathElement>(null);
  const speedText = useRef<SVGTextElement>(null);
  const gearText = useRef<SVGTextElement>(null);
  const rpmText = useRef<SVGTextElement>(null);

  useEffect(() => {
    let frame = 0;
    const shown = { speed: '', gear: '', rpm: -1, dash: '', color: '' };
    const tick = () => {
      const v = vehicleRef.current;
      const config = VEHICLE_CONFIGS[v.type] || VEHICLE_CONFIGS.sedan;
      const kind = config.sound.engine === 'synth' ? 'petrol' : config.sound.engine;
      const spec = drivetrainSpec(kind, config.maxSpeed);
      const rpm = v.rpm ?? spec.idleRpm;
      const fraction = rpmFraction(spec, rpm);
      const speed = speedLabel(v.speed);
      const gear = gearLabel(v.gear);
      const dash = arcDash(fraction);
      const color = ZONE_COLOR[rpmZone(fraction)];
      if (speed !== shown.speed && speedText.current) { speedText.current.textContent = speed; shown.speed = speed; }
      if (gear !== shown.gear && gearText.current) { gearText.current.textContent = gear; shown.gear = gear; }
      const roundedRpm = Math.round(rpm / 10) * 10;
      if (roundedRpm !== shown.rpm && rpmText.current) { rpmText.current.textContent = `км/ч · ${roundedRpm} об/мин`; shown.rpm = roundedRpm; }
      if (dash !== shown.dash && fill.current) { fill.current.setAttribute('stroke-dasharray', dash); shown.dash = dash; }
      if (color !== shown.color && fill.current) { fill.current.setAttribute('stroke', color); shown.color = color; }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [vehicleRef]);

  return (
    <div
      id="dashboard"
      aria-hidden="true"
      className="pointer-events-none fixed bottom-14 left-1/2 z-30 w-56 -translate-x-1/2 select-none pointer-coarse:bottom-2 [@media(max-height:500px)]:w-40"
    >
      <svg viewBox="0 0 220 120" className="w-full drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]">
        {/* Подложка: дорога под приборкой бывает любого цвета. */}
        <path d="M 4 114 A 106 106 0 0 1 216 114 Z" fill="rgba(2,6,23,0.72)" />
        <path d={ARC} pathLength={100} fill="none" stroke="rgba(148,163,184,0.28)" strokeWidth={14} strokeLinecap="butt" />
        {/* Красная зона нарисована всегда: видно, где предел. */}
        <path d={ARC} pathLength={100} fill="none" stroke="rgba(244,63,94,0.35)" strokeWidth={14}
          strokeDasharray={`0 ${REDLINE_START * 100} ${(1 - REDLINE_START) * 100} 100`} />
        <path ref={fill} d={ARC} pathLength={100} fill="none" stroke={ZONE_COLOR.normal} strokeWidth={14}
          strokeDasharray="0 100" />
        <text ref={gearText} x="110" y="56" textAnchor="middle" fontSize="26" fontWeight="700" fill="#fbbf24" fontFamily="ui-monospace, monospace" />
        <text ref={speedText} x="110" y="94" textAnchor="middle" fontSize="40" fontWeight="700" fill="#ffffff" fontFamily="ui-monospace, monospace">0</text>
        <text ref={rpmText} x="110" y="111" textAnchor="middle" fontSize="10" fill="#94a3b8" fontFamily="ui-monospace, monospace">км/ч · 0 об/мин</text>
      </svg>
    </div>
  );
};
