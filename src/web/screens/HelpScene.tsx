/**
 * CSIM2, Help dialog: a picture of a piece of the Map view, as seen from its camera: floor with its Tiles, and the
 * marks, symbols, bars, and figures on it. The marks have the shapes and the sizes by which the Map view draws them, so
 * that a picture looks as the mark does; only the figures are plain ones, drawn here.
 */
import type { ReactNode } from 'react';
import type { Side } from '../../engine/index.ts';
import {
  LINE_LOOKS,
  destinationMark,
  lineStretches,
  tacticsLineStretches,
  tileOutline,
  tintOpacity,
  type FloorBar,
  type FloorPoint,
  type Segment,
} from '../combat-v2/combat-view.ts';
import { SHOULDER_HEIGHT } from '../combat-v2/figure-rig.ts';
import type { HelpPose, HelpPovContent, HelpSceneContent, HelpStrip } from '../combat-v2/help-marks.ts';
import { MAP_PALETTE } from '../combat-v2/palette.ts';
import {
  AIM_FILL_OPACITY,
  AIM_SPREAD_WIDTH,
  AIM_WIDTH,
  CANDIDATE_FRAME_OPACITY,
  CANDIDATE_FRAME_WIDTH,
  CONE_WIDTH,
  FAINTER_OPACITY,
  FAINT_OPACITY,
  FIGURE_OUTLINE_PIXELS,
  FIGURE_OUTLINE_RIM_PIXELS,
  GHOST_OPACITY,
  GO_TO_OUTLINE,
  GO_TO_PATH_WIDTH,
  NAME_SHARE,
  NAME_UNDER,
  NAME_UNDER_STRIPS,
  SELECTED_RING,
  STRIP_RIM,
  STRIP_THICK,
  STRIP_THIN,
  STRIP_TOP,
  SYMBOLS,
  SYMBOL_BOX,
  SYMBOL_HEIGHT,
  SYMBOL_SIZE,
  SYMBOL_STROKE,
  THIN_RING,
  type SymbolId,
} from '../combat-v2/symbols.ts';
import { SpreadCircles } from './SpreadCircles.tsx';

/** A Tile is this many px wide, and what lies on the floor and what stands on it are foreshortened by these shares. */
const METRE = 48;
const FLOOR = 0.62;
const UPRIGHT = 0.78;

/** The ground behind a symbol, as that of the pictures of the Map view. */
const DISC = 'rgb(13 13 11 / 85%)';
const STRIP_BACK = '#14130f';

const pointsOf = (corners: readonly (readonly [number, number])[]): string =>
  corners.map(([x, z]) => `${x * METRE},${z * METRE * FLOOR}`).join(' ');

/** A flat bar on the floor, with `more` around it. */
function Bar(props: { bar: FloorBar; colour: string; more?: number }) {
  const { x, z, sizeX, sizeZ } = props.bar;
  const more = props.more ?? 0;
  const east = sizeX / 2 + more;
  const south = sizeZ / 2 + more;
  return (
    <polygon
      points={pointsOf([
        [x - east, z - south],
        [x + east, z - south],
        [x + east, z + south],
        [x - east, z + south],
      ])}
      fill={props.colour}
    />
  );
}

/** One stretch of a line on the floor. */
function Stretch(props: { stretch: Segment; colour: string }) {
  const { x, z, length, turn } = props.stretch;
  const along = [(Math.sin(turn) * length) / 2, (Math.cos(turn) * length) / 2] as const;
  const aside = [(Math.cos(turn) * GO_TO_PATH_WIDTH) / 2, (-Math.sin(turn) * GO_TO_PATH_WIDTH) / 2] as const;
  return (
    <polygon
      points={pointsOf([
        [x - along[0] - aside[0], z - along[1] - aside[1]],
        [x + along[0] - aside[0], z + along[1] - aside[1]],
        [x + along[0] + aside[0], z + along[1] + aside[1]],
        [x - along[0] + aside[0], z - along[1] + aside[1]],
      ])}
      fill={props.colour}
    />
  );
}

