# L021-not — Negation

Implements `not expr` in `src/lang/not.js`: a negated literal holds exactly when the
literal it negates yields no env — its term is undefined or only `false` — matching
OPA v1.23.0. Nothing binds inside a negation; the incoming env comes out unchanged.
`not not expr` is a `Not` literal over the inner negated literal. The explicit body
`not { … }` and group `not (…)` are handed to the logic-ops parser (which reads a
negated set or term where the module does not enable the keyword), so variables
bound inside the body keep that leaf's renaming and safety. A strict builtin error
inside a negation propagates; a non-strict one is undefined inside, so the negation
holds. On head 45fe1dd: examples L021 14/14, all 2,172 examples 953 pass vs the
head's 932, zero regressions.
