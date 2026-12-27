#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const core = require('./src/core.js');
const help = [
  'JsonRoundtrip 0.1.0',
  'Usage: node cli.cjs [--json] [--] INPUT.json',
  'Use - for UTF-8 stdin. Limit: 1 MiB. No keys or values are printed.',
  'Exit 0: no overwritten properties, changed values or lost minus zeros.',
  'Exit 1: at least one of those changes. Exit 2: invalid or incomplete input.'
].join('\n');
const position = p => p.line + ':' + p.col;
const stop = code => { throw Object.assign(new Error(),{code}); };

async function readLocal(name) {
  if (name === '-') {
    const chunks = [];
    let length = 0;
    for await (const chunk of process.stdin) {
      length += chunk.length;
      if (length > core.limits.bytes) stop('size');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  if (!name || /^[\\/]{2}|^[a-z][a-z\d+.-]*:\/\//i.test(name) || !fs.lstatSync(name).isFile()) stop('file');
  const handle = fs.openSync(name,'r');
  try {
    if (!fs.fstatSync(handle).isFile()) stop('file');
    const bytes = Buffer.alloc(core.limits.bytes+1);
    let size = 0;
    while (size < bytes.length) {
      const n = fs.readSync(handle,bytes,size,bytes.length-size,null);
      if (!n) break;
      size += n;
    }
    return bytes.subarray(0,size);
  } finally { fs.closeSync(handle); }
}
function summary(report) {
  const {totals:t,counts:c,findings} = report;
  return [
    'JsonRoundtrip  ' + t.values + ' values, ' + t.numbers + ' numbers',
    c.duplicate+' duplicate keys, '+c.changed+' changed numbers, '+c.sign+' lost negative zeros',
    c.wide+' unchanged wide integers, '+c.format+' format changes, '+c.discarded+' discarded numbers',
    ...findings.map(f=>position(f.at)+'  '+f.kind+(f.previous?'  replaces '+position(f.previous):''))
  ].join('\n');
}
async function main(args, read = readLocal) {
  let json=false, flags=true;
  const files=[];
  try {
    for (const arg of args) {
      if (flags && arg==='--') flags=false;
      else if (flags && arg==='--json') json=true;
      else if (flags && ['--help','-h'].includes(arg)) return {code:0,output:help};
      else if (flags && arg!=='-' && arg.startsWith('-')) stop('usage');
      else files.push(arg);
    }
    if (files.length!==1) stop('usage');
    const report = core.report(core.scan(core.decode(await read(files[0]))));
    return { code:report.loss ? 1 : 0, output:json ? JSON.stringify(report) : summary(report) };
  } catch (err) {
    const error = Object.hasOwn(core.errors,err.code) || err.code==='usage' ? err.code : 'file';
    const detail = { error };
    if (err.at) detail.at = {line:err.at.line,col:err.at.col};
    return {code:2,output:json?JSON.stringify(detail):
      'Cannot inspect input. '+error+(detail.at?' at '+position(detail.at):'')+'. See --help.'};
  }
}
if (require.main === module) main(process.argv.slice(2)).then(({code,output})=>{
  (code===2 && !output.startsWith('{')?process.stderr:process.stdout).write(output+'\n');
  process.exitCode=code;
});
module.exports = { main };
