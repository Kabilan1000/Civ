# Little Worlds — Realism plan

Status: proposal for review (no code changed). Written after M10d (version 7).

## 1. Goal

Turn Little Worlds from a pleasant toy village into a **believable small-scale
human society**: a forager band whose births, deaths, food, health, skills
and social life follow the same patterns real foraging peoples show, so that
what a player watches — a good decade, a hard winter, a band splitting in
two, a skill lost when its last holder dies — happens for real reasons.

"Realistic" here means **calibrated, not detailed**: every major rate is
tied to a published range (demography, energetics, foraging returns,
ecology), and long-run sweeps must land inside those ranges. We add detail
only where it changes outcomes a player can see.

What stays: deterministic, tick-based, plain-JSON state; utility AI;
observer-only play (no player commands); no network or AI calls; every
change tested, with old saves migrating and keeping their own rules.

## 2. Where the game is today (honest gap list)

| Area | Today | Why it isn't realistic |
|---|---|---|
| Time & ageing | 48-day years; new worlds are adults at 5, elders at 15, dead by 22 | A development speed-up, not human lives |
| Reproduction | Any two adult partners; instant birth; 4%/day chance | No sexes, pregnancy, nursing, birth spacing or maternal risk |
| Mortality | Starvation, exhaustion, old age only | No infant/child deaths, illness, injury, accidents, childbirth |
| Body | Abstract satiety/energy 0–100 | No calories, body reserves, growth, pregnancy/nursing costs |
| Food | One food (berries) and wood; stockpile never spoils | No diet breadth, roots, fish, game, storage loss or preservation |
| Seasons | Labels only | No winter, no ripening season, no lean months, no climate variation |
| Land use | One fixed campfire forever | Real foragers move camp as nearby food runs out |
| Population limit | Hard cap of 60 + bushes-per-person birth check | Real bands of ~25–50 split or move; limits emerge from food and work |
| Skills & tools | Fixed roles (forager/builder/explorer) | No learning, teaching, tools, or knowledge that can be lost |
| Society | Pairwise affinity, partners, families | No kin-based sharing, status, leaders, disputes or band fission |
| World | 36 × 24 island | Too small for mobility, territories or neighbouring groups |

## 3. Design principles

1. **Reference first.** Each phase starts by writing its target ranges, with
   sources, into `docs/design/REALISM.md` (created in R0). Sweeps check
   against them; a result outside a range is a bug or a documented choice.
2. **Emergence over scripting.** Birth spacing should come from nursing and
   nutrition, not a spacing constant; band size from food and work, not a
   cap; camp moves from local depletion, not a timer.
3. **One honest clock.** Pick a fixed real-world meaning for a game day and
   keep every rate consistent with it (see decision D1).
4. **Old worlds keep their rules.** New mechanics attach to a new world
   profile; older saves migrate with their original behaviour, as in v10–v13.
5. **Observability ships with mechanics.** Each phase adds the panels and
   charts that let a player see the new causes (life tables, causes of
   death, diet mix, skill holders), with the same "no invented data,
   no single-cause claims" rules as M10d.
6. **Performance budget grows deliberately.** Realistic time spans need more
   speed; R0 buys that headroom before the world gets heavier.

## 4. Decisions needed from you

**D1 — Time scale (most important).** Recommended: **one game day = one
week of life.** A 48-day year then ≈ 48 weeks, so real ages and real rates
fit the existing calendar: adulthood ≈ 15, menopause ≈ 45–50, possible
lifespans to 70–80. At 100× a year takes ~23 s, a generation (~25 years)
~10 min. R0 adds 250× and 500× so a century plays in 10–20 min.
Alternative: keep the accelerated ages (fast, but never realistic).

**D2 — Setting.** Recommended: a **forager band** (mobile hunter-gatherers),
the best-documented small society and the natural start; later phases can
let cultivation and settled life *emerge* rather than be unlocked.

**D3 — World size.** Recommended: grow the map (e.g. 96 × 64 with biomes,
rivers and coast) in Phase 3, when mobility and multiple food sources need
the room. Rendering and pathfinding work is part of that phase.

**D4 — Player role.** Recommended: stay a pure observer (current design).
Optional later: light "nudge" tools are out of scope unless you ask.

## 5. Phased roadmap

Each phase is several small milestones, each committed separately with
tests, a smoke sweep while tuning and one long sweep at the end, as before.

### R0 — Foundations (no gameplay change)
- `REALISM.md`: sourced target ranges — life tables and causes of death,
  fertility and birth spacing, energy budgets by age/sex/activity,
  foraging return rates, band sizes and mobility, plant/animal ecology.
  (Starting points to verify: Gurven & Kaplan 2007 on forager mortality;
  Howell 1979 (!Kung), Hill & Hurtado 1996 (Ache), Marlowe 2010 (Hadza);
  Kelly 2013, *The Lifeways of Hunter-Gatherers*; Binford 2001.)
