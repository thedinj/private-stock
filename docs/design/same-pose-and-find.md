# Same pose, Find and leap

**Built 2026-12-28**, all four steps below, after three blind rounds. The `pose` stage is still
working through the library. A brainstorm for one surprising, indispensable
feature, and a trial of the idea that came out of it. `ARCHITECTURE.md` stays the source of truth;
nothing here is a decision until it is recorded there.

## Where it stands

- Round one did not clearly beat the look match the app already has. Round two, on frames the
  owner chose, did (below): pose has earned a place in Find.
- The trial started from random frames, some too odd for anyone to choose. The owner's answer:
  leave it to the person to ask for similar poses when there is a strong pose to match.
- **Next:** nothing here. The first pass of a look on its own could be better (`ARCHITECTURE.md` §5e).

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

## Round two (judged 2026-12-28)

The owner chooses about 20 starting frames. Two blind rows: both pose methods ranked together,
against today's look match. **The bar, set beforehand:** at least 40 of 100 right, and at least 15
more than look. Otherwise pose is dropped.

**Passed: pose 70 of 100, look 50 of 100.** Same 700 videos; look shown at the tile it really
matched, which round one did not do.

| method            | same pose | best match right | at least one right |
| ----------------- | --------- | ---------------- | ------------------ |
| Pose (both fused) | 70/100    | 12/20            | 19/20              |
| Today's look      | 50/100    | 11/20            | 17/20              |

- **Not beyond doubt:** pose did better on 11 starts, look on 5, 4 tied; a gap this size would turn
  up by chance about 8 times in 100.
- **The first match is no better than look's**, which matters for a one-press jump. Pose's gain is
  further down the five.
- **They find different videos:** of 193 picked, 7 were picked by both (6 of them right).

A stick figure to drag into position was suggested as a later addition.

## Find and leap (agreed 2026-12-28)

Replaces the earlier sketch of a simpler Find, whose sit-back half was called Drift. Chosen over
two rounds of clickable mockups (2026-12-28). One set of checks, used two ways:

- **Find**, the deliberate way: a tray of matches measured from one pinned frame.
- **Leap** (`c`), the drifting way: straight to the closest match for whatever is on screen.

It replaces all four entries of today's Find menu. More like this becomes the tray, Closest frame
becomes Leap, Who is this? becomes a tab of the tray, and Neighbourhood goes.

### The checks

| check  | states                        | what it does                                                |
| ------ | ----------------------------- | ----------------------------------------------------------- |
| Look   | on, off                       | §5e's vectors, as today                                     |
| Pose   | on, off                       | the chosen person's pose; mirror images count               |
| Person | Anyone, Same: name, Not: name | a condition, not a score: which items may be offered at all |

- **Look and Pose together** rank each candidate by both and favor one that does well on each, so a
  perfect look cannot carry a wrong pose. Both are judged at the same moment of the candidate, never
  a look from one minute and a pose from another.
- **Person reads performer tags**, never faces, so it works for everyone. Same means sharing the
  item's performer; an item with several offers each by name, since tags do not say which body is
  whose. Not leaves out untagged items, which cannot be promised to be somebody else.
- **Person alone** is ordered by look. **Nothing checked** says so, and does not leap.
- **A check that cannot be used is left out and said so**: "No clear pose there, so it used Look."
- **The checks are remembered** per person and room. They show only in the tray; a leap names what
  it used. Shared keywords are not a check: what people tag is too uneven.

### The tray

- **Find** and **Leap** are on the row under the video, where Find is now, with **Back** and its
  count beside them after a leap. `i` opens and closes the tray.
- **Shaped like the contact sheet**: from the right, 520px, or from the bottom over 60% of an
  upright phone. It stays open while matches are tried, until ✕, Esc or `i`.
- **The page moves over** for it instead of being covered. The contact sheet changes to match, and
  opening either closes the other.
- **The frame is pinned** as the tray opens. Pressing a match plays it there and leaves the grid
  alone; "Use the frame on screen" pins the new one.
- **Several people**: their outlines are on the pinned picture and pressing one chooses. The mockup
  drew them on the video, but stored poses belong to a stored frame, which may be a second or two
  from the one on screen.
