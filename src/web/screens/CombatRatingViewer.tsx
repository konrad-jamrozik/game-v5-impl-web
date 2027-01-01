/**
 * CRVIEW: the Combat rating viewer. The Game designer loads a Rating duel run on it and sees for themselves who won how
 * often, against whom, and on which ground: from the charts through the groups of the table down to a single Rating pair,
 * each fight of which is watched by a press. Nothing is fought here for a result.
 *
 * It is a tool of the Game designer for a wide screen, so it is not laid out for the Reference window: in a smaller window
 * it scrolls.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { deepEqual } from '../../engine/index.ts';
import { isKeptNamed } from '../../simulators/kept-files.ts';
import { hasMoreOfIt, type JudgedBy } from '../../simulators/rating-duels/comparing.ts';
import { fightsIn, ratedHigher, seenFrom, type SeenFight } from '../../simulators/rating-duels/counting.ts';
import { RATING_DUEL_RUNS, ratingDuelRunName } from '../../simulators/rating-duels/rating-duel-files.ts';
import type { JudgedKind, RatingDuelRun } from '../../simulators/rating-duels/rating-duel-run.ts';
import {
  nameOfPair,
  ratingPairsOf,
  type NamedDuels,
  type PairFight,
  type RatingPair,
} from '../../simulators/rating-duels/rating-pairs.ts';
import { recordingId } from '../../simulators/recordings/recording.ts';
import type { ResultBasis } from '../../simulators/result-basis.ts';
import type { MissionWatched } from '../missions/mission-on-screen.ts';
import type { LegendOf } from '../rating-duels/legends.ts';
import {
  JUDGED_NAMES,
  basisOfDuels,
  callsOf,
  placeText,
  sidesText,
  watchedText,
} from '../rating-duels/lines.ts';
import {
  RATING_VIEWER_SETTING,
  VIEWER_TABS,
  askedOf,
  notLeftOut,
  optionsFor,
  viewerOptionsOf,
  type Asked,
  type ViewerOptions,
} from '../rating-duels/options.ts';
import { watchedAgain } from '../rating-duels/rating-duel-fights.ts';
import { useRatingDuels } from '../rating-duels/use-rating-duels.ts';
import { watchedFrom } from '../recordings/opening.ts';
import { notify, setSetting, settingValue, useSnapshot } from '../store.ts';
import { Button, CloseControl } from '../ui.tsx';
import { gdrsWith } from '../variants/gdrs-with.ts';
import { useTried } from '../variants/tried.ts';
import { MissionScreen } from './MissionScreen.tsx';
import { PanelTabs } from './PanelTabs.tsx';
import {
  AgainstChart,
  DifferencesChart,
  HelpsChart,
  TwoLevelsChart,
  WhereGoodChart,
  WholeRunChart,
  WorthChart,
  type ChartsOf,
} from './RatingDuelCharts.tsx';
import { RatingDuelQuestions } from './RatingDuelQuestions.tsx';
import { RatingDuelRuns } from './RatingDuelRuns.tsx';
import { RatingDuelTable } from './RatingDuelTable.tsx';
import { ALL_TARGETS, DuelTargets, OutOfOrderList } from './RatingDuelWhole.tsx';
import { RatingPairPane } from './RatingPairPane.tsx';
import { ResultBasisTable } from './ResultBasis.tsx';
import { VariantChoice } from './VariantChoice.tsx';

/** The very same object as before where nothing in it has changed, so that nothing is counted again for it. */
function useSame<T>(value: T): T {
  const last = useRef(value);
  if (!deepEqual(last.current, value)) {
    last.current = value;
  }
  return last.current;
}

const pairsIn = (fights: readonly SeenFight[]): number => new Set(fights.map(({ of }) => of.pair.n)).size;

/** What all panes of the screen show. */
interface ViewerPanes {
  readonly run: RatingDuelRun;
  /** The Rating pairs with those of their fights that count. */
  readonly pairs: readonly RatingPair[];
  readonly judged: JudgedBy;
  readonly basis: ResultBasis;
  readonly chosen: number | null;
}

/* The whole run */

function WholeRun({
  run,
  pairs,
  judged,
  basis,
  chosen,
  onOptions,
}: ViewerPanes & { onOptions: (change: Partial<ViewerOptions>) => void }) {
  const fights = pairs.reduce((sum, { fights: own }) => sum + own.length, 0);
  return (
    <div className="crv-panes crv-panes-run">
      <div className="pane crv-charts" data-testid="crv-whole">
        <DuelTargets pairs={pairs} judged={judged} ids={ALL_TARGETS} withAttributes />
        <WholeRunChart
          pairs={pairs}
          judged={judged}
          chosen={chosen}
          onPair={({ pair }) => {
            onOptions({ pair: pair.n });
          }}
          legend={{
            run: ratingDuelRunName(run.head.id),
            fights,
            pairs: pairs.length,
            wins: 'The one rated higher',
            lines: '',
          }}
        />
        <ResultBasisTable testId="crv-basis" bases={[basis]} />
      </div>
      <OutOfOrderList
        pairs={pairs}
        judged={judged}
        onShow={({ tab, pair, asked }) => {
          onOptions({ tab, pair, asked: { [tab]: asked } });
        }}
      />
    </div>
  );
}

