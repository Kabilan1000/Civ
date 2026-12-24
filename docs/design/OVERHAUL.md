# Little Worlds — The Overhaul

Status: plan of record (handoff, December 2026). Supersedes the "next
milestone" sections of earlier plans; `REALISM_PLAN.md` becomes the
supporting simulation track (§6).

## 1. The pitch

**A tiny island people you can't command — only watch over, guide and
rewind.**

A small band lands on an uncharted island. They have names, moods, wants,
friendships and grudges. They gather, build, fall in love, grow old and
die without you. You are the island's **spirit**: you can see everything,
hear their prayers and, now and then, answer one. Explorers push into the
fog and find strange places that change what the people know. Seasons
turn; a hard winter tests everything. And because the world is perfectly
deterministic, any moment can be **rewound** and replayed with one thing
changed — so every loss invites the question *what if?*

## 2. What we borrow, and from where

| Inspiration | What it gives the player | How it appears here |
|---|---|---|
| **The Sims** | Attachment to individual people: needs, moods, wants, relationships, life stories | Follow anyone; see their thoughts above their heads; wants and fears; a life story and family tree for everyone |
| **Subnautica** | Wonder and dread of an unknown world; progress through discovery, not menus | The island is hidden in fog; explorers find landmarks (springs, caves, old stones, reefs) that teach skills and hold the island's story |
| **God games** (Black & White, WorldBox, Populous) | Power that is indirect and costly | The spirit spends scarce **favour** on omens and blessings; people may misread or ignore them |
| **Civilization-style games** | "One more turn" growth and milestones | Ages of the band (first fire, first fishing, first child born on the island…) as a visible saga |
| **Determinism (ours alone)** | Consequences you can test | **What-if timelines**: rewind, change one thing, compare histories side by side |

## 2b. Why it's unique, and what keeps people playing

**The one-line test.** *Little Worlds is the game where you can't command
a living, unscripted people — you can only spend scarce influence on them
— and you can rewind their history to see what one change would have
done.* A feature that doesn't strengthen that sentence is not a priority.

**No other game combines:** a society that runs entirely without you
(not a colony you manage), influence that is rare, visible and
sometimes misread, an island that hides real discoveries, and exact
rewind with side-by-side timelines — made possible by our fully
deterministic simulation.

**Hooks, by time scale**

| Scale | What pulls you in | Built in |
|---|---|---|
| Seconds | Thoughts over heads; moment cards (a birth, a death, a new couple, a discovery); following one person | O1 |
| Minutes | A prayer to answer or ignore at least every couple of minutes; favour to spend; *open stories* always on screen ("Gita is pregnant and it's winter", "Ravi hasn't come back from the cave") | O1–O2 |
| A session (10–30 min) | The fog: what's out there; a band reaching its next age (first fire, first fishing, first child born on the island); a hard winter to get through | O3–O4 |
| Across sessions | A family you know across generations; island secrets still hidden; a saga to complete; challenges; seeds to share; what-ifs to try | O5–O7 |

**Hook rules (checked in QA for every milestone)**
1. There is always at least one *open question* visible: someone in
   danger, a prayer waiting, an explorer out in the fog.
2. A meaningful choice is offered within the first minute and then at
   least every few minutes — but never forced.
3. Every session reveals something new (a place, a skill, a story).
4. Loss is legible ("Why?") and recoverable (rewind) — it invites another
   try instead of quitting.
5. Ethical hooks only: no timers that punish absence, no decay while
   you're away, no pay-to-skip. The world waits for you.

## 3. Pillars (every feature must serve at least one)

1. **People worth caring about.** You should know someone's name by the
   end of a session and feel it when they die.
2. **A world worth exploring.** The island hides things; finding them
   changes the people's lives.
