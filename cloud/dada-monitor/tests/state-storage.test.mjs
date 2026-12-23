import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import storage from '../state-storage.cjs';

test('restore reads a history artifact larger than the child-process stdout buffer',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dada-state-test-'));
  try {
    const file='dada-national.json',archive=path.join(dir,'state.zip');
    const state={showDate:'2026-12-23',checkedAt:'2026-12-22T22:00:00Z',knownTheaterIds:[],knownShowKeys:[],theaters:[],history:'x'.repeat(2*1024*1024)};
    fs.writeFileSync(path.join(dir,file),JSON.stringify(state));
    execFileSync('zip',['-q',archive,file],{cwd:dir});
    const restored=storage.readArtifactState(archive,file,dir);
    assert.equal(JSON.parse(restored).history.length,state.history.length);
    assert.equal(storage.validateState(restored).checkedAt,state.checkedAt);
  } finally {
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
