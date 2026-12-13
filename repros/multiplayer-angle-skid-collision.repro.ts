import { spawn, type ChildProcess } from 'node:child_process';
import { WebSocket } from 'ws';

type ServerMessage = {
  type: string;
  yourId?: string;
  tickHz?: number;
  player?: { id?: string; name?: string };
  players?: Array<Record<string, unknown> & { id?: string }>;
  playerId?: string;
  objectId?: string;
  name?: string;
  text?: string;
};

const projectRoot = new URL('..', import.meta.url).pathname.replace(/^\/(\w):/, '$1:');
const REAL_PROP_ID = 'prop_cone_0';
const failures: string[] = [];

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function connect(port: number, roomId: string, name: string) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const messages: ServerMessage[] = [];
  socket.on('message', (raw) => messages.push(JSON.parse(raw.toString())));
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', reject);
  });
  socket.send(JSON.stringify({ type: 'join', roomId, name, playerId: 'client-chosen-id' }));

  for (let attempt = 0; attempt < 100; attempt += 1) {
    const init = messages.find((m) => m.type === 'init');
    if (init) return { socket, messages, id: init.yourId ?? '', tickHz: init.tickHz ?? 0 };
    await delay(10);
  }
  throw new Error(`${name} never received init`);
}

const latestSnapshotFor = (messages: ServerMessage[], id: string) => {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.type !== 'snapshot') continue;
    const entry = message.players?.find((p) => p.id === id);
    if (entry) return entry;
  }
  return undefined;
};

async function main() {
  let server: ChildProcess | undefined;
  const sockets: WebSocket[] = [];

  try {
    server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server.ts'], {
      cwd: projectRoot,
      env: { ...process.env, NODE_ENV: 'development', PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    server.stdout?.on('data', (chunk) => { output += chunk.toString(); });
    server.stderr?.on('data', (chunk) => { output += chunk.toString(); });

    let port: number | undefined;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const match = output.match(/listening on port (\d+)/i);
      if (match) { port = Number(match[1]); break; }
      await delay(100);
    }
    if (!port) throw new Error(`Server never reported a port. Output: ${output}`);

    const a = await connect(port, 'angle-test', 'Alpha');
    const b = await connect(port, 'angle-test', 'Beta');
    sockets.push(a.socket, b.socket);
    await delay(100);

    const base = { type: 'update', steering: 0, inVehicle: true, condition: 100, headlights: 1,
      turnSignal: 'none', isHonking: false, isSiren: false, vehicleType: 'sedan', vehicleColor: '#fff' };

    // 1. Физика копит угол без границ. Сервер обрезал его до ±2π, и после пары
    // оборотов машина у остальных застывала боком. Теперь угол сворачивается,
    // а направление сохраняется.
    for (const sent of [7.5, 20, -13, 100]) {
      b.messages.length = 0;
      a.socket.send(JSON.stringify({ ...base, x: 1500, y: 1500, angle: sent, speed: 5, skidding: sent === 20 }));
      await delay(150);
      const snap = latestSnapshotFor(b.messages, a.id);
      const got = Number(snap?.angle);
      if (!snap || !Number.isFinite(got)) { failures.push(`angle ${sent}: snapshot missing`); continue; }
      if (Math.abs(Math.sin(got) - Math.sin(sent)) > 0.01 || Math.abs(Math.cos(got) - Math.cos(sent)) > 0.01) {
        failures.push(`angle ${sent} reached the other player as ${got}: direction lost`);
      }
      if (Math.abs(got) > Math.PI + 1e-6) failures.push(`angle ${sent} was not wrapped: ${got}`);
      // 2. Флаг скольжения доезжает до друга, иначе он не видит следов дрифта.
      if (Boolean(snap.skidding) !== (sent === 20)) failures.push(`skidding flag wrong for angle ${sent}: ${String(snap.skidding)}`);
    }

    // 3. Столкновение: клиент, принимающий поправку сервера, должен успокоиться.
    // Раньше поправку меньше 8 единиц клиент игнорировал, сервер расталкивал
    // машины на каждом тике, и обе дёргались.
    const apply = (player: typeof a, pos: { x: number; y: number }) => {
      const snap = player.messages.filter((m) => m.type === 'snapshot').flatMap((m) => m.players ?? [])
        .filter((p) => p.id === player.id && p.authoritativeCorrection === true).pop();
      player.messages.length = 0;
      if (snap) { pos.x = Number(snap.x); pos.y = Number(snap.y); return true; }
      return false;
    };
    const posA = { x: 2000, y: 2000 };
    const posB = { x: 2010, y: 2000 };
    let lastCorrection = -1;
    for (let tick = 0; tick < 30; tick += 1) {
      a.socket.send(JSON.stringify({ ...base, ...posA, angle: 0, speed: 0 }));
      b.socket.send(JSON.stringify({ ...base, ...posB, angle: 0, speed: 0 }));
      await delay(70);
      const fixedA = apply(a, posA);
      const fixedB = apply(b, posB);
      if (fixedA || fixedB) lastCorrection = tick;
    }
    if (lastCorrection === -1) failures.push('overlapping cars were never separated by the server');
    if (lastCorrection > 8) failures.push(`server still pushing cars apart on tick ${lastCorrection}: they twitch instead of settling`);
    const gap = Math.hypot(posA.x - posB.x, posA.y - posB.y);
    if (gap < 30) failures.push(`cars still overlap after the collision: gap ${gap.toFixed(1)}`);
  } finally {
    sockets.forEach((socket) => socket.close());
    server?.kill();
  }

  if (failures.length > 0) {
    console.error(failures.map((f) => `FAIL: ${f}`).join('\n'));
    process.exit(1);
  }
  console.log('multiplayer angle/skid/collision: OK');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
