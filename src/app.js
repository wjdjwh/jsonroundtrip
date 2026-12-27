const $ = id => document.getElementById(id);
const source = $('source');
const core = JsonRoundtrip;
const examples = {
  mixed: [
    '{',
    '  "workspace": {',
    '    "role": "reader",',
    '    "\\u0072ole": "editor"',
    '  },',
    '  "order": 9007199254740993,',
    '  "ratio": 0.1234567890123456789,',
    '  "limit": 1e400,',
    '  "offset": -0,',
    '  "counter": 9007199254740994,',
    '  "price": 14.00',
    '}'
  ].join('\n'),
  wide: '[\n  9007199254740991,\n  9007199254740992,\n  9007199254740993,\n  9007199254740994,\n  1000000000000000100,\n  1000000000000000128,\n  1e23\n]',
  nested: '{\n  "box": { "n": 1e400 },\n  "box": [\n    { "a": 2, "\\u0061": 3 },\n    { "a": 4 }\n  ],\n  "tiny": 1e-400,\n  "text": "9007199254740993"\n}'
};
const filters = {
  focus:'全部提示', all:'所有数字与重复键', duplicate:'重复键', changed:'数值改变',
  sign:'负零丢符号', wide:'超界但值相同', format:'仅写法改变', same:'原样写回', discarded:'被覆盖的数字'
};
const descriptions = {
  duplicate:'同一对象中后值覆盖前值', integer:'写回的整数值不同', decimal:'写回的十进制值不同',
  overflow:'超出有限数范围，写回 null', underflow:'非零值写回为零', negativeZero:'零的负号未保留',
  wideExact:'超出安全整数范围，写回值相同', wideRounded:'内部舍入，写回十进制值相同',
  format:'数学值相同，写法改变', same:'数字按原样写回', discarded:'这个数字所在的值已被覆盖'
};
const pageSize = 16;
let result = null, selected = [], page = 0, example = '', job = 0, lineCount = 1;
function el(tag,text,cls='') {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  e.className = cls;
  return e;
}
function notice(text,warning=false) {
  $('notice').className = warning ? 'warn' : '';
  $('notice').textContent = text;
}
function gutter() {
  const height = 26;
  const start = Math.floor(source.scrollTop / height);
  const end = Math.min(lineCount,start + Math.ceil(source.clientHeight / height) + 2);
  const values = [];
  for (let n=start; n<end; n++) values.push(n+1);
  $('lines').textContent = values.join('\n');
  $('lines').style.top = -(source.scrollTop % height)+'px';
}
function measure() {
  const text = source.value;
  lineCount = 1;
  if (text.length <= core.limits.units) {
    for (let i=0; i<text.length; i++) if (text[i]==='\n') lineCount++;
    $('size').textContent = lineCount+' 行 · '+text.length+' 码元';
  } else $('size').textContent = '超出长度限制';
  gutter();
}
function busy(value) {
  source.disabled = $('open').disabled = $('run').disabled = $('sample').disabled = value;
}
function resetResults(message='点击“检查 JSON”查看结果。',warn=false) {
  result = null;
  selected = [];
  $('list').replaceChildren();
  $('tiles').replaceChildren();
  $('filter').replaceChildren();
  $('summary').textContent = '';
  $('empty').textContent = message;
  $('empty').className = warn ? 'warn' : '';
  $('result').hidden = true;
  $('empty').hidden = false;
  $('save').disabled = $('reveal').disabled = true;
  $('reveal').checked = false;
}
function load(text, name='') {
  job++;
  busy(false);
  resetResults();
  example = name;
  $('sample').value = name;
  source.value = text;
  source.scrollTop = source.scrollLeft = 0;
  measure();
  notice('粘贴一份 JSON 或选择 UTF-8 文件。文件最多 1 MiB。');
  if (text) run();
  else source.focus();
}
function locate(at,end) {
  source.focus({preventScroll:true});
  source.setSelectionRange(at.offset,end);
  source.scrollTop = Math.max(0,(at.line-1)*26 - source.clientHeight/2 + 24);
  if (source.scrollWidth > source.clientWidth) {
    // Estimate the start of the selected token using tab stops and the local font.
    const current = source.value.slice(at.offset-at.col+1,at.offset);
    const style = getComputedStyle(source);
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = style.fontSize+' '+style.fontFamily;
    const width = ctx.measureText(current.replaceAll('\t','  ')).width;
    source.scrollLeft = Math.max(0,width-source.clientWidth/4);
  }
  source.scrollIntoView({block:'nearest'});
  notice('已定位到第 '+at.line+' 行第 '+at.col+' 列。列按 UTF-16 码元计。');
}
function jump(at,end) {
  const node=el('button',at.line+':'+at.col,'locate');
  node.title='定位第 '+at.line+' 行第 '+at.col+' 列';
  node.onclick=()=>locate(at,end);
  return node;
}
function preview(text) {
  const short = text.length>110 ? text.slice(0,55)+'…'+text.slice(-40) : text;
  return short.replace(/[\p{Bidi_Control}\u2028\u2029]/gu,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
}
function render() {
  if (!result) return;
  const list = $('list'), raw = source.value;
  const start = page*pageSize, end = Math.min(start+pageSize, selected.length);
  const reveal = $('reveal').checked;
  list.replaceChildren();
  for (const row of selected.slice(start,end)) {
    const node = el('div',undefined,'entry');
    const body = el('div',undefined,'body');
    if (reveal) {
      const original = preview(raw.slice(row.at.offset,row.end));
      if (row.previous) {
        body.append(el('bdi',preview(raw.slice(row.previous.offset,row.previousEnd))),el('span','→'),el('bdi',original));
      } else {
        body.append(el('bdi',original));
        if (row.kind==='discarded') body.append(el('span','已被覆盖'));
        else if (row.after!==raw.slice(row.at.offset,row.end)) body.append(el('span','→'),el('bdi',row.after));
        if (row.kind==='wideRounded') {
          body.append(el('small','内部整数 '+preview(BigInt(JSON.parse(row.after)).toString())));
        }
      }
    } else body.textContent = descriptions[row.kind];
    if (row.previous) body.append(jump(row.previous,row.previousEnd));
    node.append(el('span',core.types[row.kind],'tag '+core.bucket[row.kind]),body,jump(row.at,row.end));
    list.append(node);
  }
  if (!selected.length) list.append(el('p',result.rows.length?'本项没有记录。':'没有数字或重复键。','noRows'));
  $('summary').textContent = selected.length ? (start+1)+'–'+end+' / '+selected.length+' 条' : '0 条';
  $('pages').hidden = selected.length<=pageSize;
  $('prev').disabled = !page;
  $('next').disabled = end>=selected.length;
}
function filter(kind) {
  if (!result) return;
  page = 0;
  $('filter').value = kind;
  selected = result.rows.filter(r=>kind==='all' || (kind==='focus' ? r.kind!=='same' : core.bucket[r.kind]===kind));
  for (const tile of $('tiles').children) tile.setAttribute('aria-pressed',String(tile.value===kind));
  render();
}
function run() {
  resetResults();
  try { result=core.scan(source.value); }
  catch (err) {
    const error = core.errors[err.code] || '无法检查此文本。';
    const at = err.at;
    resetResults((at?'第 '+at.line+' 行第 '+at.col+' 列 · ':'') + error,true);
    if (at) locate(at,Math.min(at.offset+1,source.value.length));
    notice(error,true);
    return;
  }
  $('result').hidden=false;
  $('empty').hidden=true;
  $('save').disabled=$('reveal').disabled=false;
  $('reveal').checked=!!example;
  for (const [id,label,cls] of [['duplicate','重复键','risk'],['changed','数值改变','risk'],
    ['sign','负零丢失','review'],['wide','超界未变','review']]) {
    const button = el('button',undefined,result.counts[id] ? cls : '');
    button.value = id;
    button.append(el('b',result.counts[id]),label);
    button.onclick = ()=>filter($('filter').value===id?'focus':id);
    $('tiles').append(button);
  }
  const focus = result.rows.length - result.counts.same;
  for (const [id,name] of Object.entries(filters)) {
    const count = id==='all' ? result.rows.length : id==='focus' ? focus : result.counts[id];
    $('filter').append(new Option(name+' · '+count,id));
  }
  filter(focus?'focus':'all');
  notice((example?'虚构示例　·　':'')+'共 '+result.totals.numbers+' 个数字，'+result.totals.objects+' 个对象。位置按钮显示行号和列号。');
}
async function openFile(file) {
  if (!file) return;
  const current=++job;
  busy(true);
  resetResults('正在读取…');
  try {
    if (file.size>core.limits.bytes) throw Error(core.errors.size);
    const bytes = await file.arrayBuffer();
    if (current!==job) return;
    if (bytes.byteLength!==file.size) throw Error();
    const text = core.decode(bytes);
    load(text);
    if (!text) run();
  } catch (err) {
    if (current!==job) return;
    const message = file.size>core.limits.bytes ? core.errors.size : core.errors[err.code] || '无法读取文件。';
    busy(false);
    resetResults(message,true);
    notice('未载入新文件，输入框仍保留上次内容。',true);
  }
}
source.oninput = ()=>{
  example = $('sample').value = '';
  resetResults();
  measure();
  notice('输入已更新，重新检查后再导出。');
};
source.onpaste = e=>{
  if (!e.clipboardData) return;
  const text = e.clipboardData.getData('text/plain');
  if (text.length>core.limits.units) {
    e.preventDefault();
    resetResults(core.errors.size,true);
    notice('粘贴内容过长，已保留原输入。',true);
  } else if (example) {
    e.preventDefault();
    load(text);
  }
};
source.onscroll=gutter;
$('clear').onclick=()=>load('');
$('open').onclick=()=>$('file').click();
$('file').onchange=()=>{
  const file=$('file').files[0];
  $('file').value='';
  openFile(file);
};
$('sample').onchange=()=>{
  if (!example && source.value && !confirm('载入示例将替换现有内容，继续吗？')) {
    $('sample').value='';
    return;
  }
  const name=$('sample').value;
  load(examples[name],name);
};
$('run').onclick=run;
$('reveal').onchange=render;
$('filter').onchange=()=>filter($('filter').value);
for (const key of ['prev','next']) $(key).onclick=()=>{
  if (!result || $(key).disabled) return;
  page+=key==='prev' ? -1 : 1;
  render();
  $('tiles').scrollIntoView({block:'nearest'});
};
$('explain').onclick=()=>{ $('help').open=true; $('help').scrollIntoView({block:'nearest'}); };
$('save').onclick=()=>{
  if (!result) return;
  const a=el('a');
  const blob = new Blob([JSON.stringify(core.report(result),null,2)],{type:'application/json;charset=utf-8'});
  a.href=URL.createObjectURL(blob);
  a.download='JsonRoundtrip'+(example?'-example':'')+'.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
};
load(examples.mixed,'mixed');
