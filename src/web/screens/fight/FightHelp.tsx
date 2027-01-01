/** CSIM, Help dialog, and MSCR: the "?" of a screen on which a Tactical combat shows, and the help of a View switch. */
import { useMemo, useState, type ComponentProps } from 'react';
import { HELP_TITLE } from '../../tactical-combat/combat-model.ts';
import { HELP_MARKS_TITLE, helpGroups } from '../../tactical-combat/help-marks.ts';
import { switchHelp } from '../../tactical-combat/switch-help.ts';
import { HelpDialog, type HelpShown } from '../HelpDialog.tsx';
import type { FightOnScreen } from './use-fight.ts';

/** What of the Help dialog is open, or null while it is closed, and what opens and closes it. */
interface HelpHeld {
  readonly shown: HelpShown | null;
  readonly show: (shown: HelpShown | null) => void;
}

/** A Tactical combat or a replay that runs is paused as the Help dialog opens, since nobody sees it. */
export function useFightHelp(setRun: FightOnScreen['setRun']): HelpHeld {
  const [shown, setShown] = useState<HelpShown | null>(null);
  return {
    shown,
    show: (next) => {
      if (next !== null) {
        setRun(false);
      }
      setShown(next);
    },
  };
}

export function FightHelp({
  help,
  held,
  parts,
  marks = true,
  sectionsOf = switchHelp,
}: {
  help: HelpHeld;
  held: FightOnScreen;
  parts: ComponentProps<typeof HelpDialog>['parts'];
  /** Whether it explains the marks that the View switches show; not on a screen that has none of them. */
  marks?: boolean;
  sectionsOf?: ComponentProps<typeof HelpDialog>['sectionsOf'];
}) {
  const { tools } = held.content;
  /** The values of the Tactical AI it tells of: those of the Tactical combat shown, or of the next one. */
  const ofNext = useMemo(() => tools.getTacticalAiParameters(), [tools]);
  const ai = held.shownState?.ai ?? (ofNext.ok ? ofNext.value : null);
  return (
    <div className="sim2-help">
      <HelpDialog
        shown={help.shown}
        onShow={help.show}
        partsTitle={HELP_TITLE}
        parts={parts}
        groupsTitle={HELP_MARKS_TITLE}
        groups={!marks || ai === null || help.shown === null ? [] : helpGroups(ai)}
        sectionsOf={sectionsOf}
        testId="sim2-help"
      />
    </div>
  );
}
