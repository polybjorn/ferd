# Themes

Each theme runs in Light, Dark, or System mode. Theme and mode are picked from Settings, stored per-browser in localStorage, and applied as `data-theme` / `data-mode` attributes on `<html>`.

## For users

### Available themes

| Theme | Light | Dark | Source |
|---|---|---|---|
| Catppuccin | yes | yes | [catppuccin.com](https://catppuccin.com/) |
| Dracula | yes | yes | [draculatheme.com](https://draculatheme.com/) |
| Gruvbox | yes | yes | [github.com/morhetz/gruvbox](https://github.com/morhetz/gruvbox) |
| Nord | yes | yes | [nordtheme.com](https://www.nordtheme.com/) |
| Rosé Pine | yes | yes | [rosepinetheme.com](https://rosepinetheme.com/) |
| Solarized | yes | yes | [ethanschoonover.com/solarized](https://ethanschoonover.com/solarized/) |
| Tokyo Night | yes | yes | [github.com/enkia/tokyo-night-vscode-theme](https://github.com/enkia/tokyo-night-vscode-theme) |

### What the theme controls

- Page chrome: background, surfaces, borders, text, muted text.
- Accent color (links, focus rings, cluster halos).
- Semantic colors: green (visited/completed), red (planned/want to visit).
- Route line colors (`--completed`, `--planned`), the fill of visited areas and countries, and cluster halos.

### What the theme does NOT control

- **Category colors on pins and popups.** These come from a fixed palette (`COLORS` in `app/core.js`); each category is assigned a slot the first time it's seen and remembers its color across edits. The palette stays the same across themes, so a category always shows the same color. In light mode, popup text uses a darker parallel palette (`COLORS_LIGHT`) for legibility; pins keep the original colors.
- **Map tiles.** Tile layers are independent. If a light tile layer feels harsh on a dark theme, use the "Tile style" setting (Settings -> Map) to desaturate or mute it. The route pictures in the lists have a choice of their own, "Route pictures" (Settings -> Appearance), and their muted map does follow light and dark mode.

## For contributors

### File layout

The theme CSS is in `app/app.css` and the code in `app/`. Find by name:

- CSS variable blocks: one per `[data-theme="X"][data-mode="Y"]` pair near the top of the file, plus a base `:root` block (Nord dark) as fallback.
- `THEMES` array: registered theme keys.
- `themeLabels` object: display names for the Settings dropdown.
- `applyTheme(theme, mode)`: sets the two HTML attributes, resolves "system" via `matchMedia`, and invalidates the route-color cache.
- `COLORS` / `COLORS_LIGHT`: category palette. Each category's index is stored alongside its label in `category-labels.json`; see [Category palette](#category-palette).
- `routeStatusColor(completed)`: returns the resolved `--completed` / `--planned` color for the active theme. Cached after the first read and invalidated in `applyTheme`, so a `getComputedStyle` runs once per theme change instead of once per polyline. Route status dots, legend lines and search-result lines use `--status-completed` / `--status-planned` instead, since they sit on theme surfaces rather than map tiles. Place status dots are filled or hollow in `--text`, and status labels use the normal text colour.

### CSS variable contract

Each `[data-theme][data-mode]` block must define:

| Variable | Used for |
|---|---|
| `--bg` | Page background |
| `--surface` | Cards, panels, modals |
| `--surface2` | Nested surfaces (modal sections, code blocks) |
| `--border` | Panel, card and divider edges |
| `--border-hover` | Card edge on hover |
| `--control-border` | Edge of inputs, selects and unfilled buttons, at 3:1 on `--bg`, `--surface` and `--surface2` |
| `--text` | Primary text |
| `--muted` | Secondary text, captions |
| `--accent` | Links, focus rings, interactive accent, at 4.5:1 on `--bg`, `--surface` and `--surface2` |
| `--danger` | Errors and destructive actions, at 4.5:1 on the same surfaces |
| `--green` | Success text, at 4.5:1 on the same surfaces |
| `--completed` | Completed route polylines, visited area and country fills |
| `--planned` | Planned route polylines |
| `--cluster-fill` | Marker cluster fill (rgba with alpha) |
| `--cluster-halo` | Marker cluster halo (rgba with alpha) |
| `--shadow` * | Popup/card shadow |
| `--backdrop` | Modal backdrop overlay |
| `--fab-text` | Text and icons on an accent fill, at 4.5:1 on `--accent` |

\* `--shadow` is conventionally the same in every theme: `rgba(0, 0, 0, 0.4)` in dark blocks, `rgba(0, 0, 0, 0.12)` in light blocks. It varies by mode, not by theme. New themes should match those values unless there's a specific reason to deviate.

`--status-planned` and `--status-completed` live in one rule per mode, not in the theme blocks, and reach 3:1 on every theme's surfaces in that mode. They are for route dots and lines only, never text. A new theme whose surfaces fall short of them fails `tests/test_ui_css.py`.

Two more variables live outside the per-theme blocks:

- `--radius` is defined once in `:root` (6px). Theme blocks don't override it.

### Mode switching

System mode resolves to `light` or `dark` via `window.matchMedia('(prefers-color-scheme: light)')` and re-resolves when the OS preference flips. CSS selectors target the resolved value, never `system`.

### Category palette

`COLORS` and `COLORS_LIGHT` in `app/core.js`. Pins and swatches use the dark palette; popup text in light mode uses the light palette (via `--cl`).

Source is Tableau 20, reordered: indices 0-9 are saturated hues spread across the wheel, 10-19 are paler siblings of the same hues in matching order.

Each category's index is stored per-slug in `category-labels.json`. `assignCategoryColors` looks it up; new slugs get `(max+1) % COLORS.length` and the result is PUT back. Colors don't reshuffle when categories come and go; past 20 they wrap.

The two arrays must stay the same length (a runtime check warns on mismatch).

### Adding a new theme

1. Pick a key (lowercase, hyphenated), e.g. `my-theme`.
2. In `app/app.css`, add two CSS blocks (dark first, then light), each filling out the full variable contract above.
   ```css
   [data-theme="my-theme"][data-mode="dark"]  { --bg: #...; /* ... */ }
   [data-theme="my-theme"][data-mode="light"] { --bg: #...; /* ... */ }
   ```
3. Append the key to the `THEMES` array.
4. Add a display label to `themeLabels`.
5. Hard-reload and verify in Settings.

Sanity checks before shipping:

- Body text on `--bg` and `--surface` hits at least 4.5:1 contrast (WCAG AA); aim for 7:1 (AAA).
- `--muted`, `--accent`, `--danger` and `--green` hit at least 4.5:1 on `--bg`, `--surface` and `--surface2`. Start from the theme's palette colour and move it lighter or darker until it does.
- `--fab-text` hits at least 4.5:1 on `--accent`, and `--control-border` at least 3:1 on the three surfaces. `tests/test_ui_css.py` measures all of these.
- `--green` and `--danger` are distinguishable to the most common forms of color blindness (check in a simulator).
- The marker cluster halo is visible against both light and dark tile layers.
