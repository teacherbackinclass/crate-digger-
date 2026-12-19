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

- **Rack**: records stand on a gentle arc. The one in the middle is side-on, so you see only its spine; records turn in toward it with even gaps, all facing the same way, so you see fronts to the right of the middle and backs to the left. Swipe, drag with the mouse, use the wheel, the arrows or the left/right keys. **Lights on/off** switches between a dark and a light shelf. On wide screens a frosted panel shows the record count and filters by category.
- **Stack**: sleeves layered vertically, receding above and below a hero cover. Swipe or drag up and down, or use the up/down keys.
- **Covers**: front covers in a grid; tap to flip to the back.
- **List**: collapsible drop-down sections per category, plus a "Jump to a record" menu.
- **True sizes**: every view shows each record to scale, read from its Discogs format: a 12" LP jacket is full size, a 10" about 83% of it and a 7" single about 57%. Anything unclear counts as a 12". You can set a record's size yourself under "Your copy". Gatefolds and doubles get a slightly thicker spine.
- **Pull a record out**: tap any spine in the rack. Its full front cover comes forward and the rest of the shelf frosts over behind it. Tap the sleeve to cycle front → record sliding out (in its real vinyl colour) → back, or jump with the Front / Record / Back buttons. Details and the track list, grouped by side with durations, sit underneath. The ✕, Escape or a tap on the frost puts it back; ‹ › or the arrow keys move to the next record. In the stack, tap the middle record (or press Enter) to inspect it.
- **Group by** genre, style, decade, artist A–Z or your own shelves.

The shelf only draws the records near the screen and handles dragging and momentum itself, so it stays smooth with big collections.


## Lights Down

- **Lights down** (next to Rack, Stack, Covers, List, or from Spindle's menu) dims the app away and leaves only the records, full screen, in the view you were in. Nothing about the normal views changes.
- Swipe in from either edge to change view (outside the Rack a sideways swipe anywhere works). Pinch to zoom the records in and out in any view (a trackpad pinch works on a computer); each view remembers its zoom. Tap Spindle for the whole wall of sleeves, then tap one to jump back to it. On a computer: keys 1 to 4 or [ and ], W for the wall, Esc to leave.
- Spindle sits in his armchair in the bottom corner. Tap him for views, the wall, the how-to or **Lights up**. The first time in he shows a 3-step how-to, then stays quiet. He only moves for a First Spin (a record's first ever play, via **Put it on** on a pulled-out record) and the Flip Side (turning a sleeve to its back).
## Curator's Route (Spindle Host mode)

- Tap Spindle (or his armchair in Lights Down) and pick **Curator's Route**. He gets up, climbs onto the Rack in Lights Down and hosts a three-record tour: a **warm up** (something gentle you know), a **detour** (another genre and decade, ideally one that hasn't had a turn lately) and a **closer** (a thread back to the warm up: same style, genre or decade, settling down rather than winding up).
- Between stops he walks along the top of the rack and it pans under his feet, one sleeve per stride. At each stop he pulls the record out and reads a few lines of liner notes: why it's there, how far we came, and something about the record itself.
- **Keep it** or **Swap it**. A swap sends him off for another record for the same spot. Nothing plays during the walk.
- Once all three are kept he takes you to his **listening room**: the three sleeves stand on a shelf in order, with a turntable and his armchair. **Put it on** plays them in order through Listening mode; when you lift the needle he loads the next one. Tap a sleeve on the stand to jump to it. After the closer he sits back down, and you can start another route (never the same three twice running). The ✕ or Esc ends the tour at any point.

## Sparks

- **Now-playing sleeve**: in Listening mode, **Leave it playing** puts the turntable away while the side keeps time. The record's sleeve stands propped on the end of the Rack's ledge (in the bottom corner in other views), with the record peeking out and turning, the side and track underneath and a line for how far through the side you are. Its slot on the Rack stands empty while it's out. When a side ends the sleeve nudges and says "Flip it". Tap it to go back to the turntable; ✕ lifts the needle. Not offered during the Curator's Route.
- **Dust**: a record starts gathering dust a month after it was last played, wiped or added, and keeps gathering it for about eight months. Dust shows on the sleeve in every view and on the Rack's spines, and the details say how dusty it is. Pull a record out (or open it) and rub the front of the sleeve with your finger to wipe it clean; a tap still turns it over. Playing a record cleans it too. Only the date you last wiped it is saved (`dustedAt`, included in backups).

## Development

No build step. Serve the folder over http and open it:

```
python3 -m http.server 8000
```

Files: `index.html`, `css/app.css`, `js/app.js` (UI), `js/db.js` (IndexedDB), `js/discogs.js` (rate-limited API queue), `js/scanner.js` (camera + barcode reader), `js/shelf.js` (3D rack and stack), `sw.js` (offline cache: bump `VERSION` when files change), `manifest.webmanifest`.

Data from the first version (saved in localStorage) is moved into the new storage automatically on first launch.
