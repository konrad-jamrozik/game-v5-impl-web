/**
 * VALUES, Stealth and Perception: the tab of the values by which a Combatant notices another, with a slider beside each,
 * and the cone of one who looks: on bare ground, the Detection chance on every Tile in front of them for somebody with a
 * Stealth who moves there, as a Tactical combat works it out. The one looked at can be moved on the cone.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  GAME_BUILD,
  bareDetectionChance,
  hidingDistanceOf,
  noticingDistance,
  type GdrCatalog,
  type LookFrom,
} from '../../engine/index.ts';
import { valuesAnswer } from '../../simulators/result-basis.ts';
import type { ValuePlace } from '../../simulators/variants/values.ts';
import { levelText } from '../attributes.ts';
import { MAP_PALETTE } from '../tactical-combat/palette.ts';
import { useTried } from '../variants/tried.ts';
import { ResultBasisTable } from './ResultBasis.tsx';
import {
  PlaceSlider,
  ValueSlider,
  inFileUnits,
  inHundredths,
  useSliding,
  useWidth,
  type Drafts,
  type SliderRange,
  type Sliding,
} from './ValueSliders.tsx';
import { GroupValues, ValuesPane, type ValuesTabProps } from './ValuesParts.tsx';

const DETECTION = 'tactical_detection_parameters';
const SIGHT = 'tactical_combat_parameters';

type DetectionRules = GdrCatalog['tacticalDetectionParameters'];
type SightRules = GdrCatalog['tacticalCombatParameters'];

/** A value with a slider: its name in the GDR file, its field in the catalog, which holds it in hundredths, and its slider. */
interface SliderLine<Rules> {
  readonly name: string;
  readonly field: keyof Rules & string;
  readonly label: string;
  readonly range: SliderRange;
  readonly unit: string;
}

const TILES = ' Tiles';
const DISTANCE: SliderRange = { min: 0, max: 40, step: 1 };
const PER_LEVEL: SliderRange = { min: 0, max: 5, step: 0.5 };

const NOTICING: readonly SliderLine<DetectionRules>[] = [
  {
    name: 'cautious_noticing_distance',
    field: 'cautiousNoticingDistance',
    label: 'Cautious step',
    range: DISTANCE,
    unit: TILES,
  },
  {
    name: 'standard_noticing_distance',
    field: 'standardNoticingDistance',
    label: 'Standard step',
    range: DISTANCE,
    unit: TILES,
  },
  {
    name: 'sprint_noticing_distance',
    field: 'sprintNoticingDistance',
    label: 'Sprint step',
    range: DISTANCE,
    unit: TILES,
  },
  {
    name: 'noticing_distance_per_level',
    field: 'noticingDistancePerLevel',
    label: 'Each level between',
    range: PER_LEVEL,
    unit: TILES,
  },
];

const SIDE: readonly SliderLine<DetectionRules>[] = [
  {
    name: 'certain_angle',
    field: 'certainAngle',
    label: 'Certain up to',
    range: { min: 0, max: 60, step: 1 },
    unit: '°',
  },
  {
    name: 'angle_fade',
    field: 'angleFade',
    label: 'Fades over',
    range: { min: 0, max: 60, step: 1 },
    unit: '°',
  },
  {
    name: 'close_distance',
    field: 'closeDistance',
    label: 'Up close',
    range: { min: 0, max: 10, step: 1 },
    unit: TILES,
  },
  { name: 'side_distance', field: 'sideDistance', label: 'In full from', range: DISTANCE, unit: TILES },
];

const COVER: readonly SliderLine<DetectionRules>[] = [
  {
    name: 'hiding_distance',
    field: 'hidingDistance',
    label: 'At a Perception of 0',
    range: DISTANCE,
    unit: TILES,
  },
  {
    name: 'hiding_distance_per_level',
    field: 'hidingDistancePerLevel',
    label: 'Each level of Perception',
    range: PER_LEVEL,
    unit: TILES,
  },
];