3. **Every event has a reason.** "Why?" on anything gives the real chain,
   from recorded data — never invented. (Built on M10d's observability.)
4. **Influence, not control.** Small, scarce, meaningful choices; the
   simulation decides the outcome.
5. **Time is a toy.** Fast-forward through calm, slow down for drama,
   rewind to try again.

## 4. The core loop

1. **Arrive.** A new seed: a band of ~12 on a fogged island.
2. **Watch and follow.** The camera can follow a person; thoughts and
   moments surface as they happen.
3. **Hear prayers.** People in need pray (hunger, sickness, a lost
   child, a quarrel). Prayers appear as glowing requests.
4. **Answer, or don't.** Spend favour on an omen or blessing. Answered
   prayers build the band's faith, which slowly earns more favour; ignored
   ones don't (no punishment, just less trust).
5. **Discover.** Explorers reveal landmarks that grant knowledge (fire,
   fishing, tools, medicine) and fragments of the island's story.
6. **Endure.** Seasons, scarcity, illness and conflict test the band.
7. **Remember.** Every life leaves a story; the band's saga records its
   ages and turning points.
8. **Rewind.** Branch from any moment; compare timelines.
9. **End and share.** A run ends when the band dies out, leaves, or you
   close the chapter: an epitaph screen with its saga, family tree and
   seed to share.

## 5. Milestones (in order)

Each milestone is playable on its own, committed separately with tests,
and published to the preview after QA.

### O1 — People (story & attachment) ← starts now
- **Follow camera**: zoom in on a person and track them; click anyone to
  follow; Esc to return to the whole island.
- **Thought bubbles**: what each person is doing and why, as small icons
  over their heads (eating, resting, chatting, building, exploring,
  hungry, tired, lonely).
- **Life story**: a readable biography for every person from their real
  events and memories (birth, partner, children, friends, losses, death).
- **Moments**: births, deaths, new couples, comings of age and
  discoveries pop up as cards ("Follow" / "Why?"); optional auto-slow at
  high speed so you don't miss them.
- **Why?** for deaths, from recorded data only (the village that day).
- *Done so far:* life logs (schema v14) — the durable record stories are
  told from.

### O2 — The Spirit (influence)
- **Open stories** panel: the band's unresolved threads (danger, hunger,
  a pregnancy, an explorer far away), generated from real state.
- Favour economy (earned from the band's faith), prayers generated from
  real needs, and a first set of omens: *Rain* (plants regrow faster for a
  day), *Plenty* (one grove bears fully), *Calm* (eases a quarrel), *Guide*
  (a sign that draws explorers to a place), *Warmth* (one cold night
  softened). Every intervention is a recorded input, so replay stays exact.

### O3 — The Island (discovery)
- Landmarks generated per seed under the fog (spring, cave, ancient
  stones, reef, high lookout, ruined camp…). Discovering one grants
  knowledge or a story fragment; knowledge changes what people can do
  (fire → cooking and warmth; fishing → a new food; tools → faster work).
- A "Discoveries" journal.

### O4 — Seasons that bite + atmosphere
- Winter scarcity and cold, ripening seasons, good and bad years
  (REALISM R2), with weather, snow, rain and night visuals and ambient
  sound.

### O5 — What-if timelines
- Rewind to any recorded moment, change one thing (an omen, a person's
  choice), run both timelines and compare where they diverge.

### O6 — Lives (bodies & realism)
- Sexes, pregnancy, nursing, illness and injury, age-shaped mortality,
  calibrated against forager data (REALISM R1).

### O7 — A complete game
- Title screen and onboarding, challenges ("Survive three bad winters",
  "Keep fire-making alive for five generations"), shareable seeds, the
  saga and epitaph screen.

## 6. Relationship to the realism plan

`REALISM_PLAN.md` stays the simulation backbone: R1 (bodies) feeds O6,
R2 (seasons) feeds O4, R3–R6 (food diversity, moving camps, skills,
society) follow after O7 as the island grows. Realism is kept where it
makes stories (a risky birth, a lost skill, a hard winter) and simplified
where it doesn't.

## 7. Rules that still hold

Deterministic, tick-based, plain-JSON simulation; the spirit's actions are
recorded inputs, so a world plus its inputs always replays identically;
the UI reads state and never invents data; old saves migrate; every
milestone ships with tests, browser QA and performance checks.
