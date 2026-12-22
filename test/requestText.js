/*
 * The text a binary or JSON request stands for (SpinalHub docs/feature-answer-protocol.md, "Requests"), written from
 * the spec, not from the connector : the tests that read the requests check them in every format.
 */
'use strict';

function binaryText(buf) {
  if (buf.length === 0) return '';
  if (buf[0] !== 1) throw new Error(`binary request of version ${buf[0]}`);
  let pos = 1;
  const names = [];
  const uv = () => {
    let v = 0;
    let mul = 1;
    for (;;) {
      if (pos >= buf.length) throw new Error('cut binary request');
      const b = buf[pos++];
      v += (b & 0x7f) * mul;
      if (!(b & 0x80)) return v;
      mul *= 128;
    }
  };
  const bytes = () => {
    const n = uv();
    const b = buf.subarray(pos, pos + n);
    pos += n;
    return b;
  };
  const str = () => new TextDecoder().decode(bytes());
  const raw = () => Buffer.from(bytes()).toString('latin1'); // a word of the text, as is
  const name = () => {
    const k = uv();
    if (k === 0) return raw();
    if (k === 1) {
      const i = uv();
      return (names[i] = raw());
    }
    return names[k - 2];
  };
  const out = [];
  while (pos < buf.length) {
    const code = buf[pos++];
    switch (code) {
      case 1: out.push(`s ${raw()} `); break;
      case 2: out.push(`S ${uv()} `); break;
      case 3: out.push(`U ${uv()} ${raw()} `); break;
      case 4: out.push('E '); break;
      case 5: out.push(`l ${uv()} ${uv()} `); break;
      case 6: out.push(`L ${uv()} ${raw()} `); break;
      case 7: out.push(`r ${uv()} ${uv()} `); break;
      case 8: out.push(`R ${uv()} ${name()} `); break;
      case 9: out.push(`T ${uv()} ${name()} `); break;
      case 10: out.push(`h ${uv()} ${uv()} ${raw()} ${raw()} `); break;
      case 11: out.push(`N ${uv()} ${name()} `); break;
      case 12: {
        const id = uv();
        out.push(`C ${id} ${String(Buffer.from(buf.subarray(pos, pos + 8)).readDoubleLE(0))} `);
        pos += 8;
        break;
      }
      case 13: out.push(`C ${uv()} ${encodeURI(str())} `); break;
      case 14: { const id = uv(); out.push(`C ${id} ${buf[pos++] ? 1 : 0} `); break; }
      case 15: out.push(`C ${uv()} ${uv()} `); break;
      case 16: {
        const id = uv();
        const items = [];
        for (let n = uv(); n > 0; n--) items.push(uv());
        out.push(`C ${id} ${items.join(',')} `);
        break;
      }
      case 17: {
        const id = uv();
        const parts = [];
        for (let n = uv(); n > 0; n--) {
          const key = str();
          parts.push(`${key}:${uv()}`);
        }
        out.push(`C ${id} ${parts.join(',')} `);
        break;
      }
      case 18: { const id = uv(); out.push(`C ${id} ${str()} `); break; }
      // SpinalHub 4.5.0 (docs/feature-merge-ops.md): append to a list, remove from it, add to a value
      case 21:
      case 22: {
        const id = uv();
        const items = [];
        for (let n = uv(); n > 0; n--) items.push(uv());
        out.push(`${code === 21 ? 'A' : 'X'} ${id} ${items.join(',')} `);
        break;
      }
      case 23: {
        const id = uv();
        out.push(`I ${id} ${String(Buffer.from(buf.subarray(pos, pos + 8)).readDoubleLE(0))} `);
        pos += 8;
        break;
      }
      // SpinalHub 4.6.15 alpha (docs/feature-list-delta.md): a change of a list made on a version, a whole list asked
      case 29: {
        const id = uv();
        const kind = buf[pos++];
        let text = `${kind <= 3 ? uv() : 0},${'axsAXS'.charAt(kind - 1)}`;
        if (kind % 3 === 0) text += `,${uv()},${uv()}`;
        for (let n = uv(); n > 0; n--) text += `,${uv()}`;
        out.push(`D ${id} ${text} `);
        break;
      }
      case 30: out.push(`Z ${uv()} `); break;
      // SpinalHub 4.7.0 alpha (docs/feature-graph-node.md): a change of the links of a node, the children of a node
      // by page, the nodes of static ids
      case 31: {
        const id = uv();
        const kind = ' ieaxrmcdCDg'.charAt(buf[pos++]);
        const fields = { i: 'i', e: 'i', a: 'rin', x: 'rn', r: 'r', m: 'ri', c: 'n', d: 'n', C: 'rn', D: 'rn', g: '' }[kind];
        if (fields === undefined) throw new Error('unknown change of a node in a binary request');
        let text = kind;
        for (const field of fields) {
          if (field === 'r') text += `,${encodeURIComponent(str())}`;
          else if (field === 'i') text += `,${uv()}`;
          else for (let n = uv(); n > 0; n--) text += `,${uv()}`;
        }
        out.push(`K ${id} ${text} `);
        break;
      }
      case 32: out.push(`M ${uv()} ${uv()} ${encodeURIComponent(str())},${uv()},${uv()},${uv()} `); break;
      case 33: {
        const cb = uv();
        const flags = uv();
        const ids = [];
        for (let n = uv(); n > 0; n--) ids.push(encodeURIComponent(str()));
        out.push(`J ${cb} ${flags} ${ids.join(',')} `);
        break;
      }
      default:
        throw new Error(`unknown command ${code} in a binary request`);
    }
  }
  return out.join('');
}

function jsonText(text) {
  const doc = JSON.parse(text);
  if (doc[0] !== 1) throw new Error('JSON request of another version');
  return doc
    .slice(1)
    .map((cmd) => {
      const [letter, ...args] = cmd;
      if ((letter === 'A' || letter === 'X') && Array.isArray(args[1])) return `${letter} ${args[0]} ${args[1].join(',')} `;
      if (letter !== 'C') return [letter, ...args].join(' ') + ' ';
      const [id, kind, v] = args;
      const data =
        kind === 'V' ? String(typeof v === 'number' ? v : v)
        : kind === 'S' ? encodeURI(v)
        : kind === 'B' ? (v ? 1 : 0)
        : kind === 'L' ? v.join(',')
        : kind === 'A' ? Object.keys(v).map((k) => `${k}:${v[k]}`).join(',')
        : v;
      return `C ${id} ${data} `;
    })
    .join('');
}

/** the text of a request body, whatever its format */
function requestText(body, contentType) {
  const type = String(contentType || '').split(';')[0].trim();
  if (type === 'application/x-spinal-commands') return binaryText(body);
  if (type === 'application/json') return jsonText(body.toString());
  return body.toString();
}

module.exports = { requestText };