function Ring(props: { at: FloorPoint; colour: string; thick: boolean }) {
  const [inner, outer] = props.thick ? SELECTED_RING : THIN_RING;
  return (
    <g
      transform={`translate(${props.at.x * METRE} ${props.at.z * METRE * FLOOR}) scale(${METRE} ${METRE * FLOOR})`}
    >
      <circle r={(inner + outer) / 2} fill="none" stroke={props.colour} strokeWidth={outer - inner} />
    </g>
  );
}

const colourOf = (material: keyof typeof MAP_PALETTE.combat.figure, side: Side): string => {
  const colour = MAP_PALETTE.combat.figure[material];
  return typeof colour === 'string' ? colour : colour[side];
};

/** The figure of a Combatant, in metres from between its feet, up being below 0: plain shapes in the Side colour. */
function Figure(props: { side: Side; pose: HelpPose }) {
  const { side, pose } = props;
  const cloth = colourOf('cloth', side);
  const vest = colourOf('vest', side);
  const armor = colourOf('armor', side);
  const gear = colourOf('gear', side);
  const metal = colourOf('metal', side);
  const body = (
    <>
      <path d="M-0.2 -0.98H0.2L0.23 -1.46Q0 -1.56 -0.23 -1.46Z" fill={vest} />
      <path d="M-0.24 -1.46Q0 -1.58 0.24 -1.46L0.25 -1.3H-0.25Z" fill={armor} />
      <circle cx={0} cy={-1.7} r={0.135} fill={colourOf('skin', side)} />
      <path d="M-0.16 -1.69A0.16 0.17 0 0 1 0.16 -1.69Z" fill={armor} />
    </>
  );
  const weapon =
    pose === 'standing' || pose === 'lying' ? (
      <>
        <path d="M-0.22 -1.4L-0.14 -1.02M0.22 -1.4L0.2 -1.04" stroke={cloth} strokeWidth={0.1} />
        <path d="M-0.2 -1.12L0.36 -0.84" stroke={metal} strokeWidth={0.075} />
      </>
    ) : (
      <>
        <path d="M-0.2 -1.4L0.08 -1.36M0.2 -1.4L0.34 -1.42" stroke={cloth} strokeWidth={0.1} />
        <path d="M-0.06 -1.46H0.72" stroke={metal} strokeWidth={0.075} />
      </>
    );
  const legs = (
    <>
      <path d="M-0.1 -0.98L-0.13 -0.1M0.1 -0.98L0.13 -0.1" stroke={cloth} strokeWidth={0.17} />
      <path d="M-0.15 -0.05H-0.06M0.1 -0.05H0.2" stroke={gear} strokeWidth={0.11} />
    </>
  );
  return (
    <g strokeLinecap="round" strokeLinejoin="round" fill="none">
      {pose === 'lying' ? (
        <g transform="translate(-0.85 -0.1) rotate(90) scale(0.8 1)">
          {legs}
          {body}
        </g>
      ) : pose === 'down' ? (
        <>
          {/* Kneeling, with its head down. */}
          <path
            d="M-0.1 -0.5L0.2 -0.42L0.18 -0.08M-0.1 -0.5L-0.16 -0.1H-0.36"
            stroke={cloth}
            strokeWidth={0.17}
          />
          <g transform="translate(0.08 0.46) rotate(12 0 -0.98)">
            {body}
            <path d="M-0.2 -1.38L0.06 -1.08M0.2 -1.38L0.22 -1.06" stroke={cloth} strokeWidth={0.1} />
            <path d="M-0.1 -1.12L0.44 -1.02" stroke={metal} strokeWidth={0.075} />
          </g>
        </>
      ) : (
        <>
          {legs}
          {body}
          {weapon}
        </>
      )}
    </g>
  );
}

