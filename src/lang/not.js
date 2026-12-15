// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves" and "Evaluation"). A negated literal
// holds exactly when the literal it negates does not: its term is undefined, or it takes only the value false.
// Nothing binds inside a negation: the env that comes out is the env that went in, whatever variables the
// negated literal would have bound. An error the inner literal raises (a strict builtin error, a conflict)
// is OPA's error too and propagates; a non-strict builtin error is already undefined inside, so the negation
// of it holds.
//
// The explicit body form `not { … }` and the group `not (…)` (under `import future.keywords.not`) are the
// logic-ops leaf's constructs: this leaf hands those to its parser, with the renaming and safety its
// bodies need. A negated set, object, comprehension or parenthesised term is not a body, with or without
// the import: `not {1, 2}`, `not {"a": 1}`, `not {x | x := 1}` and `not (1) == 1` negate a term, and
// reading them as bodies is a parse error or worse. `not not expr` is a parse error, as in OPA.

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

// Whether this module enables the explicit body/group forms: an import of `future.keywords` (with or
// without `.not`) or of `rego.v2` among the parser's tokens.
function bodyEnabled(p) {
  const v = (p.tokens ?? []).map((tok) => tok.value);
  return v.some((tok, i) => tok === 'import' && v[i + 2] === '.'
    && ((v[i + 1] === 'future' && v[i + 3] === 'keywords') || (v[i + 1] === 'rego' && v[i + 3] === 'v2')));
}

const TERM_AFTER = new Set(['=', ':=', '==', '!=', '<', '>', '<=', '>=', '+', '-', '*', '/', '%', '.', '[', '(']);

// Whether the `{`/`(` at the parser stands for a term rather than a body/group: an empty pair, a top-level
// `,`/`:`/`|` inside braces (a set, object or comprehension), or an operator or suffix after the closing
// bracket (`not (1) == 1`, `not {1, 2} == {1, 2}`) makes it one. A body holds literals separated by
// newlines or `;`, never a top-level comma.
function termForm(p) {
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const open = p.peek();
  const stack = [pairs[open.value]];
  for (let i = p.pos + 1; i < p.tokens.length; i++) {
    const tok = p.tokens[i];
    if (pairs[tok.value] !== undefined) stack.push(pairs[tok.value]);
    else if (tok.value === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) {
        if (i === p.pos + 1) return true;
        const after = p.tokens[i + 1];
        return after !== undefined && TERM_AFTER.has(after.value);
      }
    } else if (stack.length === 1 && open.value === '{'
      && (tok.value === ',' || tok.value === ':' || tok.value === '|')) return true;
  }
  return true;
}

// `not` is already consumed. An enabled body/group goes to the logic-ops parser (the `logic` table's
// `not`); anything else is the plain literal that follows, marked negated. A body reading that fails to
// parse falls back to the plain literal: the term reading is the one OPA takes then.
function parseNot(p, start) {
  if ((p.at('{') || p.at('(')) && bodyEnabled(p) && !termForm(p)) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) {
      const mark = p.mark();
      try {
        return logicNot(p, null, start);
      } catch (err) {
        if (err?.code !== 'rego_parse_error') throw err;
        p.reset(mark);
      }
    }
  }
  const inner = plainLiteral(p, start);
  return { ...inner, negated: true, text: p.text(start) };
}

defineSyntax('literal', 'not', parseNot);
