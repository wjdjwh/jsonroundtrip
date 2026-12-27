'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {join}=require('node:path');
const {main}=require('../cli.cjs');
const run=(input,...params)=>spawnSync(process.execPath,['cli.cjs',...params],{
  cwd:join(__dirname,'..'),input,encoding:'utf8'
});

test('file fixture gives only counts, categories and locations',()=>{
  const p=run('','--json','example/order.json');
  assert.equal(p.status,1);
  assert.equal(p.stderr,'');
  const report=JSON.parse(p.stdout);
  assert.deepEqual(report.counts,{duplicate:1,changed:3,sign:1,wide:1,format:1,same:0,discarded:0});
  assert.equal(report.loss,5);
  assert.doesNotMatch(p.stdout,/order|role|workspace|9007199|123456789|reader|editor/);
});
test('stdin distinguishes warnings, losses, syntax and encoding errors',()=>{
  const ok=run('[1.000,9007199254740994,1e23]','-');
  assert.equal(ok.status,0);
  assert.match(ok.stdout,/wideRounded/);
  assert.equal(run('-0','-').status,1);
  assert.equal(run('{"x":1,"x":1}','-').status,1);
  for (const data of ['{"secret":invalid}',Buffer.from([0xff]),Buffer.alloc(1048577)]) {
    const p=run(data,'--json','-');
    assert.equal(p.status,2);
    assert.ok(JSON.parse(p.stdout).error);
    assert.doesNotMatch(p.stdout,/secret|invalid/);
  }
});
test('CLI does not print paths or read unexpected arguments',async()=>{
  assert.equal((await main(['--help'])).code,0);
  assert.equal((await main(['--','-private'],()=>Buffer.from('true'))).code,0);
  for (const args of [[],['--invalid'],['x','y'],['private-missing-fixture.json'],['.']]) {
    const result=await main(args);
    assert.equal(result.code,2);
    assert.doesNotMatch(result.output,/private|missing|fixture|invalid/);
  }
});
