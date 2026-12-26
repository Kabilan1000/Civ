# Rival tribes (V2 phase 2) — design

Status: stage 1 built; all three stages built. Turned tribes keep their own camp (merging camps would need several camps per tribe); rival prayers to your prophet are still open. This note is the plan; `docs/ARCHITECTURE.md`
describes only what is built.

## The idea

Big worlds hold other tribes. They live by the same rules as yours —
gather, build, love, quarrel, grow old — but they follow their own silent
gods and never pray to you. Your spirit cannot command anyone, so it wins
other tribes the only way it can: with miracles they **see**. Heal their
sick, make their bushes bear, bless their children; belief in you spreads
from witness to witness. When a rival tribe's belief in you is strong
enough, it **turns to you** and joins your people. No war; the win is
faith.

## Stages (each with tests, a browser check and a playtest)

1. **They live.** Rival camps placed far from yours on large worlds; their
   own stores, homes, map knowledge, births and deaths; drawn in their own
   colour, hidden by your fog until your explorers find them
   ("Your people found the Reed tribe"). They never pray, and none of your
   goals or numbers count them.
2. **Borders.** Territory = land nearer one tribe's buildings than any
   other's (derived each dawn, never stored), tinted on the map. Foraging
   on foreign land is disliked; people of different tribes meet, befriend,
   quarrel at the edges and can pair up (the newcomer moves in).
3. **Turning to you.** Omens cast on, or seen by, rival people raise their
   belief in you (witness radius). A tribe whose average belief passes a
   threshold joins: its people, stores and homes become yours, with a
   moment card and a goal. Rival tribes may also send their own sick to
   your prophet.

## Data (stage 1, schema 27)

- `WorldConfig.rivals` (0–3, default 0 — every existing world and test is
  unchanged). The app starts Large worlds with 2 rivals, Huge with 3.
- `Citizen.tribe`, `Structure.tribe`: 0 = yours, 1… = a rival.
- `WorldState.tribes`: the rival tribes only, by id: `{ id, name, stockpile,
  discovered, met }`. Your tribe keeps the top-level `stockpile`,
  `map.discovered` (with returning fog) and `spirit`, so no existing code path
  for tribe 0 changes.
- Helpers: `stockOf`, `knownOf`, `getCampfire(state, tribe)`,
  `getOpenSite(state, tribe)`, `baseWalkMask(state, tribe)`.
- Conservation counts every tribe's stores.
- Rival camps are chosen from a separate RNG stream after your world is
  made: reachable from your camp by land, at least `RIVAL_MIN_DISTANCE` away
  and as far from every other camp as possible (ties by tile index).
