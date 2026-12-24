// The environments this phone knows: the computers and servers Chatforce runs on that you added here. This file is only the
// list and what each keeps while another one is open; sessions are in the phone's keystore (client.ts). No React Native
// in here, so it can be tested on its own (scripts/check.mjs).

// What you've read, the workspace you were in and what you were still writing.
export type Marks = { seen?: Record<string, number>; read?: string[]; seenAt?: number; ws?: string; drafts?: Record<string, string> };
export type Env = {
  id: string;
  base: string;
  // The id the server gives itself, the same at any address it's reached at. Older servers have none.
  server?: string;
  // The name you gave it; until then it goes by its company's.
  name?: string;
  company?: string;
  marks?: Marks;
};
// The open environment's marks lie on the shelf itself, where the app kept them when it knew one server only; the others'
// are put away with them. So a phone that was signed in then goes on as if nothing had changed.
export type Shelf = Marks & { open?: string; environments?: Env[] };

const KEYS = ['seen', 'read', 'seenAt', 'ws', 'drafts'] as const;
const marksOf = (s: Marks): Marks => Object.fromEntries(KEYS.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));
const bare = (s: Shelf): Shelf => ({ ...s, ...Object.fromEntries(KEYS.map((k) => [k, undefined])) });

export const envsOf = (s: Shelf) => s.environments ?? [];
export const envOf = (s: Shelf, id: string | null | undefined) => envsOf(s).find((e) => e.id === id);
export const nameOf = (e: Env) => e.name || e.company || e.base.replace(/^https?:\/\//, '');

// An app from before there was a list knew one server: it becomes the first of the list, and stays open.
export function adopt<S extends Shelf>(s: S, base: string | null, id: string): S {
  if (s.environments) return s;
  return base ? { ...s, environments: [{ id, base }], open: id } : { ...s, environments: [] };
}

// Signed in somewhere. The same place again, also at another address, is the same row: it keeps its name and its marks.
export function add<S extends Shelf>(s: S, at: { base: string; server?: string; company?: string }, id: string): { shelf: S; id: string } {
  const list = envsOf(s);
  const old = (at.server && list.find((e) => e.server === at.server)) || list.find((e) => e.base === at.base && (!e.server || !at.server));
  const known = { base: at.base, ...(at.server ? { server: at.server } : {}), ...(at.company ? { company: at.company } : {}) };
  if (old) return { shelf: { ...s, environments: list.map((e) => (e === old ? { ...e, ...known } : e)) }, id: old.id };
  return { shelf: { ...s, environments: [...list, { id, ...known }] }, id };
}

// Puts the open one's marks away and lays out those of another, or of none.
export function open<S extends Shelf>(s: S, id: string | null): S {
  const to = id ? envOf(s, id) : undefined;
  if (to && s.open === to.id) return s;
  const environments = envsOf(s).map((e) => {
    if (e === to) return { ...e, marks: undefined };
    return e.id === s.open ? { ...e, marks: marksOf(s) } : e;
  });
  return { ...bare(s), ...to?.marks, environments, open: to?.id } as S;
}

export const edit = <S extends Shelf>(s: S, id: string, patch: Partial<Env>): S => ({ ...s, environments: envsOf(s).map((e) => (e.id === id ? { ...e, ...patch } : e)) });

export function remove<S extends Shelf>(s: S, id: string): S {
  const environments = envsOf(s).filter((e) => e.id !== id);
  return s.open === id ? ({ ...bare(s), environments, open: undefined } as S) : { ...s, environments };
}
