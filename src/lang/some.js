// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). The
// declaration itself binds nothing: it marks its variables local to the body, shadowing
// rules, imports and the root documents, which the locals stage (L012-assign) checks
// (unused, declared above, assigned above) and the modules stage resolves. What this
// leaf adds over the seed's fallback is the reading OPA gives the literal: the terms
// after `some` are read tighter than `in`, and when `in` follows they are the key/value
// patterns of `some … in` (L024-some-in, handed the terms read so far), patterns
// included (`some {"foo": x} in xs`); without `in` every term must be a variable.
// A `some` declaration is no expression of the query's result, and a declared `input`
// or `data` is read as the variable it is from the declaration on, as `:=` declares
// them in a query (L012). `some x` takes no `with` modifier.
//
// A declared variable may be bound by iterating a ref that names it in the same
// expression (`some foo; foo == input.foos[foo]`): OPA's safety makes foo safe there
// and its evaluation reads the ref first. The core evaluates a call's arguments left
// to right, so a builtin call whose argument holds an unbound variable that another
// argument's ref iterates is answered here with the iterating argument read first.

import { rewriteChildren, walk } from '../core/ast-walk.js';
import { catalogueEntry } from '../core/catalogue.js';
import { afterStages, onStageError } from '../core/compile.js';
import { CODES, RegoError, regoError } from '../core/errors.js';
import { evaluate, intercept, match } from '../core/eval.js';
import { builtinOf, defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { INFIX, ROOT_DOCUMENTS } from '../core/syntax.js';

// Operands bind tighter than `in`: the landed parseTerm(min) keeps operators of power >= min.
const POWER = INFIX.in.power + 1;

function parseSome(p, token) {
  const terms = [p.parseTerm(POWER)];
  while (p.accept(',')) terms.push(p.parseTerm(POWER));
  if (p.at('in')) {
    if (terms.length > 2) p.fail('unexpected "," token');
    return syntaxOf('literal', 'some in')(p, token, terms);
  }
  const vars = terms.map((term) => {
    if (term.kind === 'Var') return term;
    // `some input` / `some data` declare the root document's name as a local.
    if (term.kind === 'Ref' && term.path.length === 0 && term.head.kind === 'Var'
      && ROOT_DOCUMENTS.includes(term.head.name)) {
      return { kind: 'Var', name: term.head.name, text: term.text };
    }
    return p.fail('expected variable');
  });
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

defineSyntax('literal', 'some', parseSome);

function* evalSome(literal, env) {
  yield env;
}

defineNode('Some', evalSome);

// The variable names `term` mentions outside a ref (bare), and inside one (iterating:
// a ref's head or path, where evaluation binds them by walking the document).
function varPlaces(term, bare, iterating, inRef = false) {
  if (term === null || typeof term !== 'object') return;
  if (Array.isArray(term)) {
    for (const item of term) varPlaces(item, bare, iterating, inRef);
    return;
  }
  if (term.kind === 'Var') {
    (inRef ? iterating : bare).add(term.name);
    return;
  }
  if (term.kind === 'Ref') {
    varPlaces(term.head, bare, iterating, true);
    varPlaces(term.path, bare, iterating, true);
    return;
  }
  if (term.kind === 'Call') {
    varPlaces(term.args, bare, iterating, inRef);
    return;
  }
  for (const field of ['term', 'items', 'entries', 'key', 'value', 'domain', 'parts']) {
    if (term[field] !== undefined) varPlaces(term[field], bare, iterating, inRef);
  }
}

// Whether evaluating `args` left to right would read an unbound variable before the
// ref that binds it: some argument mentions it bare, another iterates it in a ref.
function bindsLater(args, env) {
  const places = args.map((arg) => {
    const bare = new Set();
    const iterating = new Set();
    varPlaces(arg, bare, iterating);
    return { bare, iterating };
  });
  return places.some(({ bare }, i) => [...bare].some((name) => !env.isBound(name)
    && places.some(({ iterating }, j) => j !== i && iterating.has(name))));
}

function* evalArgsReordered(args, env) {
  const rank = (i) => {
    const bare = new Set();
    const iterating = new Set();
    varPlaces(args[i], bare, iterating);
    return [...iterating].some((name) => !env.isBound(name)) ? 0 : 1;
  };
  const order = args.map((_, i) => i).sort((a, b) => rank(a) - rank(b) || a - b);
  function* step(k, values, e) {
    if (k === order.length) {
      yield [values, e];
      return;
    }
    for (const [value, e2] of evaluate(args[order[k]], e)) {
      const next = [...values];
      next[order[k]] = value;
      yield* step(k + 1, next, e2);
    }
  }
  yield* step(0, [], env);
}

function* evalCallReordered(call, env, next) {
  const name = call.target?.kind === 'builtin' ? call.target.name : null;
  const impl = name === null ? undefined : builtinOf(name);
  const entry = name === null ? undefined : catalogueEntry(name);
  if (impl === undefined || entry === undefined) {
    yield* next();
    return;
  }
  const hasOut = call.args.length === entry.arity + 1;
  if (call.args.length !== entry.arity && !hasOut) {
    yield* next();
    return;
  }
  const inputTerms = hasOut ? call.args.slice(0, entry.arity) : call.args;
  if (!bindsLater(inputTerms, env)) {
    yield* next();
    return;
  }
  const outputTerm = hasOut ? call.args[entry.arity] : null;
  for (const [vals, e] of evalArgsReordered(inputTerms, env)) {
    try {
      const results = impl.fn !== undefined
        ? [impl.fn(vals, { name, ctx: e.ctx })]
        : impl.relation(vals, { name, ctx: e.ctx });
      for (const res of results) {
        if (res === undefined) continue;
        if (outputTerm === null) yield [res, e];
        else for (const e2 of match(outputTerm, res, e)) yield [true, e2];
      }
    } catch (err) {
      if (err instanceof RegoError && (err.code === CODES.evalType || err.code === CODES.evalBuiltin)) {
        e.ctx.builtinErrors.push(err);
        if (e.ctx.strict) throw err;
      } else {
        throw err;
      }
    }
  }
}

intercept('node', 'Call', evalCallReordered);

const isRootRef = (node) => node.kind === 'Ref' && node.path.length === 0
  && node.head.kind === 'Var' && ROOT_DOCUMENTS.includes(node.head.name);

// `node` with each bare mention of a declared root document read as the variable.
function rootsRead(node, declared) {
  if (declared.size === 0) return node;
  if (isRootRef(node) && declared.has(node.head.name)) {
    return { kind: 'Var', name: node.head.name, text: node.text };
  }
  rewriteChildren(node, (child) => rootsRead(child, declared));
  return node;
}

// One body: a `some input`/`some data` declares the root from there on; nested bodies
// (comprehensions, every, and/or) inherit the declaration, theirs do not leak out.
function processBody(body, inherited) {
  const declared = new Set(inherited);
  for (const literal of body) {
    if (literal.kind === 'Some') {
      if (literal.with.length > 0) throw regoError(CODES.parse, 'unexpected with keyword');
      for (const v of literal.vars) if (ROOT_DOCUMENTS.includes(v.name)) declared.add(v.name);
      continue;
    }
    rootsRead(literal, declared);
    walk([literal], (node) => {
      if (node === literal) return;
      if (Array.isArray(node.body)) processBody(node.body, declared);
      if (node.kind === 'And' || node.kind === 'Or') {
        processBody(node.left, declared);
        processBody(node.right, declared);
      }
    });
  }
  return declared;
}

// The type checker reads a declared `data` as the document, so `some data; data = 1`
// is its match error, never OPA's: the declaration makes it a variable of any type.
onStageError((name, error, program) => {
  if (name !== 'types' || error?.errors?.some((e) => e.message !== 'match error')) return false;
  let declared = false;
  walk([...program.modules, ...program.query], (node) => {
    if (node.kind === 'Some' && node.vars.some((v) => ROOT_DOCUMENTS.includes(v.name))) declared = true;
  });
  return declared;
});

afterStages((program) => {
  for (const module of program.modules) {
    for (const rule of module.rules) {
      for (let r = rule; r !== null; r = r.else) {
        const declared = processBody(r.body, new Set());
        if (r.value !== null) r.value = rootsRead(r.value, declared);
        if (r.key !== null) r.key = rootsRead(r.key, declared);
      }
    }
  }
  processBody(program.query, new Set());
  // A declaration is no expression of the result.
  program.query = program.query.filter((literal) => literal.kind !== 'Some');
});
