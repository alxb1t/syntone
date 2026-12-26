# The design

Every screen of Syntone, both surfaces: a Mac app that only plays, and a web app that plays and makes tracks. They must
look like one product: same tokens, same components, same order of parts.

| | holds |
|---|---|
| `spec.md` | every screen, its states, keys, wording and formulas |
| `html/` | one static page per frame: 01–06 the Mac app, 07–14 the web app, 15–17 the system; sizes in `frames.json` |
| `tokens/` | colours, type, spacing, as CSS, JSON and Swift |
| `icon/` | the drawings of the app icon: `icon-small.svg` for 16 and 32 pixels, and its bars for the menu bar; `icon.svg` for the rest |
| `background/` | the reference code of the drawn background, and its expected numbers |

## What wins

**An iteration's plan ▸ `spec.md` ▸ the HTML frames ▸ `tokens/`.** The plans settle what the design left open and change
it in places, for example sorting in Library and *Quit* in the menu-bar popover.

## Seeing a frame

The frames are the picture; there are no screenshots. Render one at its size from `frames.json`, look at it, and compare
it with what was built:

```
google-chrome --headless=new --no-sandbox --hide-scrollbars --window-size=1360,1040 \
  --virtual-time-budget=3000 --screenshot=/tmp/07.png "file://$PWD/docs/design/html/07-web-listen.html"
```

The fonts come from Google Fonts; without a network a fallback face is drawn, so widths differ a little.

## Reading the frames

- A frame is a static drawing of one state. Its values are to be matched; its markup is no architecture.
- The Mac frames are HTML drawings of a SwiftUI window: build them with native controls, materials and SF Symbols.
- The popover in frame 06 still shows a line under the three bars of the menu-bar icon; the icon has the bars alone.
- Track names, presets, times, prices and the GPU's name are sample data.

## Rules that hold on every screen

- Nothing is rented without the confirmation step, and no session passes its spend limit.
- The GPU's state on screen is what the server last confirmed with the provider.
- The accent means "this is on". The play button is never accent-coloured.
- Only the session clock and the session's cost are big type.
- On the drawn background only `text-1`, `text-2` and `accent` are used for text.
- The Mac app asks for no attention: no badges, no notifications, no motion but the background and the state fades.
