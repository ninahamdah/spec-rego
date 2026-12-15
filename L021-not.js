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
  const mod = (body) => [`package test\nimport future.keywords.not\np if { ${body} }`];
  const p = (body, extra = {}) => holds('data.test.p = x', { modules: mod(body), ...extra });
  assert.equal(p('not { input.a; input.b }', { input: '{"a":true}' }), true);
  assert.equal(p('not { input.a; input.b }', { input: '{"a":true,"b":true}' }), false);
  // Variables bound inside the body are the body's own: enumeration there decides it.
  assert.equal(p('not { x = [1, 2][_]; x == 2 }'), false);
  assert.equal(p('not { x = [1, 2][_]; x == 3 }'), true);
  assert.equal(p('not { some n in input.xs; n < 0 }', { input: '{"xs":[1,-1]}' }), false);
  assert.equal(holds('not not true'), true);
  assert.equal(holds('not not false'), false);
  // Without the keyword import, `not {1, 2}` negates a set term, not a body.
  assert.equal(holds('not {1, 2}'), false);
});

test('a strict builtin error inside a negation propagates', () => {
  assert.throws(() => rego({ modules: [], query: 'not 1 / 0 = 2', strict: true }),
    (err) => err.message === 'div: divide by zero');
});
