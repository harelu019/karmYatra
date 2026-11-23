import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

const publicDir = path.resolve('public');
if (!fs.existsSync(publicDir)) {
  fs.mkdirSync(publicDir, { recursive: true });
}

// ── 1. Squircle Emblem SVG (Standard Desktop, iOS, Browser Tab) ──
// Outer canvas: 512x512. Rounded squircle: 480x480 at (16,16) with rx=108.
// Emblem: Center at (256, 256), exact karmyatra. 6-pointed crystal star from Navbar.
const squircleSvg = Buffer.from(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="lumina-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#9333ea" />
      <stop offset="40%" stop-color="#7c3aed" />
      <stop offset="100%" stop-color="#581c87" />
    </linearGradient>
    <linearGradient id="inner-glow" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.25" />
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0.0" />
    </linearGradient>
    <filter id="star-shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="6" stdDeviation="8" flood-color="#000000" flood-opacity="0.35" />
    </filter>
  </defs>

  <!-- Squircle Base with Rich karmyatra. Gradient -->
  <rect x="16" y="16" width="480" height="480" rx="108" fill="url(#lumina-grad)" />

  <!-- Subtle Top Highlight Border -->
  <rect x="16" y="16" width="480" height="480" rx="108" fill="none" stroke="url(#inner-glow)" stroke-width="3" />

  <!-- Centered karmyatra. Diamond Emblem -->
  <g filter="url(#star-shadow)">
    <path
      d="M 256 123 L 281.2 214 L 375 193 L 309.2 258.8 L 351.2 354 L 263 309.2 L 214 382 L 209.8 284 L 116 281.2 L 188.8 225.2 L 155.2 137 L 239.2 188.8 Z"
      fill="#ffffff"
      fill-opacity="0.98"
    />
  </g>
</svg>
`);

// ── 2. Full-Bleed Maskable SVG (Android Adaptive Icons) ──
// Android crops to circle/squircle. No transparent edges; emblem stays inside 80% safe zone.
const maskableSvg = Buffer.from(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="lumina-mask-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#9333ea" />
      <stop offset="40%" stop-color="#7c3aed" />
      <stop offset="100%" stop-color="#581c87" />
    </linearGradient>
    <filter id="mask-shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#000000" flood-opacity="0.35" />
    </filter>
  </defs>

  <!-- Full-bleed background extending to all edges -->
  <rect width="512" height="512" fill="url(#lumina-mask-grad)" />

  <!-- Centered karmyatra. Diamond Emblem within Safe Zone (80% circle) -->
  <g filter="url(#mask-shadow)">
    <path
      d="M 256 123 L 281.2 214 L 375 193 L 309.2 258.8 L 351.2 354 L 263 309.2 L 214 382 L 209.8 284 L 116 281.2 L 188.8 225.2 L 155.2 137 L 239.2 188.8 Z"
      fill="#ffffff"
      fill-opacity="0.98"
    />
  </g>
</svg>
`);

// ── 3. Apple Touch Icon SVG (180x180, Full Bleed Solid Corner) ──
const appleTouchSvg = Buffer.from(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="180" height="180">
  <defs>
    <linearGradient id="apple-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#9333ea" />
      <stop offset="40%" stop-color="#7c3aed" />
      <stop offset="100%" stop-color="#581c87" />
    </linearGradient>
    <filter id="apple-shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#000000" flood-opacity="0.3" />
    </filter>
  </defs>
  <rect width="180" height="180" fill="url(#apple-grad)" />
  <g transform="translate(-3.6, -3.6) scale(0.36)" filter="url(#apple-shadow)">
    <path
      d="M 256 123 L 281.2 214 L 375 193 L 309.2 258.8 L 351.2 354 L 263 309.2 L 214 382 L 209.8 284 L 116 281.2 L 188.8 225.2 L 155.2 137 L 239.2 188.8 Z"
      fill="#ffffff"
      fill-opacity="0.98"
    />
  </g>
</svg>
`);

// ── 4. OpenGraph Banner SVG (1200x630) ──
const ogBannerSvg = Buffer.from(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630">
  <defs>
    <linearGradient id="og-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#180b2c" />
      <stop offset="50%" stop-color="#120723" />
      <stop offset="100%" stop-color="#090312" />
    </linearGradient>
    <linearGradient id="emblem-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#9333ea" />
      <stop offset="50%" stop-color="#7c3aed" />
      <stop offset="100%" stop-color="#581c87" />
    </linearGradient>
    <filter id="og-glow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="16" stdDeviation="28" flood-color="#7c3aed" flood-opacity="0.5" />
    </filter>
  </defs>
  <rect width="1200" height="630" fill="url(#og-bg)" />

  <!-- Left emblem tile -->
  <g transform="translate(180, 165)" filter="url(#og-glow)">
    <rect width="300" height="300" rx="68" fill="url(#emblem-grad)" />
    <g transform="translate(-6, -6) scale(0.61)">
      <path
        d="M 256 123 L 281.2 214 L 375 193 L 309.2 258.8 L 351.2 354 L 263 309.2 L 214 382 L 209.8 284 L 116 281.2 L 188.8 225.2 L 155.2 137 L 239.2 188.8 Z"
        fill="#ffffff"
        fill-opacity="0.98"
      />
    </g>
  </g>

  <!-- Typography -->
  <text x="540" y="295" font-family="system-ui, -apple-system, sans-serif" font-size="64" font-weight="800" fill="#ffffff" letter-spacing="-1">karmyatra.</text>
  <text x="540" y="350" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="600" fill="#a78bfa" letter-spacing="2">DAILY REFLECTION JOURNAL</text>
  <text x="540" y="400" font-family="system-ui, -apple-system, sans-serif" font-size="18" fill="#94a3b8">Your private journal to reflect, track habits, and achieve goals.</text>
</svg>
`);

