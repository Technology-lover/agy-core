'use strict';

const { readFileSync, writeFileSync } = require('node:fs');
const { parse } = require('./babel-parser.cjs');

function analyze(path, text) {
  const definitions = [];
  const references = [];
  const imports = [];
  const routes = [];
  let truncated = false;
  function add(list, limit, kind, name, node, extra) {
    if (typeof name !== 'string' || name.length > 160 || !node.loc) return;
    if (list.length >= limit) {
      truncated = true;
      return;
    }
    const row = [kind, name, node.loc.start.line, node.loc.end.line, node.loc.start.column + 1];
    if (extra) row.push(extra);
    list.push(row);
  }
  const typed = /\.(?:[cm]?ts|tsx)$/.test(path);
  const plugins = typed ? ['typescript'] : [];
  if (!typed || path.endsWith('.tsx')) plugins.push('jsx');
  const ast = parse(text, { sourceType: 'unambiguous', plugins, attachComment: false });
  const stack = [[ast.program, '', null]];
  let visited = 0;
  while (stack.length && visited++ < 40000) {
    const [node, scope, parent] = stack.pop();
    let nextScope = scope;
    const name = node.id?.name ?? node.key?.name ??
      (parent?.type === 'VariableDeclarator' ? parent.id?.name : undefined);
    switch (node.type) {
      case 'FunctionDeclaration':
      case 'TSDeclareFunction':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
      case 'ClassMethod':
      case 'ClassPrivateMethod':
      case 'ObjectMethod':
      case 'TSMethodSignature':
        nextScope = name ?? scope;
        add(definitions, 96, node.type.includes('Method') ? 'method' : 'function', name, node);
        break;
      case 'ClassDeclaration':
      case 'ClassExpression':
        nextScope = name ?? scope;
        add(definitions, 96, 'class', name, node);
        break;
      case 'TSInterfaceDeclaration':
      case 'TSTypeAliasDeclaration':
        add(definitions, 96, node.type === 'TSInterfaceDeclaration' ? 'interface' : 'type', name, node);
        break;
      case 'VariableDeclarator':
        if (!['FunctionExpression', 'ArrowFunctionExpression', 'ClassExpression'].includes(node.init?.type)) {
          add(definitions, 96, 'variable', name, node);
        }
        break;
      case 'ImportDeclaration':
      case 'ExportNamedDeclaration':
      case 'ExportAllDeclaration':
      case 'ExportDefaultDeclaration':
        if (node.source) add(imports, 64, node.type === 'ImportDeclaration' ? 'esm' : 'reexport', node.source.value, node.source);
        if (node.type !== 'ImportDeclaration') {
          const declaration = node.declaration;
          if (declaration?.id) add(definitions, 96, 'export', declaration.id.name, declaration.id);
          for (const item of declaration?.declarations ?? []) add(definitions, 96, 'export', item.id.name, item.id);
          for (const item of node.specifiers ?? []) add(definitions, 96, 'export', item.exported?.name, item);
          if (node.type === 'ExportDefaultDeclaration') add(definitions, 96, 'export', 'default', node);
        }
        break;
      case 'CallExpression':
      case 'OptionalCallExpression': {
        const callee = node.callee;
        const callName = callee.name ?? callee.property?.name;
        add(references, 192, 'call', callName, callee, scope);
        const literal = node.arguments[0];
        if (callName === 'require' && callee.type === 'Identifier' || callee.type === 'Import') {
          if (literal?.type === 'StringLiteral') add(imports, 64, 'dynamic', literal.value, literal);
          else add(imports, 64, 'dynamic', 'dynamic-specifier', node);
        }
        if (literal?.type === 'StringLiteral' && /^(get|post|put|patch|delete|options|head)$/.test(callName) &&
            /^(app|router|server)$/.test(callee.object?.name) && literal.value.startsWith('/')) {
          add(routes, 32, callName.toUpperCase(), literal.value, literal);
        }
        break;
      }
      case 'Identifier':
        if (parent?.id !== node && parent?.key !== node &&
            !(parent?.callee === node || parent?.property === node && parent?.type === 'MemberExpression')) {
          add(references, 192, 'identifier', node.name, node, scope);
        }
        break;
      case 'AssignmentExpression': {
        const left = node.left;
        if (left?.object?.name === 'exports' || left?.object?.object?.name === 'module' &&
            left.object.property?.name === 'exports') {
          add(definitions, 96, 'export', left.property?.name, left);
        } else if (left?.object?.name === 'module' && left.property?.name === 'exports') {
          add(definitions, 96, 'export', 'default', left);
        }
        break;
      }
    }
    const children = [];
    for (const value of Object.values(node)) {
      if (value?.type && value.loc) children.push(value);
      else if (Array.isArray(value)) for (const child of value) if (child?.type && child.loc) children.push(child);
    }
    for (let i = children.length - 1; i >= 0; i--) stack.push([children[i], nextScope, node]);
  }
  if (stack.length) truncated = true;
  return { definitions, references, imports, routes, truncated };
}

const input = JSON.parse(readFileSync(0, 'utf8'));
const syntax = process.argv[2] === '--syntax';
const result = input.map(([path, text]) => {
  try {
    const data = analyze(path, text);
    return syntax ? { kind: 'ok' } : data;
  } catch (error) {
    if (!syntax) return null;
    if (error instanceof SyntaxError) {
      return { kind: 'syntax', code: error.reasonCode, line: error.loc?.line,
        column: error.loc ? error.loc.column + 1 : null };
    }
    return { kind: 'worker-limit' };
  }
});
writeFileSync(1, JSON.stringify(result));
