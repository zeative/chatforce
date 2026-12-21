// Demo data. A made-up company: no real names, servers or keys. The same story the iOS board tells.
import type { SFSymbol } from 'expo-symbols';

export type PersonId = 'owner' | 'manager' | 'ceo' | 'designer' | 'frontend' | 'backend' | 'devops' | 'qa';
export type ChannelId = 'commands' | 'team-activity' | 'website-redesign' | 'billing-api' | 'onboarding-flow';

export type Person = {
  id: PersonId;
  name: string;
  handle: string;
  role: string;
  about: string;
  color: string;
  avatar: number;
  owner?: boolean;
  parent?: PersonId;
  model?: string;
  live?: { step: string; channel: ChannelId; since: string; icon: SFSymbol };
};

export const people: Record<PersonId, Person> = {
  owner: { id: 'owner', name: 'Sam', handle: 'sam', role: 'Owner', about: 'Owner · Kite Labs', color: '#d9534f', avatar: require('@/assets/avatars/owner.svg'), owner: true },
  manager: { id: 'manager', name: 'Manager', handle: 'manager', role: 'Takes your orders', about: 'Turns what you ask for into work for the team, and tells you when it is done.', color: '#e0a526', avatar: require('@/assets/avatars/manager.svg'), parent: 'owner', model: 'Claude Opus 5.5' },
  ceo: { id: 'ceo', name: 'CEO', handle: 'ceo', role: 'Leads the team', about: 'Splits projects into tasks and wakes the right people.', color: '#2aa6b8', avatar: require('@/assets/avatars/ceo.svg'), parent: 'manager', model: 'Claude Opus 5.5' },
  designer: { id: 'designer', name: 'Designer', handle: 'designer', role: 'UI and UX', about: 'Mocks pages before anyone builds them.', color: '#d1609c', avatar: require('@/assets/avatars/designer.svg'), parent: 'ceo', model: 'Claude Sonnet 5.5' },
  frontend: { id: 'frontend', name: 'Frontend Dev', handle: 'frontend', role: 'Builds the screens', about: 'Builds the pages people click on.', color: '#2f9e62', avatar: require('@/assets/avatars/frontend.svg'), parent: 'ceo', model: 'Claude Sonnet 5.5', live: { step: 'Running the tests', channel: 'website-redesign', since: '14:21', icon: 'terminal' } },
  backend: { id: 'backend', name: 'Backend Dev', handle: 'backend', role: 'API and data', about: 'Builds the API, the data model and integrations.', color: '#9b6ae0', avatar: require('@/assets/avatars/backend.svg'), parent: 'ceo', model: 'Claude Sonnet 5.5', live: { step: 'Editing limit.ts', channel: 'website-redesign', since: '14:36', icon: 'pencil' } },
  devops: { id: 'devops', name: 'DevOps', handle: 'devops', role: 'Ships it', about: 'Keeps staging and production running.', color: '#e07a3f', avatar: require('@/assets/avatars/devops.svg'), parent: 'ceo', model: 'Claude Haiku 5.5', live: { step: 'Deploying to staging', channel: 'billing-api', since: '14:30', icon: 'arrow.up.circle' } },
  qa: { id: 'qa', name: 'QA', handle: 'qa', role: 'Tests what was built', about: 'Tests what was built before it ships.', color: '#5b7cf0', avatar: require('@/assets/avatars/qa.svg'), parent: 'ceo', model: 'Claude Haiku 5.5' },
};
export const agents: PersonId[] = ['manager', 'ceo', 'designer', 'frontend', 'backend', 'devops', 'qa'];
export const byName = (name: string) => Object.values(people).find((p) => p.name.toLowerCase() === name.toLowerCase());

