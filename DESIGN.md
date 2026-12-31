---
name: HAM Quiz
description: "The Floor: a color is a person, and whoever has the floor owns every screen."
colors:
  dark: "#121017"
  raise: "#1e1b26"
  lift: "#2a2633"
  line: "#3a3547"
  edge: "#847d99"
  paper: "#f7f5ff"
  press: "#e4dff5"
  dim: "#b9b3cc"
  quiet: "#a29bb5"
  paper-dim: "#5b556e"
  alert: "#ff9b87"
  paper-alert: "#b42318"
  seat-1: "#ffbf1f"
  seat-1-ink: "#2a1600"
  seat-1-well: "#dea419"
  seat-1-soft: "#533602"
  seat-1-low: "#614c2b"
  seat-2: "#3730ff"
  seat-2-ink: "#f7f5ff"
  seat-2-well: "#475aff"
  seat-2-soft: "#ced8ff"
  seat-2-low: "#1d2466"
  seat-3: "#ff9acb"
  seat-3-ink: "#3a0020"
  seat-3-well: "#e183b0"
  seat-3-soft: "#622041"
  seat-3-low: "#624054"
  seat-4: "#ff4f22"
  seat-4-ink: "#2a0700"
  seat-4-well: "#ea481e"
  seat-4-soft: "#4b1202"
  seat-4-low: "#632b25"
  seat-5: "#00b57f"
  seat-5-ink: "#001f14"
  seat-5-well: "#00a171"
  seat-5-soft: "#003725"
  seat-5-low: "#21493c"
  seat-6: "#cdb8ff"
  seat-6-ink: "#1d0b45"
  seat-6-well: "#b19ee3"
  seat-6-soft: "#3e2f6b"
  seat-6-low: "#514965"
typography:
  display:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "12.5rem"
    fontWeight: 900
    lineHeight: 0.8
    letterSpacing: "-0.01em"
  page:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "5.5rem"
    fontWeight: 900
    lineHeight: 0.95
    letterSpacing: "-0.012em"
    fontVariation: "'wdth' 88"
  clue:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "4.5rem"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.012em"
    fontVariation: "'wdth' 94"
  seconds:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "3.75rem"
    fontWeight: 900
    lineHeight: 0.85
    letterSpacing: "-0.025em"
    fontFeature: "'tnum'"
  headline:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "3rem"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "-0.015em"
  number:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "2.5rem"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "-0.02em"
    fontFeature: "'tnum'"
    fontVariation: "'wdth' 88"
  heading:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "2.125rem"
    fontWeight: 900
    lineHeight: 1.05
    letterSpacing: "-0.015em"
  prompt:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.16
    letterSpacing: "-0.012em"
    fontVariation: "'wdth' 94"
  title:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "1.4375rem"
    fontWeight: 850
    lineHeight: 1.05
    letterSpacing: "-0.015em"
  lead:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "1.1875rem"
    fontWeight: 750
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 500
    lineHeight: 1.45
  control:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 750
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  label:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 750
    lineHeight: 1.45
  small:
    fontFamily: "Georama Variable, Georama Fallback, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 750
    lineHeight: 1.4
rounded:
  cut: "5px"
  small: "10px"
  sm: "12px"
  big: "16px"
  md: "18px"
  part: "20px"
  lg: "26px"
  dialog: "28px"
  buzzer: "44px"
spacing:
  tight: "0.5rem"
  stack: "1rem"
  grid: "1.25rem"
  panel: "1.5rem"
  gutter: "clamp(16px, 2.2vw, 26px)"
