import { VEHICLE_CONFIGS } from './vehicleConfigs';

/**
 * Контакт своей машины с чужой в мультиплеере.
 *
 * Раньше клиент не знал о машинах друзей: своя машина въезжала в чужую, а
 * сервер откатывал обоих на каждом тике. Пока игрок держал газ, машина друга
 * пульсировала на 15-20 пикселей. Теперь каждый клиент считает чужие машины
 * твёрдыми и сам не въезжает в них, поэтому серверу нечего откатывать.
 */

/** Серверная граница столкновения: (длина + длина) * 0.38. */
export const SERVER_CONTACT_FACTOR = 0.38;
/**
 * Клиент держит машину чуть дальше серверной границы. Чужая машина на экране
 * отстаёт на задержку интерполяции и пинг, и без запаса сервер всё равно видел
 * бы пересечение.
 */
export const CLIENT_CONTACT_FACTOR = 0.42;
/** Пороги удара совпадают с серверными, чтобы урон не зависел от того, кто его считает. */
const IMPACT_MIN_RELATIVE_SPEED = 5.5;
const IMPACT_MIN_CLOSING_SPEED = 2.5;

export interface ContactBody {
  x: number;
  y: number;
  angle: number;
  speed: number;
  type: string;
}

export interface ContactResult {
  /** Сдвиг своей машины: половина пересечения, вторую половину сдвинет сам друг. */
  pushX: number;
  pushY: number;
  /** Своя скорость идёт в сторону чужой машины: её нужно гасить. */
  closing: boolean;
  /** Урон от удара, если он был достаточно сильным. */
  damage: number;
}

const lengthOf = (type: string) => (VEHICLE_CONFIGS[type] || VEHICLE_CONFIGS.sedan).length;

/**
 * `selfFirst` решает, в какую сторону расходиться при совпадении центров: у двух
 * клиентов он обязан быть разным (например, сравнение id), иначе оба поедут в одну сторону.
 */
export function resolveRemoteContact(self: ContactBody, other: ContactBody, selfFirst: boolean): ContactResult | null {
  const minimum = (lengthOf(self.type) + lengthOf(other.type)) * CLIENT_CONTACT_FACTOR;
  const dx = other.x - self.x;
  const dy = other.y - self.y;
  const distance = Math.hypot(dx, dy);
  if (distance >= minimum) return null;

  const nx = distance > 0.001 ? dx / distance : selfFirst ? 1 : -1;
  const ny = distance > 0.001 ? dy / distance : 0;
  const overlap = minimum - distance;

  const selfVx = Math.cos(self.angle) * self.speed;
  const selfVy = Math.sin(self.angle) * self.speed;
  const otherVx = Math.cos(other.angle) * other.speed;
  const otherVy = Math.sin(other.angle) * other.speed;
  const relativeSpeed = Math.hypot(selfVx - otherVx, selfVy - otherVy);
  const closingSpeed = (selfVx - otherVx) * nx + (selfVy - otherVy) * ny;

  const hard = relativeSpeed > IMPACT_MIN_RELATIVE_SPEED && closingSpeed > IMPACT_MIN_CLOSING_SPEED;
  return {
    pushX: -nx * overlap * 0.5,
    pushY: -ny * overlap * 0.5,
    closing: closingSpeed > 0,
    damage: hard ? Math.min(35, Math.max(4, Math.round((relativeSpeed - 4) * 1.5))) : 0,
  };
}
