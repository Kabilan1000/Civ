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
| ***The Nebula's Civilization*** (Korean webtoon / web novel) | A god who must earn power through believers; a prophet who speaks for the god; rival gods backing other peoples; a primitive people rising through ages; a story told in episodes | **Faith** is the spirit's currency, earned from believers; a **prophet** voices your omens; **rival spirits** guide neighbouring peoples (O8); the band rises through **ages**; each season becomes a **chronicle chapter**. Concepts only: none of its characters, names, races, world or plot |
| **Determinism (ours alone)** | Consequences you can test | **What-if timelines**: rewind, change one thing, compare histories side by side |

## 2a. Design decisions (agreed)

1. **Power is scarce but escalating.** At first the spirit can only send
   dreams and small signs; as faith grows, bigger acts unlock (rain,
   plenty, healing, eventually a miracle). Never direct commands.
2. **The prophet can misread — rarely, and always explained.** The more
   devoted the prophet, the truer their reading. Choosing and keeping a
   good prophet is part of the game.
3. **Rival spirits have personalities, not a forced race.** Generous,
   jealous or indifferent spirits guide neighbouring peoples; the
   contest is for belief, through contact, trade, marriage, conversion
   or conflict. Goals come from challenges; peaceful play stays valid.
4. **A one-screen opening frame.** "You were a nameless spirit until this
   band arrived and someone prayed." Then the world tells the rest.
5. **Hard but hopeful.** Losses are real and explained, rewind is always
   there, and the chronicle celebrates when the people pull through.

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

## 2c. The learning curve (rule for every milestone)

A new player should only need to understand one thing at a time, and the
game teaches by doing, never with a manual:
- **Simple view first.** New players see the map, the Spirit panel, the
  inspector and the event feed; history and land charts wait behind
  *Village details*.
- **First steps** that complete from what the player does (pace, follow,
  answer a prayer, read a story, raise a prophet).
- **Teach at the moment it matters:** one line on a moment's card the
  first time its kind appears; a card when a new power unlocks. Teaching
  cards are sticky so speed never hides them.
- **Powers unlock gradually** (omens by faith earned), so complexity grows
  with the player.
- Every new feature ships with how it is introduced: where the player
  first meets it, and the one line that explains it.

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

### O2 — Faith (the spirit, the prophet, the chronicle)
*Redesigned after the first playtest* ("prayers were way too much",
"confusing why", "idk if it did anything", "bored after unlocking"):
the tribe raises one petition at a time; the prophet emerges after two or
three answers and relays one personal prayer at a time; offers say what
they will do; every act shows its real result on the map and in numbers;
a plain "why" line for every person (schema v16). Then tribe goals
(schema v17): twelve milestones in four ages unlock omens and grant faith;
the spirit chooses a nature (Harvest, Healing, Harmony) that halves its
omens' cost; blessings strengthen a person and pass to their children.
Then, after a cold playtest and a design review by
separate agents ("every prayer is a quarrel", "faith piles up with nothing
to buy", "nothing dies"), schema v18: hard times (illness, dormant winters,
a bumper autumn; children never quarrel), the faith vessel, dilemma prayers,
petitions that wait 18 hours, goals reworked around them with hints, and a
guided start. A second round of agents (playtest 5/10, design review 5/10:
"Calm is the only verb", "faith never binds", "ages 3–4 wait on the
clock", "a winter famine wipes out an attentive tribe with no warning") led
to schema v19: urgent hunger and sickness petitions and a winter forecast;
quarrel prayers only for real grudges; tighter belief (faith is short on
10–30% of prayers); a prophet after three answers; dilemmas that cost the one
passed over; goals reworked so an age needs all but one (goals every 30–60
days to day 380 in headless runs); season tints; Dream only for the weary.
*Next:* the chronicle.
*Done:* belief, faith, prayers, five omens, the prophet, open stories, the
opening, prayer halos and prayer cards (schema v15). *Next:* the chronicle.
- **Opening:** the one-screen frame (§2a.4) when a new world begins.
- **Belief and faith:** every villager has a belief in the spirit;
  believers slowly generate **faith**, the spirit's only currency.
  Answered prayers raise belief; ignored ones let it fade (no penalty
  beyond that).
- **Prayers** arise from real needs (hunger, sickness, a lost child, a
  quarrel, a hard birth) and glow over the person praying.
- **Omens, unlocked by total faith:** first *Dream* (nudges one person's
  next choice) and *Sign* (marks a place to go), then *Rain* (plants
  regrow faster for a day), *Plenty* (one grove bears fully), *Calm*
  (eases a quarrel), *Healing*. Every intervention is a recorded input,
  so replay stays exact.
- **The prophet:** the most devoted adult; interprets omens (misreading
  rarely, explained), leads band decisions, and is succeeded when they
  die. Their life is the backbone of the story.
- **Open stories** panel: the band's unresolved threads (danger, hunger,
  a pregnancy, an explorer far away, an unanswered prayer), from real
  state.
- **Chronicle:** each season becomes a short titled chapter written from
  the real records (births, deaths, prayers answered, discoveries).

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

### O8 — Rival spirits
- Neighbouring bands on a larger map (with REALISM R3–R4), each guided by
  an AI spirit with a temperament (generous, jealous, indifferent).
- Peoples meet: trade, intermarriage, conversion of belief, disputes and
  conflict. Faith flows with belief across peoples.
- Challenges built on it ("Be the spirit of three peoples", "Outlast a
  jealous rival without war"); a people that dies out, or loses all
  belief, ends its spirit's run.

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