- **Open all in the Library** makes the matches an ordinary set, as More like this does now.

### Leap

- **Measured from the frame on screen**, and starts exactly on the matching frame. The frame it came
  from shows in a corner for two seconds.
- **`c` again within five seconds** gives the next best match for the _same_ frame: the first match
  is wrong about four times in ten. After that it measures from the new one.
- **`Shift+C`, or Back, returns** to the frame leaped from, one leap at a time.
- **Never the same video twice in a run**, nor a copy of one (§10). Same kind only, as today.
- **Several people**: the most prominent, then whoever matched.
- **The set is unchanged**: `n` and `p` carry on from where the leaping began (§14h's carrying, as
  Closest frame does now).
- **In full screen** the row is not painted. `c` and `i` work; for a phone, Find and Leap also go in
  the player bar's ⋯, which carries the rating and the bin for the same reason.

### Who is this?

The tray's second tab, for administrators, on the pinned frame. It keeps everything §5f gives it:
the read of the exact frame, the hundred faces, naming, the undo, and its place in the address so
that Back returns to it. While the tab is showing it still has the page's keys. New: once somebody is
named, the tray turns to Matches with Person on Same. Where else it is asked from (reviews, an
uploaded picture) does not change.

### How pose is read

- **A `pose` stage in the worker**, beside `embed`, reading the sprite sheets that already exist.
  RTMO-m, 86 MB, four tiles to a pass. It runs only in rooms that embed.
- **Every tile, not every second one.** Tiles are 6 seconds apart in the median video, so the
  trial's half would often match a pose already gone.
- **On the NAS, not the desktop helper.** About 54 hours of one core for the library (0.58 s a pass
  measured on the desktop, times §5e's 1.9), some 23 seconds a new video. The helper would do the
  first pass in under two hours, but it needs a second runtime and a way to send it sprites, and new
  videos would wait for the night. The pass gives way to people using the app like any other.
- **Kept in memory to search**: about 580,000 bodies, 32 MB. A search of 500,000 took 0.1 s on the
  desktop, on made-up data; the NAS is not measured. It goes off the request thread, or in steps
  (§20).
- **Look is read in full only for the best twenty**, as Closest frame does, so a leap costs the
  disks no more than today.

### Order of work

1. **(Built 2026-12-28.) Find and Leap with Look and Person**, and Who is this? in the tray. The contact sheet moves
   over. Closest frame, Neighbourhood, their routes and their code are removed. Useful by itself.
2. **(Built 2026-12-28.) The `pose` stage**, left to work through the library.
3. **(Done 2026-12-28.) Try Look and Pose together**: a short blind round on the trial's videos,
   against each alone. Twelve frames the owner chose, five from each, asked "would you be glad to
   get this?" Set beforehand: both start checked unless together is more than 3 behind.

    | order    | glad to get | first one | at least one |
    | -------- | ----------- | --------- | ------------ |
    | together | 41 of 60    | 8 of 12   | 12 of 12     |
    | pose     | 37 of 60    | 10 of 12  | 11 of 12     |
    | look     | 27 of 60    | 7 of 12   | 12 of 12     |

    So both start checked. Together and pose are too close to tell apart on twelve frames.

4. **(Built 2026-12-28.) The Pose check**, from 700 items read. An unread video says "Pose not read yet".

ARCHITECTURE.md changes with each step: §5e "The jump and the neighbourhood", §5f, §14's keys and
layout, and §7b for the stage. §5e's ruling against a separate playing mode stands: all of this
happens in the ordinary viewer.

### Settled by the owner (2026-12-28)

1. The NAS reads the poses, over some days.
2. Someone else leaves out untagged items: most videos that can have a performer have one.
3. Neighbourhood goes in step 1, before Pose arrives.

### As built differently

- **Look is read in full for the best twenty by a brief look kept with each body**, not by the
  representatives a look on its own goes by, which missed half of the best.
- **"Matches by look in the Library"** while Pose is on: the library cannot order by pose.
- **Whose pose is a place in the frame**, so it carries over from one moment to the next.
- **"Someone else"**, not "Not: name": the item's performers are named on the chips beside it.
- **The checks are kept per device and room**, as the playback preferences are.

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