/** Combatant outlines: what draws the outline of a side around a figure, and its black rim around that. */
const outlineFilter = (side: Side): string =>
  (
    [
      [FIGURE_OUTLINE_PIXELS, MAP_PALETTE.figureOutlines[side]],
      [FIGURE_OUTLINE_RIM_PIXELS, '#000000'],
    ] as const
  )
    .flatMap(([wide, colour]) =>
      [`${wide}px 0`, `-${wide}px 0`, `0 ${wide}px`, `0 -${wide}px`].map(
        (aside) => `drop-shadow(${aside} 0 ${colour})`,
      ),
    )
    .join(' ');

/** A symbol over a Combatant: on its dark disc, or, for the triangle of the Exposure, with its dark rim. */
function Over(props: { symbol: SymbolId; x: number; y: number; colour: string; opacity: number }) {
  const shape = SYMBOLS[props.symbol];
  const onDisc = props.symbol !== 'triangle';
  const size = SYMBOL_SIZE * METRE;
  const scale = (size * (1 - (onDisc ? 0.2 : 0.08) * 2)) / SYMBOL_BOX;
  return (
    <g transform={`translate(${props.x} ${props.y})`} opacity={props.opacity}>
      {onDisc ? <circle r={size / 2} fill={DISC} /> : null}
      <g
        transform={`scale(${scale}) translate(${-SYMBOL_BOX / 2} ${-SYMBOL_BOX / 2})`}
        style={{ color: props.colour }}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {onDisc ? null : <path d={shape.fill} fill="none" stroke={DISC} strokeWidth={3} />}
        {shape.fill === '' ? null : <path d={shape.fill} fill="currentColor" />}
        {shape.stroke === '' ? null : (
          <path d={shape.stroke} fill="none" stroke="currentColor" strokeWidth={SYMBOL_STROKE} />
        )}
      </g>
    </g>
  );
}

/** Tile scores, Candidate Tiles: the frame of a Tile, along its rim. */
function Frame(props: { x: number; y: number }) {
  const left = props.x * METRE;
  const top = props.y * METRE * FLOOR;
  const aside = CANDIDATE_FRAME_WIDTH * METRE;
  const inside = METRE - aside * 2;
  const high = METRE * FLOOR;
  return (
    <path
      d={`M${left} ${top}h${METRE}v${high}h${-METRE}ZM${left + aside} ${top + aside * FLOOR}v${high - aside * 2 * FLOOR}h${inside}v${-(high - aside * 2 * FLOOR)}Z`}
      fill={MAP_PALETTE.highlight}
      fillOpacity={CANDIDATE_FRAME_OPACITY}
    />
  );
}

/** The point of the picture over a point of the floor, so many metres above it. */
const over = (at: FloorPoint, height: number): { readonly x: number; readonly y: number } => ({
  x: at.x * METRE,
  y: at.z * METRE * FLOOR - height * METRE * UPRIGHT,
});

/** Sight lines: the line between two figures, at the height of their shoulders. */
function SightLine(props: NonNullable<HelpSceneContent['sightLines']>[number]) {
  return (
    <g stroke={MAP_PALETTE.combat.lines[props.look]} strokeWidth={LINE_LOOKS[props.look].width * METRE}>
      {lineStretches(props).map((stretch, index) => {
        const along = [
          (Math.sin(stretch.turn) * stretch.length) / 2,
          (Math.cos(stretch.turn) * stretch.length) / 2,
        ] as const;
        const start = over({ x: stretch.x - along[0], z: stretch.z - along[1] }, SHOULDER_HEIGHT);
        const end = over({ x: stretch.x + along[0], z: stretch.z + along[1] }, SHOULDER_HEIGHT);
        return <line key={index} x1={start.x} y1={start.y} x2={end.x} y2={end.y} />;
      })}
    </g>
  );
}

/** The muzzle of the raised weapon of a figure, in metres from between its feet, and the height of an Aim point. */
const MUZZLE = { aside: 0.74, height: 1.46 } as const;
const AIM_HEIGHT = 1.2;

