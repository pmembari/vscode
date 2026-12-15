// Build-time TypeScript compatibility analysis and intentionally conservative rewriting.
// This is not a browser polyfill. Unsupported APIs are reported and compilation fails closed.
import ts from 'typescript';
import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, extname, relative, resolve, sep } from 'node:path';

const DOM_BRIDGES = new Set(['createElement']);
const BLOCKED_GLOBALS = new Set([
  'window', 'globalThis', 'self', 'navigator', 'localStorage', 'sessionStorage', 'HTMLElement',
  'HTMLCanvasElement', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver',
  'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame',
  'WebGLRenderingContext', 'CanvasRenderingContext2D',
]);
const BLOCKED_IMPORTS = /^(electron|electron\/|@electron\/|vs\/base\/browser\/|vs\/platform\/.+\/browser\/|.*\.(?:css|scss|less)$)/;
const supportedTags = new Set(['div', 'span', 'section', 'header', 'footer', 'label', 'button', 'input', 'p', 'ul', 'li']);

function issue(sf, node, code, message, kind = 'blocked') {
  const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  return { code, kind, line: pos.line + 1, column: pos.character + 1, message };
}
function identifierIsReference(node) {
  const parent = node.parent;
  if (!parent) return true;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return false;
  if (ts.isVariableDeclaration(parent) && parent.name === node) return false;
  if (ts.isParameter(parent) && parent.name === node) return false;
  if (ts.isClassDeclaration(parent) && parent.name === node) return false;
  if (ts.isFunctionDeclaration(parent) && parent.name === node) return false;
  if (ts.isImportSpecifier(parent) || ts.isImportClause(parent)) return false;
  return true;
}
export function inspectSource(source, fileName = 'module.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true,
    /\.tsx$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const imports = [];
  const issues = [];
  const bridges = new Set();
  for (const diagnostic of sf.parseDiagnostics) {
    issues.push(issue(sf, sf, 'syntax', ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')));
  }
  function visit(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      imports.push(specifier);
      if (BLOCKED_IMPORTS.test(specifier)) issues.push(issue(sf, node, 'platform-import', `Cannot load ${specifier} in a native terminal`));
    }
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
      const name=node.moduleReference.expression.text;
      imports.push(name);
      if (BLOCKED_IMPORTS.test(name)) issues.push(issue(sf, node, 'platform-import', `Cannot load ${name} in a native terminal`));
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      issues.push(issue(sf, node, 'dynamic-import', 'Dynamic imports must be resolved explicitly before TUI compilation'));
    }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'document') {
      if (DOM_BRIDGES.has(node.name.text)) {
        if (node.parent && ts.isCallExpression(node.parent) && node.parent.expression === node) {
          const first=node.parent.arguments[0];
          if (node.name.text === 'createElement' && (!first || !ts.isStringLiteral(first) || !supportedTags.has(first.text))) {
            issues.push(issue(sf, node.parent, 'unsupported-element', 'Only literal supported terminal element names can be translated'));
          } else bridges.add('document.'+node.name.text);
        } else issues.push(issue(sf, node, 'dom-reference', 'DOM bridge must be invoked as a call'));
      } else {
        issues.push(issue(sf, node, 'unmapped-document-api', `document.${node.name.text} has no native TUI adapter`));
      }
    }
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) {
      issues.push(issue(sf, node, 'jsx', 'JSX requires a dedicated terminal component translator'));
    }
    if (ts.isIdentifier(node) && node.text==='document' && identifierIsReference(node) &&
      !(ts.isPropertyAccessExpression(node.parent) && node.parent.expression===node) &&
      !(ts.isElementAccessExpression(node.parent) && node.parent.expression===node)) {
      issues.push(issue(sf,node,'dom-reference','Standalone document references are not supported'));
    }
    if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'document') {
      issues.push(issue(sf, node, 'dynamic-dom-api', 'Computed document accesses are not supported'));
    }
    if (ts.isIdentifier(node) && BLOCKED_GLOBALS.has(node.text) && identifierIsReference(node)) {
      issues.push(issue(sf, node, 'browser-global', `${node.text} needs an explicit terminal adapter`));
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  const unique = [...new Map(issues.map(x=>[`${x.code}:${x.line}:${x.column}`,x])).values()];
  return { file: fileName, classification: unique.length ? 'blocked' : bridges.size ? 'adapter' : 'native', imports, bridges:[...bridges], issues:unique };
}