- Calibration harness: a fast headless sweep that prints each measured rate
  next to its reference range (life expectancy at birth and at 15, infant
  and child mortality, total fertility, interbirth interval, band size,
  kcal intake vs need, diet shares).
- Speed: move the simulation to a Web Worker (render thread only draws),
  profile `step()`, add 250×/500×. Architecture rule 12 is updated with it.
- Clock change for new worlds per D1 (a new world profile; existing saves
  untouched).

### R1 — Bodies and lives
- Sex (stored, 50/50 at birth), puberty, menarche/menopause, sex- and
  age-specific roles in work allocation (as documented, not enforced
  stereotypes: the AI scores what each person can do).
- Energy in kcal: needs by age, sex, body size and activity; pregnancy and
  nursing costs; body reserves that let people survive a lean month and die
  slowly, not suddenly; children grow.
- Pregnancy (~9 months ≈ 39 days), birth with maternal and newborn risk,
  nursing that delays the next pregnancy (birth spacing of ~3–4 years should
  emerge), weaning.
- Mortality as an age curve (infant, background, senescent) plus explicit
  causes: illness, injury, accidents, childbirth, starvation, old age.
- Replaces the fast and bush-per-person rules in new worlds.
- UI: population pyramid, life table, causes of death by age.

### R2 — Seasons and climate
- Temperature and rainfall by season, with good and bad years.
- Plant phenology: fruit only in its season, roots all year, nothing ripe in
  winter; regrowth tied to season and rain.
- Cold: shelter, fire and fuel wood matter; firewood gathering becomes real
  work; exposure harms the weak first.
- Storage pressure: winter makes stored food decisive.
- UI: climate chart, lean-season markers in history.

### R3 — Making a living (bigger world)
- Larger map with biomes, rivers and coast (D3).
- Food diversity with realistic returns and risk: fruit/berries, roots and
  tubers, nuts, fish and shellfish, small game, large game (group hunts,
  high variance, meat shared widely).
- Animals as populations with births, deaths and movement, so overhunting
  and recovery are real.
- Foraging choices from the diet-breadth (optimal foraging) model inside
  the utility AI: people take what pays best for its search and handling
  time, widening the diet as favourites run out.
- Food spoils at realistic rates; drying, smoking and storage pits slow it.
- UI: diet mix over time, return rates, animal populations.

### R4 — Moving camp and band size
- Camps instead of one permanent campfire: the band moves when nearby
  returns fall (seasonal rounds emerge).
- Fission and fusion: large or quarrelling bands split along kin lines;
  small ones may join. This replaces the hard cap of 60.
- Neighbouring bands on the map, with territories and peaceful contact.
- UI: camp history on the map, band family tree.

### R5 — Skills, tools and knowledge
- Skills that grow with practice and teaching (children learn from kin),
  decline with age, and die with their holders.
- Tools from materials (stone, wood, fibre): better returns, wear out, need
  makers.
- Innovations arise rarely from skilled people under need and spread by
  teaching; small or broken bands can lose them.
- UI: who knows what, skill lineages, technology timeline.

### R6 — Social life
- Kin-based households and food sharing (kin and reciprocity first, wider
  sharing of large kills), with memory of who shares.
- Prestige from skill and generosity; informal leaders whose opinions sway
  group decisions (when to move, whether to split).
- Disputes, avoidance and reconciliation; serious conflicts can trigger
  fission.
- Marriage across bands, so kin networks span the map.

### R7 — Optional long arc
- Cultivation emerging from repeatedly tended wild plants near camps,
  sedentism, storage surplus, growth and inequality; trade between bands.
  Only if earlier phases are solid and you want it.

## 6. Validation

- Every phase: unit tests for each rule; determinism, save/resume and
  migration tests; conservation (now in kcal and materials) every tick.
- Calibration sweeps (R0 harness): many seeds × 100+ world years; report
  each statistic against its reference range; documented when outside.
- Browser QA and performance at 12/30/60+ people (and larger maps in R3).
- Old saves: each phase migrates every earlier save format, keeping its
  rules.

## 7. Risks

- **Speed vs depth.** Realistic spans need ~5× more simulated time; R0's
  worker and profiling come first, and every phase has a step-cost budget.
- **Calibration scarcity.** Reference data are ranges from a few groups;
  we aim inside ranges, not at one people's numbers, and say so.
- **Complexity creep.** Each phase must show a visible difference in the
  sweeps and in the UI, or it is cut.
- **Save size.** More people and history: bounded records stay bounded;
  per-person data is kept compact.

## 8. Proposed order and first steps

R0 → R1 → R2 → R3 → R4 → R5 → R6 (→ R7). First milestone after approval:
**R0a — `REALISM.md` and the calibration harness**, measuring today's game
against the reference ranges, so the size of each gap is known before any
mechanic changes.
