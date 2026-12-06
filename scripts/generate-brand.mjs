import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const GREEN = "#22c55e";
const DARK = "#060913";

const root = process.cwd();
const brandDir = join(root, "public", "brand");
const appDir = join(root, "app");

await mkdir(brandDir, { recursive: true });

const markSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <g fill="${GREEN}">
    <rect x="65" y="96" width="363" height="92" rx="46"/>
    <rect x="65" y="96" width="104" height="320" rx="52"/>
    <rect x="96" y="212" width="242" height="92" rx="46"/>
    <circle cx="407" cy="230" r="30"/>
    <circle cx="362" cy="286" r="36"/>
  </g>
  <g fill="#ffffff">
    <rect x="82" y="212" width="68" height="30" rx="15"/>
    <rect x="101" y="193" width="30" height="68" rx="15"/>
  </g>
</svg>`;

await writeFile(join(brandDir, "forgevyn-mark.svg"), markSvg, "utf8");

const whiteMarkSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <g fill="#ffffff">
    <rect x="65" y="96" width="363" height="92" rx="46"/>
    <rect x="65" y="96" width="104" height="320" rx="52"/>
    <rect x="96" y="212" width="242" height="92" rx="46"/>
    <circle cx="407" cy="230" r="30"/>
    <circle cx="362" cy="286" r="36"/>
  </g>
  <g fill="${DARK}">
    <rect x="82" y="212" width="68" height="30" rx="15"/>
    <rect x="101" y="193" width="30" height="68" rx="15"/>
  </g>
</svg>`;

await writeFile(join(brandDir, "forgevyn-mark-white.svg"), whiteMarkSvg, "utf8");

async function renderMark(size, background) {
  let image = sharp(Buffer.from(markSvg), { density: 384 }).resize(size, size, {
    fit: "contain",
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  });

  if (!background) return image.png().toBuffer();

  const mark = await image.png().toBuffer();
  const bg = await sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background,
    },
  })
    .png()
    .toBuffer();

  return sharp(bg).composite([{ input: mark, left: 0, top: 0 }]).png().toBuffer();
}

const iconSizes = [16, 32, 48, 64, 128, 180, 192, 256, 384, 512, 1024];

for (const size of iconSizes) {
  const png = await renderMark(size);
  await writeFile(join(brandDir, `forgevyn-icon-${size}.png`), png);
}

// Apple touch icon needs no transparency.
await writeFile(
  join(brandDir, "apple-touch-icon.png"),
  await renderMark(180, DARK),
);

// Common platform-specific filenames for static hosts and native wrappers.
await writeFile(join(brandDir, "favicon-16x16.png"), await renderMark(16));
await writeFile(join(brandDir, "favicon-32x32.png"), await renderMark(32));
await writeFile(join(brandDir, "android-chrome-192x192.png"), await renderMark(192));
await writeFile(join(brandDir, "android-chrome-512x512.png"), await renderMark(512));
await writeFile(join(brandDir, "mstile-150x150.png"), await renderMark(150, DARK));

await writeFile(
  join(brandDir, "browserconfig.xml"),
  `<?xml version="1.0" encoding="utf-8"?>
<browserconfig>
  <msapplication>
    <tile>
      <square150x150logo src="/brand/mstile-150x150.png"/>
      <TileColor>${DARK}</TileColor>
    </tile>
  </msapplication>
</browserconfig>
`,
  "utf8",
);