const SIGHT_LINES: readonly SliderLine<SightRules>[] = [
  {
    name: 'sight_range',
    field: 'sightRange',
    label: 'At a Perception of 0',
    range: { min: 5, max: 60, step: 1 },
    unit: TILES,
  },
  {
    name: 'sight_range_per_level',
    field: 'sightRangePerLevel',
    label: 'Each level of Perception',
    range: PER_LEVEL,
    unit: TILES,
  },
];

const placeOf = (group: string, line: { readonly name: string }): ValuePlace => ({
  group,
  path: [line.name],
});

/** Some values of a catalog with what the sliders hold while they are dragged, in hundredths as the catalog holds them. */
function withDrafts<Rules extends object>(
  rules: Rules,
  group: string,
  lines: readonly SliderLine<Rules>[],
  drafts: Drafts,
): Rules {
  const own: Rules = { ...rules };
  for (const line of lines) {
    const value = rules[line.field];
    if (typeof value === 'number') {
      Object.assign(own, { [line.field]: inHundredths(drafts, placeOf(group, line), value) });
    }
  }
  return own;
}

/** How the one looked at moves: the Noticing distance at equal Stealth and Perception of each kind of Step. */
const STEPS = [
  { key: 'cautious', name: 'Cautious step', field: 'cautiousNoticingDistance' },
  { key: 'standard', name: 'Standard step', field: 'standardNoticingDistance' },
  { key: 'sprint', name: 'Sprint step', field: 'sprintNoticingDistance' },
] as const;

type StepKey = (typeof STEPS)[number]['key'];

/** Who looks and who is looked at, on the cone: neither is a value of the game. */
interface Situation {
  /** Levels in hundredths. */
  readonly perception: number;
  readonly stealth: number;
  /** The share of the body of the one looked at that is seen, in percent. */
  readonly seen: number;
  readonly step: StepKey;
  /** Where the one looked at stands: so many Tiles east, and so many ahead, of the one who looks. */
  readonly target: { readonly x: number; readonly ahead: number };
}

const FIRST_SITUATION: Situation = {
  perception: 500,
  stealth: 500,
  seen: 100,
  step: 'standard',
  target: { x: 9, ahead: 21 },
};

/** The rows ahead and the columns to each side that the cone always has room for. */
const ROWS_LEAST = 46;
/** What stands above and below the cone on the screen: the header, the tabs, the title of the pane, and its key. */
const CHROME_HEIGHT = 230;

/** The colours of a Tile, those of VIS, Colours, Raised and Surface: in sight but never noticed, and not in sight. */
const IN_SIGHT = '#22211c';
const OUT_OF_SIGHT = '#151512';
const RING = 'rgba(232, 228, 216, 0.5)';

const lookFrom = (situation: Situation, rules: DetectionRules): LookFrom => ({
  perception: situation.perception,
  stealth: situation.stealth,
  motion: rules[STEPS.find(({ key }) => key === situation.step)?.field ?? 'standardNoticingDistance'],
  facing: 'north',
});

/** The Detection chance on a Tile so many Tiles east and ahead of the one who looks; null outside their Line of sight. */
const chanceAt = (
  rules: DetectionRules,
  sight: SightRules,
  look: LookFrom,
  seen: number,
  x: number,
  ahead: number,
) => bareDetectionChance(rules, sight, look, seen / 100, x, -ahead);

const percentText = (chance: number | null): string =>
  chance === null ? 'Not in sight' : `${String(chance)}%`;

const tilesText = (hundredths: number): string => `${String(Math.round(hundredths) / 100)} Tiles`;

/**
 * The cone, drawn Tile by Tile on a canvas as wide as its pane, or as high as the window lets it be. The one looked at
 * moves where it is clicked or dragged.
 */
