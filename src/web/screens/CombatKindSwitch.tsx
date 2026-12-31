/**
 * CSIM, Both kinds of Combat: the switch between Tactical and Quick combats, which stands under the title of the Combat
 * simulator with either kind, until a fight is set up.
 */
import { COMBAT_KINDS, COMBAT_KIND_NAMES, type CombatKind } from '../tactical-combat/view-options.ts';
import { Button } from '../ui.tsx';

export const CombatKindSwitch = ({ shown, onOther }: { shown: CombatKind; onOther: () => void }) => (
  <div className="combat-kind" role="group" aria-label="Kind of Combat">
    {COMBAT_KINDS.map((kind) => (
      <Button
        key={kind}
        testId={`combat-kind-${kind}`}
        sound="select"
        pressed={kind === shown}
        onClick={() => {
          if (kind !== shown) {
            onOther();
          }
        }}
      >
        {COMBAT_KIND_NAMES[kind]}
      </Button>
    ))}
  </div>
);
