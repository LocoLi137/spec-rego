// L021-not: Negation: `not expr`, undefined as true. Its row is in DESIGN.md "Leaves".
//
// A negated literal holds once, exactly when its expression has no solution under the bindings
// around it: a `false` value, an undefined ref and a unification that cannot hold all make it
// hold, and nothing the expression would have bound escapes it. What OPA's compiler takes out
// of the expression (nested calls, dynamic refs) is evaluated outside the negation first, so
// an undefined part there leaves the literal undefined instead; in a module that imports the
// keyword (`future.keywords.not`, `future.keywords`, `rego.v2`) all of it is evaluated inside,
// so an undefined part makes it hold. That reading is core/negation.js, which stands in front
// of the evaluation core's stopgap (a negated call never holding) by intercept; importing it
// here is what makes this leaf's evaluator the one that runs, for every negated literal and
// not only the ones a landed downstream leaf happens to contain. A negated `and`/`or` group
// or explicit body is L037-logic-ops' node, and a negated membership call is L023-in's; both
// intercept in front of this and hand every other negated literal on.
//
// Parsing: `not` reads one expression literal — a term, then `=` or `:=` and a second term,
// as the parser core reads a plain literal — and marks it negated. `not { … }` and `not (…)`
// in a module that enables them are an explicit body or a group, which the logic leaf reads:
// they are handed to the `logic` table's `not` entry, registered for exactly this hand-over.
// Without that import the same text is a negated set or parenthesised term, which the logic
// leaf's entry also reads as such. `not every …`, `not some …` and a second `not` are OPA's
// parse errors, raised by those constructs' own reading of the term that follows.

import '../core/negation.js';
import { evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// One plain expression literal, as the parser core reads one, marked negated.
function parseNot(p, token) {
  if (p.at('{') || p.at('(')) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    const fnName = op.value === ':=' ? ASSIGN : UNIFY;
    term = { kind: 'Call', text: p.text(token), fn: makeBuiltinRef(fnName), args: [term, right], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

// The envs under which a negated literal holds. The core's negation intercept (imported
// above) answers an `Expr` literal before this is reached; a negated literal of any other
// kind holds exactly when the literal itself, unnegated, has no solution.
function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);

// Stand in front of the evaluation core's stopgap for a negated literal of a kind the
// core's negation does not read; an `Expr` is answered there, and a negated group, body
// or membership call by the leaves that own them, all registered after this one.
intercept('literal', 'Not', (literal, env, next) => (literal.kind === 'Expr' ? next() : evalNot(literal, env)));
