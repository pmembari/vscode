#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectDependencyGraph, transpileCompatible } from './compatibility.mjs';

const repoRoot=resolve(dirname(fileURLToPath(import.meta.url)),'../../');
export async function main(args=process.argv.slice(2)){
  const option=name=>{const i=args.indexOf(name);return i>=0?args[i+1]:null;};
  const entry=option('--entry');
  const out=option('--out');
  const compile=option('--compile');
  if(args.includes('--help')||(!entry&&!compile)){
    process.stdout.write('Usage: node tui/compiler/cli.mjs --entry src/vs/.../range.ts [--max-modules 250] [--json]\n       node tui/compiler/cli.mjs --compile tui/compat/search-view.ts --out tui/generated/search-view.mjs\n');
    return;
  }
  if(compile){
    if(!out)throw new Error('--compile requires --out');
    const source=await readFile(resolve(repoRoot,compile),'utf8');
    const transformed=transpileCompatible(source,compile);
    await writeFile(resolve(repoRoot,out),transformed.code,'utf8');
    process.stdout.write(JSON.stringify({output:out,classification:transformed.report.classification,bridges:transformed.report.bridges})+'\n');
    return;
  }
  const maxModules=option('--max-modules')?Number(option('--max-modules')):250;
  const report=await inspectDependencyGraph({root:repoRoot,entries:[entry],maxModules});
  if(args.includes('--json'))process.stdout.write(JSON.stringify(report,null,2)+'\n');
  else {
    process.stdout.write(`Analyzed ${report.scanned} modules (${relative(repoRoot,report.root) || '.'})\n`);
    process.stdout.write(JSON.stringify(report.summary)+'\n');
    for(const m of report.modules.filter(m=>m.issues.length)){
      for(const i of m.issues)process.stdout.write(`${m.file}:${i.line}:${i.column} ${i.code} ${i.message}\n`);
    }
    if(report.truncated)process.stdout.write('WARNING: Module budget reached; report is incomplete\n');
    if(report.unresolved.length)process.stdout.write(`Unresolved imports: ${report.unresolved.length}\n`);
  }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch(e=>{process.stderr.write(e.message+'\n');process.exitCode=1;});
}
