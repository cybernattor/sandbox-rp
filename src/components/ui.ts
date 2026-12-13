// One look for everything drawn over the game: slate surfaces with a thin light
// border, cyan as the only accent. Colour otherwise means state: green is money
// or healthy, amber a warning or a lit signal lamp, red damage or unread.

// Every surface is `surface` (deep navy, index.css): slate-950 read as black over the map and a lighter slate-900
// read as grey next to the blue menus, so HUD and menus now share one saturated colour. The blur is mouse-only:
// blurring behind many panels costs frames on a phone.
export const SURFACE = 'bg-surface/90';
export const PANEL = `rounded-xl border border-sky-200/15 ${SURFACE} shadow-lg shadow-slate-950/30 pointer-fine:backdrop-blur-md`;

const INTERACTIVE = 'cursor-pointer transition focus-visible:outline-2 focus-visible:outline-cyan-400 active:scale-[0.97]';

// HUD toolbars.
export const TOOL_GROUP = `pointer-events-auto flex h-11 items-center p-1 ${PANEL}`;
export const TOOL_BTN = `flex h-full min-w-9 items-center justify-center gap-1.5 rounded-lg px-2 text-slate-200 hover:bg-white/10 hover:text-white ${INTERACTIVE}`;
export const TOOL_LABEL = 'hidden text-xs font-semibold lg:inline';
export const TOOL_KEY = 'rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] leading-none text-slate-400';

/** A button standing on a panel (instrument pod, menu pages). */
export const CHIP_BTN = `flex items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${INTERACTIVE}`;
export const CHIP_IDLE = 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 hover:text-white';
const PRIMARY_BASE = `flex items-center justify-center gap-2 rounded-lg bg-cyan-400 font-bold uppercase tracking-widest text-slate-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-40 ${INTERACTIVE}`;
/** The one main action of a menu page. */
export const PRIMARY_BTN = `${PRIMARY_BASE} px-4 py-2.5 text-xs`;
/** The same button for the main menu's «Играть»: bigger, still the only filled one. */
export const PRIMARY_BTN_LARGE = `${PRIMARY_BASE} min-h-14 w-full px-6 text-sm`;

/** List rows on menu pages, the same as the pause menu rows. */
export const ROW = 'border-l-2 transition-colors';
export const ROW_IDLE = 'border-transparent bg-white/[0.03] hover:border-cyan-400/60 hover:bg-white/[0.07]';
export const ROW_ACTIVE = 'border-cyan-400 bg-cyan-400/10';
export const SECTION_TITLE = 'font-display text-xs font-semibold uppercase tracking-widest text-slate-400';
export const FIELD = 'min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none';

/** A small label on a panel: footer links, feature tags. Square-ish like every other control, not a pill. */
export const TAG = 'flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300';
export const TAG_LINK = `${TAG} cursor-pointer transition hover:border-cyan-400/60 hover:text-cyan-300`;

/** A choice among several (game mode): the selected one takes the cyan accent, never a second colour. */
export const CHOICE = `rounded-xl border px-3 py-2 text-center ${INTERACTIVE}`;
export const CHOICE_IDLE = 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10';
export const CHOICE_ACTIVE = 'border-cyan-400 bg-cyan-400/10 text-cyan-300';

/** Chat over the game: each line is a small panel, so it reads on any map colour without a text shadow. */
export const CHAT_LINE = 'w-fit max-w-full break-words rounded-lg border border-white/10 bg-surface/85 px-2.5 py-1 text-[13px] leading-snug text-slate-100';

/** Touch controls: one shape and typeface; colour only where it is the meaning (gas green, brake red, reverse amber). */
export const TOUCH_BTN = 'select-none font-display font-bold uppercase tracking-wider text-slate-100 backdrop-blur-sm';
export const TOUCH_IDLE = 'border-sky-200/20 bg-surface/80 active:bg-white/15';
export const TOUCH_ON = 'border-cyan-400 bg-cyan-400/20 text-cyan-200';
export const TOUCH_GAS = 'border-emerald-400/70 bg-emerald-500/15 active:bg-emerald-500/35';
export const TOUCH_BRAKE = 'border-red-400/70 bg-red-500/15 active:bg-red-500/35';
export const TOUCH_REVERSE = 'border-amber-300 bg-amber-500/25 text-amber-100';
