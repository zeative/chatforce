// Demo data. A made-up company: no real names, servers or keys. The same story the iOS board tells.
import type { IconName } from '@/icons';

// Ids are a member's key and a channel's slug: the demo's are fixed, a real server brings its own.
export type PersonId = string;
export type ChannelId = string;

export type Person = {
  id: PersonId;
  name: string;
  handle: string;
  role: string;
  about: string;
  color: string;
  // A bundled SVG (the demo) or SVG markup drawn on the phone (a real server).
  avatar: number | string;
  owner?: boolean;
  parent?: PersonId;
  model?: string;
  // The brand behind the model, when it isn't Claude.
  modelLogo?: string;
  // At work: what they are doing, where, since when (and since, in ms, for a running clock), and their work log.
  live?: { step: string; channel: ChannelId; since: string; icon: IconName; at?: number; log?: string };
  gone?: boolean;
};

export const people: Record<PersonId, Person> = {
  owner: { id: 'owner', name: 'Sam', handle: 'sam', role: 'Owner', about: 'Owner · Kite Labs', color: '#d9534f', avatar: require('@/assets/avatars/owner.svg'), owner: true },
  manager: { id: 'manager', name: 'Manager', handle: 'manager', role: 'Takes your orders', about: 'Turns what you ask for into work for the team, and tells you when it is done.', color: '#e0a526', avatar: require('@/assets/avatars/manager.svg'), parent: 'owner', model: 'Claude Opus 5.5' },
  ceo: { id: 'ceo', name: 'CEO', handle: 'ceo', role: 'Leads the team', about: 'Splits projects into tasks and wakes the right people.', color: '#2aa6b8', avatar: require('@/assets/avatars/ceo.svg'), parent: 'manager', model: 'Claude Opus 5.5' },
  designer: { id: 'designer', name: 'Designer', handle: 'designer', role: 'UI and UX', about: 'Mocks pages before anyone builds them.', color: '#d1609c', avatar: require('@/assets/avatars/designer.svg'), parent: 'ceo', model: 'Claude Sonnet 5.5' },
  frontend: { id: 'frontend', name: 'Frontend Dev', handle: 'frontend', role: 'Builds the screens', about: 'Builds the pages people click on.', color: '#2f9e62', avatar: require('@/assets/avatars/frontend.svg'), parent: 'ceo', model: 'Claude Sonnet 5.5', live: { step: 'Running the tests', channel: 'website-redesign', since: '14:21', icon: 'terminal', log: 'l2' } },
  backend: { id: 'backend', name: 'Backend Dev', handle: 'backend', role: 'API and data', about: 'Builds the API, the data model and integrations.', color: '#9b6ae0', avatar: require('@/assets/avatars/backend.svg'), parent: 'ceo', model: 'Claude Sonnet 5.5', live: { step: 'Editing limit.ts', channel: 'website-redesign', since: '14:36', icon: 'edit', log: 'l1' } },
  devops: { id: 'devops', name: 'DevOps', handle: 'devops', role: 'Ships it', about: 'Keeps staging and production running.', color: '#e07a3f', avatar: require('@/assets/avatars/devops.svg'), parent: 'ceo', model: 'Claude Haiku 5.5', live: { step: 'Deploying to staging', channel: 'billing-api', since: '14:30', icon: 'upload', log: 'l9' } },
  qa: { id: 'qa', name: 'QA', handle: 'qa', role: 'Tests what was built', about: 'Tests what was built before it ships.', color: '#5b7cf0', avatar: require('@/assets/avatars/qa.svg'), parent: 'ceo', model: 'Claude Haiku 5.5' },
};
export const agents: PersonId[] = ['manager', 'ceo', 'designer', 'frontend', 'backend', 'devops', 'qa'];