/** The lines of an Aim, in Warning, or the Spread cone, in Accent, with a faint fill and dashed lines at half of it. */
function Aim(props: NonNullable<HelpSceneContent['aims']>[number]) {
  const { cone, spread } = props;
  const colour = cone ? MAP_PALETTE.combat.ring : MAP_PALETTE.combat.aim;
  const from = over({ x: props.from.x + MUZZLE.aside, z: props.from.z }, MUZZLE.height);
  const end = (aside: number) => over({ x: props.to.x, z: props.to.z + aside }, AIM_HEIGHT);
  const ray = (aside: number, width: number, opacity: number, dashed = false) => {
    const to = end(aside);
    return (
      <line
        key={`${aside}`}
        x1={from.x}
        y1={from.y}
        x2={to.x}
        y2={to.y}
        stroke={colour}
        strokeWidth={width * METRE}
        strokeOpacity={opacity}
        strokeDasharray={dashed ? `${0.35 * METRE} ${0.25 * METRE}` : undefined}
      />
    );
  };
  const left = end(-spread);
  const right = end(spread);
  return cone ? (
    <>
      <polygon
        points={`${from.x},${from.y} ${left.x},${left.y} ${right.x},${right.y}`}
        fill={colour}
        fillOpacity={AIM_FILL_OPACITY}
      />
      {[0, -spread, spread].map((aside) => ray(aside, CONE_WIDTH, FAINT_OPACITY))}
      {[-spread / 2, spread / 2].map((aside) => ray(aside, CONE_WIDTH, FAINT_OPACITY, true))}
      {props.label === undefined ? null : (
        <Plate
          x={props.from.x * METRE + SYMBOL_SIZE * METRE * 0.75}
          y={props.from.z * METRE * FLOOR - METRE * UPRIGHT * 0.45}
          text={props.label}
          colour={colour}
          start
        />
      )}
    </>
  ) : (
    <>
      {ray(0, AIM_WIDTH, FAINT_OPACITY)}
      {[-spread, spread].map((aside) => ray(aside, AIM_SPREAD_WIDTH, FAINTER_OPACITY))}
    </>
  );
}

/** A text on a dark ground, e.g. the name under a Combatant: its middle, or its left edge, at `x`, its top at `y`. */
function Plate(props: { x: number; y: number; text: string; colour: string; start?: boolean }) {
  const high = SYMBOL_SIZE * METRE * NAME_SHARE;
  const size = high * 0.6;
  // Half of the size of its letters is about how wide one is, as is what stands at either end.
  const wide = (props.text.length + 1) * size * 0.56;
  const left = props.start === true ? props.x : props.x - wide / 2;
  return (
    <>
      <rect x={left} y={props.y} width={wide} height={high} rx={high / 4} fill={DISC} />
      <text
        x={left + wide / 2}
        y={props.y + high / 2}
        fontSize={size}
        fontWeight={600}
        fill={props.colour}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {props.text}
      </text>
    </>
  );
}

/** How far under the feet of a Combatant its strips end, in px of the picture; 0 where it has none. */
const stripsDown = (strips: readonly HelpStrip[]): number => {
  const size = SYMBOL_SIZE * METRE;
  return strips.length === 0
    ? 0
    : size * STRIP_TOP +
        strips.reduce(
          (sum, strip) => sum + size * (strip.thick ? STRIP_THICK : STRIP_THIN) + size * STRIP_RIM,
          0,
        );
};

/** The strips under the feet of a Combatant, one under the other on a dark ground. */
function Strips(props: { x: number; y: number; strips: readonly HelpStrip[] }) {
  const size = SYMBOL_SIZE * METRE;
  const width = size * 1.5;
  const rim = size * STRIP_RIM;
  const heights = props.strips.map((strip) => size * (strip.thick ? STRIP_THICK : STRIP_THIN));
  const left = props.x - width / 2;
  const top = props.y + size * STRIP_TOP;
  const topOf = (index: number): number =>
    top + heights.slice(0, index).reduce((sum, height) => sum + height + rim, 0);
  return (
    <>
      <rect
        x={left - rim}
        y={top - rim}
        width={width + rim * 2}
        height={heights.reduce((sum, height) => sum + height + rim, rim)}
        fill={STRIP_BACK}
      />
      {props.strips.map((strip, index) => (
        <rect
          key={index}
          x={left}
          y={topOf(index)}
          width={width * strip.share}
          height={heights[index]}
          style={{ fill: strip.colour }}
        />
      ))}
    </>
  );
}

