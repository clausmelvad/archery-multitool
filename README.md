# Archery Multitool

A mobile-first web app (PWA) for archers. Open it in Safari on the iPhone and choose **Share → Add to Home Screen**: it then starts full screen like an app and works offline.

**Live:** https://clausmelvad.github.io/archery-multitool/

## Tools

1. **Score Logger** – drag numbered or unnumbered arrows onto a WA face (full face, vertical triple or Vegas/triangular triple; 122/80/60/40 cm). Line-cutter scoring, move arrows, up to 200 ends, score table, average impact per face, spot and arrow number. Pinch to zoom. Bow types (recurve, compound, barebow, traditional, longbow); compound on indoor faces scores only the inner 10.
2. **Archery Journal** – date, location, weather and 9 reflection questions; auto-saved.
2b. **Mental Game Notes** – notes grouped by topic (pre-shot routine, nerves, self-talk …); own topics, pinning and search.
3. **WA Tournament Timer** – World Archery timing for individual, team and mixed team: qualification (indoor 3 arrows / outdoor 6 arrows, AB/CD rotation), elimination, finals with alternate shooting and shoot-offs. Horn or beep signals (2 to the line, 1 start, 3 stop, 5 emergency) and traffic lights.
4. **Shot Control Timer** – prepare → draw → random "shoot" / "let down" → rest, looped, with voice cues.
5. **SPT Interval Timer** – work/rest intervals with voice cues "start" and "rest".
6. **3D Distance Log** – sessions of targets; estimated vs. true distance, height and angle; errors by target size and by 0–10 / 10–20 / 20–30 m; progress across sessions.
7. **Sight Calculator** – S = R × D / L (× 1.38 for Axcel sights).
8. **FOC Calculator** – front of centre with a measuring figure and recommended ranges.
9. **Group Tuning** – Entry and Results tabs; per-setting n, standard deviation, average and median.
11. **Feedback** – suggest a feature or report a bug; opens a pre-filled GitHub issue in this repository (no keys stored in the app).
10. **Auto Scoring (beta)** – photograph the target from the left, middle and right. `js/vision.js` finds the face from its rings (perspective from two concentric ring ellipses); `js/vision2.js` flattens each photo to a straight-on view, finds shafts as pairs of long parallel edges with wood/carbon between them (old holes and printed lines are rejected), follows each shaft to where it enters the paper, and combines the three photos. Tested on 21 real indoor ends (40 cm face): 40/63 arrows exact, 55/63 within one ring. The archer checks the arrows before saving.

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
