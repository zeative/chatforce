// Questions the app asks over whatever is on screen: tell, confirm, choose. Called like functions from anywhere.
// Android and the browser draw them in <Asker /> (components/asker.tsx); iOS has its own alerts and sheets (ask.ios.ts).
import type { IconName } from '@/icons';

export type Question = { title: string; text?: string; ok: string; cancel?: string; danger?: boolean };
// Where a menu opens from: the button that asked, in window coordinates.
export type Anchor = { x: number; y: number; w: number; h: number };
export type Choice = { label: string; danger?: boolean; icon?: IconName; logo?: string };

export type Open = ({ kind: 'dialog'; q: Question; only?: boolean; done: (v: boolean) => void } | { kind: 'sheet'; title: string; items: Choice[]; from?: Anchor; done: (v: number | null) => void }) & { id: number };
let queue: Open[] = [];
let n = 0;
const subs = new Set<() => void>();
const push = (o: Omit<Extract<Open, { kind: 'dialog' }>, 'id'> | Omit<Extract<Open, { kind: 'sheet' }>, 'id'>) => {
  queue = [...queue, { ...o, id: ++n } as Open];
  subs.forEach((f) => f());
};
export const drop = (id: number) => {
  queue = queue.filter((x) => x.id !== id);
  subs.forEach((f) => f());
};

export const tell = (title: string, text?: string) => push({ kind: 'dialog', q: { title, text, ok: 'OK' }, only: true, done: () => {} });
export const confirm = (q: Question) => new Promise<boolean>((done) => push({ kind: 'dialog', q, done }));
export const choose = (title: string, items: Choice[], from?: Anchor) => new Promise<number | null>((done) => push({ kind: 'sheet', title, items, from, done }));

export const sub = (f: () => void) => (subs.add(f), () => void subs.delete(f));
export const first = () => queue[0] ?? null;


// Something that went well and needs no answer: a snackbar on Android, a plain alert on iOS.
let said: { text: string; id: number } | null = null;
let hush: ReturnType<typeof setTimeout> | null = null;
export function toast(text: string) {
  said = { text, id: ++n };
  if (hush) clearTimeout(hush);
  hush = setTimeout(() => {
    said = null;
    subs.forEach((f) => f());
  }, 4000);
  subs.forEach((f) => f());
}
export const spoken = () => said;
