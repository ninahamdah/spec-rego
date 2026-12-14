# L021-not — Negation

Implements `not expr` in `src/lang/not.js`: a negated literal holds exactly when the
literal it negates yields no env — its term is undefined or only `false` — matching
OPA v1.23.0. Nothing binds inside a negation; the incoming env comes out unchanged.
The explicit body form `not { … }` and `not not expr` are a `Not` literal over a body.
A strict builtin error inside a negation propagates; a non-strict one is undefined
inside, so the negation holds. Examples: 12/14 (ex12 needs safety reordering,
ex13 needs `and`/`or`); closing this leaf also closes L038-arith ex10/34/35.