/* A kind of things that is judged */

const Charts = ({ kind, ...of }: ChartsOf & { kind: JudgedKind }) => {
  switch (kind) {
    case 'attributes':
      return (
        <>
          <HelpsChart {...of} />
          <TwoLevelsChart {...of} />
        </>
      );
    case 'combatants':
      return (
        <>
          <WorthChart {...of} />
          <DifferencesChart {...of} />
        </>
      );
    default:
      return (
        <>
          <WorthChart {...of} />
          <AgainstChart kind={kind} {...of} />
          <WhereGoodChart kind={kind} {...of} />
        </>
      );
  }
};

function JudgedThings({
  kind,
  run,
  pairs,
  judged,
  basis,
  chosen,
  given,
  onPair,
  onAsked,
}: ViewerPanes & {
  kind: JudgedKind;
  /** What was asked last; nothing before the first time. */
  given: Asked | undefined;
  onPair: (pair: number) => void;
  onAsked: (asked: Asked) => void;
}) {
  const [marked, setMarked] = useState<ReadonlySet<number> | null>(null);
  const asked = useMemo(() => askedOf(given, kind, judged.gdrs), [given, kind, judged]);
  const own = useMemo(() => pairs.filter(({ differs }) => differs.kind === kind), [pairs, kind]);
  const { whose, name } = asked.wins;
  const all = useMemo(() => seenFrom(own, judged.ratingsOf, whose), [own, judged, whose]);
  const fights = useMemo(() => notLeftOut(all, asked), [all, asked]);
  const each = useMemo(
    () => (whose === 'each' ? fights : notLeftOut(seenFrom(own, judged.ratingsOf, 'each'), asked)),
    [own, judged, whose, fights, asked],
  );
  const legend = useMemo(
    (): LegendOf => ({
      run: ratingDuelRunName(run.head.id),
      fights: fightsIn(fights),
      pairs: pairsIn(fights),
      wins: name,
      lines: asked.lines?.name ?? '',
    }),
    [run, fights, name, asked],
  );
  return (
    <>
      <RatingDuelQuestions
        asked={asked}
        all={all}
        shown={legend.fights}
        gdrs={judged.gdrs}
        onAsked={onAsked}
      />
      <div className="crv-panes">
        <div className={`pane crv-charts crv-charts-${kind}`} data-testid="crv-charts">
          {fights.length === 0 ? (
            <p className="muted">No fight is left.</p>
          ) : (
            <>
              <Charts
                kind={kind}
                asked={asked}
                fights={fights}
                each={each}
                pairs={own}
                judged={judged}
                chosen={chosen}
                marked={marked}
                onPair={onPair}
                legend={legend}
              />
              <ResultBasisTable testId="crv-basis" bases={[basis]} />
            </>
          )}
        </div>
        <section className="pane crv-groups" aria-label="Groups">
          <RatingDuelTable
            key={asked.groups.map(({ id }) => id).join(' ')}
            run={run.head.id}
            asked={asked}
            fights={fights}
            gdrs={judged.gdrs}
            chosen={chosen}
            onPair={onPair}
            onMarked={setMarked}
          />
        </section>
      </div>
    </>
  );
}

/* The screen */

