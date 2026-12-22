// The rules for server addresses and pairing links (src/hq/address.ts), tried on what people really type.
//   npm run check
import assert from 'node:assert/strict';

import { candidates, looksLikeCode, parsePair, tidyCode } from '../src/hq/address.ts';

const good = {
  'hq.example.com': ['https://hq.example.com'],
  ' https://HQ.Example.com/ ': ['https://hq.example.com'],
  'https://hq.example.com/#/commands': ['https://hq.example.com'],
  'hq.example.com:8443': ['https://hq.example.com:8443'],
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
for (const typed of ['http://hq.example.com', 'http://8.8.8.8', 'http://172.32.0.1', 'http://100.128.0.1']) assert.throws(() => candidates(typed), /has to be opened with https/, typed);
for (const typed of ['', 'ftp://x.com', 'https://', 'a b!c', '-bad.com', 'hq.example.com:99999']) assert.throws(() => candidates(typed), Error, typed);

assert.deepEqual(parsePair('chatforce://pair?u=https%3A%2F%2Fhq.example.com&c=AB12CD34'), { base: 'https://hq.example.com', code: 'AB12CD34' });
assert.deepEqual(parsePair('chatforce:///pair?c=ab12-cd34&u=nas:3000'), { base: 'http://nas:3000', code: 'AB12CD34' });
for (const link of ['https://example.com', 'chatforce://pair?u=hq.example.com', 'chatforce://pair?u=http://example.com&c=AB12CD34', 'chatforce://settings']) assert.equal(parsePair(link), null, link);

assert.equal(tidyCode(' ab12 cd34 '), 'AB12CD34');
assert.ok(looksLikeCode('ab12-cd34') && !looksLikeCode('correct horse'));
console.log('Addresses and links are fine.');