export type Channel = {
  id: ChannelId;
  name: string;
  kind: 'commands' | 'activity' | 'project';
  // When something last happened in it.
  at?: number;
  stats?: { done: number; total: number; blocked: number; queued: number };
  status?: 'active' | 'paused' | 'closed';
  // The workspace it's filed in.
  ws?: string;
};
// A named group of projects. The team and direct messages are the same in all of them.
export type Workspace = { id: string; name: string; color: string };
export const channels: Record<ChannelId, Channel> = {
  commands: { id: 'commands', name: 'Manager', kind: 'commands' },
  'team-activity': { id: 'team-activity', name: 'Activity', kind: 'activity' },
  'website-redesign': { id: 'website-redesign', name: 'Website Redesign', kind: 'project', stats: { done: 14, total: 19, blocked: 1, queued: 2 } },
  'billing-api': { id: 'billing-api', name: 'Billing API', kind: 'project', stats: { done: 9, total: 12, blocked: 0, queued: 2 } },
  'onboarding-flow': { id: 'onboarding-flow', name: 'Onboarding Flow', kind: 'project', stats: { done: 5, total: 8, blocked: 0, queued: 3 } },
};
export const projects: ChannelId[] = ['website-redesign', 'billing-api', 'onboarding-flow'];

export type Reaction = { emoji: string; count: number; mine?: boolean };
// A picture: a local file the owner picked, or an attachment on the server (with what the request needs).
export type Src = string | { uri: string; headers?: Record<string, string> };
export type ToolStep = { name: string; sum: string; desc: string; out: string | null; err: boolean };
export type Piece = { project: string; id: string; title: string; kind: 'design' | 'page' | 'document' | 'slides' | 'model'; version: number; src: Src | null };
export type Msg = {
  id: string;
  author: PersonId;
  time: string;
  text: string;
  // Someone outside the team (a person in the Manager's Discord channel): their name, never a profile.
  name?: string;
  at?: string;
  day?: string;
  isNew?: boolean;
  replyTo?: string;
  // A reply whose original isn't loaded: who wrote it and its first words.
  quote?: { author: PersonId; name?: string; text: string };
  images?: ('dark-a' | 'dark-b' | 'light')[];
  reactions?: Reaction[];
  // Steps an agent took before it answered, as one line, with what is behind it.
  tool?: { summary: string; steps: number; log?: string; ms?: number; bad?: boolean; live?: boolean; list?: ToolStep[] };
  // Something the team made to be looked at: a design, a page, a document, slides, a 3D model.
  piece?: Piece;
  // A comment on a spot of one, instead of its technical first lines: what it's about.
  spot?: { title: string; what?: string };
  thinking?: boolean;
  // Still streaming in.
  live?: boolean;
  // Who it went to, when the message is one agent writing to (or waking, with woke) another.
  wake?: PersonId[];
  woke?: boolean;
  // Activity says which project a message is from.
  where?: ChannelId;
  // Where the owner wrote it, when not here: Discord or WhatsApp.
  via?: string;
  // The id of a message in the Manager's channel, for a reply.
  cid?: string;
  // Not yet on the server.
  pending?: boolean;
  system?: boolean;
  files?: { name: string; size: string }[];
  photos?: Src[];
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
  'dm:backend': [
    { id: 'k1', author: 'owner', time: '12:10', text: 'Can the Stripe webhook retry when it fails?', day: 'Today' },
    { id: 'k2', author: 'backend', time: '12:31', text: 'Done: the webhook now retries three times, with backoff.', tool: { summary: 'Edited 2 files, ran the tests', steps: 6 } },
  ],
};

export const dmOrder: PersonId[] = ['qa', 'backend'];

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

export type Task = { id: number; title: string; owner: PersonId; state: 'blocked' | 'doing' | 'queued' | 'done'; note: string; why?: string; detail?: string };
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
  day: string;
  live?: boolean;
  task?: { id: number; title: string; brief: string };
  wokeBy?: PersonId;
  at?: string;
  // What a finished one did, in a line, and whether it failed.
  did?: string;
  bad?: boolean;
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

