// How Chatforce's mark moves while the app opens: a clock in, a pose out. Drawn by opening.tsx.
//
// Lengths are in the mark's own units (components/mark.tsx). It starts and ends in the pose of the still mark, so it can
// pick up from the phone's own splash screen and go round for as long as the app needs:
//   it hops and lands as a face, looks around, winks, hops back into three dots, the dots grow through the bubble one
//   after another, then type.

export const LOOP = 7;
// The least anyone sees of it: the hop, the face, a blink. An app that is ready sooner waits for this.
export const HELLO = 1.4;

// The three dots of the mark, small to big. They stand on one line.
const FLOOR = 55;
const SLOTS = [
  { x: 26, r: 5.5 },
  { x: 45, r: 8 },
  { x: 69, r: 10.5 },
] as const;

export type Dot = { x: number; y: number; w: number; h: number };
export type Pose = {
  // The bubble, turned and squashed around the middle of its bottom edge.
  x: number;
  y: number;
  turn: number;
  sx: number;
  sy: number;
  dots: [Dot, Dot, Dot];
  // The mouth takes over from the middle dot once that is a line. 0 is no mouth.
  mouth: Dot;
  grin: number;
};

type Curve = 'line' | 'in' | 'out' | 'both' | 'over';
// [when, value, how it gets there]
type Track = readonly (readonly [number, number, Curve?])[];

function curve(c: Curve | undefined, p: number) {
  'worklet';
  if (c === 'line') return p;
  if (c === 'in') return p * p;
  if (c === 'out') return 1 - (1 - p) * (1 - p);
  if (c === 'over') return 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;
  return p < 0.5 ? 4 * p * p * p : 1 - (2 - 2 * p) ** 3 / 2;
}
function at(track: Track, t: number) {
  'worklet';
  if (t <= track[0][0]) return track[0][1];
  for (let i = 1; i < track.length; i++) {
    const [end, value, c] = track[i];
    if (t < end) {
      const [start, from] = track[i - 1];
      return from + (value - from) * curve(c, (t - start) / (end - start));
    }
  }
  return track[track.length - 1][1];
}
const mix = (a: number, b: number, p: number) => {
  'worklet';
  return a + (b - a) * p;
};

const HEIGHT: Track = [[0.34, 0], [0.54, -17, 'out'], [0.74, 0, 'in'], [2.7, 0], [2.81, -5, 'out'], [2.92, 0, 'in'], [3.5, 0], [3.69, -15, 'out'], [3.88, 0, 'in']];
const WIDE: Track = [[0.16, 1], [0.32, 1.09, 'both'], [0.46, 0.93, 'both'], [0.74, 0.97], [0.81, 1.1, 'out'], [0.96, 0.97, 'both'], [1.1, 1, 'both'], [2.92, 1], [2.98, 1.04, 'out'], [3.12, 1, 'both'], [3.32, 1], [3.47, 1.08, 'both'], [3.6, 0.94, 'both'], [3.88, 0.97], [3.95, 1.09, 'out'], [4.1, 0.98, 'both'], [4.22, 1, 'both']];
const TALL: Track = [[0.16, 1], [0.32, 0.85, 'both'], [0.46, 1.09, 'both'], [0.74, 1.04], [0.81, 0.85, 'out'], [0.96, 1.04, 'both'], [1.1, 1, 'both'], [2.92, 1], [2.98, 0.95, 'out'], [3.12, 1, 'both'], [3.32, 1], [3.47, 0.87, 'both'], [3.6, 1.07, 'both'], [3.88, 1.03], [3.95, 0.87, 'out'], [4.1, 1.03, 'both'], [4.22, 1, 'both']];
const TURN: Track = [[0.2, 0], [0.34, 3, 'both'], [0.56, -8, 'out'], [0.76, 0, 'both'], [1.42, 0], [1.6, -6, 'over'], [1.98, -6], [2.18, 6, 'over'], [2.52, 6], [2.68, 0, 'both'], [2.88, 9, 'over'], [3.2, 9], [3.36, 0, 'both'], [3.5, 0], [3.72, 7, 'out'], [3.9, 0, 'both']];
const FACE: Track = [[0.4, 0], [0.62, 1, 'both'], [3.54, 1], [3.76, 0, 'both']];
const LOOK: Track = [[1.4, 0], [1.56, -6, 'both'], [1.98, -6], [2.14, 6, 'both'], [2.52, 6], [2.66, 0, 'both']];
const BLINK: Track = [[1.16, 1], [1.22, 0.1, 'in'], [1.32, 1, 'out'], [2, 1], [2.06, 0.1, 'in'], [2.16, 1, 'out']];
const WINK: Track = [[2.74, 1], [2.82, 0.16, 'in'], [3.2, 0.16], [3.3, 1, 'out']];
const GRIN: Track = [[0.62, 0.24], [0.8, 0.24], [0.98, 1, 'over'], [1.4, 1], [1.56, 0.55, 'both'], [2.6, 0.55], [2.82, 1.15, 'over'], [3.2, 1.15], [3.46, 0.24, 'both'], [3.54, 0.24]];

