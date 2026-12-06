# ForgeVyn brand assets

Primary mark: `forgevyn-mark.svg` — exact ForgeVyn green `#22c55e` on transparent background.

Use these files everywhere so the brand stays identical across platforms:

| Platform / surface | Asset |
| --- | --- |
| Browser tabs / search results | `favicon.ico`, `favicon-16x16.png`, `favicon-32x32.png` |
| Next.js app icon | `../app/icon.png`, `../app/favicon.ico` |
| iOS / iPadOS home screen | `apple-touch-icon.png`, `../app/apple-icon.png` |
| Safari pinned tab | `safari-pinned-tab.svg` |
| Android / PWA launcher | `android-chrome-192x192.png`, `android-chrome-512x512.png`, `forgevyn-icon-192.png`, `forgevyn-icon-512.png` |
| Android adaptive / maskable icons | `maskable-icon-192.png`, `maskable-icon-512.png` |
| Windows tiles / desktop | `mstile-150x150.png`, `browserconfig.xml` |
| Social / search previews | `forgevyn-social.png`, `../app/opengraph-image.png`, `../app/twitter-image.png` |
| Dark backgrounds | `forgevyn-mark-white.svg` |
| High-resolution / future native apps | `forgevyn-icon-1024.png` |

Generate all assets again with:

```bash
node scripts/generate-brand.mjs
```

Rules:

- The mark is ForgeVyn green `#22c55e`.
- The app background is `#060913`.
- Never tint, gradient, rename or redraw the mark.
- Keep the square transparent PNG for app icons that apply their own mask.
- Use the maskable PNGs only where Android requires safe-zone padding.
