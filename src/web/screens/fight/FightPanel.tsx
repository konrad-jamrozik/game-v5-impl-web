/**
 * CSIM, Combat panel, and MSCR: the Combat panel of a screen on which a Tactical combat shows: what `CombatPanel.tsx` is
 * given of the Tactical combat, of the view options, and of what is marked for the pointer. What differs between the
 * screens, e.g. the setup and the tabs of a simulator, each hands in.
 */
import type { ComponentProps } from 'react';
import {
  goToLine,
  outlookHeading,
  outlookLines,
  shotTypeInForce,
  waitingUseExplosiveLine,
} from '../../tactical-combat/combat-model.ts';
import { CombatPanel } from '../CombatPanel.tsx';
import type { OptionsHeld } from './FightControls.tsx';
import type { FightContent } from './use-fight-content.ts';
import type { FightPointer } from './use-fight-pointer.ts';
import type { FightView } from './use-fight-view.ts';
import type { FightOnScreen } from './use-fight.ts';

export function FightPanel({
  content: { weaponName },
  held,
  view,
  pointer,
  options,
  setOptions,
  ...own
}: OptionsHeld & {
  content: FightContent;
  held: FightOnScreen;
  view: FightView;
  pointer: FightPointer;
} & Pick<ComponentProps<typeof CombatPanel>, 'setup' | 'wide' | 'trial' | 'mission' | 'tactics'>) {
  const { tactical, shownState, ended, rewound, recorded, orders } = held;
  const { actor, actorId, actorAble, actorBody, knowledge, strain } = view;
  const { path, blast, outlook, outlookShots, outlookAt, ownOutlook, explosiveWith, stanceWith, log } = view;
  const { selected, selection, rejection, stepType, shotType, strikeMarked } = orders;
  const { sightOf, sightLinesOn, aimLinesOn, spreadConeOn, povOn, contactsOn, ordersByPointerOn } = options;
  const { taskSymbolsOn, exposureSymbolsOn, goToMarksOn, outlinesOn, healthBarsOn, namesOn } = options;
  const { strainBarsOn, jobsOn, fireTeamsOn, tacticianMarksOn } = options;
  return (
    <CombatPanel
      state={view.panelState}
      shown={view.panelShown}
      logLines={log.lines}
      pressedLine={log.pressed}
      onPressLine={(line) => {
        log.press(line);
        if (ended || rewound) {
          held.seekByHand(line.time);
        }
      }}
      selected={selected}
      selection={selection}
      waitingUseExplosiveLine={
        tactical === null || selected === null
          ? null
          : waitingUseExplosiveLine(tactical, orders.waiting, selected)
      }
      weaponName={weaponName}
      rejection={rejection}
      goToReadout={path === null || path.tiles.length === 0 ? null : goToLine(path.time, path.timeLeft)}
      blastReadout={blast?.readout ?? null}
      outlookReadout={
        shownState === null || outlook === null || actorId === null || !actorAble
          ? null
          : outlookLines(shownState, actorId, outlook, outlookShots)
      }
      outlookHeading={actor === null || outlookAt === null ? null : outlookHeading(actor.side, outlookAt)}
      narrow={options.panel === 'narrow'}
      sight={{
        sightOf,
        sightLinesOn,
        aimLinesOn,
        onSightOf: (choice) => {
          setOptions({ sightOf: choice });
        },
        onSightLines: (on) => {
          setOptions({ sightLinesOn: on });
        },
        onAimLines: (on) => {
          setOptions({ aimLinesOn: on });
        },
        spreadConeOn,
        onSpreadCone: (on) => {
          setOptions({ spreadConeOn: on });
        },
        povOn,
        onPov: (on) => {
          setOptions({ povOn: on });
        },
        ordersByPointerOn,
        onOrdersByPointer: (on) => {
          setOptions({ ordersByPointerOn: on });
        },
        stepType,
        onStepType: orders.setStepType,
        shotType: shotTypeInForce(actor, shotType),
        onShotType: orders.markShot,
        strikeMarked,
        onStrikeMark: orders.markStrike,
        explosiveMarked: explosiveWith,
        // Pressing the button of the marked Explosive again takes the mark away.
        onExplosiveMark: (explosive) => {
          orders.markExplosive(explosive, explosiveWith === explosive);
        },
        stanceMarked: stanceWith,
        onStanceMark: (stance) => {
          orders.markStance(stance, stanceWith === stance);
        },
        unsteadiness: actorBody?.unsteadiness ?? null,
        ownOutlook,
        folded: {
          agents: options.agentsFolded,
          enemies: options.enemiesFolded,
        },
        partsFolded: {
          sides: options.sidesFolded,
          selected: options.selectedFolded,
          strain: options.strainFolded,
        },
        onPartFold: (part, folded) => {
          setOptions(
            part === 'sides'
              ? { sidesFolded: folded }
              : part === 'selected'
                ? { selectedFolded: folded }
                : { strainFolded: folded },
          );
        },
        strain,
        knowledge,
        onKnowledge: (choice) => {
          setOptions({ knowledge: choice });
        },
        contactsOn,
        onContacts: (on) => {
          setOptions({ contactsOn: on });
        },
        strainBarsOn,
        onStrainBars: (on) => {
          setOptions({ strainBarsOn: on });
        },
        onFold: (side, folded) => {
          setOptions(side === 'agents' ? { agentsFolded: folded } : { enemiesFolded: folded });
        },
        taskSymbolsOn,
        exposureSymbolsOn,
        goToMarksOn,
        outlinesOn,
        onTaskSymbols: (on) => {
          setOptions({ taskSymbolsOn: on });
        },
        onExposureSymbols: (on) => {
          setOptions({ exposureSymbolsOn: on });
        },
        healthBarsOn,
        onHealthBars: (on) => {
          setOptions({ healthBarsOn: on });
        },
        namesOn,
        onNames: (on) => {
          setOptions({ namesOn: on });
        },
        logExpanded: options.logExpanded,
        onLogExpanded: (expanded) => {
          setOptions({ logExpanded: expanded });
        },
        onGoToMarks: (on) => {
          setOptions({ goToMarksOn: on });
        },
        jobsOn,
        onJobs: (on) => {
          setOptions({ jobsOn: on });
        },
        fireTeamsOn,
        onFireTeams: (on) => {
          setOptions({ fireTeamsOn: on });
        },
        tacticianMarksOn,
        onTacticianMarks: (on) => {
          setOptions({ tacticianMarksOn: on });
        },
        onOutlines: (on) => {
          setOptions({ outlinesOn: on });
        },
      }}
      onSelect={orders.selectWith}
      onMenu={pointer.openMenu}
      onRotate={orders.rotate}
      onBegin={held.begin}
      onInput={(input) => {
        orders.act(input, true);
      }}
      onInputs={(inputs) => {
        orders.actAll(inputs);
      }}
      onSeek={held.seekByHand}
      {...own}
      {...recorded.panel}
    />
  );
}
