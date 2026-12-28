---
name: Deal desk
description: The one design for the Deal desk website. White and flat, with plenty of colour. Blue pills act, pastel fills carry meaning, one hairline draws every edge. Chosen by Chen, 28 Dec 2026.
basis: Our own system, made for this product after studying getdesign.md's analysis of Miro (https://getdesign.md/miro/design-md). That file may not be republished, so it isn't in this repository. No Miro name, logo or font is used.
source-of-truth: The tokens are the first block of app/globals.css. The button looks are its "Controls" block. If this file and the CSS differ, fix one of them the same day.

colors:
  canvas: "#ffffff"        # cards, inputs, the side bar
  ground: "#fafbfc"        # the page behind them
  surface: "#f7f8fa"       # a quiet area inside a card, hover
  soft: "#eef0f3"          # small neutral fills: counts, tracks, the selected screen
  ink: "#1c1c1e"           # text
  quiet: "#555a6a"         # second lines, dates, labels
  line-soft: "#eef0f3"     # dividers between rows
  line: "#e0e2e8"          # the edge of a white card
  line-strong: "#d8dbe3"   # the edge of a button or a field
  accent: "#3d5cfa"        # the main button, what is chosen, links, focus, today
  accent-dark: "#2a41b6"
  you: "#ffd02f"           # the brand yellow: the hello, the "You" tag, her first starter
  yellow: { fill: "#fff4c4", text: "#746019" }    # waiting, careful, his own words in the chat
  teal: { fill: "#c3faf5", text: "#126260" }      # done, good, live
  red: { fill: "#fbd4d4", text: "#7a1212" }       # stuck, failed
  coral: { fill: "#ffc6c6", text: "#600000" }     # Pass, delete, stop
  lavender: { fill: "#f0eeff", text: "#2a41b6" }  # an agent, something new
  blue: { fill: "#e3e9ff", text: "#2a41b6" }      # hues for screens and folded boxes, with teal and yellow
  orange: { fill: "#ffe6cd", text: "#7a3d00" }
  rose: { fill: "#fdd9ee", text: "#8a1f5c" }
  violet: { fill: "#e2dcff", text: "#4b2bd0" }
  stages: lib/stage-look.ts                       # one per stage, everywhere

typography:
  family: DM Sans          # everywhere, headings too
  weights: [400, 500, 600] # text, headings and buttons, emphasis. Nothing heavier
  steps: [11, 12, 13, 14, 15, 16, 17, 18, 20, 24, 30]   # --text-11 to --text-30, and no size in between
  h1: 30px / 1.2 / 500 / -0.02em (24px on a phone)
  h2: 18px / 1.35 / 500
  h3: 15px / 1.4 / 500
  body: 15px / 1.5 / 400
  chat: 16px / 1.6 / 400
  small: 13px / 1.4 / 400

rounded:
  mark: 4px                # --r-mark: a tick, a thin bar
  field: 8px               # --r-field: text boxes and menus
  inner: 12px              # --r-inner: a box inside a card, toasts
  card: 16px               # --r-card: every card and panel
  sheet: 28px              # --r-sheet: Maia's message box and panel, dialogs
  full: 999px              # --r-full: every button, chip, tag, tab and dot

spacing: [4, 8, 12, 16, 20, 24, 32, 40]   # --s-4 to --s-40, for anything new

motion:
  fast: .15s               # --fast: hover, press
  mid: .25s                # --mid: fades, small moves
  slow: .35s               # --slow: a fold or a panel opening, with --open

controls:
  main: { height: 44px, padding: 0 20px, text: 15px / 500 }
  small: { height: 36px, padding: 0 14px, text: 14px / 500, phone-height: 40px }
  icon: { size: 36px, phone-size: 40px }

elevation:
  flat: none                                       # every card on the page
  float: "rgba(5, 0, 56, .08) 0 12px 32px -4px"    # --float: only what floats over the page
  lift: "rgba(5, 0, 56, .12) 0 1px 2px"            # --lift: the chosen side of a switch
  focus: "0 0 0 1px accent"                        # --focus: a text box in use
---

# Deal desk design

## The idea

A white, flat page with plenty of colour on it, like sticky notes on a board. Consistent never means grey: every colour comes
from this file, and there is colour on every screen. Blue pills are what you can do. Pastel fills say what something is. One
thin grey line draws every edge. If a screen feels busy, take a box away, not the colour.

## Buttons

There are four looks and two sizes. There is no fifth.

| Look | When | How |
|---|---|---|
| **Main** | The one next move on a card or form | `accent` blue fill, white text |
| **Second** | Everything else you can press | White, `line-strong` edge, black text |
| **Careful** | Pass, delete, stop | `coral` fill and text, no edge |
| **Link** | A small way out: "Say why", "Skip", "Edit" | `accent` text 14px / 500, underlined, no box. Red only for "Remove" and "Delete" |

- **Main size, 44px,** for the answer on a card, a form and the top of a page. **Small, 36px,** for filters, chips, tabs and
  tools inside a row. On a phone small grows to 40px.
