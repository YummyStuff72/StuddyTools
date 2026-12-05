# YummyStuff's Siege V3

A browser-based 5v5 tactical top-down shooter built with HTML5 Canvas, CSS, and Vanilla JavaScript.

## Repository Structure

```text
├── index.html          # Main page layout, HUD, menus, and modals
├── css/
│   └── style.css       # Custom styling, animations, and tactical UI themes
├── js/
│   ├── catalog.js      # Operators, primary/secondary weapons, gadgets, and shop items
│   ├── audio.js        # Web Audio sound effects, tactical cues, and menu music player
│   ├── account.js      # Local player profile, progression, inventory, loadouts, and settings
│   ├── map.js          # Two-story house map layout, walls/doors/windows, collision, and A* pathfinding
│   ├── engine.js       # Core game loop, rendering, fog of war, minimap, AI bots, and combat
│   └── ui.js           # Menu navigation, turntable preview, matchmaking queue, and modal controllers
└── README.md
```

## Running Locally

Because browsers may block loading external local scripts over `file://`, serve the folder with any local static server:

```bash
# Python 3
python -m http.server 8080
```

Then open `http://localhost:8080` in your browser.
