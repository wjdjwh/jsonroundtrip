'use strict';
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname,name),'utf8').replace(/\r\n?/g,'\n');
const code = ['src/core.js','src/app.js'].map(read).join('\n');
const license = read('LICENSE').trim();
if (/<\/script/i.test(code) || license.includes('--')) throw Error('Invalid inline source');
const page = read('src/page.html')
  .replace('/* STYLE */',()=>read('src/style.css'))
  .replace('/* SCRIPT */',()=>code)
  .replace('<!-- LICENSE -->',()=> '<!--\n'+license+'\n-->');
if (process.argv.includes('--check')) {
  if (page!==read('index.html')) throw Error('Rebuild index.html with node build.cjs');
} else fs.writeFileSync(path.join(__dirname,'index.html'),page);