// ── 5. Windows Standard BMP DIB Helper ──
// Builds uncompressed 32-bit DIB (BITMAPINFOHEADER + bottom-up BGRA + 1-bit AND mask)
function createBmpDib(w, h, rgbaRaw) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);         // biSize
  header.writeInt32LE(w, 4);           // biWidth
  header.writeInt32LE(h * 2, 8);       // biHeight (doubled for ICO XOR + AND mask)
  header.writeUInt16LE(1, 12);         // biPlanes
  header.writeUInt16LE(32, 14);        // biBitCount
  header.writeUInt32LE(0, 16);         // biCompression (BI_RGB)
  header.writeUInt32LE(w * h * 4, 20); // biSizeImage

  const pixelData = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const srcY = h - 1 - y; // Bottom-up
    for (let x = 0; x < w; x++) {
      const srcIdx = (srcY * w + x) * 4;
      const dstIdx = (y * w + x) * 4;
      pixelData[dstIdx] = rgbaRaw[srcIdx + 2];     // B
      pixelData[dstIdx + 1] = rgbaRaw[srcIdx + 1]; // G
      pixelData[dstIdx + 2] = rgbaRaw[srcIdx];     // R
      pixelData[dstIdx + 3] = rgbaRaw[srcIdx + 3]; // A
    }
  }

  const andMask = Buffer.alloc(Math.ceil((w * h) / 8), 0);
  return Buffer.concat([header, pixelData, andMask]);
}

async function generateAll() {
  console.log('Generating complete production-grade PWA icon suite...');

  // Save SVG favicon
  fs.writeFileSync(path.join(publicDir, 'favicon.svg'), squircleSvg);

  // Standard square icons (purpose: "any")
  const standardSizes = [16, 32, 48, 64, 72, 96, 128, 144, 152, 192, 256, 384, 512];
  for (const s of standardSizes) {
    const png = await sharp(squircleSvg).resize(s, s).png().toBuffer();
    fs.writeFileSync(path.join(publicDir, `icon-${s}.png`), png);
  }

  // Maskable icons (purpose: "maskable" for Android adaptive icons)
  const maskable192 = await sharp(maskableSvg).resize(192, 192).png().toBuffer();
  fs.writeFileSync(path.join(publicDir, 'icon-maskable-192.png'), maskable192);

  const maskable512 = await sharp(maskableSvg).resize(512, 512).png().toBuffer();
  fs.writeFileSync(path.join(publicDir, 'icon-maskable-512.png'), maskable512);

  // Apple touch icon (180x180, solid corner full-bleed background for iOS Safari)
  const appleTouchPng = await sharp(appleTouchSvg).resize(180, 180).png().toBuffer();
  fs.writeFileSync(path.join(publicDir, 'apple-touch-icon.png'), appleTouchPng);

  // OpenGraph banner (1200x630 JPEG)
  const ogJpg = await sharp(ogBannerSvg).jpeg({ quality: 92 }).toBuffer();
  fs.writeFileSync(path.join(publicDir, 'opengraph.jpg'), ogJpg);

  // Windows Multi-Resolution favicon.ico (16, 32, 48, 64 standard BMP DIBs + 256 PNG)
  const dibSizes = [16, 32, 48, 64];
  const dibImages = [];

  for (const s of dibSizes) {
    const rawRgba = await sharp(squircleSvg).resize(s, s).raw().toBuffer();
    const dib = createBmpDib(s, s, rawRgba);
    dibImages.push({ width: s, height: s, buffer: dib, isPng: false });
  }

  // Add 256x256 as PNG inside ICO (Windows Vista / 10 / 11 modern high-DPI desktop shortcuts)
  const png256 = await sharp(squircleSvg).resize(256, 256).png().toBuffer();
  dibImages.push({ width: 0, height: 0, buffer: png256, isPng: true, realSize: 256 }); // 0 means 256 in ICO spec

  const count = dibImages.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);     // Reserved
  header.writeUInt16LE(1, 2);     // ICO type (1 = icon)
  header.writeUInt16LE(count, 4); // Count of images

  const entries = Buffer.alloc(count * 16);
  let offset = 6 + count * 16;

  for (let i = 0; i < count; i++) {
    const img = dibImages[i];
    const entryOffset = i * 16;
    entries.writeUInt8(img.width, entryOffset);                     // Width (0 = 256)
    entries.writeUInt8(img.height, entryOffset + 1);                // Height (0 = 256)
    entries.writeUInt8(0, entryOffset + 2);                         // Color count
    entries.writeUInt8(0, entryOffset + 3);                         // Reserved
    entries.writeUInt16LE(1, entryOffset + 4);                      // Color planes
    entries.writeUInt16LE(32, entryOffset + 6);                     // Bits per pixel
    entries.writeUInt32LE(img.buffer.length, entryOffset + 8);      // Size
    entries.writeUInt32LE(offset, entryOffset + 12);                // Offset
    offset += img.buffer.length;
  }

  const ico = Buffer.concat([header, entries, ...dibImages.map(img => img.buffer)]);
  fs.writeFileSync(path.join(publicDir, 'favicon.ico'), ico);

  console.log('✅ Generated all icons, maskable icons, apple-touch-icon, native favicon.ico, and OpenGraph banner successfully!');
}

generateAll().catch(err => {
  console.error('Failed generating icons:', err);
  process.exit(1);
});
