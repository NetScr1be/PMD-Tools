/**
 * Gate G-02: Cross-Platform Purity static AST/import verification.
 *
 * Ensures neither `packages/core/src` nor `packages/obsidian-plugin/src`
 * imports Node.js or Electron built-ins, and `packages/core/src` has zero DOM globals.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const FORBIDDEN_MODULES = new Set([
  'assert',
  'buffer',
  'child_process',
  'cluster',
  'crypto',
  'dgram',
  'dns',
  'electron',
  'events',
  'fs',
  'http',
  'http2',
  'https',
  'module',
  'net',
  'os',
  'path',
  'perf_hooks',
  'process',
  'querystring',
  'readline',
  'stream',
  'string_decoder',
  'timers',
  'tls',
  'tty',
  'url',
  'util',
  'v8',
  'vm',
  'worker_threads',
  'zlib',
]);

const FORBIDDEN_CORE_GLOBALS = new Set(['window', 'document', 'process', 'Buffer', 'global']);

/**
 * Recursively collects `.ts`, `.tsx`, `.js`, and `.mjs` source files.
 * @param {string} dir Directory to walk.
 * @returns {string[]} Sorted list of source file paths.
 */
function collectSourceFiles(dir) {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

/**
 * Checks whether a module specifier targets a forbidden Node.js or Electron module.
 * @param {string} specifier Raw module specifier string.
 * @returns {boolean} True when forbidden.
 */
function isForbiddenModule(specifier) {
  if (specifier.startsWith('node:')) {
    return true;
  }
  const rootPkg = specifier.split('/')[0];
  return FORBIDDEN_MODULES.has(specifier) || FORBIDDEN_MODULES.has(rootPkg);
}

/**
 * Checks if an identifier node represents a non-declaration reference (not a property name or type).
 * @param {ts.Identifier} node AST identifier node.
 * @returns {boolean} True when referencing a value identifier.
 */
function isValueReference(node) {
  const parent = node.parent;
  if (!parent) {
    return false;
  }
  if ((ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent)) && parent.name === node) {
    return false;
  }
  if ((ts.isParameter(parent) || ts.isVariableDeclaration(parent) || ts.isFunctionDeclaration(parent)) && parent.name === node) {
    return false;
  }
  if (ts.isTypeReferenceNode(parent) || ts.isImportSpecifier(parent) || ts.isBindingElement(parent)) {
    return false;
  }
  return true;
}

/**
 * Collects identifier names declared directly in a parameter list or block/function scope.
 * @param {ts.Node} container Scope container AST node.
 * @returns {string[]} Declared identifier names.
 */
function collectLocalDeclarations(container) {
  const names = [];
  if (ts.isFunctionLike(container)) {
    for (const param of container.parameters) {
      if (ts.isIdentifier(param.name)) {
        names.push(param.name.text);
      }
    }
  }
  if (ts.isBlock(container) || ts.isSourceFile(container)) {
    for (const stmt of container.statements) {
      if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) {
            names.push(decl.name.text);
          }
        }
      } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
        names.push(stmt.name.text);
      }
    }
  }
  return names;
}

/**
 * Audits a single source file using the TypeScript AST parser.
 * @param {string} filePath Absolute or workspace-relative file path.
 * @param {boolean} forbidDom Whether DOM globals are disallowed in this package.
 * @returns {string[]} List of human-readable violation messages.
 */
function auditFile(filePath, forbidDom) {
  const content = fs.readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.ES2022, true);
  const violations = [];

  function checkSpecifier(node, specifier) {
    if (isForbiddenModule(specifier)) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      violations.push(`${filePath}:${line + 1}: forbidden module import "${specifier}"`);
    }
  }

  function visit(node, scope) {
    let nextScope = scope;
    if (ts.isFunctionLike(node) || ts.isBlock(node) || ts.isSourceFile(node)) {
      const locals = collectLocalDeclarations(node);
      if (locals.length > 0) {
        nextScope = new Set(scope);
        for (const name of locals) {
          nextScope.add(name);
        }
      }
    }

    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      checkSpecifier(node, node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) {
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if (isRequire || isDynamicImport) {
        checkSpecifier(node, node.arguments[0].text);
      }
    } else if (
      forbidDom &&
      ts.isIdentifier(node) &&
      FORBIDDEN_CORE_GLOBALS.has(node.text) &&
      !nextScope.has(node.text) &&
      isValueReference(node)
    ) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      violations.push(`${filePath}:${line + 1}: forbidden global "${node.text}" in @pdm-tools/core`);
    }
    ts.forEachChild(node, (child) => visit(child, nextScope));
  }

  visit(sourceFile, new Set());
  return violations;
}

const targets = [
  { dir: path.resolve('packages/core/src'), forbidDom: true },
  { dir: path.resolve('packages/obsidian-plugin/src'), forbidDom: false },
];

const allViolations = [];
let fileCount = 0;

for (const target of targets) {
  const files = collectSourceFiles(target.dir);
  fileCount += files.length;
  for (const filePath of files) {
    allViolations.push(...auditFile(filePath, target.forbidDom));
  }
}

if (allViolations.length > 0) {
  for (const violation of allViolations) {
    console.error(`[G-02 FAIL] ${violation}`);
  }
  process.exit(1);
}

console.log(`[G-02 PASS] Checked ${fileCount} source files across core and obsidian-plugin: 0 purity violations.`);
