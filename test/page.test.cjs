'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8').replace(/\r\n?/g,'\n');
const page=read('index.html');
class Element {
  constructor(){this.children=[];this.style={};this.value='';this.clientHeight=360;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(){this.children=[];}
  setAttribute(name,value){this[name]=value;}
  setSelectionRange(a,b){this.highlight=this.value.slice(a,b);}
  focus(){} click(){} scrollIntoView(){}
}
function open() {
  const ui=Object.fromEntries([...page.matchAll(/\sid="(\w+)"/g)].map(m=>[m[1],new Element()]));
  const files=[];
  const scope=vm.createContext({document:{getElementById:id=>ui[id],createElement:()=>new Element()},
    URL:{createObjectURL:b=>{files.push(b);return 'blob:mock';}},Blob,TextDecoder,Option:Element,
    confirm:()=>true,setTimeout:()=>{}});
  const run=code=>vm.runInContext(code,scope);
  run(page.split('<script>')[1].split('</script>')[0]);
  return {ui,files,run};
}
test('offline build includes license and renders only text',()=>{
  assert.ok(page.includes(read('LICENSE').trim()));
  assert.match(page,/connect-src 'none'/);
  assert.doesNotMatch(page,/\b(innerHTML|outerHTML|localStorage|sessionStorage|fetch|XMLHttpRequest|indexedDB)\b/);
});
test('example matches fixture and filters never change the positional report',async()=>{
  const {ui,files}=open();
  assert.equal(ui.source.value,read('example/order.json').trim());
  assert.equal(ui.list.children.length,7);
  ui.tiles.children[1].onclick();
  assert.equal(ui.list.children.length,3);
  ui.list.children[0].children[2].onclick();
  assert.equal(ui.source.highlight,'9007199254740993');
  ui.save.onclick();
  const raw=await files[0].text();
  assert.equal(JSON.parse(raw).findings.length,7);
  assert.doesNotMatch(raw,/role|workspace|9007199|reader/);
  ui.sample.value='wide';ui.sample.onchange();
  assert.equal(ui.list.children.length,6);
  ui.sample.value='nested';ui.sample.onchange();
  assert.equal(ui.list.children.length,5);
});
test('editing hides details and resets exports, syntax failures do not retain old rows',()=>{
  const {ui,files}=open();
  ui.source.value='{"private":1e999}';ui.source.oninput();
  assert.equal(ui.reveal.checked,false);
  ui.run.onclick();
  assert.equal(ui.reveal.checked,false);
  assert.equal(ui.list.children.length,1);
  ui.source.value='{"secret":}';ui.source.oninput();ui.run.onclick();
  assert.equal(ui.list.children.length,0);
  assert.equal(ui.save.disabled,true);
  assert.doesNotMatch(ui.notice.textContent,/secret/);
  ui.save.onclick();
  assert.equal(files.length,0);
});
test('paging works and late file reads cannot restore cleared inputs',async()=>{
  const {ui,run}=open();
  ui.source.value='['+'0,'.repeat(19)+'0]';ui.source.oninput();ui.run.onclick();
  assert.equal(ui.list.children.length,16);
  ui.next.onclick();
  assert.equal(ui.list.children.length,4);
  const pending=run("openFile(new Blob(['-0']))");
  ui.clear.onclick();
  await pending;
  assert.equal(ui.source.value,'');
  assert.equal(ui.save.disabled,true);
});
