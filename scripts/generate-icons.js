import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c;
    }
    crc32.table = table;
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xFF];
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function makeChunk(type, data) {
  const len = data.length;
  const buf = Buffer.alloc(4 + 4 + len + 4);
  buf.writeUInt32BE(len, 0);
  buf.write(type, 4, 4, 'ascii');
  data.copy(buf, 8);
  const typeAndData = buf.subarray(4, 8 + len);
  buf.writeUInt32BE(crc32(typeAndData), 8 + len);
  return buf;
}

function createPng(width, height, getPixel) {
  const header = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8 bit per channel
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // deflated
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // non-interlaced
  const ihdrChunk = makeChunk('IHDR', ihdr);

  // Raw data with 1 filter byte per scanline
  const rowSize = 1 + width * 4;
  const rawData = Buffer.alloc(height * rowSize);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowSize;
    rawData[rowOffset] = 0; // None filter
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = getPixel(x, y, width, height);
      const pxOffset = rowOffset + 1 + x * 4;
      rawData[pxOffset] = r;
      rawData[pxOffset + 1] = g;
      rawData[pxOffset + 2] = b;
      rawData[pxOffset + 3] = a;
    }
  }

  const deflated = zlib.deflateSync(rawData, { level: 9 });
  const idatChunk = makeChunk('IDAT', deflated);
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([header, ihdrChunk, idatChunk, iendChunk]);
}

// 12-pointed star vertices relative to center (-0.5 to +0.5)
const starVertices = [
  [0, -0.42], [0.08, -0.14], [0.38, -0.20], [0.18, 0.02],
  [0.32, 0.32], [0.05, 0.18], [-0.12, 0.40], [-0.13, 0.14],
  [-0.40, 0.12], [-0.20, -0.06], [-0.30, -0.34], [-0.06, -0.18]
];

function isInsidePolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = ((yi > y) !== (yj > y)) &&
      (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToPoly(x, y, poly) {
  // distance from (x,y) to polygon boundary
  let minDist = 1e9;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const x1 = poly[j][0], y1 = poly[j][1];
    const x2 = poly[i][0], y2 = poly[i][1];
    const l2 = (x2 - x1)**2 + (y2 - y1)**2;
    let t = ((x - x1)*(x2 - x1) + (y - y1)*(y2 - y1)) / l2;
    t = Math.max(0, Math.min(1, t));
    const px = x1 + t * (x2 - x1);
    const py = y1 + t * (y2 - y1);
    const d = Math.hypot(x - px, y - py);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

function renderAppIcon(isMaskable) {
  return (x, y, w, h) => {
    const nx = (x / w) * 2 - 1;
    const ny = (y / h) * 2 - 1;

    // Corner radius for standard app icon
    let bgAlpha = 1;
    if (!isMaskable) {
      const cornerR = 0.28;
      const qx = Math.max(0, Math.abs(nx) - (1 - cornerR));
      const qy = Math.max(0, Math.abs(ny) - (1 - cornerR));
      const dist = Math.hypot(qx, qy);
      if (dist > cornerR) {
        bgAlpha = Math.max(0, 1 - (dist - cornerR) / (2 / w));
      }
    }

    if (bgAlpha <= 0) return [0, 0, 0, 0];

    // Background violet gradient: #8b5cf6 -> #5b21b6
    const t = (nx + ny + 2) / 4;
    const rBg = Math.round(139 * (1 - t) + 91 * t);
    const gBg = Math.round(92 * (1 - t) + 33 * t);
    const bBg = Math.round(246 * (1 - t) + 182 * t);

    // Star scale: slightly smaller on maskable to stay inside safe zone
    const scale = isMaskable ? 0.72 : 0.88;
    const px = nx / scale;
    const py = ny / scale;

    const inside = isInsidePolygon(px, py, starVertices);
    const d = distToPoly(px, py, starVertices);
    const pixelSize = 2 / (w * scale);
    let starCoverage = 0;
    if (inside) {
      starCoverage = Math.min(1, 0.5 + d / pixelSize);
    } else {
      starCoverage = Math.max(0, 0.5 - d / pixelSize);
    }

    // Blend white/gold sparkle on top of violet bg
    const starR = 255, starG = 255, starB = 255;
    const outR = Math.round(starR * starCoverage + rBg * (1 - starCoverage));
    const outG = Math.round(starG * starCoverage + gBg * (1 - starCoverage));
    const outB = Math.round(starB * starCoverage + bBg * (1 - starCoverage));
    const outA = Math.round(255 * bgAlpha);

    return [outR, outG, outB, outA];
  };
}

function renderOpenGraph() {
  return (x, y, w, h) => {
    // 1200x630 banner
    const nx = (x / w) * 2 - 1;
    const ny = (y / h) * 2 - 1;

    // Deep luminous dark navy/violet gradient
    const t = (nx * 0.5 + ny * 0.5 + 1) / 2;
    const rBg = Math.round(18 * (1 - t) + 40 * t);
    const gBg = Math.round(16 * (1 - t) + 20 * t);
    const bBg = Math.round(35 * (1 - t) + 85 * t);

    // Centered icon emblem on left/center
    const cx = -0.35, cy = 0;
    const emblemSize = 0.45;
    const ex = (nx - cx) / emblemSize;
    const ey = (ny - cy) / emblemSize;

    if (Math.abs(ex) <= 1 && Math.abs(ey) <= 1) {
      const cornerR = 0.3;
      const qx = Math.max(0, Math.abs(ex) - (1 - cornerR));
      const qy = Math.max(0, Math.abs(ey) - (1 - cornerR));
      const dist = Math.hypot(qx, qy);
      if (dist <= cornerR) {
        // inside emblem
        const sx = ex / 0.85;
        const sy = ey / 0.85;
        const insideStar = isInsidePolygon(sx, sy, starVertices);
        if (insideStar) {
          return [255, 255, 255, 255];
        }
        return [124, 58, 237, 255]; // violet
      }
    }

    return [rBg, gBg, bBg, 255];
  };
}

const publicDir = path.resolve('public');
if (!fs.existsSync(publicDir)) {
  fs.mkdirSync(publicDir, { recursive: true });
}

console.log('Generating PWA icons...');
fs.writeFileSync(path.join(publicDir, 'icon-192.png'), createPng(192, 192, renderAppIcon(false)));
fs.writeFileSync(path.join(publicDir, 'icon-512.png'), createPng(512, 512, renderAppIcon(false)));
fs.writeFileSync(path.join(publicDir, 'icon-maskable-192.png'), createPng(192, 192, renderAppIcon(true)));
fs.writeFileSync(path.join(publicDir, 'icon-maskable-512.png'), createPng(512, 512, renderAppIcon(true)));
fs.writeFileSync(path.join(publicDir, 'opengraph.jpg'), createPng(1200, 630, renderOpenGraph()));
console.log('All icons generated successfully!');