export function CombatRatingViewer({
  opening,
  onClose,
}: {
  /** What the address names: a run, a Rating pair of it, or one of its fights. */
  opening: NamedDuels | null;
  onClose: () => void;
}) {
  const { configuration } = useSnapshot();
  const { chosen: tried, rules } = useTried();
  const gdrs = useMemo(() => gdrsWith(rules), [rules]);
  const stored = settingValue(configuration, RATING_VIEWER_SETTING);
  const kept = useMemo(() => viewerOptionsOf(stored), [stored]);
  const shown = useRatingDuels(kept.run, gdrs, kept.asReported);
  const { run, pairs, judged, gone } = shown;
  const options = run === null ? kept : optionsFor(kept, run.head.id);
  const { tab, asReported } = options;
  const asked = useSame(options.asked);
  const onOptions = ({ asked: changed = {}, ...change }: Partial<ViewerOptions>) => {
    const next: ViewerOptions = { ...options, ...change, asked: { ...options.asked, ...changed } };
    void setSetting(RATING_VIEWER_SETTING, JSON.stringify(next));
  };

  const [watched, setWatched] = useState<MissionWatched | null>(null);
  /** The fight that is being fought again. */
  const [again, setAgain] = useState<PairFight | null>(null);
  const watch = async (of: RatingDuelRun, pair: RatingPair, fight: PairFight) => {
    setAgain(fight);
    try {
      const now = new Date();
      const { recording, isAlike } = await watchedAgain(of, fight, {
        id: recordingId(now, Math.random()),
        begun: now.toISOString(),
      });
      const shortName = nameOfPair(of.head.id, pair.n, fight.n);
      if (!isAlike) {
        notify('warning', `${shortName} now goes otherwise than it did: the game has changed since.`);
      }
      setWatched({
        does: 'watch',
        title: {
          name: watchedText(pair, fight, gdrs),
          details: [
            placeText(fight),
            sidesText(fight, callsOf(pair, judged.ratingsOf(fight.meeting), gdrs)),
            ...(isAlike ? [] : ['Goes otherwise than it did']),
          ].join(' · '),
        },
        opened: watchedFrom(recording, null),
        closeTitle: 'Back to the Rating pair',
        shortName,
      });
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      notify('error', `This Rating duel cannot be shown: ${why}`);
    } finally {
      setAgain(null);
    }
  };

  // CRVIEW, Opening the Combat rating viewer: what the address names shows as soon as the folder was read.
  const openedBefore = useRef<NamedDuels | null>(null);
  const openNamed = (named: NamedDuels) => {
    const of = shown.kept.runs.find(({ head }) => isKeptNamed(RATING_DUEL_RUNS, head.id, named.run));
    const pair = of === undefined ? undefined : ratingPairsOf(of).find(({ n }) => n === named.pair);
    if (of === undefined || (named.pair !== null && pair === undefined)) {
      notify(
        'error',
        `No ${[named.run, named.pair].filter((each) => each !== null).join('/')} is kept here.`,
      );
      return;
    }
    const next = optionsFor(options, of.head.id);
    onOptions({ ...next, run: of.head.id, tab: pair?.differs.kind ?? 'run', pair: named.pair });
    const fight = pair?.fights.find(({ n }) => n === named.fight);
    if (pair !== undefined && fight !== undefined) {
      void watch(of, pair, fight);
    }
  };
  const open = useRef(openNamed);
  open.current = openNamed;
  const isRead = shown.kept.read;
  useEffect(() => {
    if (isRead && opening !== null && openedBefore.current !== opening) {
      openedBefore.current = opening;
      open.current(opening);
    }
  }, [isRead, opening]);

  const chosen = pairs.find(({ n }) => n === options.pair);
  const isOfTab = chosen !== undefined && (tab === 'run' || chosen.differs.kind === tab);
  const counted = pairs.some(({ fights }) => fights.length > 0);
  const whose =
    tab === 'run'
      ? chosen?.differs.kind === 'attributes'
        ? hasMoreOfIt
        : ratedHigher
      : askedOf(asked[tab], tab, gdrs).wins.whose;
  const panes =
    run === null
      ? null
      : {
          run,
          pairs,
          judged,
          basis: basisOfDuels(run.head, asReported ? run.head.variant : tried),
          chosen: options.pair,
        };
  return (
    <main className="simulator auto-simulator crv-screen" data-testid="combat-rating-viewer">
      <CloseControl testId="crv-close" onClose={onClose} escape={false} />
      <header className="simulator-head">
        <h1>Combat rating viewer</h1>
        <VariantChoice />
      </header>
      <div className="crv-columns">
        <RatingDuelRuns
          shown={shown}
          asReported={asReported}
          onRun={(id) => {
            // Whoever loads the newest one wants to see the next one, too, once it was fought.
            onOptions({ run: id === shown.kept.runs[0]?.head.id ? '' : id });
          }}
          onAsReported={(next) => {
            onOptions({ asReported: next });
          }}
        />
        <div className="crv-body">
          <PanelTabs
            testId="crv"
            tabs={VIEWER_TABS}
            current={tab}
            onTab={(next) => {
              onOptions({ tab: next });
            }}
          />
          {panes === null ? null : !counted ? (
            <div className="pane crv-nothing">
              <p className="tone-warning">{gone ?? 'None of its Rating duels was fought.'}</p>
              {gone === null ? null : (
                <Button
                  testId="crv-see-as-reported"
                  onClick={() => {
                    onOptions({ asReported: true });
                  }}
                >
                  See it as it was reported
                </Button>
              )}
            </div>
          ) : tab === 'run' ? (
            <WholeRun {...panes} onOptions={onOptions} />
          ) : !panes.run.head.judges.includes(tab) ? (
            <div className="pane crv-nothing">
              <p className="muted">This run judges no {JUDGED_NAMES[tab]}.</p>
            </div>
          ) : (
            <JudgedThings
              key={tab}
              kind={tab}
              {...panes}
              given={asked[tab]}
              onPair={(pair) => {
                onOptions({ pair });
              }}
              onAsked={(next) => {
                onOptions({ asked: { [tab]: next } });
              }}
            />
          )}
        </div>
        {run !== null && chosen !== undefined && isOfTab ? (
          <RatingPairPane
            run={run.head.id}
            pair={chosen}
            judged={judged}
            whose={whose}
            watched={again?.n ?? null}
            onWatch={(fight) => {
              if (again === null) {
                void watch(run, chosen, fight);
              }
            }}
          />
        ) : (
          <section className="pane crv-pair" aria-label="Rating pair">
            <h2>Rating pair</h2>
            <p className="muted">None is chosen.</p>
          </section>
        )}
      </div>
      {watched === null ? null : (
        <MissionScreen
          mission={watched}
          onClose={() => {
            setWatched(null);
          }}
        />
      )}
    </main>
  );
}
