# Subway Surfers — Web Runner

A lightweight, mobile-friendly endless runner game inspired by *Subway Surfers*, built with HTML5 Canvas, CSS3, and vanilla JavaScript.

## Features
- **3-Lane Perspective Track:** Smooth lane switching, input buffering, jumping, rolling/sliding under low bars, and dodging trains and ground barriers.
- **Power-Ups & Collectibles:** Coin arcs, coin magnet (`M`), hoverboard (`B` / `H` / double-tap) that shatters an obstacle on impact, jetpack flight (`J`) with coin trails, dynamic score multiplier, and persistent high score & bank coins via `localStorage`.
- **Keyboard & Mobile Touch:** Arrow keys / `WASD` on desktop and swipe gestures / double-tap on touchscreens, plus synthesized Web Audio sound effects with mute and pause controls.

## Running Locally
Serve the folder with any static HTTP server (or open `index.html` directly in a browser):

```bash
npx serve .
# or
python3 -m http.server 8080
```
