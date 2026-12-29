# The Turn-based Combat mode

This folder holds the rules that serve the Turn-based Combat mode alone. The specification Implementation Placement of the Spec repo, section "A part that may be dropped", asks for the folder and for this page.

## Why it is kept

The game has two Combat modes. Every Mission of a Campaign is fought in the Simultaneous one. The Turn-based one can be tried on the Combat simulator, the Tactics simulator, and the Test suite screen, until the Game designer has decided whether the game keeps it. Nobody else drops it.

Both modes have the same Combat maps, the same Combatants, the same shots, and the same three layers of command of the Tactical AI. In the Turn-based one the sides act by turns, and each Combatant has the same time in every Phase.

## What is here

| File             | Holds                                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------------- |
| `turns.ts`       | How a Tactical combat goes on from Phase to Phase, and how its state is opened and written.          |
| `actions.ts`     | How a Combatant carries out a Tactical order of their Phase, Reaction shots, and the end of a Phase. |
| `changes.ts`     | How what the rules have made at once comes to be shown one after the other.                          |
| `tactical-ai.ts` | How the Tactical AI goes through a Phase.                                                            |
| `inputs.ts`      | What a Tactical input does in a Phase, e.g. End Phase.                                               |
| `lasting.ts`     | Which times last twice as long, because the sides act by turns.                                      |

`src/web/tactical-combat/turn-based/` holds the same for the screens: how the run controls take a fight on and back by its Phases.

## What outside of it knows of it

Only `../tactical-combat.ts` and `../setup-seed.ts` import this folder; `tests/architecture.test.ts` checks that. All other files ask one of these questions:

- **Which mode it is:** `mode === 'turnBased'` of a setup or a state, and `turnBased` of the working form `Sim`.
- **Which Phase it is:** `turn` of a state, which is null in the other mode, and `isWaiting`, `rulesTimeOf`, and the Tactical input `endPhase`.
- **What a Combatant has left of it:** `timeLeft` of a Combatant, and `timeLeftOf`.
- **What only it reads of the content:** `shot_costs` and `burn_rounds`. `phase_time` belongs to both modes, and to Quick combat.

This command lists the files that ask one of them:

```sh
git grep -lE "turnBased|Turn-based|turn-based/|timeLeft|isWaiting|rulesTimeOf|endPhase|shotCosts|shot_costs|burnRounds|burn_rounds|TacticalPhase" -- src scripts tests e2e content ':!*/turn-based/*' ':!*/generated/*'
```

It finds files of these kinds:

- **The rules**, in this folder's parent, and `src/engine/index.ts`: what a Phase changes in them, e.g. how long an Action takes.
- **The Tactical AI**, in `../tactical-ai`: how far a Combatant looks ahead, e.g. to the end of the Phase.
- **The content**, and what reads it in `src/gdr`: `tactical_combat_parameters.yaml` and `weapon_handlings.yaml`.
- **The screens:** the choice of the Combat mode, whose Phase it is with the button that ends it, the steps back and on by Phases, and the Time left of a Combatant, e.g. in `CombatPanel.tsx` and in `src/web/screens/fight/`.
- **The commands:** the choice of the Combat mode, and the Phase in the text of a moment, e.g. in `ai-test.ts` and `moment-text.ts`.
- **The tests:** `tests/mechanics/tactical-turns.test.ts` and `tests/web/phase-steps.test.ts` test nothing else. In the others single cases do.

## How it is removed

1. Change the specifications of the Spec repo first. Tactical Combat, Tactical AI, Tactical AI Tests, Tactics Simulator, Combat Simulator, and Implementation Placement speak of it.
2. Delete this folder, `src/web/tactical-combat/turn-based/`, `tests/mechanics/tactical-turns.test.ts`, and `tests/web/phase-steps.test.ts`.
3. Let `npm run typecheck` name what is missing now. In each place keep the branch of the Simultaneous Combat mode.
4. Take `turnBased` out of `COMBAT_MODES` in `../tactical-state.ts`, then `turn`, `made`, and `timeLeft` out of the state, and `turnBased` out of `Sim`. Let the type check name the rest again.
5. Take the choice of the Combat mode out of the simulators and out of the commands `ai:test` and `ai:compare`.
6. Take `shot_costs` and `burn_rounds` out of the content, and out of `src/gdr`.
7. Run `npm run check`. It also names each function that only this mode used.
8. Run the command above once more. It must list nothing.

A Tactical recording and a Tactical setup seed of a Turn-based Tactical combat cannot be fought again after that. What was seen of a recorded one can still be watched.
