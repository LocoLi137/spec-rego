// L021-not: Negation: `not expr`, undefined as true. Its row is in DESIGN.md "Leaves". The seed's stub: everything it
// registers throws this leaf's not-implemented RegoError; the leaf's pull request replaces it whole.

import { notImplemented } from '../core/errors.js';
import { defineNode, defineSyntax } from '../core/registry.js';

const LEAF = 'L021-not';
const stub = () => notImplemented(LEAF);

defineSyntax('literal', 'not', stub);
defineNode('Not', stub);