- Always a full pill. Buttons side by side are the same size, and their labels never wrap ("Meet", "I signed").
- A form's own Save, Add or Search is always the main look, as wide as its words, never stretched.
- One main button in a group. If two look equally important, one of them isn't.
- A chosen filter or tab turns blue, exactly like a main button.
- An icon alone is a 36px circle, always with a spoken label.
- Hovering darkens the edge or the fill. Nothing lifts, glows or changes size, except a tiny press.
- The look lives once, in the "Controls" block of `globals.css`. A page may set a button's width or place, never its colour,
  height, corner, edge or font.

## Fields, menus and boxes that open

- Every text box and menu: white, 44px, 8px corners, 15px text (16px on a phone). Long ones start at 120px.
- One grey arrow (`--arrow`) for every menu and every box that opens. It turns when the box is open.
- A business's stage menu is the one exception: a pill in the stage's colour, on the list and on the cards.
- Closing a panel is always the round cross, top right. Going back is always "‹ Name", above the heading.
- An empty value is "–" or "Not known yet". An empty note is plain text, never a yellow box.

## Edges

- **One line, 1px, solid.** `line` around a white card, `line-soft` between rows, `line-strong` around buttons and fields.
- **A pastel box has no edge.** Colour already shows where it ends.
- **A box inside a card has no edge either,** tables too: use `surface` as its fill.
- Dashed only where you can drop a file.
- Never a thick bar down the left or along the top, never two edges on one thing, never a coloured edge for decoration.
- **Room inside anything you can press:** at least 8px between its edge and what's in it, so a hover fill or a ring never touches
  an icon or the orb.
- In use: a field gets a 2px `accent` edge. Anything else reached by keyboard gets a 2px `accent` ring, 2px away.

## Cards

- White, 16px corners, `line` edge, no shadow. 16px inside on a phone, 20px on a computer.
- **Whatever belongs to a stage has that stage's colour,** always 19% of it on white, with no edge: cards, bands, chips, tiles.
  Words on it use `--tone-ink`, bars with white words use `--tone-bar`. Both are made from the stage's colour, so they read at 4.5 to 1.
- **Things under each other share both edges.** No full-width box with its content floating in the middle.
- Closed first: a name, one line, up to two buttons. A tap opens it in place, smoothly.
- Only what floats over the page has a shadow: Maia, the agents and calendar panels, sheets, toasts.

## Colour

- Four pairs carry status: `yellow` waiting, `teal` done, `red` stuck, `lavender` agent or new. Always the pair together.
- The strong yellow is the brand: the hello at the top, and the "You" tag, so what's his can be found at a glance.
  Words on it are always `ink` black: white is 1.5 to 1 on it, too faint to read. The hello's shapes keep their own space, so words never run under them.
- Blue is what you can press or have chosen.
- **Every screen and every folded box has its own hue** (the last block of `globals.css`): its icon always, the whole row in
  the side bar when it's open. Number tiles and agent cards are pastel too.
- Stages keep their own colours from `lib/stage-look.ts`, on the tag, the timeline and the card tint.
- No gradients, except on Maia's orb, and where a timeline bar fades because the end date isn't known. No coloured shadows.

## Logo

Two Ds, Deal and Desk: a big yellow one with a small blue one in front (`components/logo.tsx`, and `app/icon.svg` for the
browser tab). It stands left of "Deal desk", never on a coloured box, never in one colour.

## Type

One family, three weights. Size and space make the order, not boldness. Headings are 500. Nothing is smaller than 12px, except the
phone's bottom bar: 11px / 400, 500 and its colour (no box) for the page you're on,
18px icons with thin 1.3px lines, one line each. No capitals anywhere, table
heads included. No long dashes in any text.

## Maia

- **Her orb** is the only glassy, colourful, moving thing on the desk. It turns faster only while a question is waiting.
- **The message box comes first:** white, 28px corners, 17px text, a blue round send button. It sits on her lavender. It's there when she's closed.
- **Empty:** the orb, "Hi Tom. Where should we start?", and up to three starters. Each comes from the page in front of him,
  with a true count. No fact, no starter. A starter fills the box; he sends it.
- **His words** are in a `yellow` note on the right, 20px corners. **Hers** are plain text on the left, no box, so a long
  answer reads like a page.
- **Her work** is one small closed line under the answer. Opened, it lists only what really happened.
- **Waiting** says when the answer comes at the latest. Never invented steps.
- **On every page** she's a round button in the corner that opens a panel: 400px wide on a computer, the full width on a
  phone. A small tag says which page or business she's looking at, and it can be taken off. Calendar, Agents and Maia sit
  in one row there (`.corner`); her button goes away while her box on the Dashboard is on the screen.

- **Never open twice:** on the Dashboard the corner panel makes way for her box there.

## The morning email

`lib/digest.ts` uses the same colours: a yellow top, blue main button, `surface` boxes. Mail apps need the values written out, so
change them there when a token changes.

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
