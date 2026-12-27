'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {scan,report,decode,limits}=require('../src/core.js');
const single=text=>scan(text).rows[0];

test('decimal comparisons distinguish real changes from spelling and range warnings',()=>{
  const cases = {
    same:['0','1','-10','0.1','-0.5','9007199254740991','5e-324'],
    format:['0.000','1.00','1e0','10000.0e-4','1.2300e-4','0.1e1','-4e+003','0.0e-777'],
    integer:['9007199254740993','9007199254740993.0','-90071992547409930e-1',
      '9.007199254740993e15','1000000000000000128','9223372036854775807'],
    decimal:['0.1234567890123456789','1.00000000000000001','-4e-324','9007199254740993.1'],
    wideExact:['9007199254740992','9007199254740994','-9007199254740994','1.0e21','9.007199254740994E15'],
    wideRounded:['1000000000000000100','-1000000000000000100','1e23','1e308'],
    negativeZero:['-0','-0.0','-0e+10','-0.00e-999'],
    overflow:['1e309','-1e400','1e'+'9'.repeat(2000)],
    underflow:['1e-324','-1e-600','-1e-'+'9'.repeat(2000)]
  };
  for (const [kind,tokens] of Object.entries(cases)) for (const token of tokens) {
    const row=single(token);
    assert.equal(row.kind,kind,token);
    assert.equal(row.after,JSON.stringify(JSON.parse(token)));
  }
});

test('an exactly representable integer may stringify to a different decimal integer',()=>{
  const value='1000000000000000128';
  assert.equal(BigInt(JSON.parse(value)),BigInt(value));
  assert.equal(single(value).after,'1000000000000000100');
  assert.equal(single(value).kind,'integer');
  assert.equal(single('1000000000000000100').kind,'wideRounded');
});

test('a seeded integer oracle cross-checks numerical equality across sign and exponent forms',()=>{
  let state=91n;
  for (let n=0;n<600;n++) {
    state=(state*48271n+17n)%10000000000000000000n;
    const value=n%2?-state:state;
    const raw=value.toString()+'00.00e-2';
    const row=single(raw);
    assert.equal(row.kind==='integer',BigInt(row.after)!==value);
    if (row.kind.startsWith('wide')) {
      assert.equal(row.kind==='wideExact',BigInt(JSON.parse(raw))===value);
    }
  }
});

test('decoded keys match across escapes without normalizing case, composition or object scope',()=>{
  const text='{"x":true,"X":false,"\\u0078":null,"é":"s","e\\u0301":"t",'+
    '"😀":false,"\\ud83d\\ude00":true,"":{},"":[],"nested":[{"x":true},{"x":false}]}';
  const result=scan(text);
  assert.equal(result.counts.duplicate,3);
  assert.equal(result.totals.numbers,0);
  for (const r of result.rows) {
    assert.equal(JSON.parse(text.slice(r.previous.offset,r.previousEnd)),JSON.parse(text.slice(r.at.offset,r.end)));
  }
  assert.equal(scan('{"a\\\\b":null,"a\\u005cb":null}').counts.duplicate,1);
  assert.equal(scan('{"__proto__":0,"__proto__":1,"constructor":null}').counts.duplicate,1);
});

test('multiple overwrites keep each previous location and remove shadowed numbers from losses',()=>{
  const text='{\r\n "k":{"x":1e400,"x":-0},\r\n "\\u006b":[9007199254740993],\r "k":1.00\n}';
  const result=scan(text);
  assert.deepEqual(result.counts,{duplicate:3,changed:0,sign:0,wide:0,format:1,same:0,discarded:3});
  assert.equal(result.loss,3);
  const last=result.rows.filter(r=>r.kind==='duplicate').at(-1);
  assert.equal(last.previous.line,3);
  assert.equal(last.at.line,4);
  assert.equal(last.at.col,2);
  assert.ok(result.rows.filter(r=>r.kind==='discarded').every(r=>r.after===null));
  assert.equal(JSON.stringify(JSON.parse(text)),'{"k":1}');
});

