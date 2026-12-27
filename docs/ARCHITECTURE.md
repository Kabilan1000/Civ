# LITTLE WORLDS — Architecture Plan

An autonomous 2D civilization simulator for the browser. A small colony of
citizens lives on a procedurally generated island, gathers food and wood,
builds shelters, rests, forms relationships and remembers what happened to
them. The player watches, inspects, controls time and saves worlds; they do not
steer citizens directly.

Stack: Vite · React · TypeScript · PixiJS (v8) · Vitest · localStorage.

---

## 1. Guiding principles

1. **The simulation is a pure TypeScript library.** `src/sim` has no knowledge
   of React, PixiJS, the DOM, wall-clock time or storage. It could run in Node,
   a Web Worker or a test with no changes.
2. **Deterministic and tick-based.** `step(state)` advances exactly one tick.
   The same seed + the same number of ticks always produces the identical state,
   byte for byte when serialized.
3. **State is plain data.** `WorldState` is JSON-serializable: no classes,
   `Map`, `Set`, functions, `undefined`-dependent logic or circular references.
   The RNG state lives *inside* `WorldState`, so a saved world resumes exactly.
4. **One-way data flow.** Sim → (read-only) → renderer and UI. The UI never
   mutates sim state; it only calls controller methods (pause, speed, restart,
   load).
5. **Small, verifiable milestones.** Each milestone ends with passing tests
   and/or something visible in the browser.

---

## 2. Layering

```
┌──────────────────────────────────────────────────────────────┐
│ ui/  (React)        Controls · Dashboard · Inspector · Feed  │
│        ▲ throttled snapshots (≈5 Hz) via useSyncExternalStore│
├────────┼─────────────────────────────────────────────────────┤
│ app/   SimulationController  — rAF loop, fixed timestep,     │
│        pause/speed, restart(seed), save/load, subscriptions  │
├────────┼──────────────────────────────┬──────────────────────┤
│ render/ PixiRenderer (reads state     │ persistence/         │
│         every frame, never writes)    │ localStorage slots   │
├───────────────────────────────────────┴──────────────────────┤
│ sim/   createWorld · step · selectors · serialize            │
│        (pure TS, deterministic, no platform APIs)            │
└──────────────────────────────────────────────────────────────┘
```

Allowed imports (enforced by an architecture test, see §9):

| Layer          | May import                          |
| -------------- | ----------------------------------- |
| `sim/`         | `sim/` only                         |
| `render/`      | `sim/` (types, selectors), `pixi.js`|
| `persistence/` | `sim/` (serialize)                  |
| `app/`         | `sim/`, `render/`, `persistence/`   |
| `ui/`          | `app/`, `sim/` (types, selectors), `render/` (MapView lazy-loads the renderer) |

---

## 3. Simulation engine

### 3.1 Time

- `1 tick = 6 in-game minutes`; `TICKS_PER_DAY = 240`.
- **Tick zero:** `createWorld` returns a world at `tick = 0` = day 1, 06:00
  (dawn). No tick has been simulated yet; tick 0 emits `worldCreated`.
- **Stepping:** `step()` increments `tick` *first*, then runs the other
  systems, so every system in a step sees the tick being simulated (1, 2, …).
- **Day boundaries:** days begin at dawn. Day N starts at tick `(N-1) * 240`
  (always 06:00). When a step lands on a multiple of 240, a `dayStarted`
  event is emitted with the new day number.
- Day phases by tick-of-day: dawn `0–19` (06:00), day `20–139` (08:00),
  dusk `140–169` (20:00), night `170–239` (23:00–06:00, ≈29% of the day).
- Speeds: base rate **5 ticks/s**; 1x = 5, 3x = 15, 10x = 50, 100x = 500
  ticks/s. A frame runs at most `MAX_TICKS_PER_FRAME` (20) ticks, so 100x
  needs ≥ 25 fps; below that it runs as fast as frames allow (the backlog is
  dropped, never accumulated).
- **Calendar (M10a, `sim/calendar.ts`):** 12-day seasons (Spring, Summer,
  Autumn, Winter) and 48-day years; tick 0 = Spring 1, Year 1, 06:00. They
  are **pure functions of `tick`** — no state, events or ids — and like days
  they turn over at dawn, so late night still belongs to the previous day,
  season and year. The UI shows the date in the clock (absolute day as a
  secondary label and tooltip), season separators in the event feed and
  season lines in the history charts, all derived from stored ticks. Adding
  calendar *events* was rejected: events share the id counter, so they would
  shift every later id and change saves (TDS §6.4). `golden.test.ts` pins
  `serialize()` byte for byte to hashes recorded before M10a.

### 3.2 Determinism rules

- All randomness comes from `rng.ts` (sfc32 seeded by a string hash). The four
  uint32 words of RNG state are stored in `WorldState.rng`.
- No `Math.random`, `Date`, `performance.now`, `crypto` in `sim/`.
- Iterate collections in a stable order (arrays, sorted by id). When object keys
  are iterated, sort them first.
- Restrict maths to `+ - * /`, `Math.floor/round/ceil/min/max/abs/sqrt`
  (IEEE-exact). Avoid `Math.sin/cos/exp/pow` in sim logic — results can differ
  between JS engines and break save portability.
- Ties are broken explicitly (by score, then by id / tile index).

### 3.3 Engine API (`sim/index.ts`)

```ts
createWorld(config: WorldConfig): WorldState   // seed → full initial state
step(state: WorldState): void                   // advance one tick, mutates in place
stepN(state: WorldState, n: number): void
serialize(state: WorldState): string
deserialize(json: string): WorldState           // validates + migrates
// selectors.ts — pure read-only helpers for UI/renderer
getCitizen, getCivStats, getDayPhase, getRecentEvents, ...
```

`step` mutates in place for performance (no per-tick allocation of the whole
world). Consumers that need an immutable copy use `structuredClone` or the
selector outputs.

### 3.4 Tick pipeline

Each tick runs systems in a fixed order:

1. **time** — `tick++`, compute day phase.
2. **needs** — decay satiety/energy/social at role/personality-adjusted rates.
3. **health** — damage when starving or exhausted, slow regen when well; death
   at 0 health.
4. **resources** — regrow berries/trees (every 10 ticks).
5. **decide** — citizens whose decision is due choose an action (utility AI).
6. **act** — advance each citizen's current task: movement step or work step.
7. **social** — resolve conversations between adjacent citizens.
8. **stats** — sample civilization metrics (every 24 ticks) for the dashboard.

Implemented so far (social and exploration run inside decide/act):
`time → illness (rules.hardship) → needs (incl. health, death) → ecology →
life cycle (dawn) → construction → decide → act → observation → spirit (rules.faith)
→ history` (`systems/time.ts`, `illness.ts`, `needs.ts`, `death.ts`,
`ecology.ts` (M10b, replaced `resources.ts`), `construction.ts`, `decide.ts`, `tasks.ts`,
`observation.ts`, `spirit.ts` + `goals.ts`). The other systems slot into the
positions above as their milestones land.

Hard times (schema v18): `systems/illness.ts` draws only from
`state.hardship.rng` (illness at dawn, more in winter; contagion between
housemates); berries lie dormant in winter and bear more in autumn
(`EcologyRules.seasons`); children never quarrel (`advanceTasks` option). All
are switched off by `NO_FAITH`-style rules so older saves replay exactly.
The spirit holds at most `vesselCap(state)` faith (excess lost at dawn);
the prophet may bring two prayers at once (a dilemma: answering one passes
the other over).

Natures, discord and winter decisions (schema v21, after the round-3 design
review): each nature halves its own omens (`DOMAIN_OMENS`: Harvest — Plenty,
Rain; Healing — Healing; Harmony — Calm, Blessing, Dream) and adds a gift:
Harvest bushes regrow in winter every `HARVEST_WINTER_INTERVAL` ticks without
rain (`ecology.regrow`); Harmony adds `HARMONY_QUARREL_BELIEF` to everyone once per act that mends a
quarrel or answers a tribe petition (v22). One Healing answers the tribe's
sickness petition only while it names ≤ `HEAL_ANSWERS_TRIBE_MAX_SICK`. Each
Rain already cast this winter (`rainsThisWinter`, from `spirit.acts`) adds
`RAIN_WINTER_COST_STEP` to its cost. With `rules.hardship`, `births` skips a
couple whose mutual affinity is below `PARTNER_AFFINITY`
(`updateLifeCycle(state, { discord })`), and if no one has prayed by the dawn
of `FIRST_FEVER_DAY` one founder falls ill (one `hardship.rng` draw). Quarrel
prayers and petitions need a grudge (affinity below
`QUARREL_PRAYER_AFFINITY` either way) or partners. Migration 20 drops the
retired `grow32` goal. None of this runs under `NO_FAITH` rules, so older
saves replay exactly.

Schema v22 (after the round-4 playtest): `Citizen.immuneUntil` — an illness
that ends, or is healed, gives `IMMUNE_DAYS` of immunity (contagion skips
them; the random draw is still made). Being ill (`sickUntil` set) counts as
sick for prayers and petitions, not only health below `PRAY_HEALTH_BELOW`.
The first-answer goal unlocks Rain (the prophet goal gives faith), and the
winter-stores petition waits until Rain is unlocked. Partners raise quarrel
prayers only while their affinity is below `PARTNER_AFFINITY`. Migration 21
sets `immuneUntil` 0 and gives Rain to a spirit that had answered a prayer.

