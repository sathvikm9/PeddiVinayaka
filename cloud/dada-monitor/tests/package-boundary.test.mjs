import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';

test('Canada parser, dependencies and tests cannot be discovered by USA scheduled tests',()=>{
  const dir=new URL('.',import.meta.url);
  for(const name of readdirSync(dir).filter(n=>n.endsWith('.test.mjs'))){
    const source=readFileSync(new URL(name,dir),'utf8');
    assert.doesNotMatch(source,/(?:from\s*|require\(\s*)['"][^'"]*(?:omni-seats|omni-scan|dada-canada)/,name);
  }
  const canada=JSON.parse(readFileSync(new URL('../../dada-canada/package.json',dir),'utf8'));
  assert.equal(canada.dependencies.cheerio,'1.0.0');
  const workflow=readFileSync(new URL('../../../.github/workflows/dada-canada-server-test.yml',dir),'utf8');
  assert.doesNotMatch(workflow,/cloud\/dada-monitor/);
  assert.match(workflow,/working-directory: cloud\/dada-canada/);
});
