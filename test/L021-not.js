// L021-not: negation, undefined as true (OPA v1.23.0 semantics).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const holds = (query, extra = {}) => rego({ modules: [], query, ...extra }) !== '[]';

test('undefined and false negate to true, defined values do not', () => {
  assert.equal(holds('not false'), true);
  assert.equal(holds('not true'), false);
  assert.equal(holds('not data.x.y'), true);
  assert.equal(holds('not 1 = 2'), true);
  assert.equal(holds('not 1 = 1'), false);
  assert.equal(holds('not input.a', { input: '{"a":true}' }), false);
  assert.equal(holds('not input.b', { input: '{"a":true}' }), true);
});

test('bound variables are read inside, nothing binds out of a negation', () => {
  assert.equal(holds('x := 1; not x = 2'), true);
  assert.equal(holds('x := 1; not x = 1'), false);
  assert.throws(() => rego({ modules: [], query: 'not x = 1' }),
    (err) => err.code === 'rego_unsafe_var_error');
  assert.throws(() => rego({ modules: [], query: 'not x := 1' }),
    (err) => err.message === 'cannot assign vars inside negated expression');
});

test('explicit body and double negation', () => {
  assert.equal(holds('not { input.a; input.b }', { input: '{"a":true}' }), true);
  assert.equal(holds('not { input.a; input.b }', { input: '{"a":true,"b":true}' }), false);
  assert.equal(holds('not not true'), true);
  assert.equal(holds('not not false'), false);
});

test('a strict builtin error inside a negation propagates', () => {
  assert.throws(() => rego({ modules: [], query: 'not 1 / 0 = 2', strict: true }),
    (err) => err.message === 'div: divide by zero');
});