function Cone({
  rules,
  sight,
  situation,
  onTarget,
}: {
  rules: DetectionRules;
  sight: SightRules;
  situation: Situation;
  onTarget: (target: Situation['target']) => void;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const look = lookFrom(situation, rules);
  const sightTiles = Math.floor(
    (sight.sightRange + (sight.sightRangePerLevel * situation.perception) / 100) / 100,
  );
  const rows = Math.max(ROWS_LEAST, sightTiles + 2);
  const side = Math.round((rows * 7) / 8);
  const columns = 2 * side + 1;
  // The cone fits the window as well as its pane, so that the one who looks, at its bottom, is always in view.
  const tallest = Math.max(320, window.innerHeight - CHROME_HEIGHT);
  const tile = Math.min(width / columns, tallest / (rows + 1));
  const height = tile * (rows + 1);
  const drawn = tile * columns;
  useEffect(() => {
    const own = canvas.current;
    const draw = own?.getContext('2d');
    if (own === null || own === undefined || draw === null || draw === undefined || width === 0) {
      return;
    }
    const scale = window.devicePixelRatio || 1;
    own.width = drawn * scale;
    own.height = height * scale;
    draw.setTransform(scale, 0, 0, scale, 0, 0);
    const left = (x: number): number => (x + side) * tile;
    const top = (ahead: number): number => (rows - ahead) * tile;
    const gap = tile > 6 ? 1 : 0.5;
    for (let ahead = 0; ahead <= rows; ahead += 1) {
      for (let x = -side; x <= side; x += 1) {
        const chance = chanceAt(rules, sight, look, situation.seen, x, ahead);
        draw.fillStyle =
          chance === null
            ? OUT_OF_SIGHT
            : chance > 0
              ? `rgba(180, 77, 255, ${String(0.1 + (0.75 * chance) / 100)})`
              : IN_SIGHT;
        draw.fillRect(left(x) + gap / 2, top(ahead) + gap / 2, tile - gap, tile - gap);
      }
    }
    const zoom = Math.min(1.5, Math.max(1, tile / 8));
    draw.font = `600 ${String(13 * zoom)}px Barlow, sans-serif`;
    const middle = { x: left(0) + tile / 2, y: top(0) + tile / 2 };
    for (let ring = 10; ring <= rows; ring += 10) {
      draw.strokeStyle = RING;
      draw.setLineDash([3, 4]);
      draw.beginPath();
      draw.arc(middle.x, middle.y, ring * tile, (-Math.PI * 5) / 6, -Math.PI / 6);
      draw.stroke();
      draw.fillStyle = MAP_PALETTE.highlight;
      draw.fillText(
        `${String(ring)} Tiles`,
        middle.x + ring * tile * 0.866 + 4,
        middle.y - ring * tile * 0.5 + 4,
      );
    }
    draw.setLineDash([]);
    const dot = (x: number, ahead: number, color: string) => {
      draw.fillStyle = color;
      draw.strokeStyle = OUT_OF_SIGHT;
      draw.lineWidth = 2;
      draw.beginPath();
      draw.arc(left(x) + tile / 2, top(ahead) + tile / 2, 6 * zoom, 0, 2 * Math.PI);
      draw.fill();
      draw.stroke();
      draw.lineWidth = 1;
    };
    dot(0, 0, MAP_PALETTE.combat.tints.agents);
    dot(situation.target.x, situation.target.ahead, MAP_PALETTE.combat.tints.enemies);
  }, [rules, sight, look, situation, width, drawn, height, rows, side, tile]);
  const put = (x: number, ahead: number) => {
    const own = { x: Math.min(side, Math.max(-side, x)), ahead: Math.min(rows, Math.max(0, ahead)) };
    onTarget(own.x === 0 && own.ahead === 0 ? { x: 0, ahead: 1 } : own);
  };
  const at = (event: PointerEvent<HTMLCanvasElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    put(
      Math.floor((event.clientX - bounds.left) / tile) - side,
      rows - Math.floor((event.clientY - bounds.top) / tile),
    );
  };
  const steps: Readonly<Record<string, readonly [number, number]>> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, 1],
    ArrowDown: [0, -1],
  };
  return (
    <div className="stealth-cone" ref={box}>
      <canvas
        ref={canvas}
        style={{ width: drawn, height }}
        tabIndex={0}
        title="Click, drag, or press an arrow key to move the one who is looked at"
        aria-label="The Detection chance on every Tile in front of the one who looks"
        data-testid="stealth-cone"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          at(event);
        }}
        onPointerMove={(event) => {
          if (event.buttons !== 0) {
            at(event);
          }
        }}
        onKeyDown={(event: KeyboardEvent<HTMLCanvasElement>) => {
          const step = steps[event.key];
          if (step !== undefined) {
            event.preventDefault();
            put(situation.target.x + step[0], situation.target.ahead + step[1]);
          }
        }}
      />
      <p className="stealth-key">
        <span>
          <i className="stealth-key-certain" />
          Certain to be noticed
        </span>
        <span>
          <i className="stealth-key-faded" />
          Less likely
        </span>
        <span>
          <i className="stealth-key-none" />
          In sight, never noticed
        </span>
        <span>
          <i className="stealth-key-out" />
          Not in sight
        </span>
      </p>
    </div>
  );
}

