# game-v5-impl-web

An Implementation of the Game v5 specifications in TypeScript: a headless engine, a terminal CLI, and a web UI. Both
interfaces are adapters over the same engine API and implement no gameplay rule.

The specifications are in the sibling directory `../game-v5`. The GDR files in `content/` are a copy of its
`content/` directory, without its Cut content. The Soundtrack in `assets/music/tracks/` is an unchanged copy of its
`assets/music/tracks/` directory, and the web UI plays it. The Sound set in `assets/sounds/` is an unchanged copy of
the sound files of its `assets/sounds/` directory, and the web UI plays each Sound in answer to the Player's clicks.
The Background artwork in `assets/images/` is an unchanged copy of the images of its `assets/images/` directory, and
the web UI shows each image behind the Detail view its BackgroundArtwork GDR names. The globe in `src/web/globe/` and
`public/globe/` is an unchanged copy of the code and the maps of its `lib/globe/` directory, and `LICENSE` is a copy
of its license.

`npm run sync:spec` mirrors every one of these copies from a commit of the Spec repo, `origin/main` of `../game-v5`
unless `--rev` and `--from` name another: it adds, replaces, and deletes files until each copy equals its original,
and with `--check` it only reports the differences. The copies are never edited by hand. Each commit that follows the
specifications names the Spec repo commit it follows in a `Spec: <full hash>` trailer of its message; the script
prints that line. Where the specifications are silent, the code decides, and no file records such a choice.

## Running it

Node 26.13.1 with its bundled npm is required; `.node-version` and the `engines` field pin it.

```sh
npm install
npm run check          # the quick check: GDR build, format, lint, type check, unused code, unit and property tests
npm run check:full     # the full check: the quick check, the tests at their large size, and the Playwright tests
npm run fix            # format and apply the lint fixes
npm run sync:spec      # mirror the copies from the Spec repo; add -- --check to only report the differences
npm run web:dev        # the web UI at http://localhost:5175
npm run cli            # the terminal CLI; type help
npm run cli -- --json  # the terminal CLI with one line of JSON per result, for scripts and LLM players
npm run test:browser   # Playwright tests of the web UI; first run: npx playwright install chromium
node scripts/measure.ts        # Campaign save size and Advance turn time
```

## What is played for the Game designer

Whatever is played for the Game designer is kept in one folder, as TREC describes: in
`~/OneDrive/personal/projects/ufo_game/tactical_recordings`, or in the one that the environment variable
`GAME_V5_RECORDINGS` names. The commands below write and read there. `npm run web:dev` and `npm run web:preview` give the
same folder to the game that is opened at `localhost`, so that nobody has to choose it there; the published page asks for
it once.

```sh
npm run autopilot:run -- --why "<what for>"        # whole Campaigns, as the Autopilot simulator plays them, for its list
npm run autopilot:read                             # the runs and What-ifs of the folder; name one to read it, e.g. k3f9-7/12
npm run ai:flag                                    # the Tactical recordings of the folder, and their Flags
npm run ai:test -- --mode turnBased                # a Test run of the Tactical AI; name a kept one to read it, e.g. t-k3f9
npm run rating:compare                             # the newest Match-up run; name another to read it, e.g. m-k3f9
```

