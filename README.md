# Little Worlds

An autonomous 2D civilization simulator for the browser. Twelve citizens arrive
on a procedurally generated island with a campfire and nothing else. They
forage berries, chop wood, build shelters, sleep, talk, argue, share food,
explore the fog and remember what happened to them. You don't steer them: you
watch, inspect anyone you like, control time, and save the worlds you want to
keep.

Every world comes from a **seed**: the same seed always grows the same island
and, tick for tick, the same village.

## Technologies

- **TypeScript**, **React 19** and **Vite** for the app
- **PixiJS 8** for the map (WebGL, with a CSP-safe build)
- **Vitest** for tests (the simulation runs headless in Node)
- **localStorage** for saved worlds — no server, no external services, no AI APIs

The simulation (`src/sim/`) is a pure, deterministic TypeScript engine with no
browser, React or PixiJS code; rendering and UI only read it. See
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full design and
[`CLAUDE.md`](CLAUDE.md) for the project's rules.

## Local setup

Requires Node.js 20.19+ or 22.12+ (developed on Node 22) and npm 10+.

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:5173.

## Commands

| Command              | What it does                                                    |
| -------------------- | --------------------------------------------------------------- |
| `npm run dev`        | Start the dev server (http://localhost:5173)                    |
| `npm run build`      | Type-check everything, then build a static site into `dist/`    |
| `npm run preview`    | Serve the production build locally                              |
| `npm test`           | Run the test suite once                                         |
| `npm run test:watch` | Run tests in watch mode                                         |
| `npm run sweep`      | Long-run balance sweep (30 seeds × 30 days + 3 × 100 days, ~6 min) |
| `npm run sweep:population` | Population sweep: 12 seeds × 50 world years (long; shard with `LW_POP_SHARD`/`LW_POP_SHARDS`) |
| `npm run typecheck`  | Type-check only                                                 |
| `npm run lint`       | Lint with oxlint                                                |

`dist/` uses relative paths, so it can be served from any static host or folder.

## How to play

The village runs by itself. Things you can do:

- **Control time** — Play/Pause, and 1×, 3×, 10× or 100× speed. One in-game
  day is 240 ticks; at 1× that is 48 seconds, at 100× about half a second.
- **Inspect a citizen** — click them on the map, or a name anywhere in the
  panels. A gold ring follows them. The inspector has four tabs:
  - *Overview* — needs (satiety, energy, social, health), what they're doing
    and where they're heading, what they carry, their home and housemates,
    their personality.
  - *Decision* — every action's score from their last decision and a plain
    explanation of why they're doing what they're doing.
  - *Bonds* — how they feel about each person they've met, and how that person
    feels back (feelings can be one-sided), plus how well they know each other.
  - *Memories* — what actually happened to them, newest first.
- **Read the village** — the Civilization panel shows population, stockpiles,
  housing, exploration, average needs and friendships/rivalries; the Events
  feed (filterable) shows what happened; History charts show the last 60 days.

What to expect in a typical world: shelters go up on day 1–2 and everyone is
housed by about day 2–3; explorers open up most of the island within a few
days; friendships form over the first weeks; arguments are common, lasting
rivalries rare.

## Learning to play

The first time you open the game you can pick **Guided start**: a coach
points at one thing at a time — meet your people, read why someone is doing
what they do, speed up time, answer the tribe's first prayer, see what it
did, look at your goals, choose your spirit's nature — pausing whenever
there is something to read, and moving on only once you've done it. Or
pick **Just watch** and learn as you go: a short **First steps** list ticks
off as you play, and the first time each kind of moment happens its card
adds one line on why it matters. New players start in a **simple view**;
turn on **Village details** (top right) for the history and land charts.

## The Spirit

You are the island's spirit. You can't command anyone, but you can answer
their prayers — and life on the island is not easy.

- **Hard times.** People fall ill (more often in winter, and it spreads
  between people who share a home): an illness lasts five days and eats
  their health unless you heal it. Anyone who recovers, or is healed, can't
  catch it again for five days, so one Healing can break a chain. Left
  alone, an illness can kill. In winter the berry bushes lie dormant
  until spring — only Rain wakes them, for two days, and each Rain in the
  same winter costs more than the last — and autumn bears a bumper crop. A
  few days before winter the tribe hears what it has stored against what it
  will need (enough, lean, or famine), and the map turns cold. A tribe left
  alone loses people; one you watch over grows.
- **The tribe first.** When hardship strikes — someone ill, a third of the
  band hungry (or winter stores running out), bitter quarrels splitting them —
  the tribe raises **one petition** at a time (sickness and hunger can't wait;
  quarrels can), with the stakes in plain words
  and only the omens that would help, each saying what it will do. Answer it
  and everyone's belief grows; let it fade and it shrinks. A petition stays
  open at least 18 hours, and the same need rests a day after it closes.
  With **Stop time when someone prays** on (the default) the game pauses when someone
  prays and plays on once every prayer is answered or gone. A prayer you can't afford
  to answer yet says why, and doesn't stop time. Before you have a prophet,
  someone in need prays to you directly after a few quiet days.
- **Answer, comfort, or let it pass.** Every prayer offers a miracle that meets the
  need, a cheap comfort (1 faith) that lifts belief a little while the hardship
  goes on, or letting it pass. Each prayer shows what answering
  and letting it pass will do to belief before you choose. "How faith works" in
  the Spirit panel explains, with your world's numbers, how belief becomes faith.
- **The Great Sign.** From Age 3, a costly omen seen across the whole island:
  your people and every tribe you have met believe more. Something worth saving
  faith for. Healing one
  person answers the tribe's sickness petition only while two or fewer are
  sick.
- **Faith** grows each dawn from your people's belief, and you can only
  hold so much: your **vessel** grows with each age, while you have a
  prophet, and with some goals. Faith beyond it is lost at dawn — spend it.
  Belief above 35 slips away each day unless you keep answering, so faith is
  never free: some prayers will have to wait. Every answered prayer brings
  a small **thanks offering** (up to +2 faith, never more than the omen cost
  less one, nor past your faith limit), so tending your people pays.
- **The prophet.** After three answered prayers (or as soon as someone's
  belief reaches 35) the most devoted adult becomes your prophet and brings
  you personal prayers — a quarrel only when it's a real grudge or partners
  whose feeling for each other has fallen low. Sometimes two at once, and they can carry only one sign back: **answer
  one and the other is passed over** — their illness drags on, or they go
  hungry, they resent the one you chose, and for a day they turn from the
  spirit: no omen reaches them. A pair is always two different needs.
- **No food prayers while the stores are full**: with two food a person in
  the stockpile, the hungry simply eat.
- **Each new age is announced** with a card.
- **Wishes.** In quiet times, once Blessing is yours, your prophet brings a
  couple's wish for a child — a couple with a home, food enough and peace
  between them. Bless either partner and the child is born now (and born
  blessed); let it pass and nothing is lost.
- **Partners at odds have no children** (while their feeling for each other
  is low): Calm mends the rift, or time does.
- **Omens:** Dream (rest, for the weary only), Calm (mends a named quarrel), Healing (and ends an
  illness; not for someone well), Plenty (bushes around a person bear fully;
  not where they are nearly full) from the start; Rain
  comes with your first answered prayer and Blessing with a later goal. The
  winter-stores petition only comes once Rain can answer it.
- **Shaping magic (V2).** Growing to 16 people brings **Grove** (up to six
  berry bushes sprout on open ground near a person or place: more land to
  feed more people), and growing to 24 brings **Wildwood** (up to six trees
  take root: timber for homes in about 20 days). New life for the years
  ahead, when the village is held back by its land or short of wood.
- **Tribe goals** in four ages, each with a hint on how to reach it and its
  reward: a new omen, a bigger faith limit, or faith. Reach all but one of an
  age's goals to move on (the one left stays open). Heal five people, make
  peace three times, bring twenty through a winter, go into a later winter
  well stocked (goals judged on one day say so when they are missed, and how
  close the tribe came), see the island's children grow up and have children of their
  own.
- **Your nature.** After your first answered prayer choose the Harvest
  (Plenty, Rain, Grove and Wildwood cost half, and your bushes stir even in winter), Healing
  (Healing costs half) or Harmony (Calm, Blessing and Dream cost half, and
  every quarrel you mend or tribe prayer you answer lifts everyone's belief).
- **Blessings pass down.** A blessed person (gold star) is more diligent and
  resilient for life, and their children are born blessed.
- **You see what you did** (a golden ring where an omen lands, rain on the
  map, results in plain numbers) and **why people do what they do** (the
  inspector's "Now" line; a green cross marks the ill).

Every omen is recorded with the moment it was cast, so a world and its omens
always replay the same way.

## Moving around the world

New games start on a **large world** (72×48 tiles; pick Small, Large or
Huge next to the seed when restarting). Drag the map to pan, use the mouse
wheel or pinch to zoom, and press **Camp** or **World** to jump back. On a
phone the map fills most of the screen and stays put while the panels scroll
under it; the game can be added to the home screen as an app.

## Other tribes

Large and Huge worlds hold rival tribes (two and three). They gather, build,
pair up and raise children by the same rules as your people, but they follow
their own gods and never pray to you. They stay hidden in the fog until your
explorers find them ("Your people have found another tribe: the Reed tribe");
then their camp and people appear in their own colour, and **Other tribes**
(beside the Spirit) lists them with **Show** to look at their camp. Winning
Lines on the map mark each tribe's land, which grows with its people; your
people forage on their own land. Curious folk visit the camps of tribes they
know, make friends there (or enemies), and sometimes fall in love: the
newcomer then joins your tribe.

They never pray to you, but they see your miracles. Heal their sick (Other
tribes lists them, with a Heal button), bless them, fill their bushes: the one
you help and everyone who sees it believe in you a little more, and your devout
people spread the word when they visit. Belief fades if you stop. When a
tribe's belief reaches 20 it **turns to you**: its belief then feeds your
faith, and its sick pray to you with your own. Neglect matters too: a tribe
that falls to four people is dying out, and you hear when one is gone. Your last
goal, **One island**, is reached when every tribe still standing follows you;
then the island's story is told, and you can keep watching or wake over a new
island. After a month, if a tribe is still unfound, Other tribes says which
way its smoke rises.

## Following people

Tap or click anyone on the map, then **Follow** (or press **F**): the camera zooms
in and stays with them, with their name over their head and small thought
bubbles over everyone nearby — hungry, tired, picking berries, eating,
working, sleeping or exploring. **Esc** stops following; a second **Esc**
deselects. The inspector's **Story** tab tells each person's life from the
events actually recorded for them — arrival or birth, coming of age,
partners, friends and rivals, children, homes, survey trips, losses — and,
for the dead, **Why?**: the recorded cause and what the village was like
that day.

**Moments** — births, deaths, new couples and comings of age — pop up over
the map as they happen, each with **Follow**. With **Stop time when someone prays** on,
a new prayer pauses the game, and a birth or death drops 10× or 100× to 3×.

## Living land

The island's plants live too. Berry bushes and trees sprout from seed, grow
up (small at first), fruit and grow wood, turn old (faded on the map) and
die. A bush's last berries may fall and sprout; a dead tree stands as grey
deadwood that builders can still chop until it rots away. Mature plants
spread seeds to free, suitable ground nearby — bushes on grass, trees in and
at the edge of the forest — but never right next to buildings, and a bush
picked bare can't spread. So heavy foraging thins the bushes near camp and
pushes foragers further out, and the land recovers once the pressure moves
on. The **Plants** card counts bushes, trees and sprouts. The land keeps
changing in the fog, whether anyone watches or not.

## Returning fog

The village never forgets the island's shape — paths, homes and known
plants stay usable — but what it *knows* fades. Land nobody has seen for 12
days grows hazy, and after 24 days the fog returns: the map shows it as it
was last seen, while plants keep growing and dying underneath. Villagers
keep the ground around them and the settlement in view; explorers, once
nothing new is left to find, go and resurvey the stalest land. On the map:
clear = in view, a faint veil = seen recently, haze = fading or stale, dark
= never discovered. The **Explored** card shows how much known land is fresh
and how much has gone stale.

## Generations

The village is no longer fixed at twelve. Ages are counted in world years
(48 days):

- **Founders** are young adults aged 7–12.
- **Partners:** adults who like and know each other well become partners.
- **Children:** a couple with a home, while the village has food to spare
  (3 per person in the stockpile), may have a child — at most one a year
  each, and never beyond 60 villagers. In new worlds a child also needs
  land to live on: at least one fruiting berry bush on known land per
  villager (the newborn included), so a village stops growing before it
  strips the island bare. A full home is no obstacle: the
  child squeezes in, and the builders plan another shelter.
- **Childhood:** children eat (less than adults), sleep at home, play near
  the campfire and chat. They come of age at **5** and take up work; if
  the village has no explorer, the newcomer — or else the most curious
  forager or builder who can be spared — becomes one.
- **Old age:** from **15**, each birthday may be a citizen's last, more
  likely every year; nobody lives past **22**. Starvation and exhaustion still kill too, but rarely.
- **The archive:** a year after death a citizen is archived; their name lives
  on in their family's records.

Lives are short so generations turn over quickly: at **100×** the first
child arrives within seconds, the first child grows up after about 2 minutes,
old age begins to take the founders soon after, and the founding generation
is gone in about 4–6 minutes. Worlds saved before this change keep the
slower rules they began with (adult at 14, elder at 50, at most 65). Villages differ: food
and space set how far each one grows. The dashboard counts children, adults,
elders, couples, births and deaths; the inspector shows each citizen's age and
family. The History panel has two views: **Recent** (the last 60 days in
detail) and **Generations** (a summary per season for up to 100 world years:
population by life stage, births, deaths and net change per season,
housing and food, with the highest peak and the largest decline marked, and
— from this version — people and land by season).

**Land & ecology.** A panel under the map shows the environment the village
lives in, from a census taken every dawn (kept for 60 days):

- **Last 5 days vs the 5 before:** people (with births and deaths), food
  per person, whether forage near the campfire is improving, getting worse,
  mixed or steady (berries on nearby bushes, nearby bushes, steps per
  forage trip), and — in new worlds — **birth opportunities blocked by
  land**: couple-days on which a couple met every other condition for a
  child, but the land had too few fruiting bushes per person, so that day's
  chance of a birth never came. These show what
  changed together; they don't claim one change caused another.
- **Now:** berry bushes and trees by growth stage, deadwood, berries near
  the campfire, the average forage trip, how much known land is seen
  recently, fading or stale, and explorers' resurvey trips.
- **Charts:** people and land, near the campfire, berries picked / regrown /
  lost each day, plants on the island, plant births and deaths, and land
  out of view with resurveys.

Older saves start this record at their next dawn; nothing is reconstructed.

**The calendar.** The clock shows the season, day and year — for example
“Spring 3, Year 1 · 14:42” — with the world's absolute day beside it (and in
its tooltip). A season lasts 12 days and a year has four seasons (48 days):
Spring, Summer, Autumn, Winter. The event feed marks where each season began
and the history charts show season lines. Seasons are only a calendar for
now; they don't change the village yet.

Days begin at dawn (06:00), so a time after midnight such as
“Day 6 · 00:48 (late night)” still belongs to day 6 and comes after
“Day 6 · 22:42” — and the season and year turn over at dawn too.

## Saving and loading

Click **Save** or **Load** to open the saved-worlds dialog:

- Three manual slots plus one **Autosave** slot. Each shows the seed, in-game
  day and time, population and when it was saved.
- Saving over a used slot, deleting a slot, and loading over unsaved progress
  all ask for confirmation. A dot on the Save button means there is unsaved
  progress.
- **Autosave** writes only the Autosave slot, after every 5 minutes of
  *running* time, if the world has changed. Closing the tab may skip the last
  autosave.
- A loaded world starts **paused** — press Play to continue. It continues
  exactly as it would have.
- Damaged slots are marked and can't be loaded; saves from newer versions are
  refused with a clear message; saves from older versions are upgraded
  automatically. If anything goes wrong, the running world is left untouched.

Saves live in your browser's local storage for this site only; private windows
or blocked site data disable saving. A world is about 50–160 KB.

## World seeds

Type any text into the seed field (or press 🎲 for a random one) and press
**Restart** (or Enter). The same seed and size always create the same island and the
same starting village; different seeds give different islands. Restarting
asks first if there is unsaved progress, and never touches saved slots.

## Keyboard shortcuts

| Key          | Action                                   |
| ------------ | ---------------------------------------- |
| `Space`      | Play / pause                             |
| `1` `2` `3` `4` | Speed 1× / 3× / 10× / 100×            |
| `Esc`        | Close the topmost dialog, or deselect    |

Shortcuts don't fire while you type in a text field or hold Ctrl/⌘/Alt, and
Space activates a focused button instead of pausing.

## Testing

```bash
npm test
```

```bash
npm run sweep
```

`npm test` runs the full suite (simulation, persistence, controller, render
logic, UI formatting) in Node in about half a minute. It covers determinism and
save/resume, map generation, pathfinding, needs, the AI, construction, social
behaviour, memory, exploration, resource conservation (checked every tick),
history, save slots and migrations from every earlier save format.

`npm run sweep` is the long-run check: 30 seeds for 30 in-game days and three
100-day runs, verifying invariants on every tick and printing survival,
housing, food/wood, exploration, social and performance figures.

## Known limitations

- The 36 × 24 map is fixed and the village holds at most 60 people; there
  are no trade, player commands, genetics or illness.
- Saves are per-browser (localStorage); there is no cloud sync or file
  export.
- The event feed keeps only the last 200 events; detailed history keeps the
  last 60 days and the Generations view one summary per season for 100
  world years. Saves from before this version start their Generations record
  at their next season.
- On weak or software-only graphics the map lowers its drawing resolution
  automatically (down to 0.75×) to stay smooth, which makes it slightly
  softer.
- Rivalries are uncommon: citizens avoid people they've argued with.
- The interface is dark-only.