export function HelpScene({ content }: { content: HelpSceneContent }) {
  const { wide, deep } = content;
  const figures = [...(content.figures ?? [])].sort((one, other) => one.at.z - other.at.z);
  const symbols = content.symbols ?? [];
  // The picture reaches as high as its highest symbol or figure does.
  const reach = [
    ...symbols.map(
      (item) =>
        ((item.height ?? SYMBOL_HEIGHT) * UPRIGHT + SYMBOL_SIZE / 2) * METRE - item.at.z * METRE * FLOOR,
    ),
    ...figures.map((item) => 1.9 * UPRIGHT * METRE - item.at.z * METRE * FLOOR),
  ];
  const above = Math.max(0, ...reach) + 4;
  const width = wide * METRE;
  const height = deep * METRE * FLOOR;
  const left = 4;
  // And as low as its lowest name does.
  const nameTop = (figure: (typeof figures)[number]): number => {
    const strips = stripsDown(figure.strips ?? []);
    return (
      figure.at.z * METRE * FLOOR +
      strips +
      SYMBOL_SIZE * METRE * (strips > 0 ? NAME_UNDER_STRIPS : NAME_UNDER)
    );
  };
  const below = Math.max(
    left,
    ...figures.map((figure) =>
      figure.name === undefined ? 0 : nameTop(figure) + SYMBOL_SIZE * METRE * NAME_SHARE - height + 2,
    ),
  );
  const tiles: ReactNode[] = [];
  for (let x = 0; x <= wide; x += 1) {
    tiles.push(<line key={`x${x}`} x1={x * METRE} x2={x * METRE} y1={0} y2={height} />);
  }
  for (let z = 0; z <= deep; z += 1) {
    tiles.push(<line key={`z${z}`} x1={0} x2={width} y1={z * METRE * FLOOR} y2={z * METRE * FLOOR} />);
  }
  return (
    <svg
      className="help-scene"
      width={width + left * 2}
      height={height + above + below}
      viewBox={`${-left} ${-above} ${width + left * 2} ${height + above + below}`}
      aria-hidden="true"
    >
      <rect width={width} height={height} fill={MAP_PALETTE.floor} />
      {(content.tints ?? []).map((tint) => (
        <rect
          key={`${tint.tile.x},${tint.tile.y}`}
          x={tint.tile.x * METRE}
          y={tint.tile.y * METRE * FLOOR}
          width={METRE}
          height={METRE * FLOOR}
          fill={tint.colour}
          opacity={tintOpacity(tint.strength)}
        />
      ))}
      {(content.shade ?? []).map((item) => (
        <rect
          key={`${item.tile.x},${item.tile.y}`}
          x={item.tile.x * METRE}
          y={item.tile.y * METRE * FLOOR}
          width={METRE}
          height={METRE * FLOOR}
          fill={MAP_PALETTE.combat.sight}
          opacity={item.opacity}
        />
      ))}
      <g stroke={MAP_PALETTE.grid} strokeWidth={1}>
        {tiles}
      </g>
      {(content.frames ?? []).map((frame) => (
        <Frame key={`${frame.x},${frame.y}`} x={frame.x} y={frame.y} />
      ))}
      {(content.rings ?? []).map((ring, index) => (
        <Ring key={index} {...ring} />
      ))}
      {(content.outlines ?? []).flatMap((outline, index) =>
        tileOutline(outline.tile).map((bar, side) => (
          <Bar key={`${index}-${side}`} bar={bar} colour={outline.colour} />
        )),
      )}
      {(content.goTos ?? []).map((mark, index) => (
        <g key={index}>
          {destinationMark(mark.tile).map((bar, arm) => (
            <Bar key={arm} bar={bar} colour="#000000" more={GO_TO_OUTLINE} />
          ))}
          {destinationMark(mark.tile).map((bar, arm) => (
            <Bar key={arm} bar={bar} colour={mark.colour} />
          ))}
        </g>
      ))}
      {(content.lines ?? []).flatMap((line, index) =>
        tacticsLineStretches(line.from, line.to, line.dashed).map((stretch, part) => (
          <Stretch key={`${index}-${part}`} stretch={stretch} colour={line.colour} />
        )),
      )}
      {figures.map((figure, index) => (
        <g key={index} style={figure.outlined === true ? { filter: outlineFilter(figure.side) } : undefined}>
          <g
            transform={`translate(${figure.at.x * METRE} ${figure.at.z * METRE * FLOOR}) scale(${figure.turned === true ? -METRE : METRE} ${METRE * UPRIGHT})`}
            opacity={figure.ghost === true ? GHOST_OPACITY : 1}
          >
            <Figure side={figure.side} pose={figure.pose ?? 'standing'} />
          </g>
        </g>
      ))}
      {figures.map((figure, index) =>
        figure.strips === undefined || figure.strips.length === 0 ? null : (
          <Strips
            key={index}
            x={figure.at.x * METRE}
            y={figure.at.z * METRE * FLOOR}
            strips={figure.strips}
          />
        ),
      )}
      {(content.sightLines ?? []).map((line, index) => (
        <SightLine key={index} {...line} />
      ))}
      {(content.aims ?? []).map((aim, index) => (
        <Aim key={index} {...aim} />
      ))}
      {figures.map((figure, index) =>
        figure.name === undefined ? null : (
          <Plate
            key={index}
            x={figure.at.x * METRE}
            y={nameTop(figure)}
            text={figure.name}
            colour={MAP_PALETTE.highlight}
          />
        ),
      )}
      {symbols.map((item, index) => (
        <Over
          key={index}
          symbol={item.symbol}
          x={item.at.x * METRE}
          y={item.at.z * METRE * FLOOR - (item.height ?? SYMBOL_HEIGHT) * METRE * UPRIGHT}
          colour={item.colour}
          opacity={item.opacity ?? 1}
        />
      ))}
    </svg>
  );
}

