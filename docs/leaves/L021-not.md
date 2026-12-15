# L021-not — Negation

Implements `not expr` in `src/lang/not.js`: a negated literal holds exactly when the
literal it negates yields no env — its term is undefined or only `false` — matching
OPA v1.23.0. Nothing binds inside a negation; the incoming env comes out unchanged.
`not not expr` is a parse error. The explicit body `not { … }` and group
`not (…)` are handed to the logic-ops parser only where the module enables them
(`future.keywords.not`, `future.keywords` or `rego.v2`) and the bracketed form is
a body or group, so variables bound inside the body keep that leaf's renaming and
safety. A negated set, object, comprehension or parenthesised term (`not {1, 2}`,
`not {"a": 1}`, `not {x | x := 1}`, `not (1) == 1`) negates a term with or without
the import; a body reading that fails to parse falls back to that term reading. A strict builtin error
inside a negation propagates; a non-strict one is undefined inside, so the negation
holds. On head 45fe1dd: examples L021 14/14, all 2,172 examples 998 pass vs the
head's 977 (error cases counted by code plus message-contains), a gain of
L021-not.ex13 and 20 L037-logic-ops cases, zero regressions.
