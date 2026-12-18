![a](https://make.fun/badge/desk-spec-rego-20261211.svg) ![b](https://make.fun/badge/desk-spec-rego-20261211/LocoLi137/spec-rego/rank.svg) ![c](https://make.fun/badge/desk-spec-rego-20261211/LocoLi137/spec-rego/reward.svg)

# spec-rego: Rego in JavaScript, built to a design

An open effort to write Rego, the policy language of the Open Policy Agent, again in plain JavaScript (ES modules for
node 22, no dependencies, no I/O), one piece at a time, behaving exactly as OPA v1.23.0 does. The whole build follows
one design, [DESIGN.md](DESIGN.md): its architecture and the contracts between modules come first, then the work cut
into 96 **leaves**, each with a weight. Each leaf is one construct of the language, one compile check or one family of
builtins. `design/dag.json` is the machine copy.

Every leaf already has its files in `src/`, as stubs that are wired in and throw the RegoError
`spec-rego: not implemented: <leaf>`. You pick a leaf, replace its stub with an implementation that behaves exactly
like OPA v1.23.0, and send a pull request. make.fun's work desk checks it against hidden cases whose expected outcomes
come from OPA's own `openpolicyagent/opa:1.23.0-static` image, and merges the first valid pull request for each leaf.

It runs on make.fun: the campaign is at <https://make.fun/desk/spec-rego>.

## What to build

1. Read [DESIGN.md](DESIGN.md). It is the contract your files are written to.
   - **The public API**: `rego({modules, data, input, query, strict})` returns the result set as one canonical JSON
     text, what `opa eval --format json` answers.
   - **Values**: exact numbers (`RegoNumber`), objects with any key, sets, all in OPA's order.
   - **Errors**: OPA's codes and messages letter for letter, builtin errors strict and not.
   - **The parser's tables, the AST, the compile stages, the rule tree and the evaluator's calling convention**:
     generators of `[value, env]` pairs, and backtracking as iteration.
   - **The layers and imports.**
2. Pick a leaf from DESIGN.md's leaf tables.
   - Its **parents** must have landed already: their stubs are gone from `main`.
   - Its **wave** must be posted: wave 1 first, later waves as the house posts their cases.
   - A **claim group** (G01 to G06) lands whole, in one pull request. G01, the pipeline, is the first landing.
3. Replace the leaf's main file, and add any helper files in its private directory beside it.
   - Optionally add tests as `test/<leaf id>*.js` and notes as `docs/leaves/<leaf id>.md`.
   - Change `src/core/**` only if your leaf needs it. Every leaf shares it, and breaking a landed leaf is a regression.
   - Touch no other leaf's files.
4. Check your work against OPA v1.23.0 itself, on your own machine: its documentation and its source at tag
   `v1.23.0` say what every construct does and how every message reads, and `opa eval --format json` answers any
   case you write.
   - `examples/` holds cases converted from OPA's own conformance suite, sorted by leaf, each with OPA's expected
     outcome. They show the case shape and are **not scored**.

## The acceptance bar, in plain words

Your pull request is accepted when all of these hold.

- **It adds value.** Exactly one leaf (or one claim group) now passes every one of its hidden cases, and did not
  before. Every ungrouped leaf and every group weighs at least the threshold of 2.
  - Half a leaf earns nothing.
  - Two leaves at once is refused: send them one at a time.
- **It is built on landed work.** Every parent of the leaf has landed.
- **It stays in its lane.** Every file is in your leaf's owned paths (DESIGN.md "Layers and imports") or in
  `src/core/`. At most 24 files: `src/**/*.js`, `test/**/*.js`, `docs/leaves/*.md`.
- **It breaks nothing.** Every hidden case that passed before still passes, including the cases that mix landed
  leaves together.
- **It passes the quality gate.**
  - ESLint: complexity at most 20 and at most 300 lines a file, no inline `eslint-` comments, no `@ts-` comments, no
    warnings.
  - In `src/`: only relative imports, no node or browser globals (`process`, `globalThis`, `eval`, `Function`,
    `Buffer`, `fetch`, `crypto`, `Intl`, `Date`, ...), no dynamic `import()`, no literal over 1 KiB.
  - dependency-cruiser: the layer order, no cycles, no orphans, every module reachable from `src/index.js`.
  - Duplication: at most 3% of your new lines.

The hidden cases test the construct end to end through `rego()`, with:

- documents of every type, not only the ones OPA's documentation shows;
- every error compared by its code and its whole message (a parse error by its code alone);
- compile errors next to a near-identical program that compiles;
- the places where a quick port goes wrong: RE2 against JavaScript's RegExp, Go's `fmt` verbs, exact numbers, set
  order, conflict errors.

The suite is mutation-graded before a leaf is posted, and it grows after landings. An accepted pull request means "no
observed regression on that suite", checked against OPA v1.23.0, never proved.

**Do not special-case tests; every check is recorded.** A table of inputs, a branch on the query's text, or code that
looks for the case files is not an implementation. It fails cases you never saw, and the record of it stays.

**Porting.** Porting code from OPA (Go) or from regorus (Rust) is lawful only if you keep that project's copyright and
licence notice with the ported code ([NOTICE.md](NOTICE.md)). regorus also differs from OPA in documented places, and
the hidden cases go there.

## What is not in it

No I/O, no clock, no randomness: `http.send`, `time.now_ns`, `rand.intn`, `uuid.*`, `net.lookup_ip_addr`,
`opa.runtime`, `print` and `trace` have no leaf, nor do GraphQL, X.509, public-key JWT, YAML, JSON Schema, Go
templates, `rego.parse_module` and the deprecated builtins. DESIGN.md "Out of scope" lists every one.