// What each work log says. Live ones stream paragraph a, run one more step, then stream b.
type S = { kind: Step['kind']; arg: string };
export type Script = { intro: string; summary: string; count: number; mid: string; steps: S[]; last: S; then: S; a: string; b: string };
const scripts: Record<string, Script> = {
  l1: {
    intro: "I'll add a token bucket per API key in src/limit.ts and wire it into the router before the handlers.",
    summary: 'Read 3 files, ran a command',
    count: 4,
    mid: 'The router already parses the key, so the bucket can sit right after auth. Tests pass, now the header.',
    steps: [{ kind: 'edit', arg: 'src/router.ts' }, { kind: 'run', arg: 'npm test -- limit' }],
    last: { kind: 'edit', arg: 'src/limit.ts' },
    then: { kind: 'run', arg: 'npm test -- limit' },
    a: 'Adding the Retry-After header so clients know when to try again. It counts down from the next free slot, in whole seconds.',
    b: 'All 14 limit tests pass. #97 is ready for review.',
  },
  l2: {
    intro: "Building Designer's left take: dark values for the pricing page and a theme toggle in the header.",
    summary: 'Read 5 files',
    count: 5,
    mid: 'The pricing cards already use the colour tokens, so dark mode is mostly new values. The toggle goes in next.',
    steps: [{ kind: 'edit', arg: 'src/theme/dark.css' }, { kind: 'edit', arg: 'src/components/Header.tsx' }],
    last: { kind: 'run', arg: 'npm test -- pricing' },
    then: { kind: 'run', arg: 'npm test -- header' },
    a: 'Running the pricing tests with the toggle on and off. Sign in stays on the right; the toggle sits just before it.',
    b: '12 of 12 pass in both themes. #101 is ready for @QA.',
  },
  l9: {
    intro: 'Shipping billing-api v0.4.3 to staging, then QA gets it.',
    summary: 'Checked the build and the migrations',
    count: 3,
    mid: 'The build is green and there is one new migration, so staging gets it before the app restarts.',
    steps: [{ kind: 'run', arg: 'npm run build' }, { kind: 'run', arg: 'db migrate --env staging' }],
    last: { kind: 'run', arg: 'deploy staging billing-api@0.4.3' },
    then: { kind: 'run', arg: 'curl staging/health' },
    a: 'Rolling it out one instance at a time. Health checks pass on the first two.',
    b: 'v0.4.3 is up on staging. Handing over to @QA.',
  },
};
export function scriptFor(l: WorkLog): Script {
  if (scripts[l.id]) return scripts[l.id];
  const by = people[l.wokeBy ?? 'ceo'].name;
  return {
    intro: l.task ? `Picking up #${l.task.id}: ${l.task.title.toLowerCase()}.` : `${by} woke me for #${channels[l.channel].name}. Reading the thread first.`,
    summary: 'Read 4 files',
    count: 4,
    mid: 'Found where it goes. Making the change now.',
    steps: [{ kind: 'read', arg: 'README.md' }, { kind: 'edit', arg: l.who === 'designer' ? 'mocks/pricing-dark.fig' : 'src/index.ts' }],
    last: { kind: 'run', arg: 'npm test' },
    then: { kind: 'run', arg: 'npm test' },
    a: 'Done, and the tests pass.',
    b: `Posted a summary in #${channels[l.channel].name} for ${by}.`,
  };
}

