// Script to generate valid PNG icons using Node.js built-in zlib and fs
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

function createPng(size) {
  const width = size;
  const height = size;

  // We will draw a gradient background with rounded corners and a bright "Q" or spark icon
  const rawData = Buffer.alloc(height * (1 + width * 4));
  let pos = 0;

  const center = size / 2;
  const radius = size * 0.46;

  for (let y = 0; y < height; y++) {
    rawData[pos++] = 0; // Filter type: None
    for (let x = 0; x < width; x++) {
      const dx = x - center;
      const dy = y - center;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist <= radius) {
        // Gradient from Deep Indigo (37, 99, 235) to Violet (139, 92, 246)
        const t = (x + y) / (width + height);
        let r = Math.round(30 + 100 * t);
        let g = Math.round(110 - 20 * t);
        let b = Math.round(230 + 25 * t);
        let a = 255;

        // Anti-aliasing edge
        if (dist > radius - 1) {
          a = Math.round(255 * (radius - dist));
        }

        // Inner sparkle / Q shape
        // Center cross or star
        const adx = Math.abs(dx);
        const ady = Math.abs(dy);
        const isStar = (adx < size * 0.12 && ady < size * 0.35) || 
                       (ady < size * 0.12 && adx < size * 0.35) ||
                       (adx < size * 0.22 && ady < size * 0.22 && (adx + ady) < size * 0.28);
        
        if (isStar) {
          r = 255;
          g = 255;
          b = 255;
        }

        rawData[pos++] = r;
        rawData[pos++] = g;
        rawData[pos++] = b;
        rawData[pos++] = a;
      } else {
        // Transparent
        rawData[pos++] = 0;
        rawData[pos++] = 0;
        rawData[pos++] = 0;
        rawData[pos++] = 0;
      }
    }
  }

  const compressed = zlib.deflateSync(rawData);

  function crc32(buf) {
    let crc = -1;
    for (let i = 0; i < buf.length; i++) {
      let byte = buf[i];
      for (let j = 0; j < 8; j++) {
        if ((crc ^ byte) & 1) {
          crc = (crc >>> 1) ^ 0xEDB88320;
        } else {
          crc = crc >>> 1;
        }
        byte = byte >>> 1;
      }
    }
    return (crc ^ -1) >>> 0;
  }

  function makeChunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    const crcVal = crc32(Buffer.concat([typeBuf, data]));
    crcBuf.writeUInt32BE(crcVal, 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // 8 bits per channel
  ihdrData[9] = 6; // RGBA
  ihdrData[10] = 0; // Deflate
  ihdrData[11] = 0; // Filter method 0
  ihdrData[12] = 0; // Interlace 0 (no interlace)

  const ihdrChunk = makeChunk('IHDR', ihdrData);
  const idatChunk = makeChunk('IDAT', compressed);
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

const outDir = path.join(__dirname, 'assets', 'icons');
[16, 32, 48, 128].forEach(size => {
  const png = createPng(size);
  fs.writeFileSync(path.join(outDir, `icon${size}.png`), png);
  console.log(`Generated icon${size}.png (${png.length} bytes)`);
});
