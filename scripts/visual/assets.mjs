const types = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8', json: 'application/json',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  webp: 'image/webp', gif: 'image/gif', woff: 'font/woff', woff2: 'font/woff2',
};

export const extension = path => path.split('.').at(-1).toLowerCase();
export const media = path => Object.hasOwn(types, extension(path)) ? types[extension(path)] : undefined;
export const visualAsset = path => /\.(?:svg|png|jpe?g|webp|gif|woff2?)$/i.test(path);

const imageSize = (w, h) => w > 0 && h > 0 && w <= 4096 && h <= 4096 && w * h <= 8 * 1024 * 1024;

function jpeg(bytes) {
  if (!bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return false;
  for (let pos = 2, scans = 0; pos + 8 < bytes.length && scans < 128; scans++) {
    if (bytes[pos++] !== 0xff) return false;
    while (bytes[pos] === 0xff) pos++;
    if (pos + 8 >= bytes.length) return false;
    const marker = bytes[pos++];
    const length = bytes.readUInt16BE(pos);
    if (length < 2 || pos + length > bytes.length || marker === 0xda) return false;
    if ([0xc0, 0xc1, 0xc2, 0xc3].includes(marker)) {
      return length >= 8 && imageSize(bytes.readUInt16BE(pos + 5), bytes.readUInt16BE(pos + 3));
    }
    pos += length;
  }
  return false;
}

function webp(bytes, signature) {
  if (bytes.length < 30 || !signature.startsWith('RIFF') || signature.slice(8) !== 'WEBP') return false;
  switch (bytes.subarray(12, 16).toString('latin1')) {
    case 'VP8X': return !(bytes[20] & 2) &&
      imageSize(1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3));
    case 'VP8L': return bytes[20] === 0x2f &&
      imageSize(1 + (bytes.readUInt16LE(21) & 0x3fff), 1 + ((bytes.readUIntLE(22, 3)) >> 6 & 0x3fff));
    case 'VP8 ': return bytes.subarray(23, 26).equals(Buffer.from('9d012a', 'hex')) &&
      imageSize(bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff);
    default: return false;
  }
}

export function safeAsset(path, bytes, hasSensitiveContent) {
  if (!visualAsset(path) || hasSensitiveContent(bytes.toString('latin1'))) return false;
  const marker = bytes.subarray(0, 12).toString('latin1');
  switch (extension(path)) {
    case 'svg': return false; // Checked as UTF-8 text by callers.
    case 'png': return bytes.length >= 33 &&
      bytes.subarray(0, 16).toString('hex') === '89504e470d0a1a0a0000000d49484452' &&
      imageSize(bytes.readUInt32BE(16), bytes.readUInt32BE(20));
    case 'jpg':
    case 'jpeg': return jpeg(bytes);
    case 'webp': return webp(bytes, marker);
    case 'gif': return bytes.length >= 13 && /^(?:GIF87a|GIF89a)/.test(marker) &&
      imageSize(bytes.readUInt16LE(6), bytes.readUInt16LE(8));
    case 'woff': return bytes.length >= 44 && marker.startsWith('wOFF') &&
      bytes.readUInt32BE(16) <= 8 * 1024 * 1024;
    case 'woff2': return bytes.length >= 48 && marker.startsWith('wOF2') &&
      bytes.readUInt32BE(16) <= 8 * 1024 * 1024;
    default: return false;
  }
}
