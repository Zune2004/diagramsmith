Every Excalidraw-style render (static and interactive) and every Mermaid render has a **style**: a preset plus optional per-part overrides. Note: for Mermaid, a style preset changes Mermaid colours and fonts only, not the hand-drawn look (the hand-drawn look is the Excalidraw-style renderer).

| preset | look |
|---|---|
| `sketch` (default) | hand-drawn whiteboard, soft pastels |
| `clean` | crisp lines, modern UI palette, sans-serif (docs, READMEs, Notion) |
| `blueprint` | white linework on engineering blue, monospace, sharp corners (dark canvas) |
| `midnight` | dark canvas, neon accents (dark docs, slides) |
| `mono` | black and white with hatching (print, photocopy) |
| `corporate` | muted, thin sharp lines, roomy spacing (decks, reports) |
| `playful` | chunky, very sketchy, bright on a warm page |

**Customizable parts** (`node $TOOL style options` prints them): `font` (hand|normal|code|mono), `roughness` (0 straight, 1 hand-drawn, 2 very sketchy), `strokeWidth` (1-4), `fill` (solid|hachure|cross-hatch|none), `corners` (round|sharp), `density` (compact|comfortable|spacious: text size and spacing), `arrowhead` (arrow|triangle|bar|dot), `groupStyle` (dashed|solid|filled), `canvas`, `ink` (text/line colour), `accent` (interactive highlight colour), `palette` (recolour a named colour: `{"blue": "#0b6bcb"}`; the fill is derived).

**Set it in the spec:** `"preset": "blueprint"` and/or `"style": {"font": "normal", "roughness": 1, "palette": {"blue": "#0b6bcb"}}`.
**Remember it:** `style set <preset> [key=value ...]` saves the user's default style file (`DIAGRAMS_CONFIG`, else `%APPDATA%\diagrams\style.json` / `~/.config/diagrams/style.json`); add `--project` to save it for this repo (`.diagrams-style.json`, commit it so a team shares one look). Precedence: `--preset` flag > spec > project file > user file > `sketch`.

**How to behave (do not interrupt the work to ask):**
- A style is already saved (project or user)? Use it silently and name it in one clause of your reply ("styled blueprint").
- Nothing saved and the user did not mention looks? Render with the default, and after delivering add one line: "Styled `sketch`; say 'show styles' to see the others." Never block a diagram on a style question.
- The user cares about looks (style, theme, colours, fonts, "dark", "for print", "less hand-drawn", "make it look like...") or asks to see options? Run `presets -o diagrams/style-gallery.html --shot diagrams/style-gallery.png --open`, Read the PNG, then ask: (1) which preset and (2) which parts to customize (font / line style / colours / density & corners / arrowheads & zones / nothing). Apply it, re-render, then ask once whether to save it as their default (`style set`, or `--project`).
- To compare looks of the same diagram, re-render with `--preset <name>` (no spec edits).
- Mapping words to parts: "less hand-drawn / cleaner lines" -> roughness 0 (or `clean`); "more sketchy" -> roughness 2; "bigger/smaller text" -> density; "bolder lines" -> strokeWidth 3-4; "dark mode" -> `midnight` or `blueprint`; "for print / black and white" -> `mono`; "formal / for the board" -> `corporate`; "custom colours" -> palette (hex per named colour) + canvas/ink; "square boxes" -> corners sharp; "code font" -> font mono.
- Dark presets (`blueprint`, `midnight`) already draw for a dark canvas: do not also pass `--dark`. In interactive mode their theme toggle is hidden.
- Style the whole diagram through the preset, not per node. Use colour *names* so the meaning (one colour per layer) survives a preset switch.
