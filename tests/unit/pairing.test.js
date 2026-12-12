import { test } from 'node:test';
import assert from 'node:assert/strict';
import { luhnDigit, newCode, checkCode, normalizeCode, codeFromHash, joinUrl, formatCode, peerIdFor } from '../../src/core/pairing.js';

test('luhn check digit matches the textbook example', () => {
  // 7992739871 → check digit 3 (the classic Luhn example)
  assert.equal(luhnDigit('7992739871'), '3');
});

test('new codes are six digits and always pass their own check', () => {
  for (let i = 0; i < 500; i++) {
    const c = newCode();
    assert.match(c, /^\d{6}$/);
    assert.equal(checkCode(c), 'ok');
  }
});

test('a single mistyped digit is always caught', () => {
  const code = newCode(() => 0.123);
  for (let pos = 0; pos < 6; pos++) {
    for (let d = 0; d <= 9; d++) {
      if (String(d) === code[pos]) continue;
      const typo = code.slice(0, pos) + d + code.slice(pos + 1);
      assert.equal(checkCode(typo), 'typo', `${typo} should be flagged`);
    }
  }
});

test('swapping two neighbouring digits is caught (except 0↔9, a known Luhn gap)', () => {
  const code = '483920';
  const body = code.slice(0, 5), good = body + luhnDigit(body);
  for (let i = 0; i < 5; i++) {
    const a = good[i], b = good[i + 1];
    if (a === b || (a + b === '09') || (a + b === '90')) continue;
    const swapped = good.slice(0, i) + b + a + good.slice(i + 2);
    assert.equal(checkCode(swapped), 'typo');
  }
});

test('partial and empty input are reported as such, not as typos', () => {
  assert.equal(checkCode(''), 'empty');
  assert.equal(checkCode('12'), 'partial');
  assert.equal(checkCode('12 3'), 'partial');
});

test('normalizeCode keeps digits only', () => {
  assert.equal(normalizeCode(' 12-34 56 78'), '123456');
  assert.equal(normalizeCode(null), '');
});

test('join links round-trip through the hash, and old links still work', () => {
  const url = joinUrl('https://example.com/backup-cam/?x=1#old', '123455');
  assert.equal(url, 'https://example.com/backup-cam/#join=123455');
  assert.equal(codeFromHash(new URL(url).hash), '123455');
  assert.equal(codeFromHash('#screen=654321'), '654321');
  assert.equal(codeFromHash('#nope'), null);
});

test('formatting and peer ids', () => {
  assert.equal(formatCode('123455'), '123 455');
  assert.equal(formatCode('12'), '12');
  assert.equal(peerIdFor('123455'), 'hp-backupcam-v2-123455');
});