Schema v23 (after the round-5 playtest: "broke or idle, and hardship never
threatens"), no shape change: under the hardship rule `updateIllness` takes
`ILLNESS_EXTRA_HEALTH_PER_DAY` more health from the ill (from day `ILLNESS_EXTRA_FROM_DAY`, so the first fever teaches rather than kills) (the needs-side drain
is unchanged so `NO_FAITH` replays stay exact), so an ignored illness can
kill. An answered (not misread) act adds `THANKS_FAITH`, at most the omen cost − 1 and never past the vessel. A tribe sickness petition re-names its worst-off person each update. The winter-stores
petition and the forecast both count `knownFood` (stockpile plus berries on
known bushes). Healing is refused for someone well (not ill, health ≥
`HEALING_WELL_HEALTH`); Plenty where it would add under `PLENTY_MIN_GAIN`.
Goals with a judging day (`when`, or `judged`) push a `goalMissed` event
(have/need, and losses for the hard winter) when that day passes unmet.

Schema v24 (after the round-6 playtest: "the dilemma is fake"):
`Citizen.turnedAwayUntil` — a person passed over in a dilemma accepts no
personal omen for `TURNED_AWAY_DAYS` (the tribe's sickness petition names
someone reachable). Dilemma pairs are always two different needs (two hunger
prayers were both answered by one Rain). Hunger prayers, personal or tribe,
are not raised while the stockpile holds `HUNGER_PRAYER_FULL_STORE_PER_PERSON`
per person. `checkGoals` pushes `ageReached` when an age opens. Migration 23
sets `turnedAwayUntil` 0; genuine v23 fixture with a one-year `NO_FAITH`
continuation fingerprint.

Schema v25 (wishes; playtests: "quiet stretches; faith at the limit buys
nothing"), no shape change: a new prayer kind `child`. When the relay finds no
hardship to bring and Blessing is unlocked, `raiseWish` brings the first couple
(lowest id) that `lifecycle.readyForChild` accepts (every birth condition but
the daily chance, partners at peace), not within `WISH_COOLDOWN_DAYS` of their
last prayer. Blessing either partner answers it and `bearWished` bears the child
at once (no RNG drawn). A wish is kept while the couple stays ready; it passes
at expiry with no belief lost and is never part of a dilemma.

Schema v26 (V2 shaping magic; playtests: births "held back by the land", a
village stalled for wood): omens `grove` and `wildwood`, the rewards of
`grow16` and `grow24` (which gave faith before). `ecology.sowSeedlings` plants
up to `GROVE_SEEDLINGS` berry / `WILDWOOD_SEEDLINGS` tree seedlings within
`*_RADIUS` (Manhattan) of the target, nearest first then lowest tile, by the
germination rules (known, empty, outside the clearing, suitable, not crowded);
no RNG is drawn and seedlings hold no units, so the ledger is untouched; it
bumps `map.version`. Both belong to the Harvest nature. Migration 25 adds the
omens to spirits that reached those goals (genuine `fast-save-v25` fixture).

V2 big worlds (UI and renderer only): the app starts new games at 72×48
(`ui/format/worldSize.ts`: Small 36×24, Large 72×48, Huge 96×64; the sim's
default config is unchanged). `step()` measures ~0.25 ms at 72×48 and ~0.4 ms
at 96×64 with 12–19 people. The renderer has a free camera
(`render/camera.ts`: `clampCamera`, `zoomAround`, `panBy`, `zoomForTiles`):
drag pans, wheel and pinch zoom about the pointer, a tap still picks; the
map is re-baked only when the zoom crosses a power of two. Following zooms to
about 16 tiles; moving the camera by hand stops following. Phones (≤ 720 px)
get a sticky map, a single scrolling control row and the Spirit panel first;
`public/manifest.webmanifest` makes it installable.

Schema v27 (V2 rival tribes, stage 1 of `design/RIVAL_TRIBES.md`):
`WorldConfig.rivals` (0–`MAX_RIVALS`; the app gives Large worlds 2 and Huge 3),
`Citizen.tribe` / `Structure.tribe` (0 = the player's) and `WorldState.tribes`
(rivals only: name, own `stockpile`, own `discovered` mask, `metTick`). The
player's tribe keeps the top-level stockpile, discovered mask (with returning
fog) and spirit, so every tribe-0 path is unchanged; the helpers `knownOf`,
`stockOf`, `livingOf`, `getCampfire/getShelters/getOpenSite(state, tribe)`,
`baseWalkMask(state, tribe)` (cache keyed per tribe and, for rivals, on the
revealed-tile count) and `chooseSite/housingDeficit(…, tribe)` default to 0.
`tribes.placeRivals` runs last in `createWorld` from `${seed}#rivals`: grass
tiles reachable from the player's camp, at least `RIVAL_MIN_STEPS` from every
camp, good land first (`RIVAL_MIN_BERRIES` within `RIVAL_LAND_RADIUS`), then
farthest, then lowest tile; `RIVAL_CITIZENS` founders with unused names and
belief 0. Rivals gather, build (sites never cut off any camp's reachable land),
pair within their tribe, bear children into it and explore into their own mask
(no `map.version` bump). Prayers, belief, goals, history, census and the
population counters count only tribe 0; omens on rival people are refused
("they follow other gods"). `pushEvent` records rival-only events in their life
stories but keeps them out of the shared log; `observation.meetTribes` emits
`tribeMet` the first time a rival person or building stands on land the
player's people see. Conservation sums every tribe's stores. Migration 26 makes
everyone tribe 0 with no rivals (genuine `fast-save-v26`). The renderer draws
rivals in tribe colours with banners and pennants, only on the player's
discovered land; the Other tribes panel lists those met, with Show.

Territory (V2 stage 2, no schema change): `sim/territory.ts` derives each
tribe's land from its buildings — a tile belongs to the tribe whose nearest
building is strictly fewer land steps away, within its reach
(`TERRITORY_BASE` + one per `TERRITORY_PER_PEOPLE` living, at most
`TERRITORY_MAX`); ties are nobody's. Never stored: a derived cache compared
field by field against every building's tribe and tile and each tribe's reach.
Foraging and chopping targets on another tribe's land cost
`FOREIGN_FORAGE_STEPS` extra in the target choice (only when rivals exist, so
older worlds are unchanged). The renderer bakes border lines (and a faint fill
for rival land) into the map texture on the player's discovered tiles,
re-drawn only when the land or the fog changes; the Other tribes panel says
when a tribe's land meets yours. A tribe petition `fear` (strangers met within
`FEAR_DAYS`, never before the day after the first fever) is answered by Calm on
anyone.

Meetings at the edges (V2 stage 2b): a `visit` action (`ai/actions/visit.ts`,
last in `ACTIONS` and left out of `scoreActions` in worlds without rivals, so
older worlds keep their exact action list and RNG draws). A rested adult sets
out in the morning (`VISIT_LATEST_START`) for the nearest camp of a tribe
their people know (yours and a rival you have met), over their own known land
within `VISIT_MAX_STEPS`, at most once per `VISIT_COOLDOWN_DAYS`. On arrival
(`ai/phases.ts`): a `visited` memory and event, the route home (over the
visitor's known land) is revealed into the hosts' map, and the visitor goes up
to the nearest free host to talk; ordinary social rules do the rest.
Partnerships may cross tribes: the newcomer moves to the other's tribe (with
your people, always to yours; between rivals, to the lower id's), leaves their
home and task, and a `joinedTribe` event and moment tell it.

Turning to you (V2 stage 3; optional `Tribe.turnedTick`, `Tribe.feared`, no
schema bump: absent in earlier v27 saves). Omens reach rival people by the same
rules as yours. Unless misread, the rival they are cast on gains
`STRANGER_MIRACLE_BELIEF` and every rival within `OMEN_WITNESS_RADIUS` of the act
gains `STRANGER_WITNESS_BELIEF`; such an act answers none of your prayers. Word of
mouth: a rival who chats with someone of your tribe (or a turned one) believing
at least `SPREAD_MIN_BELIEF` gains `SPREAD_BELIEF` (`systems/social.ts`). At
dawn (`spirit.turnTribes`) a rival's belief fades by one every
`RIVAL_BELIEF_FADE_DAYS`, and a tribe whose average reaches `TURN_BELIEF` turns:
`turnedTick`, a `tribeTurned` event and moment. Turned tribes keep their own
camp, stores and life; their belief drifts like yours and is added to the dawn
faith income (prayers, goals and the prophet stay your own tribe's). The Other
tribes panel shows each tribe's belief in you and its sick, with a Heal button;
a turned tribe's banner carries a gold disc. Fear of strangers is one petition
per meeting (`Tribe.feared`), and Calm without a named pair answers it.
Playtest 10: other tribes believe only in miracles that met a real need (Healing
on the ailing, Calm on a live quarrel, Dream on someone below `PRAY_ENERGY_BELOW`
energy, and the land omens); Calm needs a quarrel not yet mended (pair average
below `CALM_MENDED_AFFINITY`), and its courage branch is for your own people
only. No fear prayer for a tribe that has turned. A visit that tells your tribe a
route home stamps those tiles as seen (`observeAround`); `deserialize` repairs
v27 saves written before that fix (known tiles with lastSeen −1 become 0).
Stakes update (playtest 10 remedies, hardship/faith only, so old saves replay
under NO_FAITH): untreated illness drains `ILLNESS_EXTRA_HEALTH_PER_DAY` plus
`ILLNESS_WINTER_EXTRA_PER_DAY` in winter and `ILLNESS_OLD_EXTRA_PER_DAY` for
elders; faith comes at `BELIEF_PER_FAITH_EARLY` for the first `EARLY_FAITH_DAYS`
(`beliefPerFaith`, `believers`). Turned tribes are among `faithful(state)`: their
sick join the sickness petition, and healing them answers it. A met tribe at
`TRIBE_DWINDLING_PEOPLE` or fewer raises `tribeDwindling` once (`Tribe.dwindling`),
and at none `tribeLost` (`Tribe.lostTick`). Worlds with rivals add goal
`oneIsland` (age 4; every tribe still standing follows you; `goalsFor(state)`
lists a world's goals); reaching the last goal pushes `legacy` once, and the UI
opens the island's story (Legacy.tsx). Child wishes wait
`WISH_AFTER_PARTNERED_DAYS` after a couple pairs. A visit names the host who
greets the visitor (`citizenIds[1]`) and is a `visited` life entry in both lives.
Playtest 11: with no prophet, after `UNHEARD_QUIET_DAYS` without any prayer the
neediest person prays for themselves (no `prophet` in the event), or in quiet
times a couple wishes for a child. Strangers believe only in help they needed:
Healing on the ailing, Blessing as a couple's wish (with Dream on the exhausted
and Calm on a live quarrel). Winter losses count only your own people. Children
never greet visitors.
Land omens win strangers' belief only where a stranger near the spot is hungry;
Calm counts only for a pair below `CALM_MENDED_AFFINITY` (0). After
`ONE_ISLAND_UNMET_DAYS`, a tribe never found no longer counts against `oneIsland`.
Restart always asks once a world is past its first day.
Design batch (playtest 11): if no one has prayed by `FIRST_FEVER_TICK` (day 1), a
founder falls ill, so the first prayer comes seconds into play. Omen `sign`, the
Great Sign (cost 20, island-wide), opens at Age 3 (`checkGoals` unlocks it for any
world at Age 3+): each of your people and every person of a met tribe gains
`SIGN_BELIEF` unless misread; it answers the fear petition. The renderer draws a
heart over the target of an answered omen; the UI pans to a tribe's camp when it
turns.
Letting a prayer pass (playtest 12, the user): `declinePrayer` is a recorded act
that closes a prayer at once and pays the unanswered cost now (`FADED_BELIEF` for
a person, `TRIBE_FADED_BELIEF` for each believer on a tribe prayer; a wish costs
nothing); `declineCost` gives the UI the numbers to show before the choice. The
prophet is chosen on belief as it stood before the dawn drift, so "will rise at
dawn" holds. A peace prayer closes with its own quarrel.
The legacy event fires once, when the fourth age completes (`currentAge` reaches 5),
not when every goal is reached. Belief drifts only every `BELIEF_DRIFT_EVERY_DAYS`
dawn (`BELIEF_HIGH_DRIFT` above `BELIEF_HIGH`). The Great Sign adds exactly
`SIGN_BELIEF` (no onlooker bonus on top). A miracle on a stranger records
`effect.strangerBelieved` only when it raised their tribe's belief.
Comfort, a third choice on every prayer but a wish: `comfortPrayer` (recorded act)
costs `COMFORT_COST`, adds `COMFORT_BELIEF` to the one who prayed (or
`COMFORT_TRIBE_BELIEF` to every believer), closes the prayer and leaves the need;
event `prayerComforted`. Not an answer: no misreading, thanks or goal credit.
Playtest 13 retune (measured: a script answering every prayer was never short of
faith and sat at the vessel 19–28% of dawns): `BELIEF_PER_FAITH` 900 after the
early days, `THANKS_FAITH` 1. The Great Sign rests `SIGN_REST_DAYS` between casts.
Calm eases any pair sour enough to pray (`grudge`) or whose average feeling is
below `CALM_MENDED_AFFINITY`, so no peace prayer is unanswerable.
A turned tribe lapses (`tribeLapsed`, `turnedTick` cleared) when its average
belief falls below `TURN_LAPSE_BELIEF` at dawn; it can be won back as before.
Untended, a tribe at 24 belief drifts away in about 24 days.
UI only (`ui/format/drama.ts`, `helpChance` in `ui/format/faith.ts`): "Their
heart" lines and heartbreak on new couples, read from live affinities and real
`argument` memories; when no one prays, at most one "Someone you could help"
card a day (a drifting follower tribe's sick, a known tribe's sick, your own
unwell, worn out, or a quarrelling pair), never during the guided start.

### 3.4b Population (Population V1, `systems/lifecycle.ts`, `citizens/life.ts`)

- Ages in world years (48 days) from `Citizen.bornTick` (a dawn tick).
  Life-stage ages come from the world's own **demographic profile**
  (`state.population.profile`, schema v10): new worlds use `FAST_PROFILE`
  (`fast-v1`: child < 5 ≤ adult < 15 ≤ elder, certain death at 22, founders
  7–12, fertile 6–16); saves from before v10 keep `CLASSIC_PROFILE`
  (`classic-v1`: 14 / 50 / 65, founders 18–36, fertile 16–42) — their
  citizens and histories are never rewritten. Both use 40‰ births and a
  48-day spacing; the calendar is the same. Old-age hazard on each birthday:
  `floor(1000·k²/span²)‰`, k = age − elderAge + 1, span = maxAge − elderAge
  + 1 (fast: 15‰ at 15, 140‰ at 17, 390‰ at 19, 765‰ at 21). Founders from
  a creation-only `seed#founders` stream.
- Dawn pass, ascending ids: birthdays → explorer staffing → partnerships (mutual affinity and
  familiarity ≥ 30, not kin) → births (fertile 16–42, a home below 3 + 2
  residents, food ≥ 3 × living, < 60 living, a year since each parent's
  last child, 40‰; fast profile also ≥ 1 bearing berry bush — young,
  mature or old — on discovered land per person, newborn included,
  `birthBushesPerPersonPermille`) → `assignHomes` → archive (dead > 48 days ago; ≤ 400).
  All randomness from `state.population.rng`.
- Children only eat, rest, socialize and wander (within 4 of the campfire);
  their satiety decays at 0.6×. The jitter for every action is still drawn,
  so RNG draw counts never depend on life stage. Elders don't explore.
- Workforce (`citizens/workforce.ts`): only adults count. A newborn's role
  is provisional; at coming of age a citizen becomes the explorer if there
  is no adult one (a second if curiosity ≥ 0.6, at most `MAX_EXPLORERS`),
  else the scarcer of forager/builder. If a dawn finds no adult explorer,
  the most curious adult forager or builder who can be spared (foragers ≥
  max(2, ¼ of adults), builders ≥ `MIN_BUILDERS`; ties: lower id) becomes
  one (`roleChanged` event). Only while there is none, so nobody flips back.
- Housing (`structures.housingDeficit`): living + couples apart + headroom
  (3 beds while a couple exists, food ≥ 5 × living and below the cap) −
  beds. A birth may overcrowd a home (≤ 5 residents), which raises demand,
  so births never wait for a spare bed. `assignHomes` reunites couples,
  houses children with a parent, moves lodgers out of overcrowded homes,
  then fills free beds. Sites: inner ring (≤ 6, walk ≤ 12) first, then an
  outer ring (≤ 10, walk ≤ 20) once the inner one is full.
- `SimRules.population` (default on) exists so tests can prove that,
  without the population rules, behaviour still matches v0.1 exactly.

### 3.4c Returning fog (schema v9, `map/visibility.ts`, `systems/observation.ts`)

- `map.discovered` is permanent (paths, building, gathering and the
  frontier cache rely on it; discovery only ever grows). `map.lastSeen[i]`
  is the tick a tile was last observed (−1 never). Freshness 0–6 is derived:
  observed (< 1 day), recent (< 12 days), fading (12–24, three steps), stale
  (≥ 24), unknown.
- Observation (after act, every 24 ticks): radius 2 around every living
  citizen; radius 3 around the campfire while anyone lives; radius 2 around
  occupied shelters. Surveys refresh their reveal radius. Observation never
  discovers land or bumps `map.version`.
- Explorers: frontiers first, but only if they reveal ≥ 8 tiles (coastal
  frontiers keep a few unknown water tiles in range forever); otherwise the
  reachable tile whose survey would refresh the most faded tiles, spaced
  from other explorers' targets, at 0.8× the explore score. Stale gains are
  a derived cache keyed on the observation interval, discovered count and a
  lastSeen checksum. `SimRules.resurvey` lets parity tests switch it off.
- Renderer: fog alpha by freshness, baked into the map texture; re-checked
  at most every 3 s real time and re-baked only when a level changes (a
  separate fog layer was measured slower on software GPUs). Under stale fog
  plant sprites show their last-seen look (renderer memory, not sim state).

### 3.5 Map

- 36 × 24 tiles, stored as a flat array indexed `y * width + x`.
- **Own RNG:** attempt *k* is generated from a separate RNG seeded
  `"<seed>:map:<k>"`, not from `WorldState.rng`, so maps never change when
  citizen-creation code draws more or fewer random numbers.
- **Terrain:** seeded 2D value noise (lattice values from the RNG, bilinear +
  polynomial smoothstep) for elevation and moisture. Elevation falls off
  quadratically towards the edges to form an island. Terrain is assigned by
  elevation *rank*, so the mix is stable across seeds: lowest 30% water, next
  8% sand, top 5% rock; of the remaining land the wettest 35% is forest, the
  rest grass. The outer border is always water.
- **Campfire:** the grass tile closest to the map centre (Manhattan, ties by
  index) inside the largest connected land region, with at least
  `citizenCount` spawn tiles within `SPAWN_RADIUS` in its **start region**.
- **Start region:** tiles reachable from the campfire *without leaving the
  starting discovery radius*, i.e. walkable on initially discovered tiles
  only (citizens never walk in fog). Spawns and the guaranteed starting
  food/wood must lie in it. (M4 fix: M2 used plain reachability, which let a
  citizen spawn in a pocket connected to camp only through fog.)
- **Resources:** berries (max 6) on 10% of grass, trees (max 8 wood) on 55% of
  forest, one RNG draw per grass/forest tile in index order. Regrowth comes with
  the resources system (M4).
- **Validation & repair (deterministic):**
  1. Largest region < 30% of the map, or no valid campfire tile → next attempt
     (up to 12).
  2. Fewer than 6 berry / 3 tree tiles in the start region → plant berries
     on start-region grass, or turn start-region grass into forest with a
     tree, in seeded order.
  3. All attempts fail → fallback: carve a grass clearing around the centre
     (border stays water). This always validates. If even that can't fit the
     citizens, `createWorld` throws a clear error.
  `worldCreated` event data records `mapAttempt` (−1 = fallback) and
  `mapRepairs`. In sampling, 500 of 500 seeds passed on attempt 0.
- `discovered` mask (fog of war): starts as a radius of 6 around the campfire,
  which always contains reachable food and wood. Explorers reveal more.
  Foragers/choppers only target discovered tiles.

### 3.6 Movement & pathfinding

- 4-directional grid movement; `water` and `rock` are impassable.
- Integer step costs: grass 2, sand 3, forest 3 (cost = ticks to cross).
- A* (`path/astar.ts`) with a binary heap, Manhattan heuristic × the cheapest
  step cost (admissible, so paths are cost-optimal), neighbours in fixed
  N, E, S, W order, deterministic tie-breaking (f, then h, then tile index),
  and an optional `maxExpansions` cap.
- **Path-return convention:** `findPath(map, start, goal)` returns the tiles to
  step onto, **excluding `start` and including `goal`**; `[]` if
  `start === goal`; `null` if either endpoint is invalid or impassable, the
  goal is unreachable, or the cap was hit. Path cost = sum of `stepCost` of
  the path's tiles.
- `path/flood.ts`: reachability masks and region labelling for validation
  (and later for "can I get there at all?" checks).
- A citizen moves **one adjacent tile at a time** (`systems/movement.ts`):
  `path` (A* convention), `pathIndex` (next tile to enter) and
  `moveTicksLeft` (ticks until entering it). Entering a tile takes its step
  cost in ticks. Before every step the next tile must still be passable and a
  4-neighbour; otherwise the path is dropped and the task ends (the next
  decision plans afresh). Paths are planned once when a task starts, never
  recomputed mid-walk.
- `getVisualPosition(state, citizen, alpha)` interpolates between `pos` and
  the next path tile from step progress plus the controller's sub-tick
  `alpha`, for smooth motion.
- **Wander** (M3 placeholder behaviour, `ai/actions/wander.ts`): pick up to 8
  random tiles within Manhattan 7 that are passable and discovered, path to the
  first reachable one over *discovered tiles only* (`findPath` `canEnter`),
  walk, linger 4–16 ticks, repeat. If nothing is found, retry in 5 ticks.
  Task phases: `moveTo → linger`.
- Citizens may share tiles (no collision in MVP).

### 3.7 Needs (M4, `systems/needs.ts`)

All needs are 0..100, 100 = satisfied (the UI shows satiety inverted as
"Hunger"), clamped every tick. Rates are per tick (`constants.ts`), balanced
for a 240-tick day:

| Need    | Change per tick | Per day / notes |
| ------- | --------------- | --------------- |
| satiety | −0.2 | −48/day → ≈2 food (25 satiety each) per citizen per day |
| energy  | idle −0.2, walking −0.3, working (gather/construct) −0.4, sleeping outdoors +0.8, sleeping in own shelter +1.2 | awake drain ≈50/day, refilled by ≈65 ticks of sleep outdoors or ≈42 at home |
| social  | −0.12 alone, +0.4 with someone within 2 tiles | social *actions* come in M6 |
| health  | −0.15 at satiety 0, −0.1 at energy 0 (×(1 − 0.5·resilience)); +0.05 when satiety ≥ 40 and energy ≥ 25 | death at 0: a starving citizen (resilience 0) dies ≈667 ticks (2.8 days) after satiety hits 0 |

Activity comes from the task phase: `sleep` → resting, `gather` → working,
following a path → walking, otherwise idle.

### 3.8 Utility AI (M4, `ai/`)

**When:** a citizen decides at `nextDecisionTick` — the tick after a task ends,
otherwise every `DECISION_INTERVAL` (10) ticks while busy (staggered).

**Context** (`ai/context.ts`, one BFS per decision): step distances over
discovered tiles, campfire distance, nearest discovered, reachable, non-empty
berry bush and tree *not targeted by another citizen*, nearest rest spot
(within 2 of the campfire), night flag.

**Scores** (each in [0, 1], `ai/actions/*`, curves in `ai/curves.ts`):

| Action  | Score |
| ------- | ----- |
| eat     | `rising(hunger, 0.25, 0.85)` × access (1 if carrying berries, else distance factor to camp if stockpile has food; 0 = no food reachable). Hunger is judged at *arrival* (satiety minus the walk's expected decay, ≤ 10). Starving (< 15) ignores distance. Recent `sawDeath` memory: curve starts at 0.15. |
| rest    | 0 if energy ≥ 90; else `rising(tiredness, 0.1, 0.7)` + night bonus 0.35, tiredness judged at arrival in bed (walk cost ≤ 15 energy). ×0.6 when satiety < 40 and food is reachable (eat before bed), unless energy is critical. |
| share   | carrying berries, not hungry, a hungry (< 45) reachable neighbour: 0.9 × generosity × (0.4 + 0.6·their hunger) × distance (§3.10) |
| socialize | 0 if satiety/energy < 35 or on cooldown; rising(loneliness, 0.15, 0.8) × (0.6 + 0.6·sociability) × best partner factor, ×0.4 at night (§3.10) |
| explore | 0 unless satiety and energy ≥ 45; (0.25 + 0.3·curiosity) × role (explorer 1.6, others 0.3) × min(1, gain/20) × distance, ×1.15 after a recent discovery, ×0.3 at night (§3.12) |
| deliver | 0 if carrying nothing; else 0.25 + 0.55 × fullness (+0.1 if the village has no food). 0 for wood that a reachable planned site still needs (M9: that wood goes to the site — see the build/deliver loop fix in §3.9). |
| forage / chop | 0.5 × role × (0.8 + 0.4·diligence) × demand × distance factor × (1 − ½ fullness) × (½ at night). Demand rises from 0.15 with stockpile shortage (food: below 6 per citizen, or personal hunger; wood: below 40). |
| wander  | (0.1 + 0.08·curiosity) × role (explorer 1.5) — fallback |

Role weights: forager forage 1.3 / chop 0.5; builder forage 0.6 / chop 1.3;
explorer forage 0.8 / chop 0.7. A seeded jitter ≤ 0.02 is added to every
possible action (drawn in fixed order). Ties keep action order
`eat, rest, deliver, forage, chop, wander`.

**Hysteresis / intention persistence:** a running task is kept unless the best
alternative beats the task's own current score by `SWITCH_MARGIN` (0.2).
The margin is waived for eat/rest when that need is critical (satiety < 15,
energy < 25) or when its score is at maximum urgency (≥ 0.95 — scores are
capped at 1, so a 0.84 job could otherwise never be interrupted). Between
two survival tasks (eat ↔ rest) only a critical need the current task does
not address may cut in, so they never thrash. Talking, listening and giving
count as at least 0.6, so conversations finish unless something is urgent.
Interrupted citizens keep what they carry.

**Explainability:** every decision stores all six scores, best first, in
`citizen.lastScores`; the current intention is `citizen.task`.

**Tasks** are serializable phase machines: `moveTo` (A*, discovered tiles
only, planned once) → arrival phase (`ai/phases.ts`): `gather`, `deposit`,
`eat`, `sleep` or `linger`. See `systems/tasks.ts`.

### 3.9 Economy & construction

- A **campfire/stockpile** is placed at spawn: the colony's shared food and
  wood store and the default social and sleeping spot.
- **Inventory:** one load kind at a time (`carrying`): up to 6 berries or 4
  wood. Gathering takes 3 ticks per berry, 5 per wood; every unit taken bumps
  `map.version`.
- **Stockpile access:** depositing and eating from the stockpile only work
  within Manhattan 1 of the campfire. Eating uses carried berries first, one
  unit per 3 ticks, +25 satiety each, until satiety ≥ 90.
- **Regrowth** (`systems/ecology.ts`, M10b): every 48 ticks each mature
  bush below max regrows 1 (5/day); every 160 ticks each mature tree
  regrows 1. Bushes hold 6, trees 8. Depleted plants stay (bare bush /
  stump) and regrow.
- **Plant lifecycle (M10b) and reproduction (M10c), `systems/ecology.ts`:**
  plants carry a stage (seedling, young, mature, old, dead), `bornTick` and
  `lifespanDays`; stage caps and regrowth rates follow `PLANT_STAGE_MAX` /
  `PLANT_REGROWTH`. Plants grow old and die (bushes vanish, their remaining
  berries decaying and possibly sprouting as fallen fruit; trees become
  harvestable deadwood that rots 1 unit per 4 days). Each dawn, mature and
  old plants holding at least `SEED_MIN_UNITS` may cast a seed within
  `DISPERSAL_RADIUS`; it germinates only on a free, suitable
  (`ecology/habitat.ts`), uncrowded tile outside the settled clearing
  (Manhattan ≤ 2 of any structure; plants already there stay) and below the
  safety cap. Seedlings hold nothing, so reproduction adds no resources.
  All ecology randomness comes from `state.ecology.rng`; it never reads
  citizens or stockpiles (no rescue). Shelter sites may claim a seedling
  tile. Initial plants get staggered ages from a creation-only `seed#flora`
  stream (placement unchanged); saves from before M10c are migrated to v8
  with re-staggered ages, because plants that kept ageing while senescence
  was off would otherwise all die at the first dawn. `EcologyRules` let the
  parity tests switch senescence and reproduction off.
- **Conservation:** all transfers move whole units, and `state.ledger`
  counts gathered, regrown and eaten units so that, at every tick,
  `map + carried + stockpile + eaten + lost + decayed − regrown` is constant
  for food and `map + carried + stockpile + held by structures + lost +
  decayed − regrown` for wood (tested every tick; `__tests__/invariants.ts`).
- **Shelters** (M5, `systems/construction.ts`, `structures.ts`,
  `ai/actions/build.ts`):
  - **Cost:** 12 wood + 60 labour ticks; houses 3. Four shelters (48 wood)
    house the 12 starting citizens; with two builders on site, labour takes
    ≈30 ticks (3 h). In a 30-seed sweep all villages were fully housed by
    day 9, 26/30 by day 5.
  - **Stages:** `planned` (site chosen, waiting for wood) → `underConstruction`
    (all wood delivered; labour adds `buildProgress`) → `complete`.
  - **Planning:** every 10 ticks, if living citizens exceed shelter capacity
    (planned shelters included) and no shelter is unfinished, ONE site is
    planned on the valid tile with the shortest WALK from the campfire (BFS
    steps, at most `SITE_MAX_WALK_STEPS` = 12), then Manhattan, then index.
    (M9: Manhattan-first ordering picked a tile 3 tiles away but 23 steps
    round a rock ridge on one seed.)
  - **Valid sites:** discovered grass/sand/treeless forest with no resource
    node (bushes and trees — even depleted, they regrow), not another
    structure or an occupied tile, Manhattan 3–6 from the campfire, no other
    shelter in its 8 neighbours, and — critical-route rule — making the tile
    solid must not cut off anything reachable from the campfire.
  - **Solidity:** shelters block movement (A* and the per-step check), except
    a resident entering their own completed home. A site planned on someone's
    path makes that path "blocked" → the task ends and they replan.
  - **Build action:** `fetch` (at camp take `min(capacity, still-needed after
    wood in transit, stockpile)`) → carry on to a work tile next to the site
    → `supply` (site accepts at most what it still needs) → `construct`
    (+1 labour per worker per tick). At most 2 workers per site. Not offered
    for unreachable sites or when nothing can be done. Score: 0.55 × role
    (builder 1.4, explorer 0.5, forager 0.4) × diligence × distance × ½ at
    night; eat/rest still win when urgent (critical needs waive the switch
    margin).
  - **Wood demand:** the chop target becomes `20 + wood still needed for the
    open site + 12 per further shelter needed`, so builders keep chopping
    until everyone is housed.
  - **Interruptions & abandonment:** progress and delivered wood live on the
    site, so any builder resumes. A site with no delivery or labour for 480
    ticks is removed and its wood refunded to the stockpile.
- **Homes:** `assignHomes` runs when a shelter completes and when someone
  dies: living residents stay; free slots are filled by homeless living
  citizens in ascending id, shelters in ascending id. Rest targets the
  citizen's home when reachable (energy +1.2/tick inside), else a spot within
  2 of the campfire (+0.8/tick).
- **Death** (`systems/death.ts`): at health 0 the citizen dies of starvation
  (satiety 0) or exhaustion. They stay in `citizens` with `alive = false`,
  `diedTick`, `deathCause`; task/path cleared (releasing node, site and
  worker reservations); carried goods perish into `ledger.foodLost/woodLost`;
  home slot released and refilled; a `died` event records cause and day.
- **Conservation with construction:** wood = map + carried + stockpile +
  wood held by structures + woodLost − regrown is constant (tested every
  tick); food additionally counts foodLost.

### 3.10 Social: relationships, interactions & memory (M6)

**Relationships** (`citizens/relationships.ts`): directional records —
`citizen.relationships[otherId] = { affinity −100..100, familiarity 0..100,
lastTick }` is how *this* citizen sees the other. Familiarity is always
changed equally on both sides (so it stays symmetric); affinity may differ
(the receiver of food likes the giver more than vice versa). Records are
created lazily on the first completed interaction (no record = strangers,
0/0), keyed by id so duplicates are impossible; the validator rejects
self-references and unknown ids. Crossing affinity 50 / −40 emits a
`friendship` / `rivalry` event once per crossing.

**Interactions** (`systems/social.ts`, actions `socialize` and `share`):

| | Who | Time | Effects |
| --- | --- | --- | --- |
| chat | initiator + recruited listener, both alive and within 2 tiles | 8 ticks after the partner joins | social +30 each, familiarity +6, affinity +(5 + 6 × the *other's* sociability) — halved while one already resents the other (affinity < −10: grudges heal slowly), `chat` memory each |
| argue | same conversation, seeded roll: P = 0.05 + 0.2·(1 − mean sociability) + 0.3·stress + 0.25·bad blood, ≤ 0.6 | same | social +8, familiarity +3, affinity −(12 + 8·(1 − own resilience)), `argument` memory, event |
| share | giver carrying berries → hungry neighbour (< 55 satiety) within 2 tiles | 3 ticks | ≤ 2 berries move from the giver's load into the receiver's stomach (+25 satiety each, `ledger.foodEaten`), affinity +5 giver / +15 receiver, social +15 each, `gaveFood` / `receivedFood` memories, `sharedFood` event |

- **Partner choice:** available partners only — alive, not asleep, not in
  critical need, and idle, wandering or merely walking to a job; within 10
  BFS steps. Partner factor = (0.5 + 0.5·(affinity+100)/200) ×
  (1 + 0.3·familiarity/50) × distance, ×0.3 after a recent argument with
  them, ×1.3 if they recently fed us. Affinity < −50 → avoided.
- **No deadlocks:** the initiator walks to the partner; on arrival the
  partner is recruited into `listen` *only if still available and in reach*,
  otherwise the initiator gives up at once. Either side leaving, dying or
  drifting away ends the conversation with no effects.
- **Anti-spam:** personal cooldown 40 ticks, pair cooldown 120 ticks; plain
  chats create memories, not events (arguments, shares and milestones do).
- **Survival first:** social actions score 0 below 35 satiety/energy, and
  urgent eat/rest break conversations (hysteresis rules above).
- Social need now recovers **only** through these interactions (M4's
  proximity recovery is gone). 30-seed sweep: mean social ≈ 70, < 20 in
  0.3% of samples (mostly very unsociable citizens).

**Memory** (`citizens/memory.ts`): `{ id, tick, kind, subjectId?, tile?,
valence }`, recorded only where the event happens:

| Kind | Recorded when | Influences |
| --- | --- | --- |
| chat / argument | a conversation completes (both sides) | partner choice (argument ×0.3) |
| receivedFood / gaveFood | a share completes | reciprocity: share score +0.3 towards the giver; partner ×1.3 |
| foundResource / resourceDepleted | a unit is gathered / a node emptied | remembered productive nodes count as 3 steps closer |
| discovered | a survey reveals tiles | explore momentum ×1.15 |
| builtShelter | the crew finishing a shelter | — (history) |
| sawDeath | a death within 6 tiles | eat earlier (caution) |

Bounded at 24 per citizen. A repeat (same kind/subject/tile within 240
ticks) refreshes the old memory instead of adding one; when full, the least
salient (smallest |valence|, then oldest, then lowest id) is forgotten.
Memories influence decisions for 480 ticks.

### 3.12 Exploration (M6, `ai/actions/explore.ts`)

- **Frontier:** a walkable (discovered, passable, not solid) tile with an
  undiscovered 4-neighbour; **gain** = undiscovered tiles within 4. The
  explorer picks the best gain / (BFS steps + 5), ties by index, skipping
  frontiers within 4 of another explorer's target. Unreachable frontiers
  never appear in the BFS; surveyed ones lose their gain, so nothing is
  reselected in vain. Interrupted exploration simply re-plans later.
- **Survey:** after arriving, 4 ticks, then every tile within radius 4 is
  discovered (`revealAround` bumps `map.version`), a `discovered` memory is
  stored and, for ≥ 10 new tiles, a `discovered` event.
- Paths still cross discovered tiles only; new resources become gathering
  targets as soon as they are discovered and reachable.
- 30-seed sweep: discovered tiles grow from ≈113 to ≈767 of 864 in 10 days.

### 3.11 Events

Structured events (`{ id, tick, kind, citizenIds, data }`) appended to a ring
buffer (cap 200) in state. Text is formatted in the UI (`ui/format/text.ts`),
keeping state small and the sim free of presentation. Each kind maps to a
category (`selectors.EVENT_CATEGORIES`: social, construction, exploration,
survival, time); `getEvents(state, categories?)` returns the stored buffer
newest first. Plain chats are memories, not events.

### 3.12b History (M7, `systems/history.ts`)

A genuine snapshot is recorded at tick 0 and at the end of every tick that is
a multiple of `HISTORY_INTERVAL` (24 ticks = 10 per day); at most
`HISTORY_MAX` (600 = 60 days) are kept, oldest dropped first. Averages are
over the living, rounded to integers, so samples are compact and exactly
reproducible. Nothing is back-filled: a save migrated from v4 starts with an
empty history and records from its next interval.

**Ecology record and activity tallies (schema v13, M10d — observation
only).** `ecology/census.ts` takes one census: plants by kind and stage on
the whole island, deadwood and its wood, berries on bushes, bearing bushes
on known land (the carrying-capacity count), bearing bushes and their
berries/capacity within `NEAR_CAMP_TILES` (8, 4-neighbour distance) of the
campfire, known land by freshness, and copies of the cumulative counters.
`recordEcoSample` stores it at every dawn (after every system) in
`ecoHistory`, at most `ECO_HISTORY_MAX` (60 days); the dashboard runs the
same function live, so displayed and stored figures cannot disagree.
`state.activity` tallies forage trips and their walking steps
(`startGather`), explorer resurvey trips (`startExplore`) and couple-days
held back by the land alone (`births()`: every other birth condition met,
home included). Nothing reads these in a decision and no randomness is
drawn: a test clears them mid-run and the villagers behave identically.
New season summaries also carry `bearing`, `nearBushes` and `held`.
`getEcoDays` turns the record into per-day differences (gaps stay null).
v12 → v13 adds an empty record and zero tallies; nothing is reconstructed.

**Generations (schema v11).** At the first tick of every season, after that
tick's sample, `recordGeneration` appends one `GenerationSample` — the real
end-of-season population by stage, housed/beds and food, the season's peak
and low (from its recent samples), and the cumulative birth and death
counters. At most `GENERATIONS_MAX` (400 seasons = 100 world years) are kept.
`getGenerations` derives per-season births, deaths and net change from
consecutive rows; the first row has them only if it is the world's first
season, so a save migrated to v11 (empty record) never shows invented counts.
The History panel has a **Recent** view (60 days of samples) and a
**Generations** view (these summaries, axis in world years, tooltips with
season and year, the peak and the largest decline marked).

### 3.13 Read-only selectors (M7, `sim/selectors.ts`)

`getCivStats` (population, dead, stockpile, shelters by stage, housing
capacity/occupied/homeless, explored %, average needs, friendships = mutual
affinity ≥ 50, rivalries = either side ≤ −40, living pairs only),
`getCitizenDetail`, `explainDecision` (facts only: decision tick, top and
runner-up scores, current task, and whether it is *persisted* — started
before the decision and kept by `SWITCH_MARGIN` — *fellBack* — started at
the decision because the top action could not start — or *recruited* into
someone's conversation), `getRelationships` (from the inspected citizen's
side, with the other side's affinity alongside), `getMemories` (newest
first), `getEvents`, `getHistory`. All pure; tested to leave the world
byte-identical.

---

## 4. Data model (`sim/types.ts`)

```ts
type TileIndex = number;            // y * width + x
interface Point { x: number; y: number }

type Terrain = 'water' | 'sand' | 'grass' | 'forest' | 'rock';
type ResourceKind = 'berries' | 'wood';
type Role = 'forager' | 'builder' | 'explorer';

type PlantStage = 'seedling' | 'young' | 'mature' | 'old' | 'dead';
interface ResourceNode {           // a plant, identified by its tile (no id)
  kind: ResourceKind; amount: number; max: number;  // max = current stage cap
  stage: PlantStage; bornTick: number; lifespanDays: number; diedTick: number | null;
}

interface TileMap {
  width: number;                   // 36
  height: number;                  // 24
  terrain: Terrain[];
  resources: (ResourceNode | null)[];
  discovered: (0 | 1)[];
  version: number;                 // bump on any change → renderer dirty flag
}

interface Personality {           // each 0..1
  sociability: number;
  diligence: number;
  curiosity: number;
  resilience: number;              // slows health loss / mood swings
}

interface Needs {                  // each 0..100, 100 = fully satisfied
  satiety: number;                 // shown as "Hunger" in UI (inverted)
  energy: number;
  social: number;
  health: number;
}

type ActionKind =
  | 'eat' | 'forage' | 'chop' | 'build' | 'rest'
  | 'socialize' | 'explore' | 'wander' | 'idle';

interface Task {
  kind: ActionKind;
  phase: string;                   // action-specific phase name
  targetTile: TileIndex | null;
  targetId: number | null;         // citizen or structure id
  ticksLeft: number;
  startedTick: number;
}

interface Relationship { affinity: number; familiarity: number; lastTick: number }

type MemoryKind =
  | 'foundResource' | 'resourceDepleted' | 'chat' | 'argument'
  | 'receivedFood' | 'builtShelter' | 'sawDeath' | 'discovered';
interface Memory {
  tick: number; kind: MemoryKind;
  subjectId?: number; tile?: TileIndex; valence: number; // -1..1
}

interface Citizen {
  id: number;
  name: string;
  role: Role;
  personality: Personality;
  needs: Needs;
  pos: Point;                      // current tile
  path: TileIndex[];
  pathIndex: number;
  moveTicksLeft: number;
  task: Task | null;
  nextDecisionTick: number;
  carrying: { kind: ResourceKind; amount: number } | null;
  homeId: number | null;
  relationships: Record<string, Relationship>; // key = other citizen id
  memories: Memory[];
  lastScores: { kind: ActionKind; score: number }[];
  alive: boolean;
  diedTick: number | null;
}

type StructureKind = 'campfire' | 'shelter';
interface Structure {
  id: number;
  kind: StructureKind;
  tile: TileIndex;
  buildProgress: number;           // 0..buildCost
  buildCost: number;
  woodDelivered: number;
  complete: boolean;
  residentIds: number[];
}

type SimEventKind =
  | 'worldCreated' | 'shelterStarted' | 'shelterCompleted' | 'chat'
  | 'argument' | 'sharedFood' | 'discovered' | 'starving' | 'died'
  | 'friendship' | 'rivalry' | 'dayStarted';
interface SimEvent {
  id: number; tick: number; kind: SimEventKind;
  citizenIds: number[]; data?: Record<string, number | string>;
}

// Civilization stats are DERIVED by selectors.getCivStats(), not stored, so
// they can never go stale. Only the bounded history series is stored (M7):
// history: HistorySample[] — { tick, population, food, wood, housed,
//   capacity, discovered, satiety, energy, health, social } (integers)
// generations: GenerationSample[] — one per season (v11), ≤ 400
// ecoHistory: EcoSample[] — one ecology census per dawn (v13), ≤ 60
// activity: { forageTrips, forageSteps, resurveys, birthsHeldByLand } (v13)

interface WorldConfig {
  seed: string;
  width: number;                   // default 36
  height: number;                  // default 24
  citizenCount: number;            // default 12
}

interface WorldState {
  schemaVersion: number;           // current: SCHEMA_VERSION
  config: WorldConfig;
  tick: number;
  rng: [number, number, number, number];
  nextId: number;                  // citizens, structures, memories
  nextEventId: number;             // events (own counter since schema v6)
  map: TileMap;
  citizens: Citizen[];             // sorted by id; dead citizens kept (alive=false)
  structures: Structure[];
  stockpile: { food: number; wood: number };
  events: SimEvent[];              // ring buffer, cap 200
  ecology: { rng: RngState; counters: {...} };  // M10b: own RNG stream
}
```

Tuning numbers (decay rates, costs, thresholds, curve parameters) live in
`sim/constants.ts`, never inlined.

---

## 5. App layer

`SimulationController` (plain class, no React):

- Holds `state`, `paused`, `speed`.
- **One** `requestAnimationFrame` loop drives both simulation and rendering;
  `start()` is idempotent and `stop()` cancels the pending frame, so there are
  never competing loops (React StrictMode start/stop/start is safe).
- **Fixed-timestep accumulator**: elapsed real time → whole ticks at
  `5 × speed` ticks/s. Spike protection: a frame counts at most 250 ms and runs
  at most 20 ticks; any excess backlog is dropped.
- Calls `renderer.render(state, alpha)` every frame, even while paused;
  rendering never advances the simulation.
- Publishes an immutable `SimulationSnapshot` (tick, day, clock, phase, paused,
  speed) at most every 200 ms while running and immediately on control
  changes; React reads it via `useSyncExternalStore` (`app/useSimulation.ts`).
- The frame scheduler is injectable, so the loop is unit-tested in Node.
- Done (M3): `setSpeed(1|3|10)`, `setPaused`, `togglePause`, `start/stop/dispose`,
  `setRenderer/detachRenderer`.
- M8: `loadWorld(state)` replaces the world in one assignment (after the
  save was fully validated elsewhere), pauses, resets the accumulator and
  bumps `worldId`; `restart(config)` = `loadWorld(createWorld(config))`;
  `markSaved()` clears the snapshot's `unsaved` flag. The frame loop is never
  restarted, so loads/restarts can't create a second loop.

UI-only state (selected citizen, open panels) lives in React, not in the sim.

## 6. Rendering (PixiJS v8)

- 24 px tiles → an 864 × 576 world, scaled to fit the map element
  (`render/layout.ts`); a `ResizeObserver` resizes the renderer and re-fits.
- Layers: **map** (terrain + fog drawn off-stage and baked into one texture;
  re-baked only when terrain/`discovered` or the display scale change),
  **resources** (`render/ResourceSprites.ts`: one 24 px sprite per bush/tree
  sharing 12 pre-rendered depletion-level textures; a change just swaps a
  texture), structures, citizens (with a cargo badge and dimmed while asleep).
  **Sim rule:** any change to terrain, resources or `discovered` must
  increment `map.version`; on a bump the renderer diffs terrain/`discovered`
  against its copies to decide whether the map needs a re-bake.
- Why sprites, not a baked resource layer: extra full-map transparent quads
  multiplied fill cost on software-rendered GPUs (≈3× slower at DPR 2), and
  re-baking on every gathered unit is wasteful at 10x.
- Citizens never stand in fog (they walk discovered tiles only), so fog sits
  under them.
- Pixi's own ticker is disabled (`autoStart: false`); the controller's loop
  calls `app.render()`. Main-canvas MSAA is off: it doubled frame cost on
  software-rendered GPUs, and the baked map is antialiased at bake time.
- **Lifecycle** (`render/AppLifecycle.ts`): Pixi 8 initialises
  asynchronously. The wrapper creates the app at most once, destroys it exactly
  once, and if `dispose()` runs before init finishes (StrictMode unmount) it
  destroys the app as soon as it is ready. `AppLifecycle.live` counts
  undestroyed apps for leak tests.
- Procedural shapes (Graphics) only in MVP — no asset pipeline.
- Citizens: coloured by role, positions interpolated between tiles; cargo
  badge; dimmed asleep, hidden while asleep inside their own shelter.
- Shelters by stage: staked outline with delivered logs → rising walls →
  house with roof, door and window.
- **Day/night** (`render/daylight.ts`): darkness from the clock (bright
  07:00–19:00, darkening to full night by 22:00, brightening 05:00–07:00).
  Implemented as **tints** on the map, resource and structure layers (and a
  lighter tint on citizens) — a colour multiply with zero extra fill — plus a
  small additive `lights` layer (campfire glow, lit shelter windows) whose
  opacity rises at night. No full-screen overlay. Measured frame time is
  unchanged from M4.
- PixiJS is code-split: `MapView` dynamic-imports the renderer.
- **Social badges** (M6): a tiny speech bubble while talking/listening/giving,
  then for 12 ticks tinted by the latest memory (white chat, red argument,
  pink shared food). Exploration's fog reveals re-bake the map layer through
  the existing `discovered` diff. Frame time measured identical to M5
  (interleaved runs).
- Click → tile → topmost citizen → `onSelectCitizen(id)` callback to React.
- Renderer owns Pixi objects keyed by entity id and reconciles each frame
  (create/update/destroy), never stores sim data of its own.

## 7. UI (React)

Layout: top bar (title, clock, controls); the map with the event feed and
history below it; a right sidebar with the dashboard and inspector. Below
980 px it becomes one column ordered map → dashboard/inspector → feed →
history (so a tapped citizen's details are right under the map).

- **Keyboard** (M9, `ui/shortcuts.ts`): Space play/pause, 1/2/3 speed,
  Escape closes the topmost dialog or deselects. Not while typing in a
  field, with Ctrl/⌘/Alt, or (for Space) on a focused control. A legend sits
  in the footer; controls carry `aria-keyshortcuts` and tooltips.
- **Clock wording**: times between midnight and dawn are shown as
  “(late night)” — days begin at 06:00, so they still belong to that day.
- **Accessibility**: visible `:focus-visible` rings, labelled controls,
  reduced-motion respected, text colours ≥ 4.5:1 against their panels.
  Dialogs (`components/Modal.tsx`) move focus in once on open and return it
  to the opener on close; their mount effect runs once (`onClose` via a ref)
  — M9 fix: re-running it on every 5 Hz re-render pulled focus back to the
  dialog every 200 ms, breaking keyboard navigation inside it.
- **Controls**: season/year clock, pause/resume, 1x/3x/10x/100x, seed field (+ random seed) and
  Restart, Save and Load (M8; `•` on Save marks unsaved progress).
- **Dashboard** (`components/Dashboard.tsx`): population (and deaths), day &
  time, food, wood, housed/capacity with shelters built and building,
  explored %, friendships · rivalries, average satiety/energy/health/social
  meters. Fed by `snapshot.stats` (≤ 5 Hz).
- **Citizen inspector** (`components/Inspector.tsx`): empty state with a
  roster; then tabs — *Overview* (needs, task + destination, position,
  carrying, home + housemates, personality), *Decision* (sentences from
  `explainDecision` + all recorded scores, current task highlighted),
  *Bonds* (directional affinity both ways + familiarity, sort toggle),
  *Memories* (newest first, with day/time and tick).
- **Event feed** (`components/EventFeed.tsx`): the stored buffer newest
  first with day/time, category dot and label, clickable citizen names,
  category filter chips; states plainly that only the last 200 are kept.
- **History** (`components/HistoryCharts.tsx`, `LineChart.tsx`): four small
  multiples (population/housed, food/wood, explored %, average needs), plain
  SVG, one axis each, 2px lines, legend with current values, crosshair
  tooltip, and a table view. Colours: the dataviz reference palette's dark
  categorical slots in fixed order (`--series-1..4`), validated on the panel
  surface.
- **Selection** (UI state in `App`): click a citizen on the map
  (`render/selection.ts` hit-tests the positions drawn last frame, so it is
  exact while they move) or a name anywhere; a gold ring follows them; click
  empty ground or × to deselect. Dead citizens stay inspectable (no ring).
  The renderer's canvas listeners are removed in `destroy()`.
- Re-render cost: panels update at ≤ 5 Hz from the snapshot. The event
  feed and history charts are `React.memo` components that receive only
  `lastEventId` / `historyLength` / `worldId`, so they re-render only when an
  event or sample is added (M9). At 10x our JavaScript (sim + React +
  Pixi) is ≈5% of main-thread time; the rest of a headless frame is software
  rasterisation.
- Dev builds expose `window.__littleWorlds` (the controller) for automated
  browser checks; it is stripped from production builds.

## 8. Persistence (M8, `persistence/storage.ts`, `app/Autosaver.ts`)

```ts
interface SaveFile {
  format: 'little-worlds-save'
  fileVersion: 1
  meta: { seed, tick, day, hour, minute, population, schemaVersion, savedAt }
  world: WorldState            // plain serialize() output, any supported schema
}
```

- **Slots:** localStorage keys `little-worlds:save:slot1|slot2|slot3`
  (manual) and `little-worlds:save:autosave` (only the Autosaver writes it).
  `savedAt` is browser time in the file metadata only — never in the world.
- **SaveStore** (storage injectable for tests) returns result objects and
  never throws: `unavailable` (no/blocked storage), `quota` (full — nothing
  is half-written), `empty`, `corrupt` (bad JSON, wrong format, damaged
  details or failed validation, with the validator's path), `unsupported`
  (newer file or schema version). `list()` fully validates each occupied
  slot so damage is visible before loading; damaged slots keep their
  readable details.
- **Loading** runs `deserialize` (stepwise migrations v1→…→v5, then full
  validation); only a valid world is handed to `controller.loadWorld`, so a
  failed load never touches the running world.
- **Autosave:** a check every 10 s counts *running* (unpaused) time; after 5
  minutes it writes the autosave slot if the world (worldId + tick) changed
  since the last autosave. A `busy` flag prevents overlap; failures are
  reported (toast + dialog line) and the simulation keeps running. A
  best-effort attempt on `pagehide` is made, but nothing relies on it.
- **Renderer refresh on load:** `render/worldChange.ts` detects a different
  world by object identity (not `map.version`, which coincides between
  worlds) and the renderer drops all cached views, sprites, structures and
  the baked map before rebuilding.
- **UI:** the Save/Load dialog lists the four slots (seed, day/time,
  population, save date; Empty / Saved world / Damaged) with Save, Load and
  Delete; overwriting, deleting, loading over unsaved progress and
  restarting over unsaved progress all ask for confirmation. Loaded and
  restarted worlds start paused. The selection is keyed by `worldId`
  (`ui/selection.ts`), so it resets on load/restart.
- Typical save size ≈ 50–60 KB.

## 9. Testing strategy (Vitest, Node environment)

Engine tests live next to the code (`src/sim/**/*.test.ts`).

| Area           | Tests |
| -------------- | ----- |
| RNG            | same seed → same sequence; state round-trips; range bounds |
| Map gen        | deterministic per seed; correct size; spawn connected; resource minimums across 50 seeds |
| Pathfinding    | optimal paths on hand-built grids; avoids water/rock; unreachable → null; deterministic ties |
| Movement       | every tick a citizen stays or moves to a 4-neighbour (no teleport); never on impassable tile |
| Needs/health   | decay rates; starvation damages health; death at 0 |
| Utility AI     | hungry → eat/forage; exhausted at night → rest; role weights shift choices |
| Economy        | gathering moves resources map → carried → stockpile with conservation |
| Construction   | shelter completes given wood; residents assigned; capacity respected |
| Social         | interactions change affinity symmetrically-ish; memory cap enforced |
| **Determinism**| two runs × 5000 ticks, same seed → identical `serialize()` output; different seeds differ |
| **Save/resume**| run 1000 → serialize → deserialize → run 1000 equals run 2000 straight |
| Invariants     | needs in range, no negative stock, ids unique, events capped — checked every tick in a soak run |
| Architecture   | scan `src/sim` for forbidden imports/APIs (`react`, `pixi`, `window`, `document`, `localStorage`, `Math.random`, `Date`) |
| Performance    | 10 000 ticks of a default world in < 2 s in Node (soft budget) |
| Balance        | across 20 seeds, ≥ 75% of citizens alive after 10 days on average |

## 10. Performance budget

- `step()` ≤ 1 ms average for 12 citizens (10x speed = 50 ticks/s ⇒ ≤ 5% of a frame budget per second).
- No whole-state cloning per tick; A* only on decision/repath, not every tick.
- Hot paths grow with explored territory, so: one BFS per decision over a
  per-tick shared walk mask (`structures.baseWalkMask`), inline-neighbour
  BFS (`path/flood.distanceFieldMask`), and frontiers cached by discovered-
  tile count. These are derived caches keyed on every input they depend on,
  never serialized; results are identical without them.
- Measured (Node, M9 sweep): ≈0.15 ms/tick averaged over 30 seeds × 30
  days and 100-day runs (budget 1 ms). Saves ≈105 KB at day 30 and ≈155 KB
  at day 100, where the 600-sample history cap is reached (bounded).
- **Adaptive render resolution** (`render/quality.ts`, M9): the canvas
  starts at min(devicePixelRatio, 2), also capped at ≈4.2 M device pixels.
  1.5 s windows of frame intervals are compared by median: two slow windows
  (> 28 ms) step down one level (2 → 1.5 → 1.25 → 1 → 0.75); six fast
  windows (< 18 ms) plus a 10 s cooldown step up; a level that proves slow
  again right after rising becomes a permanent ceiling (no oscillation).
  Changing level re-bakes the cached map/resource textures once; it never
  affects the simulation. Headless software-GPU, 1280×800: M8 117 ms/frame
  at DPR 2 and 33 ms at DPR 1 → M9 16.7 ms (60 fps) at both, settling at
  0.75×. Real GPUs that hold 60 fps stay at full density.
- **Browser soak (M9)**: 30.8 minutes at 10x (headless Chromium with a software GPU,
  production build) reached day 385 with all 12 citizens alive, no page or console
  errors, a frame median of 33.3 ms throughout and one resolution change (1 → 0.75 at 0.1 min).
  The heap after forced GC stayed between 9.6 and 10.4 MB. The live DOM grows only until the
  bounded panels fill: the event feed reaches 200 rows around day 49 (≈1,600
  elements) and history reaches 600 samples around day 60. After that it holds steady at
  ≈1,800–1,870 elements. The day-385 save was 156.7 KB.
- React re-renders ≤ 5 Hz; Pixi updates only dynamic layers each frame.
- If needed later, the sim can move to a Web Worker unchanged (it's pure).

---

## 11. File structure

```
little-worlds/
├── CLAUDE.md
├── docs/ARCHITECTURE.md
├── index.html
├── package.json · vite.config.ts (vitest config inside)
├── tsconfig.json            # references app / sim / test / node projects
├── tsconfig.sim.json        # src/sim checked with no DOM or Node types
└── src/
    ├── main.tsx
    ├── sim/                         # pure, deterministic engine
    │   ├── index.ts                 # public API barrel
    │   ├── types.ts
    │   ├── constants.ts             # all tuning values
    │   ├── config.ts                # WorldConfig defaults
    │   ├── rng.ts
    │   ├── world.ts                 # createWorld, step, stepN
    │   ├── serialize.ts             # serialize/deserialize, validate, migrations
    │   ├── selectors.ts
    │   ├── events.ts                # pushEvent (ring buffer)
    │   ├── grid.ts                  # index/point helpers, neighbours, passability, cost
    │   ├── ids.ts                   # allocateId (single shared id counter)
    │   ├── map/
    │   │   ├── noise.ts             # seeded value noise
    │   │   ├── generate.ts          # terrain, campfire, resources, validation/repair
    │   │   └── discovery.ts         # revealAround, withinRadius
    │   ├── path/
    │   │   ├── heap.ts
    │   │   ├── astar.ts             # findPath, pathCost
    │   │   └── flood.ts             # reachableMask, labelRegions
    │   ├── citizens/
    │   │   ├── names.ts
    │   │   ├── create.ts
    │   │   ├── memory.ts
    │   │   └── relationships.ts
    │   ├── ai/
    │   │   ├── context.ts           # per-decision context (BFS, targets)
    │   │   ├── phases.ts            # arrival phase per task kind
    │   │   ├── travel.ts            # beginTask (A* over discovered tiles)
    │   │   ├── curves.ts            # response curves
    │   │   ├── utility.ts           # scoring framework
    │   │   ├── decide.ts
    │   │   └── actions/             # one module per action: score + start + phases
    │   │       ├── eat.ts  forage.ts  chop.ts  build.ts
    │   │       └── rest.ts socialize.ts explore.ts wander.ts
    │   ├── systems/
    │   │   ├── time.ts  needs.ts  health.ts  ecology.ts
    │   │   ├── decide.ts            # utility AI + hysteresis
    │   │   ├── needs.ts             # needs decay/recovery
    │   │   ├── ecology.ts           # plant lifecycle + regrowth (M10b)
    │   │   └── tasks.ts movement.ts social.ts stats.ts
    │   └── __tests__/               # cross-cutting tests (determinism, invariants, arch, perf)
    ├── app/
    │   ├── SimulationController.ts  # loop, speed, pause, snapshots
    │   └── useSimulation.ts         # React hook (useSyncExternalStore)
    ├── render/
    │   ├── WorldRenderer.ts         # Pixi app, layers, structures, citizens
    │   ├── BakedLayer.ts            # container → cached texture
    │   ├── ResourceSprites.ts       # per-node sprites, depletion textures
    │   ├── AppLifecycle.ts          # async init/destroy guard
    │   ├── layout.ts                # fitWorld
    │   └── palette.ts
    ├── persistence/
    │   └── storage.ts
    └── ui/
        ├── App.tsx
        ├── styles.css
        ├── format/eventText.ts
        └── components/
            ├── MapView.tsx  Controls.tsx  Dashboard.tsx
            └── CitizenInspector.tsx  EventFeed.tsx
```

---

## 12. Milestones

Each milestone is merged only when its "done when" holds and `npm test`,
`npm run build` and `npm run lint` (typecheck) pass.

| # | Milestone | Done when |
| - | --------- | --------- |
| **M0** | **Scaffold** — Vite react-ts, `pixi.js`, `vitest`; scripts `dev/build/test/typecheck`; folder skeleton; architecture test. | App boots to a blank page; `npm test` runs the architecture test green. |
| **M1** | **Core engine** — types, constants, seeded RNG, `createWorld` (flat map placeholder, 12 citizens with names/roles/personalities), `step` with time system, events ring buffer, serialize/deserialize. | Determinism + save/resume tests pass; RNG tests pass. |
| **M2** | **Map & pathfinding** — noise map gen with validation, resources, discovered mask, A*. | Map gen tests across 50 seeds; A* tests; perf of A* on full map < 1 ms. |
| **M3** | **Render shell & loop** — `SimulationController`, Pixi terrain/resources/citizens, citizens `wander` via real paths, pause/resume, 1x/3x/10x. | Visible smooth tile-by-tile movement; no-teleport invariant test passes. |
| **M4** | **Needs & utility AI** — needs decay, health, utility framework, `eat`, `forage`, `chop`, `rest`, `wander`; stockpile; carrying. | AI choice tests; resource conservation test; colony survives 3 days on most seeds. |
| **M5** | **Shelter & day/night** — construction sites, building, housing, home rest bonus, night tint, death. | Construction tests; shelters appear over a few days in the browser. |
| **M6** | **Social, memory & exploration** — relationships, interactions, memory, `socialize`, `explore`, fog reveal. | Social & memory tests; explorers expand the discovered area. |
| **M7** | **UI** — dashboard, citizen inspector (incl. decision scores), event feed, click-to-select. | All panels live-update at ≤ 5 Hz without frame drops at 10x. |
| **M8** | **Persistence & restart** — save slots, autosave, load, restart with seed, migrations scaffold, error handling. | Save → reload page → load resumes identical world; corrupt save handled. |
| **M9** | **Balance & polish** — long-run sweep (`npm run sweep`), evidence-based tuning, construction loop fix, adaptive render resolution, keyboard shortcuts, accessibility, README. | Sweep invariants hold over 30 seeds × 30 days and 3 × 100 days; perf tests pass; browser soak at 10x has no errors. |
| **Pop V1** | **Population V1** — ages and life stages, founders' ages, partnerships, births, children, coming of age, old-age death, household housing with growth, 60-citizen cap, archive, family UI (schema v7; `design/LIVING_WORLD_TDS.md` §8). | Births, adulthood and old age verified in controlled tests and a 12-seed × 50-year sweep; conservation every tick; save/resume exact across births and deaths. |
| **M10a** | **World calendar** — pure season/year functions, clock, feed separators, chart season lines (all UI-derived); 100x speed. | `serialize()` byte-identical to pre-M10a golden hashes for 5 seeds × 5 checkpoints; calendar boundary tests. |
| **M10d** | **World observability** — daily ecology census and activity tallies (schema v13, observation only), ecology selectors, Land & ecology panel (5-day comparisons, plants by stage, near-camp forage, foraging distance, land freshness, resurveys, birth opportunities blocked by land (couple-days), six 60-day charts), people-and-land season chart. | Census exact on hand-built maps and equal to the simulation every dawn; tallies equal independently counted events; clearing the record leaves behaviour identical; genuine v12 save continues a world year exactly as version 6; panel figures and tooltips equal the selectors in the browser at 16/32/57 people; speed unchanged from version 6. |

All milestones M0–M9 are complete (the MVP). After it: M10a (calendar, 100×), M10b (plant lifecycles), Population V1, M10c (living ecology), returning fog, the accelerated profile with long-term history, and M10d (world observability) are complete (`design/LIVING_WORLD_TDS.md`).

### Out of scope for the MVP

Births/ageing, player commands, combat, trading, multiple settlements, map
sizes beyond config, Web Worker sim, sprites/art assets, external AI APIs.

### Next phase (preproduction, not implemented)

The Living World expansion (M10–M14) is being designed in
[`design/LIVING_WORLD_GDD.md`](design/LIVING_WORLD_GDD.md) (game design and
roadmap) and [`design/LIVING_WORLD_TDS.md`](design/LIVING_WORLD_TDS.md)
(data models, system order, budgets and the M10 specification). Both are
drafts awaiting approval; this document describes only what is built.
