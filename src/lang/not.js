// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves" and "Evaluation"). A negated literal
// holds exactly when the literal it negates does not: its term is undefined, or it takes only the value false.
// Nothing binds inside a negation: the env that comes out is the env that went in, whatever variables the
// negated literal would have bound. An error the inner literal raises (a strict builtin error, a conflict)
// is OPA's error too and propagates; a non-strict builtin error is already undefined inside, so the negation
// of it holds.
//
// The explicit body form `not { … }` and the group `not (…)` (under `import future.keywords.not`, all of
// `future.keywords`, or `rego.v2`) are the logic-ops leaf's constructs: this leaf hands those to its parser,
// with the renaming and safety its bodies need. The hand-over is conditional, because the same brackets also
// write a term the negation applies to: a set, object or comprehension (`not {1, 2}`, `not {"a": 1}`,
// `not {x | x := 1}`) and a bracketed term followed by an operator (`not {1} in [{1}]`, `not (1) == 1`,
// `not ({"a": 1}).a`) negate that term, with or without the import, and reading them as bodies is a parse
// error or worse. So a bracketed form followed by a term operator is read here as the plain literal it is,
// and a body reading that fails to parse falls back to that same plain literal: the multi-element set or
// object and the comprehension are exactly the forms the body grammar refuses. What the body grammar accepts
// as a single literal — an object, a comprehension — holds and is defined exactly where the term is, so the
// two readings agree there. `not not expr` is a parse error, as in OPA.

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
  const term = tryCommaIn(p, p.parseTerm(0));
  if (!p.at('=') && !p.at(':=')) {
    return { kind: 'Expr', text: p.text(start), term, negated: false, with: [] };
  }
  const op = p.next();
  const args = [term, p.parseTerm(0)];
  const fn = makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY);
  const call = { kind: 'Call', text: p.text(start), fn, args, target: null, infix: op.value };
  return { kind: 'Expr', text: p.text(start), term: call, negated: false, with: [] };
}

// Whether this module enables the explicit body/group forms: an import of exactly `future.keywords.not`,
// `future.keywords` or `rego.v2`. A partial import (`future.keywords.in`, `future.keywords.every`) or
// `rego.v1` enables nothing here.
const ENABLING = [['future', 'keywords', 'not'], ['future', 'keywords'], ['rego', 'v2']];
function bodyEnabled(p) {
  const toks = p.tokens ?? [];
  const isImport = (t) => t?.type === 'keyword' && t.value === 'import';
  const partAt = (i, word) => (toks[i]?.type === 'ident' || toks[i]?.type === 'keyword') && toks[i].value === word;
  const dotAt = (i) => toks[i]?.type === 'punct' && toks[i].value === '.';
  return toks.some((tok, i) => isImport(tok) && ENABLING.some((path) => path.every((word, k) => (
    partAt(i + 1 + 2 * k, word) && (k === path.length - 1 ? !dotAt(i + 2 + 2 * k) : dotAt(i + 2 + 2 * k))
  ))));
}

// The operators that continue a term after its closing bracket: every infix operator, `=`/`:=`, the comma of
// `k, v in xs`, and an adjacent suffix (`.a`, `[0]`, a call). `with`, `and` and `or` are not among them:
// those belong to the body/group literal itself.
const TERM_AFTER = new Set(['=', ':=', '==', '!=', '<', '>', '<=', '>=', '+', '-', '*', '/', '%', '&', '|', ',', 'in']);
const SUFFIX_AFTER = new Set(['.', '[', '(']);
const OPENERS = new Set(['(', '[', '{']);
const CLOSERS = new Set([')', ']', '}']);

// The index of the bracket closing the one at `open`, or -1. Only punctuation tokens move the depth, so a
// string holding a bracket never does.
function closeIndex(p, open) {
  let depth = 0;
  for (let i = open; i < p.tokens.length; i++) {
    const tok = p.tokens[i];
    if (tok.type !== 'punct') continue;
    if (OPENERS.has(tok.value)) depth += 1;
    else if (CLOSERS.has(tok.value) && --depth === 0) return i;
  }
  return -1;
}

// Whether the `{`/`(` at the parser is a term an operator continues, rather than a body/group: its closing
// bracket is followed on the same line by a term operator or an adjacent suffix. An operator on the next
// line starts no term: the body/group literal has ended there.
function termContinued(p) {
  const close = closeIndex(p, p.pos);
  if (close === -1) return true;
  const after = p.tokens[close + 1];
  if (after === undefined || after.nl) return false;
  if (TERM_AFTER.has(after.value)) return true;
  return SUFFIX_AFTER.has(after.value) && after.start === p.tokens[close].end;
}

// Whether a top-level `in` follows the comma at `comma` inside the braces closing at `close`, before any
// `;`: the comma of `k, v in xs`, a body literal, rather than a set or object separator.
function commaIn(p, comma, close) {
  let depth = 1;
  for (let i = comma + 1; i < close; i++) {
    const tok = p.tokens[i];
    if (tok.type === 'punct' && OPENERS.has(tok.value)) depth += 1;
    else if (tok.type === 'punct' && CLOSERS.has(tok.value)) depth -= 1;
    else if (depth === 1 && tok.type === 'punct' && tok.value === ';') return false;
    else if (depth === 1 && tok.type === 'keyword' && tok.value === 'in') return true;
  }
  return false;
}

// Whether the braces at `open` write a term rather than an explicit body, from the first top-level
// punctuation inside them: a `:` (object), a `|` (comprehension) or a comma that is not `k, v in xs` makes
// a term, because the body grammar would read the comprehension's `|` as set union and refuse or misread
// the rest. A `;`, an `=`/`:=` or a `some`/`every`/`not` first makes a body: no term writes those at its
// top level. A string holding one of these characters never decides it.
function braceTerm(p, open) {
  const close = closeIndex(p, open);
  if (close === -1) return true;
  let depth = 1;
  for (let i = open + 1; i < close; i++) {
    const tok = p.tokens[i];
    if (tok.type === 'punct' && OPENERS.has(tok.value)) { depth += 1; continue; }
    if (tok.type === 'punct' && CLOSERS.has(tok.value)) { depth -= 1; continue; }
    if (depth !== 1) continue;
    if (tok.type === 'keyword' && ['some', 'every', 'not'].includes(tok.value)) return false;
    if (tok.type !== 'punct') continue;
    if ([';', '=', ':='].includes(tok.value)) return false;
    if (tok.value === ':' || tok.value === '|') return true;
    if (tok.value === ',') return !commaIn(p, i, close);
  }
  return false;
}

// Whether the bracketed form at the parser is a term the body grammar would misread: braces writing a term
// (above), or a group holding exactly those braces, `not ({x | x := 1})`.
function bracketTerm(p) {
  if (p.at('{')) return braceTerm(p, p.pos);
  const open = p.pos + 1;
  if (p.tokens[open]?.value !== '{' || !braceTerm(p, open)) return false;
  return p.tokens[closeIndex(p, open) + 1]?.value === ')';
}

// `not` is already consumed. An enabled body/group goes to the logic-ops parser (the `logic` table's
// `not`); anything else is the plain literal that follows, marked negated. A body reading that fails to
// parse falls back to the plain literal: the term reading is the one OPA takes then.
function parseNot(p, start) {
  if ((p.at('{') || p.at('(')) && bodyEnabled(p) && !termContinued(p) && !bracketTerm(p)) {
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
