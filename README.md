# Crate Digger

Scan your vinyl, then flip through your collection like a crate. Works in any browser and installs on iPhone as a Home Screen app.

**Live app:** https://teacherbackinclass.github.io/crate-digger-/ (GitHub Pages, deployed from `main`)

## Put it on your iPhone

1. Open the live link in **Safari**.
2. Tap **Share**, then **Add to Home Screen**.
3. Open Crate Digger from the new icon. It runs full-screen and works offline.

## Where your data lives

- Records and photos are saved **only on your device**, in the browser's IndexedDB. No account, no server, no cost.
- Installed Home Screen apps are exempt from iOS's automatic clean-up of website data. In a normal Safari tab, iOS may clear data after weeks without use, so install it.
- **Settings › Save a backup** creates one `.json` file with everything, photos included. On iPhone choose **Save to Files › iCloud Drive** for a free copy off the phone. **Restore a backup** loads it on any device.
- Discogs is only used to look records up (covers, genres, tracklists). Optionally, scans can also be added to your Discogs collection.

## Scanning

- Barcodes are read by ZXing-C++ compiled to WebAssembly (`vendor/`), bundled with the app so it works offline. It's much faster and more forgiving than the old JavaScript reader, and Safari has no built-in barcode reader.
- One clean read of a 12 or 13 digit barcode is enough, since those carry a check digit.
- **Snap the barcode** reads a still photo, which beats glare and curved shrink-wrap.
- No barcode? Search by artist and title or catalog number, or add the record by hand.
- Newer iPhones can't focus very close: hold the record about a hand's length away. When the camera allows zoom, the app starts slightly zoomed in.

## Collection views

- **Flip**: a carousel. Swipe, drag with the mouse, use the mouse wheel, the arrow buttons, or the left and right arrow keys. Enter opens the record.
- **Covers**: front covers in a grid, tap one to flip it to the back. Your own photos are used first, then Discogs images.
- **List**: collapsible drop-down sections per category, plus a "Jump to a record" menu.
- **Group by** genre, style, decade, artist A–Z or your own shelves. Category chips filter to one group.

## Development

No build step. Serve the folder over http and open it:

```
python3 -m http.server 8000
```

Files: `index.html`, `css/app.css`, `js/app.js` (UI), `js/db.js` (IndexedDB), `js/discogs.js` (rate-limited API queue), `js/scanner.js` (camera + barcode reader), `sw.js` (offline cache: bump `VERSION` when files change), `manifest.webmanifest`.

Data from the first version (saved in localStorage) is moved into the new storage automatically on first launch.