components:
  button:
    backgroundColor: "{colors.lift}"
    textColor: "{colors.paper}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "0.5rem 1.1rem"
    height: "44px"
  button-hover:
    backgroundColor: "color-mix(in oklab, #2a2633, #f7f5ff 12%)"
  button-primary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.dark}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "0.5rem 1.1rem"
    height: "44px"
  button-primary-hover:
    backgroundColor: "color-mix(in oklab, #f7f5ff, #121017 10%)"
  button-danger:
    backgroundColor: "{colors.alert}"
    textColor: "{colors.dark}"
    rounded: "{rounded.sm}"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.paper}"
    rounded: "{rounded.sm}"
  button-big:
    rounded: "{rounded.big}"
    padding: "0.75rem 1.6rem"
    height: "58px"
  button-small:
    rounded: "{rounded.small}"
    padding: "0.3rem 0.85rem"
    height: "36px"
  input:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.paper}"
    rounded: "{rounded.sm}"
    padding: "0.5rem 0.85rem"
    height: "46px"
  tag:
    backgroundColor: "{colors.lift}"
    textColor: "{colors.paper}"
    padding: "0.2em 0.65em"
  panel:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.paper}"
    rounded: "{rounded.lg}"
    padding: "{spacing.panel}"
  dialog:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.paper}"
    rounded: "{rounded.dialog}"
    width: "33rem"
  banner:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.dark}"
    rounded: "{rounded.big}"
    padding: "0.8rem 1.1rem"
  toast:
    backgroundColor: "{colors.alert}"
    textColor: "{colors.dark}"
    rounded: "{rounded.big}"
  pack-name:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.paper}"
    rounded: "{rounded.part}"
  pack-clue:
    backgroundColor: "{colors.lift}"
    textColor: "{colors.press}"
    rounded: "{rounded.cut}"
  pack-clue-empty:
    backgroundColor: "transparent"
    textColor: "{colors.quiet}"
    rounded: "{rounded.cut}"
  buzzer-waiting:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.edge}"
    rounded: "{rounded.buzzer}"
  buzzer-lit:
    backgroundColor: "{colors.seat-1}"
    textColor: "{colors.seat-1-ink}"
    rounded: "{rounded.buzzer}"
  buzzer-sent:
    backgroundColor: "{colors.seat-1-well}"
    textColor: "{colors.seat-1-ink}"
    rounded: "{rounded.buzzer}"
  buzzer-out:
    backgroundColor: "{colors.seat-1-low}"
    textColor: "{colors.paper}"
    rounded: "{rounded.buzzer}"
---

# Design System: HAM Quiz

## Overview

**Creative North Star: "The Floor"**

In a quiz the question is always the same: who has the floor? HAM Quiz answers it with color. Each player sits in one of six seats, each seat has one color, and whoever has the floor owns every screen: their color fills the TV, their own phone, and the part of the host's laptop where the answer is judged. When nobody has the floor, the room is dark.

So color here is not decoration, it is information. From across the room you can tell whose turn it is without reading a word. Everything that isn't a person is dark ink and pale type. The drama comes from two things only: one color filling a whole screen, and words so large they reach from edge to edge.

It should feel like a live show with a good stage crew. A clue is quiet, because people are reading it. A buzz, a right answer and a win are as loud as the screen allows. In between, everything steps back.

**Key Characteristics:**

- Six colors that mean people, in a dark room that means nobody.
- One typeface, Georama. Its letters stretch or narrow so that big words fill their line exactly.
- Flat planes with large round corners, and no shadows anywhere.
- White is rare, and always the thing to notice: the one main button, the room code, a pause.
- Screens change by flooding: a new color grows out of the person who took the floor.
- One idea in three shapes. The TV is read from a sofa, the phone is one button, the laptop is a control desk.

## Colors

A near-black violet room, pale lilac-white type, and six loud colors that belong to people.

### Primary: the six seats

A player's color is their place in the room's player list, so it is the same on every screen and never changes during a game. Each seat has five tones:

| Seat | Name | Color | Ink | Soft | Well | Low |
|---|---|---|---|---|---|---|
| 1 | Marigold | #ffbf1f | #2a1600 | #533602 | #dea419 | #614c2b |
| 2 | Indigo | #3730ff | #f7f5ff | #ced8ff | #475aff | #1d2466 |
| 3 | Pink | #ff9acb | #3a0020 | #622041 | #e183b0 | #624054 |
| 4 | Vermilion | #ff4f22 | #2a0700 | #4b1202 | #ea481e | #632b25 |
| 5 | Emerald | #00b57f | #001f14 | #003725 | #00a171 | #21493c |
| 6 | Lilac | #cdb8ff | #1d0b45 | #3e2f6b | #b19ee3 | #514965 |

- **Color:** the surface. **Ink:** the text on it, a very dark version of the same hue (indigo is dark enough for pale text). **Soft:** quieter text on it.
- **Well:** a step into the surface, for buttons and board cells that stand on it.
- **Low:** the same person, dimmed: locked out, away, sitting out, or in the "Too early!" moment. Pale text goes on it.

### Neutral: the room

