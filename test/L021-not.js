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

test('explicit body, negated terms, and double negation', () => {
  const mod = (body) => [`package test\nimport future.keywords.not\np if { ${body} }`];
  const p = (body, extra = {}) => holds('data.test.p = x', { modules: mod(body), ...extra });
  assert.equal(p('not { input.a; input.b }', { input: '{"a":true}' }), true);
  assert.equal(p('not { input.a; input.b }', { input: '{"a":true,"b":true}' }), false);
  // Variables bound inside the body are the body's own: enumeration there decides it.
  assert.equal(p('not { x = [1, 2][_]; x == 2 }'), false);
  assert.equal(p('not { x = [1, 2][_]; x == 3 }'), true);
  assert.equal(p('not { some n in input.xs; n < 0 }', { input: '{"xs":[1,-1]}' }), false);
  // `not not expr` is a parse error, as in OPA.
  assert.throws(() => rego({ modules: [], query: 'not not true' }),
    (err) => err.code === 'rego_parse_error');
  // A negated set, object, comprehension or parenthesised term is not a body,
  // with or without the keyword import: each term is defined and truthy.
  assert.equal(holds('not {1, 2}'), false);
  assert.equal(p('not {1, 2}'), false);
  assert.equal(p('not {}'), false);
  assert.equal(p('not {"a": 1}'), false);
  assert.equal(p('not {x | x := 1}'), false);
  assert.equal(p('not {1, 2} == {1, 2}'), false);
  assert.equal(p('not (1) == 1'), false);
  assert.equal(p('not { false }'), true);
});

test('a strict builtin error inside a negation propagates', () => {
  assert.throws(() => rego({ modules: [], query: 'not 1 / 0 = 2', strict: true }),
    (err) => err.message === 'div: divide by zero');
});

test('a term operator after the bracket keeps the term reading', () => {
  const mod = (body) => [`package test\nimport future.keywords.not\np if { ${body} }`];
  const p = (body, extra = {}) => holds('data.test.p = x', { modules: mod(body), ...extra });
  // Every infix operator, the comma of `k, v in xs`, and an adjacent suffix continue the term.
  assert.equal(p('not {1} in [{1}]'), false);
  assert.equal(p('not (1) in [1]'), false);
  assert.equal(p('not {1} == {1}'), false);
  assert.equal(p('not {"a": 1}.a == 1'), false);
  assert.equal(p('not ({x | x := 1})'), false);
  // A string holding a bracket or an operator inside a body is a string, not syntax.
  assert.equal(p('not { x := ","; x == "," }'), false);
  assert.equal(p('not { x := "}"; x != "" }'), false);
  assert.equal(p('not { x := "("; x == ";" }'), true);
  // A `some` declaration inside the braces is a body literal, not a set element.
  assert.equal(p('not { some k, v in {"a": 1}; v == 1 }'), false);
  assert.equal(p('not { some k, v in {"a": 1}; v == 2 }'), true);
  // A partial keyword import enables no body form.
  const partial = (body) => [`package test\nimport future.keywords.in\np if { ${body} }`];
  assert.equal(holds('data.test.p = x', { modules: partial('not { false }') }), false);
  assert.equal(holds('data.test.p = x', { modules: partial('not {1} in [{1}]') }), false);
});