/** What the cone tells of the Tile on which the one looked at stands, and of the row across it. */
function Readouts({
  rules,
  sight,
  situation,
}: {
  rules: DetectionRules;
  sight: SightRules;
  situation: Situation;
}) {
  const look = lookFrom(situation, rules);
  const { x, ahead } = situation.target;
  const chance = chanceAt(rules, sight, look, situation.seen, x, ahead);
  const distance = Math.hypot(x, ahead);
  const aside = Math.round((Math.atan2(Math.abs(x), ahead) * 180) / Math.PI);
  const side = Math.max(ROWS_LEAST, ahead) + 2;
  let missed = 1;
  for (let across = -side; across <= side; across += 1) {
    missed *= 1 - (chanceAt(rules, sight, look, situation.seen, across, ahead) ?? 0) / 100;
  }
  return (
    <div className="stealth-readouts">
      <div className="stealth-big figure" data-testid="stealth-chance">
        {percentText(chance)}
      </div>
      <p className="muted" data-testid="stealth-where">
        {Math.round(distance * 10) / 10} Tiles away, {aside}° to the side
      </p>
      <table className="simulator-table stealth-steps" data-testid="stealth-steps">
        <thead>
          <tr>
            <th>Step</th>
            <th title="The Noticing distance of the one who looks for the one who moves so">
              Noticing distance
            </th>
            <th title="The Detection chance on this Tile">Here</th>
          </tr>
        </thead>
        <tbody>
          {STEPS.map((step) => {
            const motion = rules[step.field];
            const own = { ...look, motion };
            return (
              <tr key={step.key} className={step.key === situation.step ? 'stealth-step-on' : undefined}>
                <td>{step.name}</td>
                <td className="figure">
                  {tilesText(noticingDistance(rules, motion, situation.perception, situation.stealth))}
                </td>
                <td className="figure">
                  {percentText(chanceAt(rules, sight, own, situation.seen, x, ahead))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <dl className="values-answers">
        <div title="The chance to be noticed at least once by somebody who crosses the whole row of the cone, one Tile after another">
          <dt>Across the whole row</dt>
          <dd className="figure" data-testid="stealth-across">
            {Math.round(100 * (1 - missed))}%
          </dd>
        </div>
        <div title="From this distance on, cover hides the one looked at in full">
          <dt>Hiding distance</dt>
          <dd className="figure">{tilesText(hidingDistanceOf(rules, situation.perception))}</dd>
        </div>
      </dl>
    </div>
  );
}

/** The sliders of who looks and who is looked at. */
function SituationControls({
  situation,
  onSituation,
}: {
  situation: Situation;
  onSituation: (situation: Situation) => void;
}) {
  const level = (key: 'perception' | 'stealth', label: string) => (
    <ValueSlider
      label={label}
      testId={`stealth-${key}`}
      value={situation[key] / 100}
      range={{ min: 0, max: 13, step: 0.1 }}
      shown={levelText(situation[key])}
      onDrag={(value) => {
        onSituation({ ...situation, [key]: Math.round(100 * value) });
      }}
      onRelease={() => undefined}
    />
  );
  return (
    <div className="value-sliders">
      {level('perception', 'Perception of the one who looks')}
      {level('stealth', 'Stealth of the one looked at')}
      <ValueSlider
        label="Share of their body that is seen"
        testId="stealth-seen"
        value={situation.seen}
        range={{ min: 5, max: 100, step: 5 }}
        shown={`${String(situation.seen)}%`}
        onDrag={(seen) => {
          onSituation({ ...situation, seen });
        }}
        onRelease={() => undefined}
      />
      <div className="stealth-step-choice" role="group" aria-label="How the one looked at moves">
        {STEPS.map((step) => (
          <button
            key={step.key}
            type="button"
            className="btn btn-plain"
            aria-pressed={step.key === situation.step}
            data-testid={`stealth-step-${step.key}`}
            onClick={() => {
              onSituation({ ...situation, step: step.key });
            }}
          >
            {step.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A pane of values, each with its slider. */
function SliderPane<Rules>({
  title,
  help,
  group,
  lines,
  rules,
  editing,
  sliding,
}: {
  title: string;
  help: string;
  group: string;
  lines: readonly SliderLine<Rules>[];
  rules: Rules;
  editing: ValuesTabProps['editing'];
  sliding: Sliding;
}) {
  return (
    <ValuesPane title={title} help={help}>
      <GroupValues editing={editing} group={group} names={lines.map(({ name }) => name)} />
      <div className="value-sliders">
        {lines.map((line) => (
          <PlaceSlider
            key={line.name}
            sliding={sliding}
            place={placeOf(group, line)}
            label={line.label}
            range={line.range}
            current={inFileUnits(Number(rules[line.field as keyof Rules]))}
            unit={line.unit}
          />
        ))}
      </div>
    </ValuesPane>
  );
}

export function ValuesStealth({ editing, gdrs }: ValuesTabProps) {
  const { chosen } = useTried();
  const sliding = useSliding(editing);
  const [situation, setSituation] = useState<Situation>(FIRST_SITUATION);
  const rules = withDrafts(
    gdrs.tacticalDetectionParameters,
    DETECTION,
    [...NOTICING, ...SIDE, ...COVER],
    sliding.drafts,
  );
  const sight = withDrafts(gdrs.tacticalCombatParameters, SIGHT, SIGHT_LINES, sliding.drafts);
  const panes = { editing, sliding };
  return (
    <div className="values-row">
      <div className="values-stack">
        <SliderPane
          {...panes}
          title="Noticing distance"
          help="From how far off somebody in the open is noticed, where their Stealth and the Perception of the one who looks are equal; each level of Perception above the Stealth adds to it"
          group={DETECTION}
          lines={NOTICING}
          rules={gdrs.tacticalDetectionParameters}
        />
        <SliderPane
          {...panes}
          title="To the side"
          help="How far to the side somebody is noticed for certain, and over how many degrees it fades; up close the side counts for nothing"
          group={DETECTION}
          lines={SIDE}
          rules={gdrs.tacticalDetectionParameters}
        />
        <SliderPane
          {...panes}
          title="Hiding distance"
          help="From which distance on cover hides somebody in full"
          group={DETECTION}
          lines={COVER}
          rules={gdrs.tacticalDetectionParameters}
        />
        <SliderPane
          {...panes}
          title="Sight range"
          help="How far somebody sees and shoots"
          group={SIGHT}
          lines={SIGHT_LINES}
          rules={gdrs.tacticalCombatParameters}
        />
      </div>
      <div className="values-stack values-made">
        <ValuesPane
          title="The cone of the one who looks"
          help="On bare ground, the Detection chance on every Tile in front of them, for somebody who moves onto it"
        >
          <div className="stealth-tool">
            <Cone
              rules={rules}
              sight={sight}
              situation={situation}
              onTarget={(target) => {
                setSituation({ ...situation, target });
              }}
            />
            <div className="stealth-side">
              <Readouts rules={rules} sight={sight} situation={situation} />
              <SituationControls situation={situation} onSituation={setSituation} />
            </div>
          </div>
          <ResultBasisTable bases={[{ part: 'The cone', values: valuesAnswer(chosen, GAME_BUILD) }]} />
        </ValuesPane>
      </div>
    </div>
  );
}