test('UTF-16 columns and physical lines preserve escaped characters and original offsets',()=>{
  const text='[ "😀", -0,\r\n\t{"a":0,"\\u0061":1e400}\r]';
  const result=scan(text);
  assert.deepEqual(result.rows[0].at,{line:1,col:9,offset:8});
  const duplicate=result.rows[2];
  assert.equal(duplicate.at.line,2);
  assert.equal(duplicate.previous.col,3);
  assert.equal(duplicate.at.col,9);
  for (const row of result.rows) assert.ok(text.slice(row.at.offset,row.end));
});

test('valid primitives, nested structures, punctuation in strings and whitespace',()=>{
  for (const text of [
    'null','true','false','[]','{}','""','"\\\\\\"\\/\\b\\f\\n\\r\\t\\u0000"',
    '"\\ud800"','["{\\"k\\":1}","1e400",false,null,{},[]]',' \n\t\r  {"\\n":"a"}\t'
  ]) {
    assert.doesNotThrow(()=>JSON.parse(text));
    assert.equal(scan(text).rows.length,0);
  }
});

test('reject malformed input before returning any partial result',()=>{
  for (const text of [
    '', ' ', '01', '-01', '+2', '1.', '-.1', '00', '0x10', '1e', '1e+', '-',
    'NaN','Infinity','true false','nullx','[1,]','[,1]','[','{','{"x":1,}',
    '{"x" 1}','{x:0}','{"x":1 "y":2}','[1 2]','{"x":}','// no\n1','/*x*/null',
    '"x\n"','"\\z"','"\\u0"','"\\uZZZZ"','"\u0000"','"ends\\','"open','\ufeff{}','\u00a0null'
  ]) {
    assert.throws(()=>JSON.parse(text));
    assert.throws(()=>scan(text),e=>!!(e.code && e.at && e.at.line>0 && e.at.col>0),text);
  }
  assert.throws(()=>scan('[\r\n0,\r\n]'),e=>e.code==='value' && e.at.line===3 && e.at.col===1);
});

test('bounded recursion, token size, number of values and text length are inclusive',()=>{
  const nest=n=>'['.repeat(n)+']'.repeat(n);
  assert.equal(scan(nest(limits.depth)).totals.values,limits.depth);
  assert.throws(()=>scan(nest(limits.depth+1)),{code:'depth'});
  assert.equal(single('1'.repeat(limits.number)).kind,'overflow');
  assert.throws(()=>scan('1'.repeat(limits.number+1)),{code:'numberSize'});
  const list=n=>'['+'null,'.repeat(n-2)+'null]';
  assert.equal(scan(list(limits.nodes)).totals.values,limits.nodes);
  assert.throws(()=>scan(list(limits.nodes+1)),{code:'nodes'});
  assert.equal(scan(' '.repeat(limits.units-1)+'1').totals.numbers,1);
  assert.throws(()=>scan(' '.repeat(limits.units)+'1'),{code:'size'});
});

test('strict UTF-8 keeps a leading BOM visible to the parser',()=>{
  assert.equal(decode(Buffer.from('{"雪":true}')),'{"雪":true}');
  assert.throws(()=>scan(decode(Buffer.from('\ufeff{}'))),{code:'bom'});
  assert.throws(()=>decode(Buffer.from([255])),{code:'encoding'});
  assert.throws(()=>decode(new ArrayBuffer(limits.bytes+1)),{code:'size'});
});

test('report and syntax errors do not reveal field names, strings or numeric values',()=>{
  const data=scan('{"secret":"private","secret":9007199254740993,"note":0.1234567890123456789}');
  const result=report(data);
  assert.deepEqual(result.findings[0],{kind:'duplicate',at:{line:1,col:21},previous:{line:1,col:2}});
  assert.doesNotMatch(JSON.stringify(result),/secret|private|9007199|123456|after|offset|note/);
  assert.throws(()=>scan('{"secret":private}'),err=>!/secret|private/.test(err.message));
});
