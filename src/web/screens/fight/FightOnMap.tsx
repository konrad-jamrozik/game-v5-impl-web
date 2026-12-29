/**
 * CSIM and MSCR: what stands about the Map view while a Tactical combat shows on it: the line of the two sides over it, the
 * PoV view in its corner, and the menu of a Combatant.
 */
import type { CombatMap } from '../../../engine/index.ts';
import {
  END_PHASE_KEY,
  POV_KEY,
  doingLine,
  endPhaseDisabledReason,
  phaseLine,
  shotProgress,
  spreadConeLabel,
} from '../../tactical-combat/combat-model.ts';
import { carriedLines, doingNotes, effectsOn, phaseNotes } from '../../tactical-combat/combatant-notes.ts';
import { sideCommand } from '../../tactical-combat/commands.ts';
import type { MapShown } from '../../tactical-combat/map-model.ts';
import { MAP_PALETTE } from '../../tactical-combat/palette.ts';
import { Button } from '../../ui.tsx';
import { CombatantMenu } from '../CombatantMenu.tsx';
import { PovView } from '../PovView.tsx';
import { SideLine } from '../SideLine.tsx';
import type { OptionsHeld } from './FightControls.tsx';
import type { FightContent } from './use-fight-content.ts';
import type { FightPointer } from './use-fight-pointer.ts';
import type { FightView } from './use-fight-view.ts';
import type { FightOnScreen } from './use-fight.ts';

/** CSIM, Symbols: what each side as a whole is commanded to do, in one line above the Map view. */
export function SidesLine({
  held,
  view,
  steered,
}: {
  held: FightOnScreen;
  view: FightView;
  /** Whether somebody gives Tactical orders, who may also end the Phase of their side. */
  steered: boolean;
}) {
  const { tactical, rewound, endPhase } = held;
  const { read: shownState, knowledge, agentsOnly } = view;
  return shownState === null ? null : (
    <div className="sim2-sides" data-testid="sim2-sides">
      <SideLine command={sideCommand(shownState, 'agents', knowledge)} testId="sim2-side" />
      {/* Phase: whose it is, and the button that ends it, in a Turn-based Tactical combat. */}
      {shownState.turn === null || tactical === null ? null : (
        <span className="sim2-phase" data-testid="sim2-phase">
          <strong
            className="sim2-phase-line"
            data-testid="combat-round-phase"
            style={{ color: MAP_PALETTE.areas[shownState.turn.side] }}
          >
            {phaseLine(shownState)}
          </strong>
          {steered ? (
            <Button
              testId="combat-end-phase"
              keyHint={END_PHASE_KEY}
              tooltip="The other side acts next. What the Combatants have left of their time is for Reaction shots"
              disabledReason={
                rewound ? 'An earlier moment of the fight shows' : endPhaseDisabledReason(tactical)
              }
              onClick={endPhase}
            >
              End Phase
            </Button>
          ) : null}
        </span>
      )}
      {/* MSCR: what the Enemies are commanded to do, the Agents' side does not know. */}
      {agentsOnly ? null : (
        <SideLine command={sideCommand(shownState, 'enemies', knowledge)} testId="sim2-side" />
      )}
    </div>
  );
}

/** CSIM, PoV view: in the bottom right corner of the Map view, or over the whole of it. */
export function FightPov({
  view,
  map,
  ground,
  options,
  setOptions,
}: OptionsHeld & { view: FightView; map: CombatMap; ground: MapShown }) {
  const {
    read: shownState,
    actor,
    actorHidden,
    cone,
    isAiming,
    pov,
    povText,
    povOutlines,
    fireVoxels,
  } = view;
  const { look, gridShown } = options;
  return shownState === null || !options.povOn ? null : (
    <PovView
      ground={{ id: map.id, map: ground, look, grid: gridShown }}
      shown={pov}
      message={povText}
      heading={
        actor === null || actorHidden
          ? null
          : { name: actor.name, side: actor.side, doing: doingLine(shownState, actor) }
      }
      shot={!isAiming || cone === null ? null : spreadConeLabel(cone.spread, cone.hitChance)}
      progress={actor === null || actorHidden ? null : shotProgress(shownState, actor)}
      outlines={povOutlines}
      voxelsOfFire={fireVoxels}
      lineOfFire={options.voxelsOfFireOn}
      onLineOfFire={() => {
        setOptions({ voxelsOfFireOn: !options.voxelsOfFireOn });
      }}
      aimCircles={options.aimCirclesOn}
      onAimCircles={() => {
        setOptions({ aimCirclesOn: !options.aimCirclesOn });
      }}
      enlarged={options.povEnlarged}
      onEnlarge={() => {
        setOptions({ povEnlarged: !options.povEnlarged });
      }}
      onClose={() => {
        setOptions({ povOn: false });
      }}
    />
  );
}

/**
 * CSIM, Combatant menu: PoV selects the Combatant and opens the PoV view on them, or closes it. What it tells besides
 * goes by the state shown, so it keeps up with the fight and with the replay.
 */
export function FightMenu({
  content: { content, weaponName },
  held,
  view,
  pointer,
  options,
  setOptions,
}: OptionsHeld & {
  content: FightContent;
  held: FightOnScreen;
  view: FightView;
  pointer: FightPointer;
}) {
  const { recorded, orders } = held;
  const { selected } = orders;
  const { read: shownState, strain } = view;
  const { menu } = pointer;
  const { povOn } = options;
  if (menu === null || shownState === null) {
    return null;
  }
  const { of: menuOf } = menu;
  return (
    <CombatantMenu
      at={menu.at}
      name={menuOf.name}
      doing={doingNotes(shownState, menuOf)}
      carried={carriedLines(shownState, menuOf, {
        weapon: weaponName,
        armor: (id) => content?.armors.find((armor) => armor.id === id)?.name ?? id,
      })}
      effects={effectsOn(
        shownState,
        menuOf,
        strain?.find((each) => each.combatant === menuOf.id),
      )}
      phase={recorded.asSeen ? null : phaseNotes(shownState, menuOf)}
      entries={[
        povOn && selected === menuOf.id
          ? {
              id: 'pov',
              label: 'Close PoV',
              tooltip: `Close the PoV view (${POV_KEY})`,
              press: () => {
                setOptions({ povOn: false });
              },
            }
          : {
              id: 'pov',
              label: 'PoV',
              tooltip:
                'Show the fight over the weapon of this Combatant, with the Firing cone of their shot as they aim',
              press: () => {
                orders.select(menuOf.id);
                setOptions({ povOn: true });
              },
            },
      ]}
      onClose={pointer.closeMenu}
    />
  );
}
