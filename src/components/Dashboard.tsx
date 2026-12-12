import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { VehicleInstance } from '../types';
import { VEHICLE_CONFIGS } from '../game/vehicleConfigs';
import { drivetrainSpec, rpmFraction } from '../game/drivetrain';
import {
  arcDash, DASHBOARD_COLLAPSED_KEY, dashboardMode, DashboardMode, damageAlert, dialArc, dialPoint, gearLabel,
  REDLINE_START, rpmScaleMax, rpmZone, speedLabel, speedScaleMax, WIDE_DASHBOARD_QUERY,
} from '../game/dashboardMath';

// Приборная панель по центру внизу: скорость, передача, обороты и предупреждение о
// повреждениях. Три вида: таблетка (свёрнута), дуга (телефон) и две круглые шкалы
// (планшет, компьютер). HUD перерисовывается пять раз в секунду, для стрелки это рывки,
// поэтому панель крутит свой requestAnimationFrame и пишет прямо в DOM, не трогая React.

const ZONE_COLOR = { normal: '#22d3ee', warn: '#fbbf24', red: '#f43f5e' } as const;
const ALERT_COLOR = { none: '', warn: '#fbbf24', crit: '#f43f5e' } as const;
const ARC = 'M 18 108 A 92 92 0 0 1 202 108';
const MONO = 'ui-monospace, monospace';

interface DashboardProps {
  vehicleRef: React.MutableRefObject<VehicleInstance>;
}

function useWide() {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(WIDE_DASHBOARD_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(WIDE_DASHBOARD_QUERY);
    const update = () => setWide(query.matches);
    query.addEventListener('change', update);
    update();
    return () => query.removeEventListener('change', update);
  }, []);
  return wide;
}

function loadCollapsed() {
  try { return localStorage.getItem(DASHBOARD_COLLAPSED_KEY) === '1'; } catch { return false; }
}

/** Подписи и риски круглой шкалы: деления с числами и красная зона. */
const DialFace: React.FC<{ cx: number; max: number; divisions: number; label: (value: number) => string; redFrom?: number }> = ({
  cx, max, divisions, label, redFrom,
}) => {
  const cy = 64;
  return (
    <g>
      <circle cx={cx} cy={cy} r={60} fill="rgba(2,6,23,0.78)" />
      <path d={dialArc(cx, cy, 0, 1, 55)} fill="none" stroke="rgba(148,163,184,0.35)" strokeWidth={2} />
      {redFrom !== undefined && redFrom < 1 && <path d={dialArc(cx, cy, redFrom, 1, 55)} fill="none" stroke="#f43f5e" strokeWidth={3} />}
      {Array.from({ length: divisions + 1 }, (_, i) => {
        const t = i / divisions;
        const [x1, y1] = dialPoint(cx, cy, t, 50);
        const [x2, y2] = dialPoint(cx, cy, t, 55);
        const [tx, ty] = dialPoint(cx, cy, t, 39);
        return (
          <g key={i}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#94a3b8" strokeWidth={1.5} />
            <text x={tx} y={ty + 3} textAnchor="middle" fontSize={9} fill="#94a3b8" fontFamily={MONO}>{label(max * t)}</text>
          </g>
        );
      })}
    </g>
  );
};