Its folder `variants` holds the [Variants](#variants) that the simulators and the commands offer by their names.

A command that plays the game many times waits until the one before it is done, and says for which one it waits; see
`scripts/one-at-a-time.ts`.

## Variants

A Variant is the game with some of its values changed, or with a Cheat, as VARIANT describes. Every simulator of the Main
menu offers the same list of them, and every command that plays the game takes one with `--variant`: by its name, where the
folder above holds it as `variants/<name>.yaml`, or by a path that ends with `.yaml`. The game itself stays as it is. To
try another value for the sake of the balance needs the approval of the Game designer first, as BALANCE says.

```yaml
variant: bolder-teams # the file has the same name
why: Whether lower Least odds win more Campaigns
values: # only what is changed, by the names that it has in the files of content/
  basic_autopilot_ai: # the Tuning parameters of the Basic Autopilot AI
    least_odds: 60
  weapons.basic_pistol: # content/combat/weapons.yaml, the GDR whose id is basic_pistol
    price: 8
  tactical_combat_parameters: # a file that holds a single GDR
    phase_time: 450
  mission_site_archetypes.raid_outpost: # one Elite in place of its Soldiers
    enemies: { soldier: null, elite: 1 }
  faction_operation_levels.operation_level_5: # without this property, which it may lack
    min_turns_between: null
  tactical_ai.weigh: # numbers of the Tactical AI that are in no GDR; its numbers.ts leads to them
    way: 0.3
```

A Cheat settles what the game leaves open. Either of the two may stand in a file without any `values`, or beside them.

```yaml
variant: seventy-percent
cheats:
  always_hit: agents # or enemies: every shot of this side hits
  missions_by_dice: # dice decide every Mission of a Campaign, so nobody fights
    won: 70 # so many percent of the Missions
    enemies_left: 60 # so many percent of their Health the Enemies of a Lost Mission keep; all of it without this
    losses: # how the Agents fare; without this nothing happens to them
      wiped_of_lost: 30 # so many percent of the Lost Missions end Wiped, and the others Retreated
      won: # so many percent of the Agents are dead, Incapacitated, or hurt, and the last two lose so much of their Health
        dead: 5
        incapacitated: 10
        hurt: 20
        health_lost_incapacitated: 90
        health_lost_hurt: 40
        exhaustion: 8 # points that everybody gains
        rounds_used: 30 # percent of those carried
        explosives_used: 40
      retreated: # with the same eight values
      wiped: # and these with them too
```

## Benchmarks

Each run of a benchmark of a Tactical combat is saved as a Benchmark record, as PERF describes, outside this repository:
in `~/OneDrive/personal/projects/ufo_game/performance_traces`, or in the folder that `--store` or the environment
variable `GAME_V5_PERF_STORE` names. `scripts/perf-records.ts` says what a record holds.

```sh
npm run perf:tactical                              # the times of the Tactical combat benchmark
npm run perf:tactical -- --profile --rounds 3      # also where the time goes: spans, functions, slowest Time Units
npm run perf:tactical -- --parallel                # only the hash of each end state, in seconds; saves no record
npm run perf:versus -- --code <folder>             # the large fight by the code here and in another folder, by turns
npm run perf:browser -- --map large_100_suburb     # the frames of the Combat simulator in a browser
npm run perf:runs                                  # the saved runs; --compare <run> <run> compares two
npm run perf:report                                # the newest profiled run as a page of HTML
```

## Deployment

Each push to `main` runs `.github/workflows/deploy-pages.yml`, which runs `npm run web:build` and deploys `dist/` to
GitHub Pages at https://konrad-jamrozik.github.io/game-v5-impl-web/. It runs no check, so run `npm run check` before
every push. `.github/workflows/daily-check.yml` runs `npm run check:full` once a day on a clean machine and deploys
nothing. The Vite `base` is `./`, so the build runs under any path.

## Layout

Each layer imports only from the layers before it; the lint rules in `vite.config.ts` and
`tests/architecture.test.ts` enforce it. The toolchain is Vite+ (`vp`): Oxfmt formats, Oxlint lints with the
type-aware rules, Vitest tests, and Vite builds, all configured in `vite.config.ts`.

| Folder           | Holds                                                                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/kernel`     | Exact rational numbers, the seeded random generator, identifiers, value helpers.                                                                    |
| `src/gdr`        | GDR Types, validation of every GDR rule, and the catalog generated from `content/` at build time.                                                   |
| `src/engine`     | Foundation in `session`, `timeline`, `saves`; Mechanics in `mechanics`, `turn`, `actions`, `views`.                                                 |
| `src/ai`         | Autopilot AIs. They import only `engine/player-api.ts`, so they can see only Player API.                                                            |
| `src/simulators` | What plays the game many times and what is kept of it, for the simulators and for the commands of `scripts` alike. It reads no browser and no file. |
| `src/cli`        | The terminal CLI and Game storage as JSON files.                                                                                                    |
| `src/web`        | The web UI and Game storage in IndexedDB.                                                                                                           |

`src/engine/index.ts` is the engine API: `session`, `player`, and `developer`. Every operation returns a result that
is a value or an error with a code and a message; a failed operation changes nothing.

Each World state is an immutable value. An action produces the next World state with Immer, the Timeline keeps
the World states of the current Turn with its Timeline pointer, and a Campaign save stores the Turn-start state,
the Timeline entries, the Timeline pointer, and the Campaign configuration in force, and loading replays the entries.

## Tests

- `tests/mechanics` and `tests/foundation` turn the acceptance examples of each specification into tests, named by
  the abbreviation of the specification, e.g. `COMBAT` or `TLINE`.
- `tests/engine/campaign.test.ts` plays whole Campaigns through Player API: a scripted Victory and Defeat,
  Campaigns of the Basic Autopilot AI within the limits of CTEST, Determinism, undo and redo as a property, and the Information boundary.
- `tests/cli` and `tests/web` cover the two storage layouts and the CLI.
- `e2e/web.spec.ts` plays the same Campaign through the engine API, the CLI, and the web UI in a browser, and
  requires the full Campaign state to be equal.
- `e2e/layout.spec.ts` walks every screen in the Reference window of Visual Design, 1408 × 784, and fails when any
  region scrolls sideways or a heading, label, or button wraps onto a second line. It also turns the Screen limit on
  in a window of 1920 × 1080 and requires every screen to be drawn at 1408 × 784, centred.

## The web UI

The web UI follows Graphical User Interface, and the code settles what that leaves open. It looks as Visual Design
states: the Field HUD direction, with its Design tokens in `src/web/styles.css` and its three typefaces loaded from
Google Fonts, in a dark theme only.

- **Main menu.** The Campaign saves grouped by Campaign, with a Load and a Delete button on each Campaign save and a
  Delete Campaign button on each Campaign, every deletion confirmed first; New-Campaign setup with the preset, its
  values and Preset edits, and an optional Campaign seed; and the Global configuration settings, e.g. the Autosave
  limit, or the Screen limit, which draws every screen at 1408 × 784, centred in a larger window.
- **Status bar.** Turn, money, funding, projected income and upkeep, Agents against the Agent cap, a Panic meter,
  each Faction with its Faction activity level, and the buttons Undo, Redo, earlier and later Autosave, Save, Main
  menu, and Advance turn.
- **Globe stage.** The rest of the screen, left of the Side panel: a rotating Earth that the Player can drag and zoom,
  copied unchanged from the Spec repo's `lib/globe/`. Its buttons at the bottom left stop and start its
  rotation, show its clouds in full, at half opacity, or not at all, and set the day and night speed to 1×, 2×, 4×, or
  stopped. It loads on first show, stops drawing while a Detail view covers it, and shows a message in its place
  without WebGL 2. Its imagery is credited under [Credits](#credits), not in the game.
- **Side panel.** On the right, 272 px wide: the navigation, with a button for every Detail view under the name of
  its group; the compact Situation panel, which takes the height that is left, in which each item is one line, or two when its name
  is long, e.g. an Active Investigation with its Progress circle and Completion estimate, and opens its Detail view;
  and a footer with the Autopilot controls, collapsed to one row until expanded, and the Music control, which
  collapses to its Track title.
- **Detail views.** One at a time, opened and closed from the Side panel or with `Esc`:
  - Operations: Missions (Mission sites with their Enemies, Consequences, and Combat map from above, and the Deploy table,
    in which a team is picked and equipped), Leads (the Discovered Leads in groups, the selected Lead with its Progress
    bar, and its Investigation's team), and Agents (over the whole screen: the Agent table and the Equip table, each also
    as a grid, with Hire, the Assignment buttons, Dismiss, the pickers for equipment, each Agent's details, and the Memorial).
  - Base: Storage (the Items and Ammo the agency owns, and selling them), Upgrades (one card per Upgrade with what one
    more purchase changes), and Acquisitions (buying Items and Ammo).
  - Records: Turn report (what the last Advance turn did, with each Tactical combat report and a link to watch the Tactical
    combat), History (the Turn by Turn table, whose Missions link to their Mission sites), Charts (Panic, money, Serving
    Agents, and funding), and Compendium (the Player-visible Guide, Mechanics, and Subject articles by category, with a
    search field, links between articles, a Data sheet for each subject, and a page for each Attribute).
- **Autopilot controls.** Choose an Autopilot AI and engage it for One action or This Turn's actions, neither of which
  advances the Turn, or for a number of Turns; show its progress and a Stop button, and, when the engagement ends, a
  line that says why, until Autopilot is engaged again or the World state changes.
- **Developer drawer.** Enables Dev mode, adds money or Agents, sets a random outcome override, and shows the full
  Campaign state.

A button is enabled only when `getAvailableActions()` or `previewDeployment()` says the action is available, and a
disabled button shows the engine's reason as its tooltip. Every error message shown is the engine's own. The UI
reads the engine through one store that caches the query results of one revision, so every part of the screen shows
the same World state.

After a reload the web UI continues the Campaign from its Current Autosave, including its Undone actions.

Keyboard shortcuts: `N` Advance turn, `U` and `R` undo and redo, `1` to `9` and then `0` open or close a Detail view
in the order of the navigation, `Esc` close
it, `H` hire, `S`, `C`, `T` assign the Agents selected in the Agents view, `A` select every Agent that can be
assigned, `` ` `` open the Developer drawer, `?` list the shortcuts.

## Screenshots

`npm run screens:capture` builds and serves the game as the browser tests do, plays one fixed scripted Campaign
through the web UI in Chromium, and writes one PNG per screen and state, e.g. `main-menu.png` or
`missions-view-concluded.png`, to the Spec repo's `docs/images/screens/`, which the screen specifications show. The
option `--out <dir>` writes them elsewhere. The script removes the PNG files there that it no longer writes. It takes
about a minute, writes outside this repository, and is neither a test nor part of `npm run check`.

The pictures are generated: never edit one by hand, and run the script again whenever the UI changes. When a picture
and the game disagree, the game is right. The script keeps them deterministic, so two runs write the same files: a
fixed window, that of Visual Design for the kind of screen, i.e. 1408 × 784 for the game and 2698 × 1022 for a
simulator, a fixed clock and fixed random values in the page, reduced motion, which keeps the globe
still, no CSS animations or transitions, and every font and image loaded before each picture. The Campaign starts from
the `showcase` preset, whose Prologue hands it over already under way, e.g. with an Agent Killed for the Memorial.

## Pictures of Combat maps

`npm run maps:pictures -- <file>... --out <dir>` draws Combat maps as the Map view does and writes pictures of them to a
folder, from any side and with or without the roofs. Whoever draws a Combat map, e.g. with `npm run maps:make` of the
Spec repo, looks at it this way before it is published. It reads the files named, so a Combat map need not be in
`content/` yet, but its Pieces must be. The comment at the top of the script explains its options.

```sh
npm run maps:pictures -- content/tactical-combat/combat_maps/motel.yaml --out <dir> --views 'se,sw!'
npm run maps:pictures -- content/tactical-combat/combat_maps/temple.yaml --out <dir> --at 50,30 --span 30
```

## Tactical AI tests

`npm run ai:test -- --mode turnBased` judges the Tactical AI as Tactical AI Tests in the Spec repo describes.
The Test suite screen of the game, at the address `?tactical-ai-tests`, plays the same fights with the same code and
shows each of them. The report of a test that is not passed ends with the address of a fight that went wrong.
A whole Test run is kept in the folder of
[What is played for the Game designer](#what-is-played-for-the-game-designer) under a name, whoever made it. The screen shows
it at `?tactical-ai-tests&run=t-k3f9`, and `npm run ai:test -- t-k3f9` tells of it again without playing it.
`npm run ai:test:draw` draws every test for that specification: it writes the page
`tactical-ai-tests.html` and the picture `images/tactical-ai-tests.svg` to the Spec repo's `docs/`, or to the
folder that `--out <dir>` names. Run it again whenever a test, a Normal map, or a limit of Nonsense changes, and
never edit what it writes by hand.

A run of `ai:test` judges, and these commands help between two such runs. Working on the Tactical AI, in the same
specification, says which of them to use when, and the comment at the top of each script explains its options.

```sh
npm run ai:compare -- --mode simultaneous --tiers 1-4 --variant shorter-ways  # how likely each version passes
npm run ai:film -- --test meeting --seed 3 --out meeting.png                  # one fight as a strip of pictures
npm run ai:look -- --test two_rooms --seed 7 --from 0 --to 12                 # every decision in one fight
npm run ai:look -- "<link>"                                                   # the same by a link of the Test suite screen
npm run ai:same -- --code <folder> --seeds 4                                  # which fights go otherwise than there
npm run ai:flag -- 1                                                          # what happened at the newest Flag
```

A Flag is a moment of a fight that the Game designer marked with `F9` on the Combat simulator, the Tactics simulator,
or the Test suite screen. The game writes every Tactical recording, with its Flags, into the folder that they chose in
the Simulators dialog of the Main menu. `npm run ai:flag` without anything else lists them. It looks for them in
`~/OneDrive/personal/projects/ufo_game/tactical_recordings`, or in the folder that `GAME_V5_RECORDINGS` or
`--folder <folder>` names. With `--cut-out` it writes the moment as the draft of a Tactical AI test, and with `--fight`
it also says what comes of that draft on the seeds of a Test run.

## Whole Campaigns by Autopilot

The Autopilot simulator of the Main menu plays whole Campaigns with Autopilot, up to 500 in one launch, sums them up, and
fights any Combat of them again as a What-if. `npm run autopilot:run` launches Autopilot runs as well, by the same code,
so that the same seed gives the same run in both. Both keep them in `autopilot_runs` in the folder that is named under
[What is played for the Game designer](#what-is-played-for-the-game-designer), and each finds there what the other
played. `npm run autopilot:read` tells it in text, by the names and the addresses that the game gives.

```sh
npm run autopilot:run -- --why "<what for>" --runs 12 --seed one            # 12 Campaigns, their Missions settled quickly
npm run autopilot:run -- --why "<what for>" --combats tactical --turns 100  # one with Tactical combats, for 100 Turns
npm run autopilot:run -- --why "<what for>" --combats tactical --variant bolder-teams   # with a Variant in place of the game
npm run balance:limits                              # what the game allows at all: its Limit cases, as BPASS lists them
npm run autopilot:read                              # what the folder holds
npm run autopilot:read -- k3f9                      # a launch: its runs all together, and one by one
npm run autopilot:read -- k3f9 m2x1                 # two launches beside each other
npm run autopilot:read -- k3f9-7 --turns            # an Autopilot run: its stats at the end, its Combats, and its Turns
npm run autopilot:read -- k3f9-7/12 --log           # its twelfth Combat, blow by blow
npm run autopilot:read -- p2w8                      # a What-if: how far its Combats differ, and in what
npm run ai:flag -- p2w8/T7@57.5 --who agents-1      # who stood where in its seventh Tactical combat at 57.5 TU
```

The odds by which a Mission is settled quickly know nothing of a Variant that changes what happens in a fight, e.g. the
damage of a Weapon. So its Campaigns are only played with Tactical combats, unless the Variant brings numbers of its own for
the Odds model.

Whatever measures or tunes the balance needs the approval of the Game designer first, as BALANCE says.
[Run a study](https://github.com/konrad-jamrozik/game-v5/blob/main/.claude/skills/run-a-study.md) in the Spec repo says
how a question is answered with these commands. `--json` gives what a file of the folder holds, for a script that computes
with it.

## The Campaign estimator

`npm run balance:estimate` tells how a Campaign goes on average: at some Turns, how many Agents the Agency has, how good
they are, what they carry, and for how many of the Missions that is enough. It is worked out from the values of the game
and from what is assumed of the Player, and plays nothing, so it needs no approval. The tab "Campaign" of the Values
screen shows the same as lines, which move as soon as a value is changed. The Spec repo says
[how far to trust it](https://github.com/konrad-jamrozik/game-v5/blob/main/docs/specs/design/ui/campaign-estimator.md).

```sh
npm run balance:estimate                                             # a Player who wins 90% of their Missions
npm run balance:estimate -- --won 70,80,90 --turns 200               # three Players, for 200 Turns
npm run balance:estimate -- --assume team=40,margin=100              # with fewer Agents on each Mission, and bolder
npm run balance:estimate -- --variant lasers-cost-more               # with the values of a Variant, beside the game
```

## Fights of Missions

`npm run missions:fight` fights the Tactical combats of Missions many times over with made-up teams, headless and side by
side, and tells how they end: how many are Won, how long they take, and whom each side loses. So one sees what a team can
take on, and whether a Mission site is as hard as its Combat rating says. The comment at the top of the script explains
its options.

```sh
npm run missions:fight -- --sites raid_safehouse --agents 8,12 --missions 0,5 --weapon rifle   # teams of 8 and of 12
npm run missions:fight -- --rating 80,120                                                      # every kind of Mission site
npm run missions:fight -- --rating 80,120 --quick --seeds 1000                                 # by Quick combats, in seconds
```

## Odds samples

The Odds of a Mission come from the Odds model, whose numbers are learned from Tactical combats, as the Spec repo's
[Odds of a Mission](https://github.com/konrad-jamrozik/game-v5/blob/main/docs/specs/design/mechanics/odds-of-a-mission.md)
tells. `npm run odds:fight` draws teams that a Player might have, each for one kind of Mission site, has each of them fight
a single Tactical combat, and keeps the fights in the folder as one Odds sample, under a name such as `o-k3f9`. Every fifth
round of the Mission sites is kept to test by: `npm run odds:fit` learns the numbers from the others and writes them to the
content of the Spec repo, and `npm run odds:compare` tells by those to test by how far the odds and the Combat rating are off.
From the same fights both commands learn and test the Aftermath model, by which a Mission that is settled quickly costs both
sides what a fight costs them. All three read the newest Odds sample unless one is named. Nobody has one fought before the
Game designer has approved it.

The odds are right only for the rules and values with which the fights were fought. So after a change of these,
`npm run odds:compare` and `npm run balance:targets` fight a few of the fights again. If one of them ends otherwise, they say
that the Odds model has to learn anew, from another Odds sample.

```sh
npm run odds:fight -- --why "The odds with the new rifle" --fights 2860     # that many teams, 2 hours at most
npm run odds:fight -- --go-on o-k3f9 --fights 2860                          # goes on with it, up to that many
npm run odds:fit -- o-k3f9 --out ../game-v5/content/odds-of-a-mission       # learns the numbers, and writes the content
npm run odds:compare                                                        # how far the odds and the Combat rating are off
npm run odds:compare -- o-k3f9 --variant plain-formula                      # the same fights, by another Combat rating
```

## Match-ups

What a single thing is worth in a Tactical combat, e.g. a Weapon, is measured by Match-ups. Teams that a Player might really
send fight the same Combats again and again with that thing alone changed, e.g. the Weapon of everybody in the team.
The Spec repo says [which Match-ups count](https://github.com/konrad-jamrozik/game-v5/blob/main/docs/specs/implementation/mandatory/balance-pass.md#match-ups),
and that nobody has them fought before the Game designer has approved it.

`npm run match-ups:fight` builds the teams, has them fight, and keeps what came of it in the folder as one Match-up run,
under a name such as `m-k3f9`. The other commands read a run by its name, or the newest one without a name.
`npm run rating:compare` tells how often the teams should have won by the Combat rating and by the Quick win rate, i.e. the
share of the same Combats that is Won as Quick combats, and beside it how often they won, just as the tab "Match-ups" of the
Values screen does. That tab also shows the Match-ups themselves, and what each team is taken to have. `npm run rating:fit` tells what each value of the Combat rating would be by these fights, with its standard
error. The values themselves are content, e.g. `combat_rating` of a Weapon.
Fight anew after a change of a Weapon, an Explosive, a Combat map, or the rules of the Tactical combat, and judge new values
by a run that was not used to find them. `--take-over` spares all fights which such a change does not concern.

```sh
npm run match-ups:fight -- --why "How well the winner is foretold"            # 4 fights for each team, 2 hours at most
npm run match-ups:fight -- --go-on m-k3f9 --fights 8                          # goes on with it, up to 8 for each
npm run match-ups:fight -- --why "What Armors are worth" --change armors      # Armors are changed in place of Weapons
npm run match-ups:fight -- --why "More of them, or fewer" --change numbers    # how many Agents go
npm run match-ups:fight -- --why "<what for>" --variant x --take-over m-k3f9  # only what the Variant changes is fought
npm run rating:compare                                                        # what the newest run tells
npm run rating:compare -- m-k3f9 --variant plain-formula                      # the same fights, by another formula
npm run rating:fit -- m-k3f9 --free weapon                                    # what each Weapon should be rated
```

The values of a Quick combat were measured as well, from what each side did in every Combat round of such fights. No
Campaign has Quick combats any more, so the Game designer leaves these values as they are. The commands stay for the
simulators, in which Quick combats still tell the Quick win rate.
`npm run match-ups:fight` keeps that course with `--course`. `npm run quick:fit` reads the runs, fights the same Missions as
Quick combats, corrects the values until both kinds of fight do the same, and writes them to the content of the Spec repo.
`npm run quick:compare` lays both kinds of fight beside each other: how they end by Mission site and by the ratio of the
Combat ratings, how well the Quick combats foretell who wins, what they take for too little or too much, and how long one
takes to compute. Judge the values by a run that `quick:fit` never read.

```sh
npm run match-ups:fight -- --why "To measure Quick combat" --course           # the run that the values are taken from
npm run match-ups:fight -- --why "To judge Quick combat" --course --seed 2    # another one, to judge them by
npm run quick:fit -- m-k3f9 --out ../game-v5/content/quick-combat             # measure, and write the content
npm run quick:compare -- m-p2w8                                               # how far apart the two kinds of fight are
npm run quick:compare -- m-p2w8 --variant less-luck                           # with a Variant, before writing its values
```

## Balance targets

`npm run balance:targets` tells how far the game is from being balanced. It lays each
[Balance target](https://github.com/konrad-jamrozik/game-v5/blob/main/docs/specs/implementation/mandatory/balance-pass.md#balance-targets)
beside what was measured last with the same values, and says whether it is met, missed, or open, because too little was
played to tell. It reads the folder and plays nothing by itself. With `--play` it first plays the Balance tiers that are
named, by the commands of the sections above. That needs the approval of the Game designer.

```sh
npm run balance:targets                                                       # what was measured last
npm run balance:targets -- --variant lasers-cost-more                         # the same with the values of a Variant
npm run balance:targets -- --play limits,3,4 --minutes 40                     # first the Limit cases and all Campaigns
npm run balance:targets -- --play 1,2                                         # first the Match-ups and an Odds sample
```

## Balance pass

`npm run balance:pass` takes an agent through a
[Balance pass](https://github.com/konrad-jamrozik/game-v5/blob/main/docs/specs/implementation/mandatory/balance-pass.md#the-command-of-a-balance-pass).
It begins with a file that holds the Balancing request as the Game designer has approved it:

```yaml
why: Whether cheaper Armor brings Agents to wear some
approved: 'yes, go ahead'
levels: { prices: 2, equipment: 1 } # every other Balance category stays at level 0
variants: 4
runs: { tactical_combats: 2000, fought_campaigns: 60, settled_campaigns: 1000 }
minutes: 180
```

Each step plays what it needs and keeps it in the folder. Whatever goes beyond the request is refused, before anything is
played for it. The beginning of `scripts/balance-pass.ts` tells of every step.

```sh
npm run balance:pass -- begin request.yaml
npm run balance:pass -- trial                                                 # how much it helps to play side by side
npm run balance:pass -- measure --tiers 3,4 --expect "Panic near 40%"         # the game as it is
npm run balance:pass -- try --variant cheaper-armor --for armored --expect "Half of the Agents wear some"
npm run balance:pass -- confirm --variant cheaper-armor --expect "The same with other seeds"
npm run balance:pass                                                          # how far it is, and where the time went
npm run balance:pass -- end
```

## The terminal CLI

One command per line; `help` lists them. The CLI follows Command-Line Interface, and the code settles what that
leaves open. Each command is one engine API operation, e.g. `new my-seed`, `agents`,
`assign Contracting agent-2 agent-3`, `investigate locate_red_dawn_member agent-4`, `deploy mission-site-1 agent-2`,
`next`, `undo`, `auto basic turns 10`, `dev on`, `inspect`. Each prints the whole result of its operation: as
indented `key: value` lines and tables, or with `--json` as one line of JSON. Game storage is the directory `.data`, or the one that
`--data <dir>` names.

## Measurements

Measured with `node scripts/measure.ts` on the development machine:

| Campaign                                                   | Turns | Advance turn                    | Largest Campaign save |
| ---------------------------------------------------------- | ----- | ------------------------------- | --------------------- |
| A Campaign of the Basic Autopilot AI, until its end        | 137   | median 8.2 ms, max 60 ms a Turn | 550 KiB               |
| Stress Campaign with 300 Agents added by a cheat operation | 113   | median 8.3 ms, max 20 ms        | 772 KiB               |

The Save size limit is 100 MiB. Under CTEST, Limits, the script plays at most 2 Campaigns of the Basic Autopilot AI,
each of at most 200 Turns, and measures no balance. Its Missions end at once, without their Tactical combats, whose time
`npm run perf:tactical` measures.

## Credits

- **Globe imagery:** NASA Blue Marble and Earth at Night, from NASA's Earth Observatory, in the public domain. The
  sources of each map are listed under Sources in the Spec repo's `lib/globe/README.md`.

## License

This Implementation is licensed under the Creative Commons Attribution-NonCommercial 4.0 International license
(CC BY-NC 4.0), the license of the specifications it implements; see [LICENSE](LICENSE). Its dependencies keep their
own licenses.