export type Channel = {
  id: ChannelId;
  name: string;
  kind: 'commands' | 'activity' | 'project';
  title?: string;
  stats?: { done: number; total: number; blocked: number; queued: number };
};
export const channels: Record<ChannelId, Channel> = {
  commands: { id: 'commands', name: 'commands', kind: 'commands' },
  'team-activity': { id: 'team-activity', name: 'team-activity', kind: 'activity' },
  'website-redesign': { id: 'website-redesign', name: 'website-redesign', kind: 'project', title: 'Website Redesign', stats: { done: 14, total: 19, blocked: 1, queued: 2 } },
  'billing-api': { id: 'billing-api', name: 'billing-api', kind: 'project', title: 'Billing API', stats: { done: 9, total: 12, blocked: 0, queued: 2 } },
  'onboarding-flow': { id: 'onboarding-flow', name: 'onboarding-flow', kind: 'project', title: 'Onboarding Flow', stats: { done: 5, total: 8, blocked: 0, queued: 3 } },
};
export const projects: ChannelId[] = ['website-redesign', 'billing-api', 'onboarding-flow'];
export const isChannel = (id: string): id is ChannelId => id in channels;

export type Reaction = { emoji: string; count: number; mine?: boolean };
export type Msg = {
  id: string;
  author: PersonId;
  time: string;
  text: string;
  day?: string;
  isNew?: boolean;
  replyTo?: string;
  images?: ('dark-a' | 'dark-b' | 'light')[];
  reactions?: Reaction[];
  tool?: { summary: string; steps: number };
  thinking?: boolean;
  files?: { name: string; size: string }[];
  photos?: string[];
};

export const seedMessages: Record<string, Msg[]> = {
  commands: [
    { id: 'c1', author: 'owner', time: '13:52', text: 'Add dark mode to the pricing page. Something like this:', images: ['light'], day: 'Today' },
    { id: 'c2', author: 'manager', time: '13:53', text: "Got it. I've passed it to the CEO in #website-redesign. Designer mocks it first, then Frontend Dev builds it." },
    { id: 'c3', author: 'owner', time: '14:36', text: "Who's on the Stripe keys? #98 says it's waiting on me." },
    { id: 'c4', author: 'manager', time: '14:37', text: "Backend Dev needs the live keys to finish checkout. Put them in the server's .env as `STRIPE_SECRET_KEY` and tell me; I'll wake Backend Dev." },
  ],
  'website-redesign': [
    { id: 'w1', author: 'ceo', time: '14:05', text: '@Designer mock a dark version of the pricing page first. @Frontend Dev builds it once the mock is in.', day: 'Today' },
    { id: 'w2', author: 'designer', time: '14:18', text: "Dark pricing, two takes. I'd go with the left one.", images: ['dark-a', 'dark-b'], reactions: [{ emoji: '👍', count: 1, mine: true }, { emoji: '🔥', count: 2 }] },
    { id: 'w3', author: 'backend', time: '14:31', text: "Rate limit is in: 60 requests a minute per key, and a 429 with Retry-After when it's over. Writing the tests now.", isNew: true },
    { id: 'w4', author: 'frontend', time: '14:33', text: 'Building the left one. The toggle sits in the header next to Sign in.', replyTo: 'w2' },
  ],
  'billing-api': [
    { id: 'b1', author: 'ceo', time: '11:02', text: '@QA run the invoice export tests on staging once @DevOps has the new build up.', day: 'Today' },
    { id: 'b2', author: 'qa', time: '14:26', text: 'All 22 invoice export tests pass on staging. The PDF step needed one retry, so I logged it as #44.', reactions: [{ emoji: '✅', count: 1 }] },
    { id: 'b3', author: 'devops', time: '14:30', text: 'Deploying v0.4.3 to staging now. Should be up in a few minutes.' },
  ],
  'onboarding-flow': [
    { id: 'o1', author: 'ceo', time: '09:40', text: '@Designer the welcome screen needs a second pass. Fewer words, one button.', day: 'Yesterday' },
    { id: 'o2', author: 'devops', time: '17:10', text: 'Deployed v0.4.2 to staging.', day: 'Today' },
  ],
  'team-activity': [
    { id: 't1', author: 'manager', time: '09:00', text: 'Morning. Three projects moving, one blocked: #98 waits on the Stripe keys.', day: 'Today' },
    { id: 't2', author: 'qa', time: '14:26', text: 'Finished in #billing-api: all 22 invoice export tests pass on staging.' },
    { id: 't3', author: 'backend', time: '14:36', text: 'Started #97 Rate limit the public API in #website-redesign.' },
  ],
  'dm:qa': [
    { id: 'q1', author: 'qa', time: '17:42', text: 'Invoice export is through QA. Three bugs fixed on the way: #41, #42 and #43.', day: 'Yesterday' },
    { id: 'q2', author: 'owner', time: '14:02', text: 'Can you re-run the invoice export tests on staging before DevOps ships billing-api?', day: 'Today' },
    { id: 'q3', author: 'qa', time: '14:26', text: 'All 22 invoice export tests pass on staging. The PDF step needed one retry, so I logged it as #44 to keep an eye on it.', tool: { summary: 'Ran 2 commands, read 3 files', steps: 5 }, reactions: [{ emoji: '✅', count: 1 }] },
  ],
  'dm:manager': [
    { id: 'm1', author: 'manager', time: '09:00', text: 'Morning. Three projects moving, one blocked.', day: 'Today' },
  ],
  'dm:backend': [
    { id: 'k1', author: 'owner', time: '12:10', text: 'Can the Stripe webhook retry when it fails?', day: 'Today' },
    { id: 'k2', author: 'backend', time: '12:31', text: 'Done: the webhook now retries three times, with backoff.', tool: { summary: 'Edited 2 files, ran the tests', steps: 6 } },
  ],
};