await writeFile(
  join(brandDir, "safari-pinned-tab.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <g fill="${GREEN}">
    <rect x="65" y="96" width="363" height="92" rx="46"/>
    <rect x="65" y="96" width="104" height="320" rx="52"/>
    <rect x="96" y="212" width="242" height="92" rx="46"/>
    <circle cx="407" cy="230" r="30"/>
    <circle cx="362" cy="286" r="36"/>
  </g>
</svg>
`,
  "utf8",
);

// Maskable icons keep the mark inside the safe zone.
for (const size of [192, 512]) {
  const inner = Math.round(size * 0.72);
  const pad = Math.round((size - inner) / 2);
  const mark = await sharp(Buffer.from(markSvg), { density: 384 })
    .resize(inner, inner, { fit: "contain" })
    .png()
    .toBuffer();

  const composed = await sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: DARK,
    },
  })
    .composite([{ input: mark, left: pad, top: pad }])
    .png()
    .toBuffer();

  await writeFile(join(brandDir, `maskable-icon-${size}.png`), composed);
}

// Favicon ICO with multiple PNG entries.
const icoSizes = [16, 32, 48];
const icoEntries = [];
for (const size of icoSizes) {
  icoEntries.push(await renderMark(size));
}

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(icoEntries.length, 4);

const directorySize = 16 * icoEntries.length;
let offset = 6 + directorySize;
const directory = Buffer.alloc(directorySize);
const imageData = [];

icoEntries.forEach((png, index) => {
  const size = icoSizes[index];
  const entryOffset = index * 16;
  directory.writeUInt8(size >= 256 ? 0 : size, entryOffset);
  directory.writeUInt8(size >= 256 ? 0 : size, entryOffset + 1);
  directory.writeUInt8(0, entryOffset + 2);
  directory.writeUInt8(0, entryOffset + 3);
  directory.writeUInt16LE(1, entryOffset + 4);
  directory.writeUInt16LE(32, entryOffset + 6);
  directory.writeUInt32LE(png.length, entryOffset + 8);
  directory.writeUInt32LE(offset, entryOffset + 12);
  offset += png.length;
  imageData.push(png);
});

const ico = Buffer.concat([header, directory, ...imageData]);
await writeFile(join(appDir, "favicon.ico"), ico);
await writeFile(join(brandDir, "favicon.ico"), ico);

// Next.js app icon conventions.
await writeFile(join(appDir, "icon.png"), await renderMark(512));
await writeFile(join(appDir, "apple-icon.png"), await renderMark(180, DARK));

// Social preview.
const socialSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <radialGradient id="glow" cx="32%" cy="50%" r="55%">
      <stop offset="0%" stop-color="${GREEN}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${GREEN}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="${DARK}"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <g transform="translate(88 151) scale(0.66)">
    <g fill="${GREEN}">
      <rect x="65" y="96" width="363" height="92" rx="46"/>
      <rect x="65" y="96" width="104" height="320" rx="52"/>
      <rect x="96" y="212" width="242" height="92" rx="46"/>
      <circle cx="407" cy="230" r="30"/>
      <circle cx="362" cy="286" r="36"/>
    </g>
    <g fill="#ffffff">
      <rect x="82" y="212" width="68" height="30" rx="15"/>
      <rect x="101" y="193" width="30" height="68" rx="15"/>
    </g>
  </g>
  <text x="430" y="284" fill="#ffffff" font-family="Arial, Helvetica, sans-serif" font-size="104" font-weight="700">ForgeVyn</text>
  <text x="436" y="362" fill="${GREEN}" font-family="Arial, Helvetica, sans-serif" font-size="44" font-weight="600">Play. Build. Earn.</text>
  <text x="436" y="430" fill="#94a3b8" font-family="Arial, Helvetica, sans-serif" font-size="30">Community-made browser games</text>
  <text x="436" y="478" fill="#94a3b8" font-family="Arial, Helvetica, sans-serif" font-size="30">Build yours in Studio · Publish from MCP</text>
</svg>`;

const socialPng = await sharp(Buffer.from(socialSvg), { density: 144 })
  .resize(1200, 630)
  .png()
  .toBuffer();

await writeFile(join(brandDir, "forgevyn-social.png"), socialPng);
await writeFile(join(appDir, "opengraph-image.png"), socialPng);
await writeFile(join(appDir, "twitter-image.png"), socialPng);
await writeFile(
  join(appDir, "opengraph-image.alt.txt"),
  "ForgeVyn — Play. Build. Earn. Community-made browser games.",
  "utf8",
);
await writeFile(
  join(appDir, "twitter-image.alt.txt"),
  "ForgeVyn — Play. Build. Earn. Community-made browser games.",
  "utf8",
);

console.log("Brand assets generated.");
