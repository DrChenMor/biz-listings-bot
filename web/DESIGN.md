---
name: Deal desk
description: The one design for the Deal desk website. White, flat and calm. Black pills act, pastel fills carry meaning, one hairline draws every edge. Chosen by Chen, 28 Dec 2026.
basis: Our own system, made for this product after studying getdesign.md's analysis of Miro (https://getdesign.md/miro/design-md). That file may not be republished, so it isn't in this repository. No Miro name, logo or font is used.
source-of-truth: The tokens are the first block of app/globals.css. The button looks are its "Controls" block. If this file and the CSS differ, fix one of them the same day.

colors:
  canvas: "#ffffff"        # cards, inputs, the side bar
  ground: "#fafbfc"        # the page behind them
  surface: "#f7f8fa"       # a quiet area inside a card, hover
  soft: "#eef0f3"          # small neutral fills: counts, tracks, the selected screen
  ink: "#1c1c1e"           # text, and the main button
  ink-press: "#2c2c34"     # the main button, hovered or pressed
  quiet: "#555a6a"         # second lines, dates, labels
  line-soft: "#eef0f3"     # dividers between rows
  line: "#e0e2e8"          # the edge of a white card
  line-strong: "#c7cad5"   # the edge of a button or a field
  accent: "#4262ff"        # links, focus, today. Never a button
  accent-dark: "#2a41b6"
  you: "#ffd02f"           # "You": this one is yours. Only on that tag
  yellow: { fill: "#fff4c4", text: "#746019" }    # waiting, careful, his own words in the chat
  teal: { fill: "#c3faf5", text: "#126260" }      # done, good, live
  red: { fill: "#fbd4d4", text: "#7a1212" }       # stuck, failed, Pass, delete
  lavender: { fill: "#f0eeff", text: "#2a41b6" }  # an agent, something new
  stages: lib/stage-look.ts                       # the only other colours

typography:
  family: DM Sans          # everywhere, headings too
  weights: [400, 500, 600] # text, headings and buttons, emphasis. Nothing heavier
  h1: 30px / 1.2 / 500 / -0.02em (24px on a phone)
  h2: 18px / 1.35 / 500
  h3: 15px / 1.4 / 500
  body: 15px / 1.5 / 400
  chat: 16px / 1.6 / 400
  small: 13px / 1.4 / 400

rounded:
  field: 8px               # text boxes and menus
  inner: 12px              # a box inside a card, toasts
  card: 16px               # every card and panel
  sheet: 28px              # Maia's message box and panel, dialogs
  full: 999px              # every button, chip, tag and tab

spacing: [4, 8, 12, 16, 20, 24, 32, 40]

controls:
  main: { height: 44px, padding: 0 20px, text: 15px / 500 }
  small: { height: 36px, padding: 0 14px, text: 14px / 500, phone-height: 40px }
  icon: { size: 36px, phone-size: 40px }

elevation:
  flat: none                                       # every card on the page
  float: "rgba(5, 0, 56, .08) 0 12px 32px -4px"    # only what floats over the page
---

# Deal desk design

## The idea

The page is white and flat, so the few things with colour are the things that matter. Black pills are what you can do.
Pastel fills say what something is. One thin grey line draws every edge. If a screen feels busy, take something away
before adding a style.

## Buttons

There are four looks and two sizes. There is no fifth.

| Look | When | How |
|---|---|---|
| **Main** | The one next move on a card or form | Black fill, white text |
| **Second** | Everything else you can press | White, `line-strong` edge, black text |
| **Careful** | Pass, delete, stop | `red` fill and text, no edge |
| **Link** | A small way out: "Say why", "Skip" | `accent` text, no box |

- **Main size, 44px,** for the answer on a card, a form and the top of a page. **Small, 36px,** for filters, chips, tabs and
  tools inside a row. On a phone small grows to 40px.
- Always a full pill. Buttons side by side are the same size, and their labels never wrap ("Meet", "I signed").
- One main button in a group. If two look equally important, one of them isn't.
- A chosen filter or tab turns black, exactly like a main button.
- An icon alone is a 36px circle, always with a spoken label.
- Hovering darkens the edge or the fill. Nothing lifts, glows or changes size, except a tiny press.
- The look lives once, in the "Controls" block of `globals.css`. A page may set a button's width or place, never its colour,
  height, corner, edge or font.

## Edges

- **One line, 1px, solid.** `line` around a white card, `line-soft` between rows, `line-strong` around buttons and fields.
- **A pastel box has no edge.** Colour already shows where it ends.
- **A box inside a card has no edge either:** use `surface` as its fill.
- Dashed only where you can drop a file.
- Never a thick bar down the left or along the top, never two edges on one thing, never a coloured edge for decoration.
- In use: a field gets a 2px `accent` edge. Anything else reached by keyboard gets a 2px `accent` ring, 2px away.

## Cards

- White, 16px corners, `line` edge, no shadow. 16px inside on a phone, 20px on a computer.
- **The Dashboard's business cards are pastel, in the business's stage colour** (10% of it on white), with no edge. That's the
  one place cards are coloured.
- Closed first: a name, one line, up to two buttons. A tap opens it in place, smoothly.
- Only what floats over the page has a shadow: Maia, the agents and calendar panels, sheets, toasts.

## Colour

- Four pairs carry status: `yellow` waiting, `teal` done, `red` stuck, `lavender` agent or new. Always the pair together.
- The strong yellow `you` is only for the "You" tag, so it can be found at a glance.
- Blue is for links, focus and today. A blue button is a mistake.
- Stages keep their own colours from `lib/stage-look.ts`, on the tag, the timeline and the card tint.
- No gradients, except on Maia's orb. No coloured shadows.

## Type

One family, three weights. Size and space make the order, not boldness. Headings are 500. No capitals except the small heads
of a table. No long dashes in any text.

## Maia

- **Her orb** is the only glassy, colourful, moving thing on the desk. It turns faster only while a question is waiting.
- **The message box comes first:** white, 28px corners, 17px text, a black round send button. It's there when she's closed.
- **Empty:** the orb, "Hi Tom. Where should we start?", and up to three starters. Each comes from the page in front of him,
  with a true count. No fact, no starter. A starter fills the box; he sends it.
- **His words** are in a `yellow` note on the right, 20px corners. **Hers** are plain text on the left, no box, so a long
  answer reads like a page.
- **Her work** is one small closed line under the answer. Opened, it lists only what really happened.
- **Waiting** says when the answer comes at the latest. Never invented steps.
- **On every page** she's a round button in the corner that opens a panel: 400px wide on a computer, the full width on a
  phone. A small tag says which page or business she's looking at, and it can be taken off. Calendar, Agents and Maia sit
  in one row there (`.corner`); her button goes away while her box on the Dashboard is on the screen.

## Motion

150ms for colour, 340ms with `cubic-bezier(.2, .8, .2, 1)` for opening and closing. Nothing moves for people who turned
motion off, and nothing pretends that work is happening.

## Sizes to check

375, 768 and 1440 wide. Nothing spills out of its box, nothing scrolls sideways by accident, everything tappable is 40px or
more on a phone.

## Before you add a style

1. Is there a class for it already? Use it.
2. Can a token do it? Use the token, never a new colour or number.
3. Neither? Change this file first, then the CSS, so the next page gets it too.
