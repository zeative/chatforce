// The demo's own settings: Kite Labs, on the phone, with nothing behind it. It answers in the same shapes as the server
// (GET and POST /api/settings), so every settings screen, form and picker works without a server. Nothing typed here
// leaves the phone, and secret values aren't even kept.
import { agents as demoAgents, people as demoPeople, type PersonId } from '@/data';
import { hueOf, peep } from '@/hq/peeps';
import type { Action, Card, Catalog, CatalogItem, Input, Job, Opt, Settings, SRow } from '@/hq/settings';
import { changeDemo } from '@/store';

type Provider = { id: string; catalog: string; name: string; logo?: string; models: { id: string; label: string }[]; values: Record<string, unknown> };
type Tool = { id: string; catalog: string; name: string; logo?: string; access: 'all' | string[]; off?: boolean; values: Record<string, unknown> };
type Member = { key: string; name: string; emoji: string; role: string; instructions: string; model: string; heavy?: boolean; left?: boolean };
type Skill = { id: string; about: string; body: string; off?: boolean };

const secret = (key: string, label = 'API key'): Input => ({ key, label, type: 'secret' });
const PROVIDERS: { id: string; name: string; group: string; keyUrl?: string; inputs: Input[]; models: Provider['models'] }[] = [
  { id: 'anthropic', name: 'Anthropic API', group: 'Popular', keyUrl: 'https://platform.claude.com/settings/keys', inputs: [secret('ANTHROPIC_API_KEY')], models: [{ id: 'claude-opus-5-5', label: 'Opus 5.5' }, { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' }] },
  { id: 'openrouter', name: 'OpenRouter', group: 'Popular', keyUrl: 'https://openrouter.ai/keys', inputs: [secret('OPENROUTER_API_KEY'), { key: 'models', label: 'Models', type: 'list', suggest: ['z-ai/glm-5.4', 'moonshotai/kimi-k3.1-pro', 'deepseek/deepseek-v4.1-flash-1214'] }], models: [] },
  { id: 'kimi', name: 'Kimi', group: 'Popular', keyUrl: 'https://platform.kimi.ai/console/api-keys', inputs: [secret('KIMI_API_KEY')], models: [{ id: 'kimi-k3.1-pro', label: 'Kimi K3.1 Pro' }] },
  { id: 'bedrock', name: 'Amazon Bedrock', group: 'Cloud', inputs: [secret('AWS_BEARER_TOKEN_BEDROCK', 'Bedrock API key'), { key: 'region', label: 'Region', type: 'select', value: 'us-east-1', options: ['us-east-1', 'us-west-2', 'eu-central-1', 'ap-southeast-1'].map((x) => ({ value: x, label: x })) }], models: [] },
  { id: 'ollama', name: 'Ollama', group: 'Self-hosted', inputs: [{ key: 'base', label: 'Address', placeholder: 'http://192.168.1.20:11434', pattern: '^https?://.+', error: 'Start with http:// or https://' }, { key: 'models', label: 'Models', type: 'list', suggest: ['qwen3-coder', 'gpt-oss:20b'] }], models: [] },
  {
    id: 'custom',
    name: 'Custom',
    group: 'Custom',
    inputs: [
      { key: 'name', label: 'Name', max: 40 },
      { key: 'base', label: 'Base URL', placeholder: 'https://llm.example.com', pattern: '^https?://.+', error: 'Start with http:// or https://' },
      { key: 'header', label: 'Key goes in', type: 'select', value: 'ANTHROPIC_AUTH_TOKEN', options: [{ value: 'ANTHROPIC_AUTH_TOKEN', label: 'Authorization: Bearer' }, { value: 'ANTHROPIC_API_KEY', label: 'x-api-key' }] },
      { ...secret('CUSTOM_API_KEY'), optional: true },
      { key: 'models', label: 'Models', type: 'list' },
    ],
    models: [],
  },
];
const TOOLS: { id: string; name: string; group: string; keyUrl?: string; inputs: Input[] }[] = [
  { id: 'github', name: 'GitHub', group: 'Code', keyUrl: 'https://github.com/settings/personal-access-tokens/new', inputs: [secret('GITHUB_PERSONAL_ACCESS_TOKEN', 'Personal access token')] },
  { id: 'context7', name: 'Context7', group: 'Code', keyUrl: 'https://context7.com/dashboard', inputs: [{ ...secret('CONTEXT7_API_KEY'), optional: true }] },
  { id: 'vercel', name: 'Vercel', group: 'Code', keyUrl: 'https://vercel.com/account/settings/tokens', inputs: [secret('VERCEL_TOKEN', 'Token')] },
  { id: 'figma', name: 'Figma', group: 'Design', keyUrl: 'https://www.figma.com/settings', inputs: [secret('FIGMA_TOKEN', 'Token')] },
  { id: 'penpot', name: 'Penpot', group: 'Design', inputs: [{ key: 'url', label: 'Address', placeholder: 'https://design.penpot.app', pattern: '^https?://.+', error: 'Start with http:// or https://' }, secret('PENPOT_TOKEN', 'Token')] },
  { id: 'playwright', name: 'Playwright', group: 'Web', inputs: [] },
  { id: 'metabase', name: 'Metabase', group: 'Data', inputs: [{ key: 'url', label: 'Address', placeholder: 'https://metabase.example.com', pattern: '^https?://.+', error: 'Start with http:// or https://' }, secret('METABASE_API_KEY')] },
  {
    id: 'custom',
    name: 'Custom',
    group: 'Custom',
    inputs: [
      { key: 'name', label: 'Name', max: 40 },
      { key: 'type', label: 'Connect with', type: 'select', value: 'http', options: [{ value: 'http', label: 'Web address' }, { value: 'stdio', label: 'Command' }] },
      { key: 'url', label: 'Address', placeholder: 'https://mcp.example.com/mcp', pattern: '^https?://.+', error: 'Start with http:// or https://', when: { key: 'type', is: 'http' } },
      { ...secret('CUSTOM_TOOL_KEY'), optional: true, when: { key: 'type', is: 'http' } },
      { key: 'headers', label: 'Headers', type: 'pairs', optional: true, when: { key: 'type', is: 'http' } },
      { key: 'command', label: 'Command', placeholder: 'bunx @example/mcp@1.0.0', when: { key: 'type', is: 'stdio' } },
      { key: 'env', label: 'Environment', type: 'pairs', optional: true, when: { key: 'type', is: 'stdio' } },
    ],
  },
];
const ROLES = [
  { id: 'researcher', name: 'Researcher', emoji: '🔎', role: 'Finds out what others already know.', instructions: '- Start with the question that has to be answered.\n- Say where each fact comes from.' },
  { id: 'writer', name: 'Writer', emoji: '✍️', role: 'Docs, release notes and copy.', instructions: '- Write for someone who has never seen the product.\n- Short sentences, plain words.' },
  { id: 'security', name: 'Security', emoji: '🛡️', role: 'Reviews changes for security.', instructions: '- Read the diff first.\n- Report what can go wrong, and how to fix it.' },
  { id: 'data', name: 'Data Analyst', emoji: '📊', role: 'Turns numbers into answers.', instructions: '- Check the data before you trust it.' },
  { id: 'support', name: 'Support', emoji: '💬', role: 'Answers customers.', instructions: '- Answer the question that was asked.' },
];
const SERVICES = [
  { id: 'elevenlabs', name: 'ElevenLabs', secret: 'ELEVENLABS_API_KEY', keyUrl: 'https://elevenlabs.io/app/settings/api-keys' },
  { id: 'openai', name: 'OpenAI', secret: 'OPENAI_API_KEY', keyUrl: 'https://platform.openai.com/api-keys' },
];
const EMOJI: Record<string, string> = { manager: '🧭', ceo: '🎯', designer: '🎨', frontend: '🖥️', backend: '⚙️', devops: '🚀', qa: '🧪' };

const MODEL: Record<string, string> = { manager: 'opus', ceo: 'opus', devops: 'haiku', qa: 'haiku' };

// ---------- what's saved, until the app closes ----------
let company = 'Kite Labs';
let owner = 'Sam';
let rate = 1;
let lead = 'ceo';
let language = 'English';
let paused = false;
let discord: string | null = null;
let github: string | null = 'kitelabs-bot';
const runtime: Record<string, string | number> = {};
const secrets = new Set(['GITHUB_PERSONAL_ACCESS_TOKEN', 'OPENROUTER_API_KEY']);
let providers: Provider[] = [{ id: 'openrouter', catalog: 'openrouter', name: 'OpenRouter', logo: 'openrouter', models: [{ id: 'z-ai/glm-5.4', label: 'GLM-5.4' }], values: { models: ['z-ai/glm-5.4'] } }];
let tools: Tool[] = [
  { id: 'github', catalog: 'github', name: 'GitHub', logo: 'github', access: 'all', values: {} },
  { id: 'figma', catalog: 'figma', name: 'Figma', logo: 'figma', access: ['designer', 'frontend'], values: {} },
  { id: 'playwright', catalog: 'playwright', name: 'Playwright', logo: 'playwright', access: ['qa'], values: {} },
];
let skills: Skill[] = [
  { id: 'release-notes', about: 'When a version ships', body: '# Release notes\n\nOne line per change, newest first.' },
  { id: 'accessibility-check', about: 'Before a screen is done', body: '# Accessibility\n\nContrast, focus order, labels.' },
];
let members: Member[] = demoAgents.map((k) => ({ key: k, name: demoPeople[k].name, emoji: EMOJI[k] ?? '🙂', role: demoPeople[k].role, instructions: demoPeople[k].about, model: MODEL[k] ?? '' }));
let done: Job[] = [];

// ---------- the sections ----------
const names = (keys: string[]) => keys.map((k) => members.find((m) => m.key === k)?.name ?? k).join(', ');
// Whose model it is, for its logo; the provider only passes it on.
const MAKER: Record<string, string> = { 'z-ai': 'zai', moonshotai: 'kimi', deepseek: 'deepseek', qwen: 'qwen' };
const NAMES: Record<string, string> = { opus: 'Opus 5.5', sonnet: 'Sonnet 5.5', haiku: 'Haiku 5.5' };
const models = (): Opt[] => [
  { value: '', label: `Default (${NAMES[String(runtime.defaultModel || 'sonnet')] ?? 'Sonnet 5.5'})`, logo: 'claude' },
  ...Object.keys(NAMES).map((m) => ({ value: m, label: NAMES[m], logo: 'claude', group: 'Claude Code' })),
  ...providers.flatMap((p) => p.models.map((m) => ({ value: `${p.id}/${m.id}`, label: m.label, logo: MAKER[m.id.split('/')[0]] ?? p.logo, icon: 'server', group: p.name }))),
];
const filled = (inputs: Input[], values: Record<string, unknown>) => inputs.map((i) => (i.type === 'secret' ? { ...i, set: secrets.has(i.key) } : i.key in values ? { ...i, value: values[i.key] } : i));
const key = (url?: string) => (url ? { link: { label: 'Get a key', href: url } } : {});

// The same forms as the server's own (hq/settings.mjs).
const memberInputs = (m?: Partial<Member>): Input[] => {
  const open = tools.filter((t) => t.access !== 'all');
  return [
    { key: 'name', label: 'Name', value: m?.name ?? '', max: 40, pattern: '^[^@#:`<>*_]+$', error: "A name can't have @ # : ` < > * or _ in it." },
    { key: 'emoji', label: 'Emoji', type: 'emoji', optional: true, value: m?.emoji ?? '🙂' },
    { key: 'role', label: 'Role', type: 'multiline', value: m?.role ?? '', max: 500 },
    { key: 'instructions', label: 'Instructions', type: 'multiline', optional: true, value: m?.instructions ?? '' },
    { key: 'model', label: 'Model', type: 'select', optional: true, value: m?.model ?? '', options: models() },
    ...(open.length ? [{ key: 'tools', label: 'Tools', type: 'list' as const, optional: true, value: open.filter((t) => m?.key && t.access.includes(m.key)).map((t) => t.id), suggest: open.map((t) => t.id), options: open.map((t) => ({ value: t.id, label: t.name, logo: t.logo ?? 'mcp' })), only: true }] : []),
    { key: 'heavy', label: 'Reserve more memory', type: 'toggle', value: !!m?.heavy },
  ];
};
const skillInputs = (s?: Skill): Input[] => [
  { key: 'name', label: 'Name', value: s?.id ?? '', max: 60, placeholder: 'release-notes' },
  { key: 'about', label: 'When to use it', value: s?.about ?? '', max: 1000, placeholder: 'Use when writing release notes' },
  { key: 'body', label: 'Instructions', type: 'multiline', value: s?.body ?? '' },
];
const newSkill = (): Input[] => [
  { key: 'from', label: 'From', type: 'select', value: 'write', options: [{ value: 'write', label: 'Write it here', icon: 'pencil' }, { value: 'github', label: 'GitHub link', logo: 'github' }] },
  ...skillInputs().map((i) => ({ ...i, when: { key: 'from', is: 'write' } })),
  { key: 'url', label: 'GitHub link', max: 300, placeholder: 'https://github.com/owner/repo', pattern: '^https://github\\.com/[\\w.-]+/[\\w.-]+(/(tree|blob)/[^\\s?#]+)?/?$', error: 'Paste a link to a GitHub repository or one of its folders.', when: { key: 'from', is: 'github' } },
];

function catalogs(): Record<string, Catalog> {
  const group = (items: (CatalogItem & { group: string })[]) => [...new Set(items.map((i) => i.group))].map((title) => ({ title, items: items.filter((i) => i.group === title).map(({ group: _, ...i }) => i) }));
  return {
    providers: {
      title: 'Add provider',
      groups: group(PROVIDERS.map((p) => ({ group: p.group, id: p.id, label: p.name, logo: p.id === 'custom' ? undefined : p.id, icon: 'cpu', added: providers.some((x) => x.id === p.id), action: { title: p.id === 'custom' ? 'Add a provider' : `Add ${p.name}`, submit: 'Add', op: 'provider.add', args: { catalog: p.id }, inputs: filled(p.inputs, {}), ...key(p.keyUrl) } }))),
    },
    tools: {
      title: 'Add tool',
      groups: group(
        TOOLS.map((t) => ({ group: t.group, id: t.id, label: t.name, logo: t.id === 'custom' ? 'mcp' : t.id, added: tools.some((x) => x.id === t.id), action: { title: t.id === 'custom' ? 'Add a tool' : `Add ${t.name}`, submit: 'Add', op: 'tool.add', args: { catalog: t.id }, inputs: [...filled(t.inputs, {}), { key: 'access', label: 'Who can use it', type: 'people' as const, value: 'all' }], ...key(t.keyUrl) } })),
      ),
    },
    roles: {
      title: 'Hire',
      groups: [
        { title: 'Roles', items: ROLES.map((r) => ({ id: r.id, label: r.name, emoji: r.emoji, action: { title: `Hire ${r.name}`, submit: 'Hire', op: 'member.add', args: {}, inputs: memberInputs(r) } })) },
        { title: 'Custom', items: [{ id: 'custom', label: 'Custom', emoji: '🙂', action: { title: 'Hire someone', submit: 'Hire', op: 'member.add', args: {}, inputs: memberInputs() } }] },
      ],
    },
    services: {
      title: 'Add service',
      groups: [{ title: 'Voice', items: SERVICES.map((s) => ({ id: s.id, label: s.name, logo: s.id, added: secrets.has(s.secret), action: { title: s.name, submit: 'Add', op: 'secret.set', args: { name: s.secret }, inputs: [{ key: 'value', label: 'API key', type: 'secret' as const, set: false }], ...key(s.keyUrl) } })) }],
    },
  };
}

const LANGUAGES = ['Arabic', 'Chinese', 'Dutch', 'English', 'French', 'German', 'Hindi', 'Indonesian', 'Japanese', 'Korean', 'Portuguese', 'Spanish'];
const DISCORD = (label: string): Action => ({ label, title: 'Connect Discord', submit: 'Connect', op: 'discord.connect', args: {}, inputs: [{ key: 'token', label: 'Bot token', type: 'secret' }, { key: 'guild', label: 'Server ID', placeholder: '1234567890123456789', pattern: '^\\d{15,25}$', error: 'A server ID is a long number: right-click the server in Discord, then Copy Server ID.' }], link: { label: 'Create a bot', href: 'https://discord.com/developers/applications' } });
const GITHUB = (label: string): Action => ({ label, title: 'Connect GitHub', submit: 'Connect', op: 'github.connect', args: {}, inputs: [secret('token', 'Personal access token')], link: { label: 'Create a token', href: 'https://github.com/settings/tokens/new?scopes=repo,read:org,workflow&description=Chatforce' } });

function sections(): Record<string, Card[]> {
  const team = members.filter((m) => !m.left);
  const left = members.filter((m) => m.left);
  const test = (op: string, id: string): Action => ({ label: 'Test', op, args: { id } });
  const select = (id: string, label: string, value: string, extra: Partial<SRow>): SRow => ({ kind: 'select', id, label, value, options: models(), empty: null, ...extra });
  const num = (field: string, label: string, def: number, min: number, max: number, unit = ''): SRow => ({ kind: 'number', id: field, label, value: runtime[field] ?? def, def, min, max, step: 1, unit, op: 'runtime.set', args: { field } });
  return {
    general: [
      {
        title: 'Your company',
        rows: [
          { kind: 'text', id: 'company', label: 'Company name', value: company, max: 40, op: 'company.set', args: { field: 'name' } },
          { kind: 'text', id: 'owner', label: 'Your name', value: owner, max: 40, op: 'company.set', args: { field: 'owner' } },
        ],
      },
      { title: 'At a glance', rows: [{ kind: 'info', label: 'Team', value: `${team.length} agents` }, { kind: 'info', label: 'Active projects', value: '3' }, { kind: 'info', label: 'Agent server', value: 'Connected', tone: 'ok' }] },
    ],
    voice: [
      {
        title: 'Speak Message',
        rows: [
          { kind: 'select', id: 'speak', label: 'Engine', value: 'device', options: [{ value: 'device', label: 'This device', icon: 'monitor' }, ...SERVICES.map((s) => ({ value: s.id, logo: s.id, label: s.name, off: true, hint: secrets.has(s.secret) ? 'Not in the demo' : `No ${s.secret}` }))], op: 'hq.set', args: { field: 'speak.engine' } },
          { kind: 'number', id: 'rate', label: 'Speed', value: rate, min: 0.7, max: 1.5, step: 0.05, unit: '×', def: 1, op: 'hq.set', args: { field: 'speak.rate' } },
          { kind: 'button', label: 'Hear a sample', button: 'Play', client: 'speak-sample' },
        ],
      },
    ],
    team: [
      {
        title: 'Company',
        rows: [
          { kind: 'select', id: 'lead', label: 'Lead', value: lead, options: team.map((m) => ({ value: m.key, label: m.name, avatar: m.key })), op: 'company.set', args: { field: 'lead' } },
          { kind: 'select', id: 'language', label: 'The team writes in', value: language, options: LANGUAGES.map((x) => ({ value: x, label: x })), op: 'company.set', args: { field: 'language' } },
        ],
      },
      {
        title: 'Members',
        count: team.length,
        button: { label: 'Hire', catalog: 'roles' },
        rows: [...team].sort((a, b) => Number(b.key === lead) - Number(a.key === lead)).map((m): SRow => {
          const on = models().find((o) => o.value === (m.model || String(runtime.defaultModel || 'sonnet')));
          return {
            kind: 'item',
            id: m.key,
            avatar: m.key,
            label: m.name,
            badge: m.key === lead ? 'Lead' : null,
            value: on?.label ?? 'Sonnet 5.5',
            valueLogo: on?.logo,
            actions: [
              { label: 'Edit', title: `Edit ${m.name}`, op: 'member.edit', args: { key: m.key }, inputs: memberInputs(m) },
              ...(m.key === lead || m.key === 'manager' ? [] : [{ label: 'Remove', op: 'member.remove', args: { key: m.key }, danger: true, confirm: `Remove ${m.name} from the team? Their history stays, and you can bring them back.` }]),
            ],
          };
        }),
      },
      ...(left.length ? [{ title: 'Removed', rows: left.map((m) => ({ kind: 'item' as const, id: m.key, avatar: m.key, label: m.name, status: 'off' as const, actions: [{ label: 'Restore', op: 'member.restore', args: { key: m.key } }] })) }] : []),
    ],
    providers: [
      {
        title: 'Model providers',
        button: { label: 'Add provider', catalog: 'providers' },
        rows: [
          { kind: 'item', logo: 'claude', label: 'Claude Code', detail: 'Signed in', status: 'ok' },
          ...providers.map((p): SRow => {
            const c = PROVIDERS.find((x) => x.id === p.catalog)!;
            return {
              kind: 'item',
              id: p.id,
              logo: p.logo,
              icon: 'cpu',
              label: p.name,
              detail: `${p.models.length} ${p.models.length === 1 ? 'model' : 'models'}`,
              status: 'ok',
              actions: [test('provider.test', p.id), { label: 'Edit', title: `Edit ${p.name}`, op: 'provider.edit', args: { id: p.id }, inputs: filled(c.inputs, { name: p.name, ...p.values }), ...key(c.keyUrl) }, { label: 'Remove', op: 'provider.delete', args: { id: p.id }, danger: true, confirm: `Remove ${p.name}? Members on its models go back to the default.` }],
            };
          }),
        ],
      },
      {
        title: 'Voice services',
        button: { label: 'Add service', catalog: 'services' },
        empty: 'None yet',
        rows: SERVICES.filter((s) => secrets.has(s.secret)).map((s) => ({ kind: 'item', id: s.secret, logo: s.id, icon: 'key', label: s.name, status: 'ok', actions: [{ label: 'Replace key', title: s.name, op: 'secret.set', args: { name: s.secret }, inputs: [secret('value')] }, { label: 'Remove', op: 'secret.delete', args: { name: s.secret }, danger: true, confirm: `Remove the ${s.name} key? Whatever uses it stops working.` }] })),
      },
    ],
    models: [
      { title: 'Defaults', rows: [select('defaultModel', 'Default model', String(runtime.defaultModel ?? ''), { op: 'runtime.set', args: { field: 'defaultModel' } }), select('lightModel', 'Light runs', String(runtime.lightModel ?? 'haiku'), { op: 'runtime.set', args: { field: 'lightModel' } })] },
      { title: 'Per member', rows: team.map((m) => select(m.key, m.name, m.model, { avatar: m.key, op: 'model.member', args: { key: m.key }, valueKey: 'model' })) },
    ],
    runs: [
      { title: 'Brakes', rows: [{ kind: 'toggle', id: 'paused', label: 'Pause new runs', value: paused, op: paused ? 'runs.resume' : 'runs.pause', args: {} }] },
      { title: 'Limits', rows: [num('maxParallel', 'Runs at once', 3, 1, 10), num('runTimeoutMin', 'Longest run', 60, 10, 240, 'min'), num('projectWakes', 'Wake-ups per project', 200, 10, 1000)] },
    ],
    tools: [
      {
        title: 'Connected tools',
        button: { label: 'Add tool', catalog: 'tools' },
        empty: 'None yet',
        rows: tools.map((t): SRow => {
          const c = TOOLS.find((x) => x.id === t.catalog)!;
          return {
            kind: 'toggle',
            id: t.id,
            logo: t.logo ?? 'mcp',
            label: t.name,
            detail: t.access === 'all' ? 'Everyone' : t.access.length ? names(t.access) : 'Nobody',
            status: t.off ? 'off' : 'ok',
            value: !t.off,
            op: 'tool.toggle',
            args: { id: t.id },
            valueKey: 'on',
            actions: [
              test('tool.test', t.id),
              ...(c.inputs.length ? [{ label: 'Edit', title: `Edit ${t.name}`, op: 'tool.edit', args: { id: t.id }, inputs: filled(c.inputs, { name: t.name, ...t.values }), ...key(c.keyUrl) }] : []),
              { label: 'Access', title: t.name, op: 'tool.access', args: { id: t.id }, inputs: [{ key: 'access', label: 'Who can use it', type: 'people', value: t.access }] },
              { label: 'Remove', op: 'tool.delete', args: { id: t.id }, danger: true, confirm: `Remove ${t.name}? Whoever uses it loses it.` },
            ],
          };
        }),
      },
      {
        title: 'Skills',
        button: { label: 'Add skill', title: 'Add a skill', submit: 'Add', op: 'skill.add', args: {}, inputs: newSkill() },
        empty: 'None yet',
        rows: skills.map((s) => ({
          kind: 'toggle',
          id: `skill.${s.id}`,
          icon: 'book',
          label: s.id,
          value: !s.off,
          op: 'skill.toggle',
          args: { id: s.id },
          valueKey: 'on',
          actions: [{ label: 'Edit', title: `Edit ${s.id}`, op: 'skill.edit', args: { id: s.id }, inputs: skillInputs(s) }, { label: 'Delete', op: 'skill.delete', args: { id: s.id }, danger: true, confirm: `Delete ${s.id}?` }],
        })),
      },
    ],
    connections: [
      {
        title: null,
        rows: [
          discord
            ? { kind: 'item', id: 'discord', logo: 'discord', label: discord, detail: 'Connected as chatforce-bot', status: 'ok', actions: [DISCORD('Replace token'), { label: 'Disconnect', op: 'discord.disconnect', args: {}, danger: true, confirm: 'Disconnect Discord? Chatforce keeps working without it.' }] }
            : { kind: 'item', id: 'discord', logo: 'discord', label: 'Discord', status: 'off', detail: 'Not connected', actions: [DISCORD('Connect')] },
          github
            ? { kind: 'item', id: 'gh', logo: 'github', label: `@${github}`, detail: 'Connected', status: 'ok', actions: [GITHUB('Replace token'), { label: 'Disconnect', op: 'secret.delete', args: { name: 'GITHUB_PERSONAL_ACCESS_TOKEN' }, danger: true, confirm: "Disconnect GitHub? Agents can't read or push repositories until you connect it again." }] }
            : { kind: 'item', id: 'gh', logo: 'github', label: 'GitHub', detail: 'Not connected', status: 'off', actions: [GITHUB('Connect')] },
        ],
      },
    ],
    secrets: [
      { title: null, button: { label: 'Add secret', title: 'Add secret', op: 'secret.set', args: {}, inputs: [{ key: 'name', label: 'Name', placeholder: 'STRIPE_API_KEY', pattern: '^[A-Z][A-Z0-9_]{1,63}$', error: 'Capital letters, digits and _' }, { key: 'value', label: 'Value', type: 'secret' }] }, rows: [] },
      { title: 'Saved', count: secrets.size, rows: [...secrets].sort().map((n) => ({ kind: 'item', id: n, icon: 'key', label: n, mono: true, actions: [{ label: 'Replace', title: n, op: 'secret.set', args: { name: n }, inputs: [secret('value', 'Value')] }, { label: 'Delete', op: 'secret.delete', args: { name: n }, danger: true, confirm: `Delete ${n}?` }] })) },
    ],
    about: [{ title: 'Chatforce', rows: [{ kind: 'client', label: 'This app' }, { kind: 'info', logo: 'claude', label: 'Claude Code', value: 'Demo' }] }],
  };
}

const nav: Settings['nav'] = [
  { heading: 'Preferences', hidden: true, items: [{ id: 'general', title: 'General', icon: 'gear' }, { id: 'voice', title: 'Voice', icon: 'mic' }] },
  { heading: 'Agents', hidden: false, items: [{ id: 'team', title: 'Team', icon: 'users' }, { id: 'providers', title: 'Providers', icon: 'cpu' }, { id: 'models', title: 'Models', icon: 'sparkle' }, { id: 'runs', title: 'Runs', icon: 'play' }, { id: 'tools', title: 'Tools', icon: 'wrench' }] },
  { heading: 'Connections', hidden: false, items: [{ id: 'connections', title: 'Discord & GitHub', icon: 'plug' }, { id: 'secrets', title: 'Secrets', icon: 'key' }] },
  { heading: 'System', hidden: false, items: [{ id: 'about', title: 'About', icon: 'info' }] },
];

// ---------- changes ----------
const str = (v: unknown) => String(v ?? '').trim();
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'new';
const list = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const keep = (inputs: Input[], a: Record<string, unknown>) => {
  for (const i of inputs) if (i.type === 'secret' && str(a[i.key])) secrets.add(i.key);
  return Object.fromEntries(inputs.filter((i) => i.type !== 'secret' && i.key in a).map((i) => [i.key, a[i.key]]));
};

// The people you see on Team and in chats follow the changes made here.
function show(m: Member) {
  changeDemo((w) => ({
    ...w,
    people: { ...w.people, [m.key]: { ...(w.people[m.key] ?? { id: m.key, handle: m.key, color: hueOf(m.key), avatar: peep(m.key), parent: 'ceo' }), name: m.name, role: m.role, about: m.role, model: m.model ? (models().find((o) => o.value === m.model)?.label ?? m.model) : (w.people[m.key]?.model ?? 'Sonnet 5.5'), gone: m.left || undefined } },
    agents: m.left ? w.agents.filter((a) => a !== m.key) : [...new Set<PersonId>([...w.agents, m.key])],
  }));
}

// Someone's tools are kept with the tool: who may use it.
const lend = (k: string, got: unknown) => {
  const on = list(got);
  tools = tools.map((t) => (t.access === 'all' ? t : { ...t, access: on.includes(t.id) ? [...new Set([...t.access, k])] : t.access.filter((x) => x !== k) }));
};

const OPS: Record<string, (a: Record<string, unknown>) => string> = {
  'hq.set': (a) => {
    if (a.field === 'speak.rate') rate = Number(a.value ?? 1);
    return 'Saved.';
  },
  'company.set': (a) => {
    if (!str(a.value)) throw new Error('Give it a name.');
    if (a.field === 'owner') {
      owner = str(a.value);
      changeDemo((w) => ({ ...w, people: { ...w.people, owner: { ...w.people.owner, name: owner } } }));
    } else if (a.field === 'lead') lead = str(a.value);
    else if (a.field === 'language') language = str(a.value);
    else {
      company = str(a.value);
      changeDemo((w) => ({ ...w, company, workspaces: w.workspaces.map((x) => ({ ...x, name: company })) }));
    }
    return 'Saved.';
  },
  'provider.add': (a) => {
    const c = PROVIDERS.find((x) => x.id === a.catalog)!;
    const name = str(a.name) || c.name;
    const id = c.id === 'custom' ? slug(name) : c.id;
    const values = keep(c.inputs, a);
    providers = [...providers.filter((p) => p.id !== id), { id, catalog: c.id, name, logo: c.id === 'custom' ? undefined : c.id, values, models: 'models' in values ? list(values.models).map((m) => ({ id: m, label: m })) : c.models }];
    return `${name} added.`;
  },
  'provider.edit': (a) => {
    providers = providers.map((p) => {
      if (p.id !== a.id) return p;
      const values = keep(PROVIDERS.find((x) => x.id === p.catalog)!.inputs, a);
      return { ...p, name: str(a.name) || p.name, values, models: 'models' in values ? list(values.models).map((m) => ({ id: m, label: p.models.find((x) => x.id === m)?.label ?? m })) : p.models };
    });
    return 'Saved.';
  },
  'provider.delete': (a) => ((providers = providers.filter((p) => p.id !== a.id)), 'Removed.'),
  'provider.test': () => 'Works, 230 ms',
  'tool.add': (a) => {
    const c = TOOLS.find((x) => x.id === a.catalog)!;
    const name = str(a.name) || c.name;
    const id = c.id === 'custom' ? slug(name) : c.id;
    tools = [...tools.filter((t) => t.id !== id), { id, catalog: c.id, name, logo: c.id === 'custom' ? undefined : c.id, values: keep(c.inputs, a), access: a.access === 'all' || a.access == null ? 'all' : list(a.access) }];
    return `${name} added.`;
  },
  'tool.edit': (a) => {
    tools = tools.map((t) => (t.id === a.id ? { ...t, name: str(a.name) || t.name, values: keep(TOOLS.find((x) => x.id === t.catalog)!.inputs, a) } : t));
    return 'Saved.';
  },
  'tool.toggle': (a) => ((tools = tools.map((t) => (t.id === a.id ? { ...t, off: !a.on } : t))), a.on ? 'Turned on.' : 'Turned off.'),
  'tool.delete': (a) => ((tools = tools.filter((t) => t.id !== a.id)), 'Removed.'),
  'tool.access': (a) => ((tools = tools.map((t) => (t.id === a.id ? { ...t, access: a.access === 'all' ? 'all' : list(a.access) } : t))), 'Saved.'),
  'tool.test': () => 'Works, 26 tools',
  'skill.add': (a) => {
    const id = slug(a.from === 'github' ? (str(a.url).split('/').filter(Boolean).at(-1) ?? 'skill') : str(a.name));
    if (skills.some((s) => s.id === id)) throw new Error(`There's already a skill called ${id}.`);
    skills = [{ id, about: str(a.about), body: String(a.body ?? '') }, ...skills];
    return `${id} added.`;
  },
  'skill.edit': (a) => {
    skills = skills.map((s) => (s.id === a.id ? { ...s, id: slug(str(a.name)), about: str(a.about), body: String(a.body ?? '') } : s));
    return 'Saved.';
  },
  'skill.toggle': (a) => ((skills = skills.map((s) => (s.id === a.id ? { ...s, off: !a.on } : s))), a.on ? 'Turned on.' : 'Turned off.'),
  'skill.delete': (a) => ((skills = skills.filter((s) => s.id !== a.id)), 'Deleted.'),
  'member.add': (a) => {
    const name = str(a.name);
    if (members.some((m) => !m.left && m.name.toLowerCase() === name.toLowerCase())) throw new Error(`There's already a ${name} on the team.`);
    let k = slug(name);
    while (members.some((m) => m.key === k)) k += '-2';
    const m: Member = { key: k, name, emoji: str(a.emoji), role: str(a.role), instructions: String(a.instructions ?? ''), model: str(a.model), heavy: !!a.heavy };
    members = [...members, m];
    show(m);
    lend(k, a.tools);
    return `${name} joined the team.`;
  },
  'member.edit': (a) => {
    members = members.map((m) => (m.key === a.key ? { ...m, name: str(a.name), emoji: str(a.emoji), role: str(a.role), instructions: String(a.instructions ?? ''), model: str(a.model), heavy: !!a.heavy } : m));
    show(members.find((m) => m.key === a.key)!);
    lend(str(a.key), a.tools);
    return 'Saved.';
  },
  'member.remove': (a) => {
    members = members.map((m) => (m.key === a.key ? { ...m, left: true } : m));
    show(members.find((m) => m.key === a.key)!);
    return 'Removed from the team.';
  },
  'member.restore': (a) => {
    members = members.map((m) => (m.key === a.key ? { ...m, left: false } : m));
    show(members.find((m) => m.key === a.key)!);
    return 'Back on the team.';
  },
  'model.member': (a) => {
    members = members.map((m) => (m.key === a.key ? { ...m, model: str(a.model) } : m));
    show(members.find((m) => m.key === a.key)!);
    return 'Saved.';
  },
  'runtime.set': (a) => {
    if (a.value == null) delete runtime[str(a.field)];
    else runtime[str(a.field)] = a.value as string | number;
    return 'Saved.';
  },
  'runs.pause': () => ((paused = true), 'New runs are paused.'),
  'runs.resume': () => ((paused = false), 'Runs are back on.'),
  'secret.set': (a) => (secrets.add(str(a.name)), 'Saved.'),
  'secret.delete': (a) => {
    secrets.delete(str(a.name));
    if (a.name === 'GITHUB_PERSONAL_ACCESS_TOKEN') github = null;
    return 'Deleted.';
  },
  'discord.connect': () => ((discord = 'Kite Labs'), 'Discord is connected.'),
  'discord.disconnect': () => ((discord = null), 'Disconnected.'),
  'github.connect': () => (secrets.add('GITHUB_PERSONAL_ACCESS_TOKEN'), (github = 'kitelabs-bot'), 'GitHub is connected.'),
};
// What a real server saves itself; the rest goes to the agents and takes a moment, here as there.
const AT_ONCE = new Set(['hq.set', 'company.set']);

let version = 1;
let sent = 0;
let n = 0;
const waiting = new Map<string, { op: string; args: Record<string, unknown>; at: number }>();
export const demoServer = {
  async read() {
    for (const [id, w] of waiting) {
      if (Date.now() - w.at < 900) continue;
      waiting.delete(id);
      version++;
      try {
        done = [...done.slice(-11), { id, op: w.op, ok: true, message: OPS[w.op](w.args) }];
      } catch (e) {
        done = [...done.slice(-11), { id, op: w.op, ok: false, error: e instanceof Error ? e.message : String(e) }];
      }
    }
    const changed = sent !== version;
    sent = version;
    const data: Settings = { nav, sections: sections(), catalogs: catalogs(), agent: { connected: true, at: new Date().toISOString() }, jobs: { pending: [...waiting].map(([id, w]) => ({ id, op: w.op })), done }, hq: { speak: 'device', dictation: 'device' } };
    return { data, changed };
  },
  async send(op: string, args: Record<string, unknown>) {
    if (!OPS[op]) throw new Error("That isn't part of the demo.");
    version++;
    if (AT_ONCE.has(op)) return { ok: true, message: OPS[op](args) };
    const id = `demo-${++n}`;
    waiting.set(id, { op, args, at: Date.now() });
    return { ok: true, job: id };
  },
  forget() {
    sent = 0;
  },
};
