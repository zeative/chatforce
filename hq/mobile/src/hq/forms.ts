// Pages that carry more than an address can: an open form, and a list to choose from. The page gets a key; what it stands
// for is kept here while it's open.
import { router } from 'expo-router';

import type { Action, Opt } from '@/hq/settings';

// `about` names the row it came from; `more` is what else can be done with it (Android shows the last resort at the end).
export type Form = { action: Action; rowId: string; pop: number; about?: string; more?: { action: Action; rowId: string }[] };
export type Choosing = { title: string; value: string; options?: Opt[]; pick: (v: string) => void };
export type Picking = { title: string; value: 'all' | string[]; pick: (v: 'all' | string[]) => void };

let n = 0;
const forms = new Map<string, Form>();
const choices = new Map<string, Choosing>();
const people = new Map<string, Picking>();

export function openForm(f: Form) {
  const k = String(++n);
  forms.set(k, f);
  router.push({ pathname: '/settings/form', params: { k } });
}
export const formOf = (k: string) => forms.get(k);

export function openChoice(c: Choosing) {
  const k = String(++n);
  choices.set(k, c);
  router.push({ pathname: '/settings/choose', params: { k } });
}
export const choiceOf = (k: string) => choices.get(k);

export function openPeople(p: Picking) {
  const k = String(++n);
  people.set(k, p);
  router.push({ pathname: '/settings/people', params: { k } });
}
export const peopleOf = (k: string) => people.get(k);

export function openEmoji(c: Choosing) {
  const k = String(++n);
  choices.set(k, c);
  router.push({ pathname: '/settings/emoji', params: { k } });
}
