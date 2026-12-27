'use strict';

const JsonRoundtrip = (() => {
  const limits = { bytes: 1048576, units: 1048576, depth: 96, nodes: 60000, number: 2048 };
  const errors = {
    input: '请输入 JSON 文本。', size: '单份文件限 1 MiB，文本限 1,048,576 个 UTF-16 码元。',
    encoding: '文件必须使用有效的 UTF-8 编码。', bom: '开头含 BOM，原样传给 JSON.parse 会失败。',
    empty: '请输入一个 JSON 值。', value: '此处需要一个 JSON 值。', extra: '根值结束后仍有其他内容。',
    key: '对象键须用双引号包围。', colon: '对象键后需要冒号。', comma: '此处需要逗号或对应的结束括号。',
    control: '字符串中不能直接包含控制字符。', escape: '字符串转义不合法。', string: '字符串缺少结束双引号。',
    number: '数字格式有误，请检查前导零、小数点或指数。', numberSize: '单个数字最多 2,048 个字符。',
    depth: '容器嵌套最多 96 层。', nodes: '最多检查 60,000 个 JSON 值，含数组与对象。'
  };
  const types = {
    duplicate: '重复键', integer: '整数改变', decimal: '小数改变', overflow: '溢出为 null',
    underflow: '下溢为零', negativeZero: '负零丢符号', wideExact: '超界 · 可精确表示',
    wideRounded: '超界 · 内部舍入', format: '仅写法改变', same: '原样写回', discarded: '所在值被覆盖'
  };
  const bucket = {
    duplicate:'duplicate', integer:'changed', decimal:'changed', overflow:'changed', underflow:'changed',
    negativeZero:'sign', wideExact:'wide', wideRounded:'wide', format:'format', same:'same', discarded:'discarded'
  };
  function reject(code, at) {
    throw Object.assign(new Error(errors[code]), { code, at });
  }
  function decode(bytes) {
    if (bytes.byteLength > limits.bytes) reject('size');
    try { return new TextDecoder('utf-8', { fatal:true, ignoreBOM:true }).decode(bytes); }
    catch { reject('encoding'); }
  }

  // Exact nonzero decimal = sign × digits × 10^power. Never expand an input exponent.
  function decimal(text) {
    const negative = text[0] === '-';
    const [coefficient, exponent = '0'] = text.slice(negative ? 1 : 0).split(/[Ee]/);
    const [whole, fraction = ''] = coefficient.split('.');
    const all = whole + fraction;
    let start = 0, end = all.length;
    while (start < end && all[start] === '0') start++;
    if (start === end) return { negative, digits:'0', power:0n };
    while (all[end - 1] === '0') end--;
    const power = BigInt(exponent) + BigInt(all.length - end - fraction.length);
    return { negative, digits:all.slice(start, end), power };
  }

  function classify(token) {
    const number = JSON.parse(token);
    const after = JSON.stringify(number);
    if (!Number.isFinite(number)) return { kind:'overflow', after };
    const before = decimal(token);
    if (number === 0 && before.digits !== '0') return { kind:'underflow', after };
    if (Object.is(number,-0)) return { kind:'negativeZero', after };
    const written = decimal(after);
    if (before.digits !== written.digits || before.power !== written.power || before.negative !== written.negative) {
      return { kind:before.power >= 0n ? 'integer' : 'decimal', after };
    }
    if (Number.isInteger(number) && !Number.isSafeInteger(number)) {
      // Only reached for an unchanged, finite integer, at most 309 decimal digits.
      const exact = BigInt(number < 0 ? -number : number) === BigInt(before.digits) * 10n ** before.power;
      return { kind:exact ? 'wideExact' : 'wideRounded', after };
    }
    return { kind:token === after ? 'same' : 'format', after };
  }

  // Recursive descent retains the tokens that ordinary object construction discards.
  function scan(text) {
    if (typeof text !== 'string') reject('input');
    if (text.length > limits.units) reject('size');
    const rows = [];
    const totals = { values:0, objects:0, numbers:0 };
    let i = 0, line = 1, lineStart = 0;
    const spot = () => ({ line, col:i - lineStart + 1, offset:i });
    const fail = code => reject(code, spot());
    if (text[0] === '\ufeff') fail('bom');
    function spaces() {
      while (i < text.length) {
        const c = text[i];
        if (c === ' ' || c === '\t') { i++; continue; }
        if (c !== '\n' && c !== '\r') break;
        i += c === '\r' && text[i+1] === '\n' ? 2 : 1;
        line++;
        lineStart = i;
      }
    }
    function string() {
      i++;
      while (i < text.length) {
        if (text[i] === '"') { i++; return; }
        if (text.charCodeAt(i) < 32) fail('control');
        if (text[i++] !== '\\') continue;
        if (text[i] === 'u') {
          i++;
          for (let j = 0; j < 4; j++, i++) {
            if (i === text.length || !/[0-9a-fA-F]/.test(text[i])) fail('escape');
          }
        } else {
          if (i === text.length || !'"\\/bfnrt'.includes(text[i])) fail('escape');
          i++;
        }
      }
      fail('string');
    }
    const digit = () => text.charCodeAt(i) >= 48 && text.charCodeAt(i) <= 57;
    function digits() {
      if (!digit()) fail('number');
      while (digit()) i++;
    }
    function numeric() {
      const at = spot();
      if (text[i] === '-') i++;
      if (text[i] === '0') {
        i++;
        if (digit()) fail('number');
      } else digits();
      if (text[i] === '.') { i++; digits(); }
      if (text[i] === 'e' || text[i] === 'E') {
        i++;
        if (text[i] === '-' || text[i] === '+') i++;
        digits();
      }
      if (i - at.offset > limits.number) reject('numberSize', at);
      totals.numbers++;
      rows.push({ at, end:i, ...classify(text.slice(at.offset,i)) });
    }
    function container(depth, object) {
      if (depth > limits.depth) fail('depth');
      if (object) totals.objects++;
      const members = object ? new Map() : null;
      const close = object ? '}' : ']';
      i++;
      spaces();
      if (text[i] === close) { i++; return; }
      for (;;) {
        let field;
        if (object) {
          if (text[i] !== '"') fail('key');
          const at = spot();
          string();
          const name = JSON.parse(text.slice(at.offset,i));
          const previous = members.get(name);
          if (previous) {
            // Ignore numeric rewrites in values absent from the final object.
            // Nested duplicate events are still useful locations in the source.
            for (let n = previous.start; n < previous.stop; n++) {
              if (rows[n].kind === 'duplicate') continue;
              rows[n].kind = 'discarded';
              rows[n].after = null;
            }
            rows.push({ kind:'duplicate', at, end:i, previous:previous.at, previousEnd:previous.end });
          }
          field = { at, end:i, start:rows.length };
          members.set(name, field);
          spaces();
          if (text[i] !== ':') fail('colon');
          i++;
          spaces();
        }
        value(depth);
        if (field) field.stop = rows.length;
        spaces();
        if (text[i] === close) { i++; return; }
        if (text[i] !== ',') fail('comma');
        i++;
        spaces();
      }
    }
    function value(depth) {
      if (++totals.values > limits.nodes) fail('nodes');
      const c = text[i];
      if (c === '{' || c === '[') return container(depth+1,c === '{');
      if (c === '"') return string();
      if (c === '-' || digit()) return numeric();
      if (text.startsWith('true',i) || text.startsWith('null',i)) { i+=4; return; }
      if (text.startsWith('false',i)) { i+=5; return; }
      fail('value');
    }
    spaces();
    if (i === text.length) fail('empty');
    value(0);
    spaces();
    if (i !== text.length) fail('extra');
    const counts = { duplicate:0, changed:0, sign:0, wide:0, format:0, same:0, discarded:0 };
    for (const row of rows) counts[bucket[row.kind]]++;
    const loss = counts.duplicate + counts.changed + counts.sign;
    return { totals, counts, loss, rows };
  }

  // Positive allowlist. Do not place input, keys, paths or numeric rewrites in a report.
  const location = at => ({ line:at.line, col:at.col });
  function report({totals,counts,loss,rows}) {
    const findings = rows.filter(r=>r.kind !== 'same').map(r=>{
      const issue = { kind:r.kind, at:location(r.at) };
      if (r.previous) issue.previous = location(r.previous);
      return issue;
    });
    return { totals, counts, loss, findings };
  }
  return { scan, report, decode, limits, errors, types, bucket };
})();

if (typeof module !== 'undefined') module.exports = JsonRoundtrip;