export type Notif = {
  id: string;
  // 'ask' is someone who can't go on without you.
  kind: 'reply' | 'blocked' | 'finished' | 'ask';
  who?: PersonId;
  title: string;
  where?: string;
  ago: string;
  body: string;
  meta?: string;
  earlier?: boolean;
  href: string;
  at?: number;
};
export const notifications: Notif[] = [
  { id: 'n1', kind: 'reply', who: 'manager', title: 'replied to you', ago: '1m', body: "Backend Dev needs the live keys to finish checkout. Put them in the server's .env as STRIPE_SECRET_KEY and tell me; I'll wake Backend Dev.", href: '/channel/commands' },
  { id: 'n2', kind: 'blocked', title: '#98 Hook up Stripe checkout', where: 'is blocked', ago: '6m', body: 'Waiting on the live API keys from you.', meta: 'Website Redesign · Backend Dev', href: '/tasks/website-redesign' },
  { id: 'n3', kind: 'finished', who: 'qa', title: 'finished in', where: 'Billing API', ago: '12m', body: 'All 22 invoice export tests pass on staging.', href: '/channel/billing-api' },
  { id: 'n4', kind: 'reply', who: 'backend', title: 'replied to you', ago: '1h', body: 'Done: the webhook now retries three times, with backoff.', earlier: true, href: '/dm/backend' },
  { id: 'n5', kind: 'finished', who: 'devops', title: 'finished in', where: 'Onboarding Flow', ago: '3h', body: 'Deployed v0.4.2 to staging.', earlier: true, href: '/channel/onboarding-flow' },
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

// Someone at work: what they are doing, where, since when, and the log of it.
export type Run = { who: PersonId; channel: ChannelId; step: string; icon: IconName; at?: number; log?: string };
// What an agent waits for before it goes on: a yes or no to something it wants to do, or answers to its questions.
export type Ask = {
  id: string;
  who: PersonId;
  channel: ChannelId | null;
  at?: number;
  kind: 'approval' | 'question';
  text: string;
  reason: string;
  questions: { id: string; question: string; multi: boolean; options: { label: string }[] }[];
};

// Everything a screen needs to know about the company, from the demo or from a real server.
export type World = {
  live: boolean;
  company: string;
  server: string;
  people: Record<PersonId, Person>;
  // Members you can talk to and who can be at work, in the team's order.
  agents: PersonId[];
  channels: Record<ChannelId, Channel>;
  workspaces: Workspace[];
  // The one that's open on this phone.
  workspace: string;
  // Active projects in the open workspace, most recently busy first; `everyProject` is all of them.
  projects: ChannelId[];
  everyProject: ChannelId[];
  dmOrder: PersonId[];
  // In the order they started.
  running: Run[];
  asks: Ask[];
  notifications: Notif[];
  lead: PersonId | null;
  // Who works with whom, counted from who wakes and messages whom.
  links: { from: PersonId; to: PersonId; n: number }[];
  // Messages still waiting for the chat bridge to pick them up.
  bridge: { ok: boolean; pending?: number; reason?: string | null } | null;
  // Settings → Voice on the server: who makes the sound for Speak Message ("device" is the phone's own voice).
  voice: { speak: string; dictation: string };
};

const demoLinks: World['links'] = [
  ['manager', 'ceo', 40], ['manager', 'owner', 30], ['ceo', 'backend', 22], ['ceo', 'frontend', 20], ['ceo', 'designer', 12], ['backend', 'frontend', 8],
  ['backend', 'qa', 6], ['frontend', 'designer', 9], ['devops', 'qa', 7], ['ceo', 'devops', 6], ['ceo', 'qa', 5],
].map(([from, to, n]) => ({ from: from as string, to: to as string, n: n as number }));

export const demo: World = {
  live: false,
  company,
  server,
  people,
  agents,
  channels,
  workspaces: [{ id: 'main', name: company, color: '#ff7a2b' }],
  workspace: 'main',
  projects,
  everyProject: projects,
  dmOrder,
  running: agents.flatMap((who): Run[] => {
    const l = people[who].live;
    return l ? [{ who, channel: l.channel, step: l.step, icon: l.icon, log: l.log }] : [];
  }),
  asks: [{ id: 'a1', who: 'devops', channel: 'billing-api', kind: 'approval', text: 'deploy production billing-api@0.4.3', reason: 'Staging passed all 22 checks', questions: [] }],
  notifications,
  lead: 'ceo',
  links: demoLinks,
  bridge: { ok: true },
  voice: { speak: 'device', dictation: 'device' },
};