- **Room Ink** (#121017): the open floor. Every page starts here.
- **Raised Ink** (#1e1b26): panels, dialogs, the unlit buzzer.
- **Lifted Ink** (#2a2633): buttons, sunken rows, the host's next step.
- **Hairline** (#3a3547): thin dividers, and buttons on panels.
- **Edge** (#847d99): outlines that must be seen (inputs, switches) and the word on an unlit buzzer.
- **Paper** (#f7f5ff): text, and the few surfaces that must be noticed. **Pressed Paper** (#e4dff5) is the same surface while hovered or held.
- **Dim** (#b9b3cc) and **Paper Dim** (#5b556e): quieter text, on ink and on paper.
- **Quiet** (#a29bb5): one step further back. In the pack editor it is for the words that aren't the pack itself: the tabs that aren't open, the names of fields, and what an empty one asks for.
- **Salmon Alert** (#ff9b87) and **Paper Alert** (#b42318): errors and "are you sure", on ink and on paper.

### Who has the floor

One place decides it for every screen (`floorOwner` in `src/features/ui/seat.ts`):

| Moment | Whose color fills the screen |
|---|---|
| Round intro, choosing a clue | the player who picks |
| Hot HAM! wager | the player who found it |
| The host is reading, buzzers open | nobody: dark |
| Someone buzzed in | that player |
| Correct | that player keeps it until the host goes back to the board |
| Incorrect | that player for 2.4 more seconds, then dark (TV and phones; the host's area goes dark at once, so they can carry on) |
| Final round, judging | the player whose answer is up |
| Lobby, paused, nobody got it | nobody: dark |

A player's own phone is in their color in the lobby too, because the phone is theirs. On the results screen everybody has the floor at once: the wall is divided by score.

### Named Rules

**The Color Is a Person Rule.** A seat color appears only where that player does. It is never an accent, a category, a status or a brand color. Right and wrong are not green and red: they are a word, an icon, and white or ink. The home page and the waiting pages show the six seats before anyone sits in them, and on the home page the visitor's own seat is the one they press: its color is the floor there. Packs and the editor have no players, so they have no seat colors.

**The One Floor Rule.** One color fills a screen at a time. Everyone else's color stays inside their own score tab or row.

**The White Means Look Rule.** A white surface is for what must be noticed: the one main button of a screen, the room code, a pause, the option that is on. It is never used to make a panel look nicer. When the host judges, Correct is white and Incorrect is ink.

**The Word With Color Rule.** Color never says anything alone. Every seat color stands next to a name, and every state has a word ("Locked out", "Away", "Wager in"). Someone who sees no color at all loses nothing. A browser's high-contrast mode takes every color away: there, the buzzer, the buttons, the clue cells and an open clue in the pack editor get an outline, and big words do without the plate the browser draws behind text, which would cover the line above.

**The Measured Pair Rule.** Every text and background pair is listed in `src/features/ui/contrast.ts` and tested: at least 4.5:1 for text, 3:1 for outlines and very large words. A new pair goes in there before it ships.

## Typography

**Font:** Georama, a variable typeface, self-hosted (with a resized Arial, then system-ui)

**Character:** Plain and sturdy, a little wide-shouldered. What makes it ours is the width axis: the same letters run from condensed (62.5%) to very wide (150%), so one family does everything from the label of a field to a name that fills a TV.

### Hierarchy

There is one ladder of twelve sizes, each about 1.2 times the one below it: 0.8125, 0.9375, 1, 1.1875, 1.4375, 1.75, 2.125, 2.5, 3, 3.75, 4.5 and 5.5rem. A fixed size always comes from this list, and a size that grows with the window starts and ends on it. Only words that are fitted to their box have sizes of their own.

- **Display** (900, any width, line-height 0.8, 0 to −0.01em): the big words: "You're up!", a name, an answer. They have no fixed size. They are fitted to their box (see below), which is the width of a phone or most of the TV.
- **Page** (900, 2.5 to 5.5rem, 84–88% wide) and **Headline** (900, 3rem, −0.015em): the title of a page, and on the host's laptop the one sentence that says what is going on.
- **Prompt** (700–780, 82–94% wide, line-height 1–1.16): the clue. Up to 1.75rem on a phone and in the pack editor, 3 to 4.5rem on the host's laptop, up to 150 units on the TV. Its lines are balanced, so a clue never ends on one lonely word.
- **Number** (900, 80–110% wide, tabular, −0.012 to −0.03em): scores, values, seconds. 2.5rem on a phone, 3.75rem for the host's seconds. The points in the pack editor are the one thin number (300): there the words beside them are the thing to look at.
- **Heading** (900, 2.125rem) and **Title** (850, 1.4375rem): a card that starts something, and an ordinary panel.
- **Lead** (750–800, 1.1875rem): names in lists, big buttons, the line that explains a moment.
- **Body** (500, 1rem, 1.45): everything explained in a sentence. Lines are at most 34 to 40rem long.
- **Control** (750, 1rem, −0.01em) and **Label** (750, 0.9375rem): buttons, field names. **Small** (750, 0.8125rem) is for tags and small print, and nothing is smaller, except words that are part of a drawn picture (the small screens on the home page).

The TV has a ladder of its own, in its own unit (see Layout): 24, 30, 38, 46, 54, 66, 84, 100, 150 and 210. At 1080p a unit is a pixel, so nothing on the TV is under 24 px.

Everything is in sentence case, except room codes.

### Fitting words

The words in this game are whatever people type: a name can be 32 letters, a clue or an answer 500. Two helpers in `src/features/ui/fit-text.tsx` make every length look designed:

- **Big words** (a name on the floor, "Ivvy picks", "You're up!") pick their own line breaks and size, then each line is widened or narrowed until it reaches both edges, or until its letters are at their widest. Their letters may be anything from 62.5% to 150% wide. A line with too few letters gets another word, not more height: on the TV, Bartholomew "picks" but Ivvy "picks a clue", so the board under it is the same size for everyone.
- **Answers, and names in lists,** are fitted without the widening: 62.5% to 100%, and the same width in every line. So an answer looks the same on the TV and on a phone, and like something a person wrote.
- A short word such as "is" only gets a line to itself if that makes everything much bigger. A username too long for one line is cut in two between whole letters, with a hyphen where the cut goes through a word. An answer is cut without one, because a hyphen could be part of it. A browser that can't tell where a letter ends never cuts.
- **Prompts** wrap normally, at the largest size that fits. When even the smallest readable size is too large, a phone scrolls the text and fades it out at the bottom, and the host's page gets longer. Nobody can scroll a TV, so there the text gets as small as it has to.
- Text of up to 60 letters counts as big words, longer text as a prompt.
- **Line breaks people type** become spaces: where a line ends is decided by the screen.
- **Quote marks and apostrophes people type** are drawn curly in clues and names. Apart from line breaks, an answer is drawn exactly as it was typed, because every character may be part of it.
- **Every alphabet fits.** The room above and below a line comes from the ink of its own letters, so accents, emoji and Arabic are never cut off. Only in the scores on the results wall may a comma hang lower, so 1,200 is as large as the 600 next to it.

### Named Rules

**The Edge to Edge Rule.** Big words fill their line by changing the width of the letters, never the space between them. Words that arrive with the floor spread out from condensed to full width in 0.85 s. One screen has one of them: two shouts next to each other look like two typefaces.

**The Air Between Letters Rule.** Letter spacing follows letter width. Heavy condensed letters have hardly any space between them, so none is taken away; wide ones can give up a little (about −0.01em up to 84% wide, −0.015em around 100%, −0.02em from 110%). Letters that touch are a mistake, however large they are.

**The Nothing Cut Off Rule.** What a person typed is never shortened with "…". It narrows, wraps, shrinks or scrolls. Five small places are allowed to: the round's title in the TV's top line, the account name in the top bar, a very long final answer in its score tab on the TV, an answer in a box of the pack editor's board, and the name of what was just removed from that board. The final answer was just up in large, and nobody can scroll a TV. The box is three lines of an overview, and opening it shows all of it. What was removed gets one line, because it lies over the board on a phone.

**The Wordmark Is Not Type Rule.** "HAM" is always the traced wordmark, in the color of the text around it. It is never typed in a font, also not inside "Hot HAM!".

## Layout

Each screen has one job, and its layout never moves while that job is going on.

**TV.** Everything is measured in one unit: 1/1080 of the height or 1/1920 of the width, whichever is smaller, so 1366×768 and 4K get the same picture. The screen is a floor with a strip of score tabs along the bottom. On the floor there are two layouts: a **question** to read (category and value on top, the prompt as large as it fits, what to do and the seconds below) and a **moment** (one huge thing, a line about it, a number). Space for the standing tabs is reserved while a clue is read, so nothing shifts when the buzzers open. While somebody answers a wager clue the seconds are huge, so they get a taller row and never stand on the question. In a tall window the parts stack, "Hot" goes over "HAM!", and the tabs wrap into rows of up to three. A tablet held upright is not that tall, so in its lobby the code to scan stands beside the text.

**Phone.** During a clue the page is exactly one screen tall and doesn't scroll. The lower part is one block, `clamp(min(10.5rem, 43dvh), 100dvh − 20rem, 55dvh)` high; the clue takes what is left above it. The height depends only on the screen, so the buzzer never moves under the thumb. On a very small screen, or with very large text, the page is a little longer than the screen and the block stays where it is. When one huge thing fills the screen, it shrinks before a long clue does. For a player who has to answer, the category and value, the clue, what to do and the seconds get their room first. "You're up!" takes what is left: two lines, or one if that is bigger or a picture needs the room. On its side the phone splits into two halves and leaves out the room code. For one huge thing the player's name and score move up into its place, so the clue, what to do and the seconds always have room. On a wide window it keeps a column of 32rem. The same block is also how somebody else's color arrives: over the buzzer when they were faster, and along the bottom, with their name, while they pick. Then the scores come first and the board after them, because this player has nothing to pick. Before the game the block is the button to join with, and the six seats above it are as tall as the screen has room for: taken ones filled with their color, the one that could be yours outlined in it.

**Host's laptop.** Two columns: the work on the left, the scores on the right (22rem, or 20rem in a window up to 1180 px wide, so the words on the buttons stay whole). The work is always read above, act below: a panel with what to read out, and directly under it the next step, at least 16rem tall. During a game it fits a 1366×768 window without scrolling. Only a very long clue makes the page longer, because the host has to read out every word of it. In the lobby everything needed to start fits: the room code, the players, the big screen and the pack. The settings are summed up in one line below the pack. "Settings" opens them under it all, on the same page. Under 960 px it becomes one column and the next step sticks to the bottom of the screen.

**Pages** (home, packs, editor, sign-in). Margins of 16 to 26 px, panels 1.25rem apart. The home page opens with a small version of the TV: a floor in somebody's color with six tabs you can press. In the dark under it are two rows on the same columns: join (large, the code on white) and host (quieter). It ends on the same floor as it began, with the TV, a phone and the host's laptop standing on it, each over the sentence it illustrates. The editor gives the whole width to the board of one round. When its columns don't all fit, the board scrolls sideways from edge to edge of the screen, and the points stay in view at its left. In a low window the rows get lower, so that five of them still fit. Pages fold at 1180, 960, 900, 760, 640, 600, 560 and 480 px, each where that page needs it.

**The Still Thumb Rule.** Nothing a person is about to press moves, fades or resizes because something else changed.

**The 44 Pixel Rule.** On touch screens every target is at least 44 px. Buttons of 36 px exist only for mouse and trackpad.

## Elevation & Depth

There are no shadows. Depth is a step in tone: on the dark room, Room Ink → Raised Ink → Lifted Ink → Hairline. On a seat color it is one step, from the color to its well. Dialogs dim the page behind them.

**The Flat Rule.** No shadows, glows, blurs, textures or decorative gradients. The only fades are at the edge of something that scrolls.

## Shapes

- **Corners grow with the thing:** 5 px at a cut, 10 px on small buttons, 12 px on buttons and inputs, 16 px on big buttons, rows, banners and toasts, 18 px on pictures and the largest buttons, 26 px on panels, 28 px on dialogs, 44 px on top of the buzzer. Something inside a rounded frame is a little less round than the frame.
- **Things run off the edge.** The buzzer runs off the bottom of the phone, dialogs become a sheet at the bottom of a small screen, and the host's reading panel and next step are one shape cut in two tones.
- **The folder tab.** Whoever has the floor is joined to it: their score tab loses its top corners and the floor curves into it with two small inverse corners. Those are half the margin wide on the TV, so at the first and last tab they run into the floor's own corner. It is how the TV says "this whole color is this person".
- **A thing with parts is one shape, cut.** It is round on the outside, and the cuts are 3 px wide with corners of 5 px. In the pack editor a category is cut into its name and its clues (20 px outside), and an open clue into the clue, the answer and the buttons (26 px outside).
- **Outlines are for empty things:** an input waiting for text, a switch that is off, a seat nobody has taken, a clue nobody has written, a category that isn't there yet. Filled things have no outline.
- **Icons** are drawn on a 24-unit grid with one heavy round stroke (3.6 units), to hold their own next to bold type. In the pack editor the type is lighter, and so is the stroke (2.6 units). They always stand next to a word or have a spoken name.
- **The app icon** is the same picture: a marigold floor joined to its tab, with an indigo and a pink seat beside it.

## Components

### Buttons

- **Main:** the ink of the surface with the surface's color as text: white on the dark room, dark on a seat color. One per screen, and it lights up only when it can be pressed.
- **Normal:** a well, one step into the surface. **Quiet:** no surface until hovered. **Dangerous:** salmon with dark text, only for something that can't be undone, and only as the answer to a question.
- **Sizes:** 44 px, big 58 px, small 36 px. The host's judging buttons are 5.5rem tall.
- **Hover** mixes 12% ink into the surface. **Pressing** shrinks it to 97%. **Focus** is a 3 px outline in the text color, 3 px away. **Disabled** is an outline with soft text. A button that is only off for a moment looks the same but uses `aria-disabled`, so it keeps the keyboard focus. The home page's Join isn't disabled while the code is unfinished: pressing it says what is missing.
- **Keys:** the host's next steps show their shortcut in a small cap (O opens the buzzers, C and X judge). It is drawn by the stylesheet, so it isn't part of the button's name.

### Tags

One or two words about state, 0.8125rem, on a well. The solid version (ink) is for the news in a list. Salmon is for something wrong.

### Cards / Containers

Panels are Raised Ink with 26 px corners and 1.5rem of padding. No outline, no shadow, and never a panel inside a panel: rows inside it are Lifted Ink or a player's color.

### Inputs / Fields

- **Style:** the surface it stands on, with a 1.5 px Edge outline, 46 px tall, 12 px corners. The outline turns to ink on hover. The pack editor has fields without a box: what is written looks the way it will stand there, and what it stands on lights up while it has the cursor.
- **Wrong:** a 3 px alert outline (the code's blocks turn salmon), and a sentence below that says what to fix.
- **A wager** is typed at 2.125rem, with quick picks under it. **A room code** is typed into five white blocks, one per letter, about as large as it stands on the TV it is copied from. It is one ordinary text field, so pasting and correcting work as usual, and the outlined block is where the next letter goes. In a high-contrast mode the blocks make way for that plain field. When the code is whole, Join lights up in the floor's color, like the buzzer.
- **On or off** is a switch: solid when on, an outline when off. **One of a few** is a row of segments, the chosen one solid. **One of many** is a menu, also for seconds and points, so nobody has to know which numbers are allowed.
- **A setting applies as soon as it is changed.** The lobby has no Save button, and nothing there can be lost by forgetting one. A pack is a piece of writing, so that has Save: white while there is something to save, and "Saved" when there isn't.

### Navigation

One bar: the lockup on the left (it links home), the account on the right. It has no surface of its own and stands on whatever is behind it. During a game the lockup is not a link, so nobody leaves by accident.

### Banners, toasts and dialogs

- **Banners** are part of the page: white for a pause or a choice to make, salmon for a problem. When a save is refused, the page goes to the banner that says why. Somebody who has gone on writing, or has just put the cursor in another field, keeps it, and gets to the banner by pressing Save again. An open clue covers the page, so what goes wrong with its picture or its save stands in there. On a phone a pause is one sentence there and the word "Paused" on the buzzer, nothing more.
- **Toasts** are for something you just tried: at the bottom on a laptop, at the top on a phone, because the bottom is the buzzer, and in the left half of a phone on its side, because there the buzzer is on the right. Only the close button takes a tap; anything else under the message still works. At most three, six seconds each.
- **Dialogs** are 33rem wide, and a bottom sheet under 560 px. The first button is the safe choice, and it has the focus when they open. The one for a clue of a pack is something to write in, not a question, and has its own rules ([The pack editor](#the-pack-editor)).

### The floor and the score tabs (signature)

The strip along the bottom of the TV is the six seats. A tab is a player's name (narrowed if long, never cut off), their score and, when there is something to say, a word: "Locked out", "Away", "Wager in". With five or six players, or long names, the tabs are taller and the name stands above the score. In the lobby there are no scores yet, so there a longer name gets a wider seat.

- **Taking the floor:** the color grows out of the tab until it fills the screen (0.62 s). The old floor stays under it, with everything on it, until it is covered, so the TV is never empty. The one exception is when people can buzz: then the old floor is gone at once. The words spread out once most of the color is there. Losing the floor, the color falls back into the tab (0.42 s) and uncovers the dark one. Only then does the tab dim, if that player is out of the clue.
- **Standing up:** when the buzzers open, the tabs of everyone who may buzz stand up, and they sink as the time runs out. The tabs are the timer. A wager or answer that is in also stands its tab up.
- **Judging the final round:** the tabs are tall and keep what each player wrote, with "Correct" or "Incorrect" and the points.

### Moments (signature)

One thing as large as the screen allows, one line about it, one number. When someone buzzes in, that is their name. When they are right, it is the answer, with "Correct! Medchu picks next." and the points: one moment, not two. The clue stays below in a smaller size for anyone who missed it. Phones use the same layout: two lines ("You're / up!", "Correct! / +600"), a sentence, a number. On the phone of whoever got it, the answer stands above the clue. A number too long to stand beside the sentence goes below it.

When the time to answer is over, the seconds on the TV and on the host's laptop become "Time's up". On the phone of whoever is answering it replaces "You're up!", so nobody misses it. It stays until the host has judged. The game never judges by itself.

### The buzzer

The whole lower part of the phone. It fires the moment a finger touches it.

| State | Word | Look |
|---|---|---|
| The host is reading | Wait | Unlit: Raised Ink, the word in Edge |
| Buzzers are open | Buzz! | The player's color. It snaps on, with no fade, so every phone lights on the same frame |
| Pressed | Sent! | The well tone, 12 px lower (70 ms), until somebody has the floor |
| Tapped too soon | Too early! | The low tone, for the 0.25 s of the lockout, with one shake |
| After that | Buzz! | Lit as usual; the line below says why it was held back |
| Someone was faster | their name | Their color rises over the color the button had |
| Already tried this clue | Locked | The low tone |
| Nobody else may buzz | Closed | Unlit |
| No connection, or paused | Offline, Paused | Unlit |

The sentence under the word always says what is going on, and the seconds stand above it. All the words of a race are fitted while the host is still reading, so lighting up is only a change of color and word. Whoever wins the buzz sees the button grow until their whole phone is their color.

### Without a connection

Every screen keeps what it last knew and says so: "Reconnecting… this screen may be behind" on the TV, "Offline" on the buzzer. Whatever depends on the exact moment is gone, because it could be wrong: no seconds, no tabs standing as a timer, no light. A tab that stands because an answer or a wager is in stays up, because that is still true. While buzzers are open the TV says "Watch your phone for the light." A button that can't send anything now is off, with the reason next to it: "Connection lost. You can send this once it's back." Whatever happened in the meantime is simply there afterwards, without its entrance and without a buzz of the phone.

### The board

Category titles over columns of values. A value's letters get wider as it is worth more, so the board shows at a glance where the points are. Digits are never taller than about 60% of their cell. A played cell is simply gone. The board stands on the color of whoever picks, with the cells as wells. Long titles shrink and long words get narrower letters, but a title is never smaller than 13 px (24 units on the TV, 18 in an upright window). In a small host window, where the columns would be narrower than that, the board is turned on its side: one row per category, its values below the title. Phones only show the board to read, so there it is a plain table with a thin line between the categories, and nothing looks like a button. The values line up beside the names, and go below them where a name would get less than 5rem. The host's board marks the hidden wager clues with a small solid "Hot"; the number beside it stays narrow, so the two never meet.

### The pack editor

One round at a time, as the board it will be: a column per category and a row per value, over the whole width of the page. Above it are tabs for the rounds and the final clues, and each says how much it still needs. Pressing the round that is open writes another name for it.

- **Names and points are the edges of the board, and don't look like its boxes.** A category's name is the top of its shape, one step darker than the clues below it. What a row is worth has no box at all: it is a thin number beside the row, and wider the further down it stands. Pointing at a clue lights up both.
- **A box shows its answer.** An empty one is an outline with a plus. One that is only half written says "No clue" or "No answer".
- **Everything is written where it stands,** the title of the pack too. Fields grow with their words. All names on a board have letters of the same width: the widest at which every word still fits its column whole. Enter goes on to the next thing to write, and the arrow keys move over the board.
- **Tools come to the hand.** While a name or a number has the cursor, the first two boxes of its line make room: the first one for the arrows that move it, the second one for "Remove". They come back as soon as somebody types, because one of them is what is pressed next: a tool that isn't all there takes no click, that goes to the box. Tab finds the tools as well. No tool lies in the line of another category, because after a move that one is under the mouse, and a second click must not remove anything. On a phone they stay clear of the points, and the board scrolls along with a category that moves. Another category and another row are outlines at the ends of the board, and pointing at one shows all of the line that it adds. No tool covers them: where there is only one row, that is as high as two tools.
- **A quick second press is for what was there first.** Something else can have come up there since: a clue opens over its box, or the page moves up to show the tools. For half a second a press on that does nothing. The same button can be pressed as fast as anybody likes.
- **A clue opens out of its box** and goes back into it. The dialog is 36rem wide. On a phone it hangs at the top, because the keyboard comes up from below. The cursor starts in what is missing. "Next clue" is the white button: it goes down the category and then on to the next one, and the dialog stays open. There is no value to set, only arrows that move the clue one row and say what it will be worth there.
- **Removing never asks.** The board closes the gap. What is gone stands beside the tabs with "Undo", in one line, until something else changes. In a small window that lies at the bottom of the screen, and the last row scrolls clear of it.
- **The final clues** each stand below the name of their category, a line for every round. "One is enough", it says there, or "One gets picked" when there are more.

On top are the title and what to do next. "4 to go" goes to the next gap, and when nothing is missing "Host a game" takes its place. The cursor starts in the first gap, so whoever opens a pack can go on writing. In the list of packs each one is drawn as its boards in small, a cell per clue, so its size shows at a glance. The pack that isn't there yet is an outline, and a file comes in there too.

### Hot HAM!

The wager clue takes the whole TV, tabs and all, in the color of the player who found it: "Hot", the wordmark and "!" in condensed 900, the wordmark's line thickened to match. The words rise and the wordmark lands with a small turn (0.7 s).

### The results wall

The TV is divided between the players by score, last place first and the winner at the end, one band every 0.24 s. Everybody gets at least 11% of the wall, so nobody's name is unreadable. The winner's band is the largest and says "Winner", and nobody's name is larger than the winner's. Nothing touches the edge of its band: 15% of a winner's band stays free above and below the text, and 22% of everyone else's.

### Clue pictures

As large as fits, never cropped, with 18 px corners (30 units on the TV) and white behind drawings with a see-through background. On the TV a picture takes the right half while the clue is read and 46% beside the answer; what to do and the seconds run the full width below it. On the host's laptop it stands beside the prompt. On phones it appears only where there is no buzzer, for a wager clue and in the final round, and once the answer is the big thing it stands small beside the clue. The description of a picture is never shown, because it could give the answer away. A picture that fails says "Picture didn't load" in its own frame.

### Small words about buzzing

- **The winning margin** is a plain phrase next to the name: "first by 0.04 s", or "by a hair" under a hundredth of a second. It stays on one line, and is there only while that player answers.
- **The ping** is for the host only, in small tabular figures under a name: "38 ms". A slow phone is underlined and says so: "312 ms · slow". It never appears on phones or the TV.

### Motion

Motion tells you where the floor went. Everything eases out along one curve, `cubic-bezier(0.16, 1, 0.3, 1)`: a fast start and a long, soft landing.

| What | How long |
|---|---|
| A color floods in (TV, phone) | 0.62 s |
| It drains back into the tab (TV), slowly at first | 0.42 s |
| The phone turns your color as you join | 0.9 s |
| Big words spread to full width | 0.85 s |
| Someone else's color rises on a phone | 0.45–0.5 s |
| A score tab stands up or sinks | 0.5 s |
| The host's judging area floods | 0.5 s |
| The home page's floor changes hands | 0.7 s |
| A dialog or toast arrives | 0.26 s, 0.32 s |
| A clue of a pack opens out of its box, and goes back | 0.4 s, 0.28 s |
| The categories and rows of a pack trade places or close a gap | 0.42 s |
| Buttons and switches | 0.07–0.22 s |

**The Light Is Not Animated Rule.** The buzzer turning on is information, and a fade would make it unfair. It changes in one frame and moves nothing.

**The Never Wait Rule.** No animation blocks a press or delays the game. None plays for old news either: a page that opens in the middle of a game, or comes back after a lost connection, is simply up to date. For people who prefer reduced motion they are all off: everything is in its last frame from the start, and every screen still says the same.

## Do's and Don'ts

### Do:

- **Do** ask "whose is this?" before using a seat color. If the answer isn't a player, use ink and paper.
- **Do** use the four surface words (`--field`, `--ink`, `--soft`, `--well`) inside a component, so it works on the dark room, on paper and on all six seats without extra rules.
- **Do** give each screen one thing to look at, and make it much larger than the rest.
- **Do** try every text with the longest name, prompt and answer the game allows. The gallery at `/preview` has those screens.
- **Do** put a word next to every color and every icon.
- **Do** say things plainly: "Medchu got there first by 0.04 s."

### Don't:

- **Don't** use green for right and red for wrong. Emerald and vermilion are people.
- **Don't** add a second typeface, a shadow, a glow, a texture or an illustration. Where a picture of the game is needed, show a small copy of the real screen, as the home page does.
- **Don't** put a colored stripe on the side of a card, an outline around a filled one, or a small label in capitals above a heading.
- **Don't** animate the buzzer lighting, or move anything while a thumb may be over it.
- **Don't** shorten what someone typed with "…", apart from the five places in the Nothing Cut Off Rule.
- **Don't** explain a screen with a paragraph. If it needs one, change the screen. A control gets a few words at most: "¼ second for tapping early".
- **Don't** show pings, which clues hide a wager, or an answer before its reveal anywhere but on the host's screen.
- **Don't** borrow the look of other HAM apps. This one is meant to be its own.