// The dots pass through the bubble: each grows into the next one's place, the big one goes and a small one comes in.
const STEPS = [4.24, 4.74, 5.24];
const STEP = 0.4;
// Then they type.
const TYPE = 5.92;
const HOP = 0.4;

function dotAt(place: number, t: number, i: number): Dot {
  'worklet';
  let x: number;
  let r: number;
  const p = place % 3;
  if (p <= 2) {
    const a = SLOTS[Math.floor(p)];
    const b = SLOTS[Math.min(2, Math.floor(p) + 1)];
    x = mix(a.x, b.x, p % 1);
    r = mix(a.r, b.r, p % 1);
  } else if (p < 2.5) {
    x = mix(69, 82, (p - 2) * 2);
    r = mix(10.5, 0, (p - 2) * 2);
  } else {
    x = mix(16, 26, (p - 2.5) * 2);
    r = mix(0, 5.5, (p - 2.5) * 2);
  }
  const hop = Math.min(1, Math.max(0, (t - TYPE - i * 0.14) / HOP));
  const up = Math.sin(hop * Math.PI);
  return { x, y: FLOOR - r - up * 9, w: 2 * r * (1 - 0.06 * up), h: 2 * r * (1 + 0.08 * up) };
}

export function poseAt(clock: number): Pose {
  'worklet';
  const t = Math.max(0, clock) % LOOP;
  let passed = 0;
  let push = 0;
  for (const s of STEPS) {
    const p = Math.min(1, Math.max(0, (t - s) / STEP));
    passed += curve('both', p);
    push += Math.sin(p * Math.PI);
  }
  let land = 0;
  for (let i = 0; i < 3; i++) {
    const p = (t - TYPE - i * 0.14 - HOP * 0.9) / 0.2;
    if (p > 0 && p < 1) land += Math.sin(p * Math.PI);
  }

  const face = at(FACE, t);
  const look = at(LOOK, t);
  const blink = at(BLINK, t);
  const dot = (i: number, x: number, y: number, w: number, h: number): Dot => {
    'worklet';
    const d = dotAt(i + passed, t, i);
    return face === 0 ? d : { x: mix(d.x, x, face), y: mix(d.y, y, face), w: mix(d.w, w, face), h: mix(d.h, h, face) };
  };
  const shut = blink * at(WINK, t);
  const grin = face === 1 ? at(GRIN, t) : 0;
  return {
    x: push * 1.6,
    y: at(HEIGHT, t) + land * 1.1,
    turn: at(TURN, t) + push * 1.4,
    sx: at(WIDE, t) + push * 0.02,
    sy: at(TALL, t) - push * 0.015 - land * 0.012,
    dots: [dot(0, 34 + look, 40, 11, 15 * blink), dot(1, 50 + look * 0.8, 54, 17, 2.6), dot(2, 66 + look, 40, 11 + (blink - shut) * 3, 15 * shut)],
    mouth: { x: 50 + look * 0.8, y: 52.7, w: 17, h: 10 },
    grin,
  };
}

// The way out, `p` from 0 to 1, from whatever it was doing: the bubble settles, the big dot moves to its middle and opens
// until nothing of the bubble is left.
const WIDEST = 190;
export function leave(from: Pose, p: number): Pose & { bubble: number } {
  'worklet';
  const a = curve('both', Math.min(1, p / 0.4));
  const b = Math.max(0, (p - 0.32) / 0.68) ** 2;
  const size = mix(17, WIDEST, b);
  const [one, two, big] = from.dots;
  const off = (d: Dot): Dot => {
    'worklet';
    return { x: mix(d.x, 50, a * 0.6), y: mix(d.y, 44, a * 0.6), w: d.w * (1 - a), h: d.h * (1 - a) };
  };
  return {
    x: mix(from.x, 0, a),
    y: mix(from.y, 0, a),
    turn: mix(from.turn, 0, a),
    sx: mix(from.sx, 1, a),
    sy: mix(from.sy, 1, a),
    dots: [off(one), off(two), { x: mix(big.x, 50, a), y: mix(big.y, 44, a), w: mix(big.w, size, a), h: mix(big.h, size, a) }],
    mouth: from.mouth,
    grin: from.grin * Math.max(0, 1 - a * 1.6),
    bubble: 1 + b * 3,
  };
}