export const dmOrder: PersonId[] = ['qa', 'manager', 'backend'];

// Replies the demo agents give when you write to them.
export const cannedReplies: Partial<Record<PersonId, string[]>> = {
  manager: [
    "Got it. I'll pass it to the CEO and tell you when it's done.",
    'On it. Backend Dev is back on #98 now.',
    "Noted. I'll put it in the queue for #website-redesign.",
  ],
  qa: ['Sure. I will check it on staging and report back here.', 'Will do. Starting with the dark pricing page.'],
  backend: ['On it. I will post here when the tests pass.'],
  ceo: ['Understood. I will split it into tasks.'],
};

export type Task = { id: number; title: string; owner: PersonId; state: 'blocked' | 'doing' | 'queued' | 'done'; note: string; why?: string };
export const tasks: Task[] = [
  { id: 98, title: 'Hook up Stripe checkout', owner: 'backend', state: 'blocked', note: '6m ago', why: 'Waiting on the live API keys from you.' },
  { id: 97, title: 'Rate limit the public API', owner: 'backend', state: 'doing', note: 'Working on it' },
  { id: 101, title: 'Dark pricing page', owner: 'frontend', state: 'doing', note: 'Working on it' },
  { id: 102, title: 'Test dark mode on phones', owner: 'qa', state: 'queued', note: 'after #101' },
  { id: 103, title: 'Ship the redesign', owner: 'devops', state: 'queued', note: 'after #102' },
  { id: 96, title: 'Pricing copy, first pass', owner: 'designer', state: 'done', note: 'Done yesterday' },
  { id: 95, title: 'Audit the pricing page', owner: 'qa', state: 'done', note: 'Done yesterday' },
  { id: 94, title: 'New header with Sign in', owner: 'frontend', state: 'done', note: 'Done Mon' },
];

