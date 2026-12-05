/**
 * NLM Enhancer - 零依赖轻量 UTF-8 ZIP 打包器 (NLM.MiniZip)
 * 职责：纯原生 JS 生成标准 PKZIP (STORE 模式 + IEEE CRC32 + UTF-8 文件名标志)
 * 遵循 SRP 规范，单文件 < 90 行
 */

var NLM = (typeof self !== 'undefined' ? self : window).NLM || {};
if (typeof self !== 'undefined') self.NLM = NLM;
if (typeof window !== 'undefined') window.NLM = NLM;

NLM.MiniZip = (() => {
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function u16(v) { return [v & 0xff, (v >>> 8) & 0xff]; }
  function u32(v) { return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]; }

  function createZipBlob(entries) {
    const enc = new TextEncoder();
    const parts = [];
    const centrals = [];
    let offset = 0;

    (entries || []).forEach(entry => {
      const nameBytes = enc.encode(String(entry.name || 'file.txt').replace(/^[\\/]+/, ''));
      const data = entry.content instanceof Uint8Array
        ? entry.content
        : enc.encode(String(entry.content ?? ''));
      const crc = crc32(data);
      const size = data.length;

      const localHeader = new Uint8Array([
        0x50, 0x4b, 0x03, 0x04, ...u16(20), ...u16(0x0800), ...u16(0),
        ...u16(0), ...u16(0), ...u32(crc), ...u32(size), ...u32(size),
        ...u16(nameBytes.length), ...u16(0)
      ]);
      parts.push(localHeader, nameBytes, data);

      const centralHeader = new Uint8Array([
        0x50, 0x4b, 0x01, 0x02, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0),
        ...u16(0), ...u16(0), ...u32(crc), ...u32(size), ...u32(size),
        ...u16(nameBytes.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
        ...u32(0), ...u32(offset)
      ]);
      centrals.push(centralHeader, nameBytes);
      offset += localHeader.length + nameBytes.length + size;
    });

    const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
    const count = (entries || []).length;
    const endRecord = new Uint8Array([
      0x50, 0x4b, 0x05, 0x06, ...u16(0), ...u16(0),
      ...u16(count), ...u16(count), ...u32(centralSize), ...u32(offset), ...u16(0)
    ]);

    return new Blob([...parts, ...centrals, endRecord], { type: 'application/zip' });
  }

  return { createZipBlob };
})();
