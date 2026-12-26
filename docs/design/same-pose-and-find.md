# Same pose, Drift and a simpler Find

**Tabled 2026-12-26. Nothing here is built.** A brainstorm for one surprising, indispensable
feature, and a trial of the idea that came out of it. `ARCHITECTURE.md` stays the source of truth;
nothing here is a decision until it is recorded there.

## Where it stands

- Matching by pose was tried on real frames. It did not clearly beat the look match the app
  already has, so it is not to be built as it stands.
- The trial started from random frames, some too odd for anyone to choose. The owner's answer:
  leave it to the person to ask for similar poses when there is a strong pose to match.
- **To resume:** run round two (below), or drop pose and take up the Find menu and Drift, which do
  not depend on it.

## The trial

700 random cellar videos, their existing sprite tiles only, no originals read. Every second tile
(29,548) went through RTMO-m, a body-keypoint model (17 joints, several people at once). Twenty
random starting frames, five results from each of four methods, rows shuffled, judged blind by the
owner: "is this the same pose?" Mirror images counted.

| method                                       | same pose | best match right | at least one right |
| -------------------------------------------- | --------- | ---------------- | ------------------ |
| Pose, same place in the frame                | 31/100    | 6/20             | 9/20               |
| Pose, limb angles only                       | 26/100    | 8/20             | 10/20              |
| Today's look match (§5e vectors)             | 20/100    | 6/20             | 12/20              |
| Color layout (4×4 grid, as §10h's tileprint) | 4/100     | 0/20             | 4/20               |

- **Not a clear win.** With twenty starts, 31 against 20 could be chance.
- **The misses were not predictable.** Ten measurements (joints seen, confidence, body size, people
  in frame, match score and others) showed no clear link to the hits. The app cannot know when to
  offer it.
- **Agreement may help.** Videos both pose methods picked were right 6 times in 9; videos only one
  picked, 46 in 182. A small number, found after the fact.
- **Look and pose find different videos.** Limb angles and look shared one result in the whole
  trial. Both pose methods found nothing for 8 starts; look found something for 5 of those.
- **Coverage:** 668 of 700 videos, and 60% of tiles, have a body that can be compared.
- **Steadiness is weak.** Mirrored and shrunk to 70%, a frame found its original first 54% of the
  time and in the top five 68%.
- **Cost, estimated for ~8,300 videos:** about 26 hours at one thread on the NAS, or about 50
  minutes on the desktop's RTX 3070. Four tiles to a model pass read as many bodies as one, four
  times faster; nine to a pass lost some.

## Round two, if resumed

The owner chooses about 20 starting frames. Two blind rows: both pose methods ranked together,
against today's look match. **The bar, set beforehand:** at least 40 of 100 right, and at least 15
more than look. Otherwise pose is dropped.

If it passes, Same pose is an entry under Find that opens an ordinary Library set. A stick figure
to drag into position was suggested as a later addition.

## A simpler Find (proposed, not agreed)

Find mixes what to match with what to do about it. Splitting them:

1. **Match on:** Look or Face; Pose if it earns its place. Color was proposed for it too, and did
   badly in the trial at finding poses; it was not tested for anything else.
2. **Then:** see them all (a Library set), or Drift.

**Drift** is the sit-back half: play a few seconds, cut to the closest match in another video, carry
on. A key stays with one; the run can be kept as a reel. Closest frame becomes one step of it, Who
is this? becomes Face, and Neighbourhood stays as the map.

**Conflict to settle first:** §5e "Ruled out, and why" turns down a separate playing mode for
wandering by similarity. The suggestion was to run Drift inside the Tasting's player.

## The other ideas

- **The one I'm thinking of:** find a half-remembered video by repeatedly tapping the closest of
  eight frames. Answers shift the odds, so one wrong tap loses nothing. This was the first pick.
  Test: ten videos the owner has in mind, at least seven found in about ten taps.
- **Same shoot:** link files from one sitting by room, light, clothes and faces, and offer one's
  name to the rest. Near-certain pairs only; automatic piles by look failed (§5e).
- **Dominoes:** one review question at a time, always the one whose answer settles the most.
- **Taken apart:** show which owned file each stretch of a compilation came from. §5e "Deferred"
  has the matching half.
- **The endless cut:** a film whose every cut lands on a matching pose, shape or color. Sprite tiles
  are often seconds apart, so a clean cut needs a closer look at the frames around it. Outlines
  from a cut-out model, lines and edges, and motion were suggested as signals and not tried.

## Trial files

`.dev/pose-trial/` (git-ignored, one PC only) holds the scripts, model, poses, blind page and marks,
and **copies of private library pictures** in `sheets/` and `same-pose-blind.html`. Those stay local
and are never published. Delete the folder if this is dropped.