export const Dashboard: React.FC<DashboardProps> = ({ vehicleRef }) => {
  const wide = useWide();
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  const mode: DashboardMode = dashboardMode(collapsed, wide);

  const root = useRef<HTMLDivElement>(null);
  const warn = useRef<HTMLDivElement>(null);
  const pillSpeed = useRef<HTMLSpanElement>(null);
  const pillGear = useRef<HTMLSpanElement>(null);
  const pillBar = useRef<HTMLSpanElement>(null);
  const arcFill = useRef<SVGPathElement>(null);
  const arcSpeed = useRef<SVGTextElement>(null);
  const arcGear = useRef<SVGTextElement>(null);
  const arcRpm = useRef<SVGTextElement>(null);
  const tachNeedle = useRef<SVGLineElement>(null);
  const speedNeedle = useRef<SVGLineElement>(null);
  const dialGear = useRef<SVGTextElement>(null);
  const dialSpeed = useRef<SVGTextElement>(null);
  const dialRpm = useRef<SVGTextElement>(null);
  const dialBar = useRef<SVGRectElement>(null);

  const toggle = () => {
    setCollapsed((current) => {
      const next = !current;
      try { localStorage.setItem(DASHBOARD_COLLAPSED_KEY, next ? '1' : '0'); } catch { /* не критично */ }
      return next;
    });
  };

  useEffect(() => {
    let frame = 0;
    const shown: Record<string, string | number> = {};
    // Пишет значение в DOM только когда оно изменилось: кадр обычно ничего не трогает.
    const put = (key: string, value: string | number, apply: () => void) => {
      if (shown[key] !== value) { shown[key] = value; apply(); }
    };
    const tick = () => {
      const v = vehicleRef.current;
      const config = VEHICLE_CONFIGS[v.type] || VEHICLE_CONFIGS.sedan;
      const kind = config.sound.engine === 'synth' ? 'petrol' : config.sound.engine;
      const spec = drivetrainSpec(kind, config.maxSpeed);
      const rpm = v.rpm ?? spec.idleRpm;
      const fraction = rpmFraction(spec, rpm);
      const zoneColor = ZONE_COLOR[rpmZone(fraction)];
      const speed = speedLabel(v.speed);
      const gear = gearLabel(v.gear);
      const roundedRpm = Math.round(rpm / 10) * 10;
      const alert = damageAlert(v.health);

      put('alert', alert.level, () => { if (root.current) root.current.dataset.alert = alert.level; });
      put('alertText', alert.text, () => {
        if (!warn.current) return;
        warn.current.textContent = alert.text;
        warn.current.style.color = ALERT_COLOR[alert.level];
        warn.current.style.display = alert.text ? 'block' : 'none';
      });

      if (mode === 'pill') {
        put('pSpeed', speed, () => { if (pillSpeed.current) pillSpeed.current.textContent = speed; });
        put('pGear', gear, () => { if (pillGear.current) pillGear.current.textContent = gear; });
        put('pBar', Math.round(fraction * 100), () => {
          if (!pillBar.current) return;
          pillBar.current.style.width = `${Math.round(fraction * 100)}%`;
          pillBar.current.style.background = zoneColor;
        });
      } else if (mode === 'arc') {
        const dash = arcDash(fraction);
        put('aDash', dash, () => arcFill.current?.setAttribute('stroke-dasharray', dash));
        put('aColor', zoneColor, () => arcFill.current?.setAttribute('stroke', zoneColor));
        put('aSpeed', speed, () => { if (arcSpeed.current) arcSpeed.current.textContent = speed; });
        put('aGear', gear, () => { if (arcGear.current) arcGear.current.textContent = gear; });
        put('aRpm', roundedRpm, () => { if (arcRpm.current) arcRpm.current.textContent = `км/ч · ${roundedRpm} об/мин`; });
      } else {
        const rpmMax = rpmScaleMax(spec.redlineRpm);
        const speedMax = speedScaleMax(config.maxSpeed);
        const [tx1, ty1] = dialPoint(64, 64, rpm / rpmMax, 44);
        const [tx2, ty2] = dialPoint(64, 64, rpm / rpmMax, 58);
        const speedFraction = Math.min(1, Math.abs(v.speed) * 3.6 / speedMax);
        const [sx1, sy1] = dialPoint(336, 64, speedFraction, 44);
        const [sx2, sy2] = dialPoint(336, 64, speedFraction, 58);
        const tach = `${tx1.toFixed(1)},${ty1.toFixed(1)},${tx2.toFixed(1)},${ty2.toFixed(1)}`;
        const spd = `${sx1.toFixed(1)},${sy1.toFixed(1)},${sx2.toFixed(1)},${sy2.toFixed(1)}`;
        put('dTach', tach, () => {
          const n = tachNeedle.current;
          if (n) { n.setAttribute('x1', String(tx1)); n.setAttribute('y1', String(ty1)); n.setAttribute('x2', String(tx2)); n.setAttribute('y2', String(ty2)); }
        });
        put('dTachColor', zoneColor, () => tachNeedle.current?.setAttribute('stroke', zoneColor));
        put('dSpd', spd, () => {
          const n = speedNeedle.current;
          if (n) { n.setAttribute('x1', String(sx1)); n.setAttribute('y1', String(sy1)); n.setAttribute('x2', String(sx2)); n.setAttribute('y2', String(sy2)); }
        });
        put('dGear', gear, () => { if (dialGear.current) dialGear.current.textContent = gear; });
        put('dSpeed', speed, () => { if (dialSpeed.current) dialSpeed.current.textContent = speed; });
        put('dRpm', roundedRpm, () => { if (dialRpm.current) dialRpm.current.textContent = String(roundedRpm); });
        put('dBar', Math.round(fraction * 100), () => {
          if (!dialBar.current) return;
          dialBar.current.setAttribute('width', String(Math.max(1, 96 * fraction)));
          dialBar.current.setAttribute('fill', zoneColor);
        });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [vehicleRef, mode]);

  // Размеры двух шкал: зазор между рулём слева и панелью (или педалями) справа.
  const dialsWidth = 'clamp(300px, calc(100vw - 700px), 440px)';
  // Стрелка вписана в сам вид: таблетка держит её справа, дуга и шкалы несут её на верхнем краю.
  const toggleButton = (position: string) => (
    <button
      id="btn-dashboard-toggle"
      type="button"
      onClick={toggle}
      className={`pointer-events-auto flex h-6 w-8 cursor-pointer items-center justify-center rounded-full text-slate-400 hover:text-white ${position}`}
      aria-label={collapsed ? 'Развернуть приборы' : 'Свернуть приборы'}
      aria-expanded={!collapsed}
    >
      {collapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
    </button>
  );

  // Для предела шкалы оборотов и красной зоны нужна спецификация машины на момент рисования.
  const vehicle = vehicleRef.current;
  const config = VEHICLE_CONFIGS[vehicle.type] || VEHICLE_CONFIGS.sedan;
  const spec = drivetrainSpec(config.sound.engine === 'synth' ? 'petrol' : config.sound.engine, config.maxSpeed);
  const rpmMax = rpmScaleMax(spec.redlineRpm);
  const speedMax = speedScaleMax(config.maxSpeed);
  const redRpm = spec.idleRpm + REDLINE_START * (spec.redlineRpm - spec.idleRpm);

  return (
    <div
      id="dashboard"
      ref={root}
      data-alert="none"
      className="pointer-events-none fixed bottom-3 left-1/2 z-30 flex -translate-x-1/2 select-none flex-col items-center pointer-coarse:bottom-2"
    >
      <div ref={warn} className="mb-0.5 hidden rounded bg-slate-950/80 px-2 py-0.5 text-[11px] font-semibold tracking-wide" style={{ display: 'none' }} />

      {mode === 'pill' && (
        <div
          className="flex h-9 items-center gap-2.5 whitespace-nowrap rounded-lg border border-white/10 bg-slate-900/75 px-4 font-mono text-white data-[alert=crit]:border-rose-500"
          data-alert="none"
        >
          <span ref={pillSpeed} className="min-w-[3ch] text-right text-xl font-bold leading-none tabular-nums">0</span>
          <span className="text-[10px] text-slate-400">км/ч</span>
          <span ref={pillGear} className="flex h-6 min-w-6 items-center justify-center rounded bg-black/50 px-1 text-sm font-bold text-amber-300" />
          <span className="h-1.5 w-14 overflow-hidden rounded-full bg-white/10">
            <span ref={pillBar} className="block h-full" style={{ width: '0%', background: ZONE_COLOR.normal }} />
          </span>
          {toggleButton('-mr-2')}
        </div>
      )}

      {mode === 'arc' && (
        <div className="relative w-56 [@media(max-height:500px)]:w-40">
          {toggleButton('absolute left-1/2 -top-5 z-10 -translate-x-1/2')}
          <svg viewBox="0 0 220 120" className="w-full drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]">
            {/* Подложка: дорога под приборкой бывает любого цвета. */}
            <path d="M 4 114 A 106 106 0 0 1 216 114 Z" fill="rgba(2,6,23,0.72)" />
            <path d={ARC} pathLength={100} fill="none" stroke="rgba(148,163,184,0.28)" strokeWidth={14} strokeLinecap="butt" />
            {/* Красная зона нарисована всегда: видно, где предел. */}
            <path d={ARC} pathLength={100} fill="none" stroke="rgba(244,63,94,0.35)" strokeWidth={14}
              strokeDasharray={`0 ${REDLINE_START * 100} ${(1 - REDLINE_START) * 100} 100`} />
            <path ref={arcFill} d={ARC} pathLength={100} fill="none" stroke={ZONE_COLOR.normal} strokeWidth={14} strokeDasharray="0 100" />
            <text ref={arcGear} x="110" y="56" textAnchor="middle" fontSize="26" fontWeight="700" fill="#fbbf24" fontFamily={MONO} />
            <text ref={arcSpeed} x="110" y="94" textAnchor="middle" fontSize="40" fontWeight="700" fill="#ffffff" fontFamily={MONO}>0</text>
            <text ref={arcRpm} x="110" y="111" textAnchor="middle" fontSize="10" fill="#94a3b8" fontFamily={MONO}>км/ч · 0 об/мин</text>
          </svg>
        </div>
      )}

      {mode === 'dials' && (
        <div className="relative">
        {toggleButton('absolute left-1/2 top-0.5 z-10 -translate-x-1/2')}
        <svg
          viewBox="0 0 400 128"
          className="block h-auto rounded-xl drop-shadow-[0_2px_6px_rgba(0,0,0,0.35)]"
          style={{ width: dialsWidth }}
        >
          <rect x={0.5} y={0.5} width={399} height={127} rx={12} fill="rgba(15,23,42,0.75)" stroke="rgba(255,255,255,0.1)" />
          <DialFace cx={64} max={rpmMax / 1000} divisions={rpmMax / 1000} label={(value) => String(Math.round(value))} redFrom={redRpm / rpmMax} />
          <DialFace cx={336} max={speedMax} divisions={4} label={(value) => String(Math.round(value))} />
          <line ref={tachNeedle} x1={64} y1={64} x2={64} y2={64} stroke={ZONE_COLOR.normal} strokeWidth={4} strokeLinecap="round" />
          <line ref={speedNeedle} x1={336} y1={64} x2={336} y2={64} stroke="#ffffff" strokeWidth={4} strokeLinecap="round" />
          <text ref={dialGear} x={64} y={73} textAnchor="middle" fontSize={26} fontWeight={700} fill="#fbbf24" fontFamily={MONO} />
          <text x={64} y={109} textAnchor="middle" fontSize={9} fill="#94a3b8">×1000 об/мин</text>
          <text ref={dialSpeed} x={336} y={73} textAnchor="middle" fontSize={26} fontWeight={700} fill="#ffffff" fontFamily={MONO}>0</text>
          <text x={336} y={109} textAnchor="middle" fontSize={9} fill="#94a3b8">км/ч</text>
          <text ref={dialRpm} x={200} y={52} textAnchor="middle" fontSize={24} fontWeight={700} fill="#ffffff" fontFamily={MONO}>0</text>
          <text x={200} y={66} textAnchor="middle" fontSize={9} fill="#94a3b8">об/мин</text>
          <rect x={152} y={78} width={96} height={4} rx={2} fill="rgba(148,163,184,0.25)" />
          <rect ref={dialBar} x={152} y={78} width={1} height={4} rx={2} fill={ZONE_COLOR.normal} />
        </svg>
        </div>
      )}
    </div>
  );
};
