// L022-some: `some x, y`: declared locals and their scope. Its row is in DESIGN.md "Leaves". The seed's stub:
// everything it registers throws this leaf's not-implemented RegoError; the leaf's pull request replaces it whole.

import { notImplemented } from '../core/errors.js';
import { defineNode, defineSyntax } from '../core/registry.js';

const LEAF = 'L022-some';
const stub = () => notImplemented(LEAF);

defineSyntax('literal', 'some', stub);
defineNode('Some', stub);
