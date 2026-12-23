// Rules that are easy to get wrong, tried on real cases: server addresses and pairing links as people type them, versions.
//   npm run check
import assert from 'node:assert/strict';

import { candidates, looksLikeCode, parsePair, tidyCode } from '../src/hq/address.ts';
import { newer } from '../src/hq/version.ts';

const good = {
  'chat.example.com': ['https://chat.example.com'],
  ' https://Chat.Example.com/ ': ['https://chat.example.com'],
  'https://chat.example.com/#/commands': ['https://chat.example.com'],
  'chat.example.com:8443': ['https://chat.example.com:8443'],
  '192.168.1.5:3000': ['http://192.168.1.5:3000', 'https://192.168.1.5:3000'],
  'http://192.168.1.5:3000/': ['http://192.168.1.5:3000'],
  '100.100.1.1:3000': ['http://100.100.1.1:3000', 'https://100.100.1.1:3000'],
  'nas.local:3000': ['http://nas.local:3000', 'https://nas.local:3000'],
  nas: ['http://nas', 'https://nas'],
  '[fd00::1]:3000': ['http://[fd00::1]:3000', 'https://[fd00::1]:3000'],
  '8.8.8.8': ['https://8.8.8.8'],
};
for (const [typed, tries] of Object.entries(good)) assert.deepEqual(candidates(typed), tries, typed);

// Plain http goes to your own network and nowhere else.
for (const typed of ['http://chat.example.com', 'http://8.8.8.8', 'http://172.32.0.1', 'http://100.128.0.1']) assert.throws(() => candidates(typed), /has to be opened with https/, typed);
for (const typed of ['', 'ftp://x.com', 'https://', 'a b!c', '-bad.com', 'chat.example.com:99999']) assert.throws(() => candidates(typed), Error, typed);

assert.deepEqual(parsePair('chatforce://pair?u=https%3A%2F%2Fchat.example.com&c=AB12CD34'), { base: 'https://chat.example.com', code: 'AB12CD34' });
assert.deepEqual(parsePair('chatforce:///pair?c=ab12-cd34&u=nas:3000'), { base: 'http://nas:3000', code: 'AB12CD34' });
for (const link of ['https://example.com', 'chatforce://pair?u=chat.example.com', 'chatforce://pair?u=http://example.com&c=AB12CD34', 'chatforce://settings']) assert.equal(parsePair(link), null, link);

assert.equal(tidyCode(' ab12 cd34 '), 'AB12CD34');
assert.ok(looksLikeCode('ab12-cd34') && !looksLikeCode('correct horse'));
assert.ok(newer('1.0.10', '1.0.9') && newer('1.1.0', '1.0.99') && newer('1.0.1', '1.0'));
assert.ok(!newer('1.0.9', '1.0.10') && !newer('1.0.9', '1.0.9') && !newer('', '1.0.0'));
console.log('Addresses, links and versions are fine.');