export type Step = { kind: 'edit' | 'run' | 'read'; arg: string; done: boolean };
export type WorkLog = {
  id: string;
  who: PersonId;
  channel: ChannelId;
  started: string;
  day: 'Today' | 'Yesterday';
  live?: boolean;
  task?: { id: number; title: string; brief: string };
  wokeBy?: PersonId;
};
export const workLogs: WorkLog[] = [
  { id: 'l1', who: 'backend', channel: 'website-redesign', started: '14:36', day: 'Today', live: true, wokeBy: 'ceo', task: { id: 97, title: 'Rate limit the public API', brief: '60 requests a minute per API key. Over that, answer 429 with Retry-After.' } },
  { id: 'l2', who: 'frontend', channel: 'website-redesign', started: '14:21', day: 'Today', live: true, wokeBy: 'ceo', task: { id: 101, title: 'Dark pricing page', brief: 'Build the left take from Designer. Toggle in the header next to Sign in.' } },
  { id: 'l3', who: 'designer', channel: 'website-redesign', started: '14:06', day: 'Today', wokeBy: 'ceo', task: { id: 100, title: 'Mock the dark pricing page', brief: 'Two takes, dark, same layout as today.' } },
  { id: 'l4', who: 'ceo', channel: 'website-redesign', started: '13:54', day: 'Today', wokeBy: 'manager' },
  { id: 'l5', who: 'qa', channel: 'website-redesign', started: '17:20', day: 'Yesterday', wokeBy: 'ceo' },
  { id: 'l6', who: 'backend', channel: 'website-redesign', started: '16:02', day: 'Yesterday', wokeBy: 'ceo' },
  { id: 'l7', who: 'designer', channel: 'website-redesign', started: '11:47', day: 'Yesterday', wokeBy: 'ceo' },
  { id: 'l8', who: 'frontend', channel: 'website-redesign', started: '10:15', day: 'Yesterday', wokeBy: 'ceo' },
  { id: 'l9', who: 'devops', channel: 'billing-api', started: '14:30', day: 'Today', live: true, wokeBy: 'ceo', task: { id: 88, title: 'Ship billing-api v0.4.3 to staging', brief: 'Deploy, then hand over to QA.' } },
  { id: 'l10', who: 'qa', channel: 'billing-api', started: '14:02', day: 'Today', wokeBy: 'owner' },
];
export const liveLogFor = (who: PersonId) => workLogs.find((l) => l.who === who && l.live);

export type Notif = {
  id: string;
  kind: 'reply' | 'blocked' | 'finished';
  who?: PersonId;
  title: string;
  where?: string;
  ago: string;
  body: string;
  meta?: string;
  earlier?: boolean;
  href: string;
};
export const notifications: Notif[] = [
  { id: 'n1', kind: 'reply', who: 'manager', title: 'replied in', where: '#commands', ago: '1m', body: "Backend Dev needs the live keys to finish checkout. Put them in the server's .env as STRIPE_SECRET_KEY and tell me; I'll wake Backend Dev.", href: '/channel/commands' },
  { id: 'n2', kind: 'blocked', title: '#98 Hook up Stripe checkout', where: 'is blocked', ago: '6m', body: 'Waiting on the live API keys from you.', meta: '#website-redesign · Backend Dev', href: '/tasks/website-redesign' },
  { id: 'n3', kind: 'finished', who: 'qa', title: 'finished in', where: '#billing-api', ago: '12m', body: 'All 22 invoice export tests pass on staging.', href: '/channel/billing-api' },
  { id: 'n4', kind: 'reply', who: 'backend', title: 'replied to you', ago: '1h', body: 'Done: the webhook now retries three times, with backoff.', earlier: true, href: '/dm/backend' },
  { id: 'n5', kind: 'finished', who: 'devops', title: 'finished in', where: '#onboarding-flow', ago: '3h', body: 'Deployed v0.4.2 to staging.', earlier: true, href: '/channel/onboarding-flow' },
];

export const seedPins: Record<string, { id: string; author: PersonId; when: string; text: string }[]> = {
  commands: [
    { id: 'c4', author: 'manager', when: 'Today at 14:37', text: "Backend Dev needs the live keys to finish checkout. Put them in the server's .env as STRIPE_SECRET_KEY and tell me; I'll wake Backend Dev." },
    { id: 'p2', author: 'owner', when: 'Yesterday at 09:12', text: 'Everything ships to staging first. Production only after QA signs off.' },
    { id: 'p3', author: 'manager', when: 'Mon at 17:02', text: 'The weekly report goes out on Fridays at 17:00 in #team-activity.' },
  ],
};

export const hairStyles: number[] = [require('@/assets/avatars/hair-1.svg'), require('@/assets/avatars/hair-2.svg'), require('@/assets/avatars/hair-3.svg'), require('@/assets/avatars/hair-4.svg'), require('@/assets/avatars/hair-5.svg'), require('@/assets/avatars/hair-6.svg'), require('@/assets/avatars/hair-7.svg'), require('@/assets/avatars/hair-8.svg'), require('@/assets/avatars/hair-9.svg'), require('@/assets/avatars/hair-10.svg'), require('@/assets/avatars/hair-11.svg'), require('@/assets/avatars/hair-12.svg')];

export const server = 'chat.kitelabs.example';
export const company = 'Kite Labs';
