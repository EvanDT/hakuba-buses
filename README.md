# Hakuba Buses

Unofficial trip planner for the winter 2026-27 Hakuba Valley bus timetable. Plain HTML, CSS and JavaScript, no build step.

- Try it: `python3 -m http.server 8765 --bind 127.0.0.1`, then open http://localhost:8765/
- Check it: `node tools/check.mjs`, `node --test`, `node tools/stamp.mjs --check`
- After any change to the site: `node tools/stamp.mjs`, so phones pick up the new version
- New timetable PDF: `tools/extract.py`, then `tools/build.py`. Compare every table with the PDF.

Stop locations © OpenStreetMap contributors (ODbL).
