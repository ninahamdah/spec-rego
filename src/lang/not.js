// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves" and "Evaluation"). A negated literal
// holds exactly when the literal it negates does not: its term is undefined, or it takes only the value false.
// Nothing binds inside a negation: the env that comes out is the env that went in, whatever variables the
// negated literal would have bound. An error the inner literal raises (a strict builtin error, a conflict)
// is OPA's error too and propagates; a non-strict builtin error is already undefined inside, so the negation
// of it holds.
//
// The explicit body form `not { … }` and the group `not (…)` (under `import future.keywords.not`) are the
// logic-ops leaf's constructs: this leaf hands them to its parser, which also reads a negated set or term
// where the module does not enable them. `not not expr` is a Not over the inner negated literal, so the
// inner bindings still do not escape.

import { evalBody, evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// Whether `run()` yields at least one env. Stops at the first: a negation never needs the rest, and the
// inner evaluation may be long or endless past its first success.
function holds(run) {
  const it = run()[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  return any;
}

// The envs under which a negated literal holds: the incoming env, once, when the literal without its
// negation (or, for a Not body, the body) yields nothing.
function* evalNot(literal, env) {
  const inner = literal.kind === 'Not'
    ? () => evalBody(literal.body, env)
    : () => evalLiteral({ ...literal, negated: false }, env);
  if (!holds(inner)) yield env;
}

intercept('literal', 'Not', (literal, env) => evalNot(literal, env));
defineNode('Not', evalNot);

// One plain literal as the parser reads it (a term, `x in xs`, `a = b`, `a := b`), for the term after `not`.
function plainLiteral(p, start) {
  const term = tryCommaIn(p, p.parseTerm());
  if (!p.at('=') && !p.at(':=')) {
    return { kind: 'Expr', text: p.text(start), term, negated: false, with: [] };
  }
  const op = p.next();
  const args = [term, p.parseTerm()];
  const fn = makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY);
  const call = { kind: 'Call', text: p.text(start), fn, args, target: null, infix: op.value };
  return { kind: 'Expr', text: p.text(start), term: call, negated: false, with: [] };
}

// `not` is already consumed. `not { … }` and `not not …` are a Not literal over a body; anything else is
// the plain literal that follows, marked negated.
function parseNot(p, start) {
  if (p.at('{') || p.at('(')) {
    // `not { … }` / `not (…)` is the logic-ops leaf's explicit body or group where the
    // module enables it, and a negated set/object/term where it does not; its parser
    // (the `logic` table's `not`) reads both, with the renaming and safety its bodies
    // need. Reading the body here instead breaks variables bound inside it.
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, start);
  }
  if (p.peek().value === 'not' && p.peek().type === 'keyword') {
    const inner = p.parseLiteral();
    return { kind: 'Not', text: p.text(start), body: [inner], negated: true, with: [] };
  }
  const inner = plainLiteral(p, start);
  return { ...inner, negated: true, text: p.text(start) };
}

defineSyntax('literal', 'not', parseNot);