export function transpileCompatible(source, fileName='module.ts') {
  const report=inspectSource(source,fileName);
  if (report.issues.length) {
    const detail=report.issues.map(x=>`${fileName}:${x.line}:${x.column} ${x.code}: ${x.message}`).join('\n');
    throw new Error('Unsupported VS Code APIs; refusing unsafe translation:\n'+detail);
  }
  const transformer=context=>root=>{
    const visit=node=>{
      if(ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) &&
        node.expression.text==='document' && DOM_BRIDGES.has(node.name.text)) {
        return ts.factory.updatePropertyAccessExpression(node,
          ts.factory.createPropertyAccessExpression(ts.factory.createIdentifier('tui'), 'document'),node.name);
      }
      return ts.visitEachChild(node,visit,context);
    };
    return ts.visitNode(root,visit);
  };
  const transformed=ts.transpileModule(source,{
    fileName, transformers:{before:[transformer]}, reportDiagnostics:true,
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,
      esModuleInterop:true,removeComments:false}
  });
  const errors=(transformed.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error);
  if(errors.length) throw new Error(errors.map(x=>ts.flattenDiagnosticMessageText(x.messageText,'\n')).join('\n'));
  return {code:transformed.outputText,report};
}

function safePath(root, path) {
  const absolute=resolve(root,path);
  if(absolute!==root && !absolute.startsWith(root+sep))throw new Error('Dependency outside checkout: '+path);
  return absolute;
}
async function resolveModule(root, from, specifier) {
  if(!specifier.startsWith('.') && !specifier.startsWith('vs/'))return null;
  const base=specifier.startsWith('vs/')?resolve(root,'src',specifier):resolve(dirname(from),specifier);
  const basePath=safePath(root,base);
  const candidates=[basePath];
  const extension=extname(basePath);
  if(extension==='.js'||extension==='.mjs') {
    candidates.unshift(basePath.slice(0,-extension.length)+'.ts',basePath.slice(0,-extension.length)+'.tsx');
  } else if(!extension) candidates.push(basePath+'.ts',basePath+'.tsx',basePath+'.mjs',resolve(basePath,'index.ts'));
  for(const candidate of candidates) {
    try {
      const real=await realpath(candidate);
      safePath(root,real);
      if((await stat(real)).isFile()) return real;
    } catch(error) {
      if(error.code!=='ENOENT' && error.code!=='ENOTDIR')throw error;
    }
  }
  return null;
}
export async function inspectDependencyGraph({root,entries,maxModules=250}) {
  if(!Number.isInteger(maxModules)||maxModules<1||maxModules>10000)throw new Error('maxModules must be 1..10000');
  const physicalRoot=await realpath(root);
  const queue=entries.map(e=>safePath(physicalRoot,e));
  const visited=new Set(),modules=[],unresolved=[];
  while(queue.length&&modules.length<maxModules) {
    const requested=queue.shift(),file=await realpath(requested);
    safePath(physicalRoot,file);
    if(visited.has(file))continue;
    visited.add(file);
    const source=await readFile(file,'utf8');
    const report=inspectSource(source,relative(physicalRoot,file));
    modules.push(report);
    for(const specifier of report.imports) {
      const target=await resolveModule(physicalRoot,file,specifier);
      if(target)queue.push(target);
      else unresolved.push({from:report.file,import:specifier});
    }
  }
  const summary={native:0,adapter:0,blocked:0};
  for(const module of modules)summary[module.classification]++;
  return {root:physicalRoot,entrypoints:entries,summary,scanned:modules.length,
    truncated:queue.length>0,unresolved,modules};
}
