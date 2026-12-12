# Lanterndeep

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/wdjanef/neon-lantern-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/wdjanef/neon-lantern-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

A first-person horror maze for make.fun's "Make the best maze game"
bounty, in hand-written WebGL with zero dependencies.

Rain-soaked dockyard walls, a flickering lantern, thunder overhead —
and a jiangshi ghost bride in a white dress, talisman peeling from her
forehead, hopping stiff-armed through the dark after you. Find every
brass key, then reach the glowing exit portal before she catches you
and lunges at your face. Four mazes, each larger, darker, and with
more of her; the longer a level runs, the faster and angrier she gets.

- WASD walk · mouse look (click to lock) · SHIFT sprint (stamina bar)
  · F cover the lantern (she hunts where the light died; walking
  betrays you by footstep, sprinting one-handed is impossible)
  · M map (hidden by default) · V first/third person · R restart
  · Esc settings (volume / sensitivity / quality / difficulty / view)
- HP blood bar and hearts drain in real time when her claws rake you;
  a catch tears off a third and drags you back to the start.
- Lightning silhouettes her — a black cut-out with burning eyes in the
  flash, where she really stands or standing where she should not be.
  And sometimes the lantern simply dies: a whisper in one ear, then
  the other, while your only counterplay is gone.
- She learns your stride: echo footsteps half a beat behind yours,
  bare wet footprints surfacing on the exact path you walked — and
  one more print behind you after you stop. The rain sometimes stops
  all at once; something cries inside the walls; and if the game
  tells you not to turn around, do not turn around.
- She also crawls: belly on the wet stone, hair dragging, face
  lifted to yours at ankle height. Looking down at her pulls her
  closer; eyes up and walk past her, and her nails only scrape
  your heels.
- She presses through walls if you stare, and hangs upside down
  over corridors with her hair falling toward your lantern —
  looking up is what lets her descend. Eyes on the stone, walk
  under her, and all she can do is brush your hair as you pass.
- Empty red embroidered shoes walk toward you, but only in your
  lantern light and only while you watch them. Cover the lantern
  or look away to freeze them; cover it and back away and they
  lose you. Let them reach your feet and she is behind you.
- Sometimes she simply stands at the end of your corridor and does
  not move. Your lantern dies, and dies, and dies — and every time
  the flame catches she is a whole stride closer, still not moving.
  Cover the lantern with your own hand to hold her, or break her
  line of sight. The third relight is the one you will remember.
- She also crosses the flooded corridors invisible, and only the
  water betrays her: one ripple ring per step, walking the real
  corridor toward the cell you were standing in. Running straight
  back does not save you — she rises where you stood. Leave that
  spot sideways, early and far, or the last ring opens at your feet.
- A funeral paper effigy stands in the corridor with the back of
  her painted head to you. Stare at her and the head cannot turn;
  look away, cover the lantern, or run blind and the paper creaks
  around — once the face is toward you she hops one stiff step
  closer. Back away while watching her, or break her line of
  sight far enough, and the rain folds her.
- Procedural mazes, textures, geometry, rain, lightning and sound —
  all generated in code, no assets, no network. Serve `game/` over
  HTTP and open it in a browser.
- `node main.ts` hands the entry in (writes game/, screenshots/ and
  dossier.json to /output, or MAKEFUN_OUTPUT_DIR locally).