/** The picture of the PoV view: how large it is, where its ground begins, and how large a figure in it is, in px. */
const POV = { wide: 216, high: 132, horizon: 62, metre: 62 } as const;

/**
 * The PoV view: the ground ahead of a Combatant, and while it aims, an opponent behind a Half-wall, with the circles of
 * the Spread and the cross at the Aim point.
 */
export function HelpPov({ content }: { content: HelpPovContent }) {
  const { wide, high, horizon, metre } = POV;
  const wall = { top: 84, left: content.aiming ? 46 : 120, right: content.aiming ? 170 : 176 };
  return (
    <svg
      className="help-scene help-pov"
      width={wide}
      height={high}
      viewBox={`0 0 ${wide} ${high}`}
      aria-hidden="true"
    >
      <rect width={wide} height={horizon} fill={MAP_PALETTE.background} />
      <rect y={horizon} width={wide} height={high - horizon} fill={MAP_PALETTE.floor} />
      {content.aiming ? (
        <g transform={`translate(${wide / 2} 128) scale(${-metre} ${metre})`}>
          <Figure side="enemies" pose="raised" />
        </g>
      ) : null}
      <rect
        x={wall.left}
        y={wall.top}
        width={wall.right - wall.left}
        height={content.aiming ? high - wall.top : 14}
        fill={MAP_PALETTE.mono.piece}
      />
      <rect
        x={wall.left}
        y={wall.top}
        width={wall.right - wall.left}
        height={3}
        fill={MAP_PALETTE.highlight}
      />
      {content.circles === true ? (
        <>
          <circle className="spread-start" cx={wide / 2 + 3} cy={54} r={50} />
          <circle className="spread-fire" cx={wide / 2 + 3} cy={54} r={12} />
        </>
      ) : null}
      {content.aiming ? <SpreadCircles x={wide / 2 + 3} y={54} spread={38} half={19} /> : null}
    </svg>
  );
}
