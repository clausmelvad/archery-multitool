# Archery Multitool

A mobile-first web app (PWA) for archers. Open it in Safari on the iPhone and choose **Share → Add to Home Screen**: it then starts full screen like an app and works offline.

**Live:** https://clausmelvad.github.io/archery-multitool/

## Tools

1. **Score Logger** – drag numbered or unnumbered arrows onto a WA face (full face, vertical triple or Vegas/triangular triple; 122/80/60/40 cm). Line-cutter scoring, move arrows, up to 200 ends, score table, average impact per face, spot and arrow number. Pinch to zoom.
2. **Archery Journal** – date, location, weather and 9 reflection questions; auto-saved.
3. **Shot Control Timer** – prepare → draw → random "shoot" / "let down" → rest, looped, with voice cues.
4. **SPT Interval Timer** – work/rest intervals with voice cues "start" and "rest".
5. **3D Distance Log** – estimated vs. true distance, target height and angle, with error statistics.
6. **Sight Calculator** – S = R × D / L (× 1.38 for Axcel sights).
7. **Group Tuning** – setting vs. distance from centre; per-setting n, standard deviation, average and median.
8. **Auto Scoring (beta)** – photograph the target from the left, right, above and below (front optional). `js/vision.js` finds the face from the ring colours (perspective from two concentric ring ellipses), finds the shafts as straight lines pointing at their vanishing point, and combines the impacts from all photos. The archer checks and adjusts the arrows before the end is saved to Score Logger. Runs entirely on the phone.

## Data and privacy

No login and no server: all data is stored in the browser on the user's own device (localStorage). Use **Settings → Export backup** to back up or move data to another device.

## Development

Plain HTML/CSS/JavaScript (ES modules), no build step. Run locally with any static server, e.g.

```
python3 -m http.server 8000
```

When you change files, bump `VERSION` in `sw.js` so installed apps fetch the new version.

```
index.html            app shell
css/app.css           styles
js/app.js             router, home, settings, equipment
js/store.js           local storage + backup
js/ui.js              helpers and statistics
js/audio.js           voice, beeps, screen wake lock
js/target.js          WA target faces, scoring, drag and pinch zoom
js/tools/*.js         one file per tool
sw.js                 offline cache
```

The app icons (PNG files in the repo root) are drawn by `tools/make_icons.py` (needs Pillow): run `python3 tools/make_icons.py` from the repo root.
