/**
 * CSIM, Map selection: the screen over the Combat simulator on which the Game designer selects its Combat map: every
 * Combat map as a card with its picture from above, in the groups of `map-selection.ts`, beside the selected one, which
 * is shown larger, with the Mission that is fought on it. Nothing in the simulator changes until the Combat map is used.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { SIDES, SIDE_NAMES, type CombatMap, type PieceCatalog, type Side } from '../../engine/index.ts';
import { areaOutline } from '../tactical-combat/map-from-above.ts';
import { MAP_PALETTE } from '../tactical-combat/palette.ts';
import { enemyLook } from '../enemy-look.ts';
import { drawFigureBody, readPalette } from '../figure-body.ts';
import { groupDigits } from '../format.ts';
import {
  areaText,
  belongsTo,
  cardFacts,
  detailFacts,
  purposeOf,
  type MapEntry,
  type MapFact,
  type MapGroup,
} from '../map-selection.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { Button, CloseControl } from '../ui.tsx';
import { MapFromAbove } from './MapFromAbove.tsx';

/** How far beyond the part of the list in view the pictures are drawn, so that none is seen to come. */
const DRAWN_AHEAD = '400px';

const shapeOf = (map: CombatMap): CSSProperties =>
  ({ '--map-shape': map.width / map.height }) as CSSProperties;

/** A Combat map from above, with a line around each Starting area in its Side colour. */
function MapPicture({ map, pieces }: { map: CombatMap; pieces: PieceCatalog }) {
  const lines = useMemo(
    () => SIDES.map((side) => ({ side, line: areaOutline(map, pieces, side) })),
    [map, pieces],
  );
  return (
    <MapFromAbove
      shown={{ map, pieces }}
      sides={SIDES}
      label={`${map.name} from above, with both Starting areas`}
    >
      <svg className="map-areas" viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="none">
        {lines.map(({ side, line }) => (
          <path key={side} d={line} stroke={MAP_PALETTE.areas[side]} />
        ))}
      </svg>
    </MapFromAbove>
  );
}

/** Which line goes around the Starting area of which side, and what else is told of each. */
const AreaKey = (props: { tellOf?: (side: Side) => string }) => (
  <span className="map-area-key">
    {SIDES.map((side) => (
      <span key={side}>
        <span className="map-area-mark" style={{ borderColor: MAP_PALETTE.areas[side] }} />
        Starting area of the {SIDE_NAMES[side]}
        {props.tellOf === undefined ? null : <span className="muted">{props.tellOf(side)}</span>}
      </span>
    ))}
  </span>
);

/** Figures of a Combat map, each over its name. */
const Facts = (props: { facts: readonly MapFact[] }) => (
  <span className="map-facts">
    {props.facts.map(({ name, value, title }) => (
      <span key={name} title={title}>
        <span className="figure">{value}</span>
        <span className="map-fact-name">{name}</span>
      </span>
    ))}
  </span>
);

function MapCard(props: {
  entry: MapEntry;
  pieces: PieceCatalog;
  isCustom: boolean;
  isSelected: boolean;
  onSelect: () => void;
  onUse: () => void;
}) {
  const { entry, pieces } = props;
  const { map, mission } = entry;
  const level = mission?.operationLevel ?? null;
  const card = useRef<HTMLButtonElement>(null);
  const [isDrawn, setDrawn] = useState(false);
  useEffect(() => {
    const element = card.current;
    if (isDrawn || element === null) {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (seen) => {
        if (seen.some(({ isIntersecting }) => isIntersecting)) {
          setDrawn(true);
        }
      },
      { root: element.closest('.map-groups'), rootMargin: DRAWN_AHEAD },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [isDrawn]);
  const facts = useMemo(() => cardFacts(entry, pieces), [entry, pieces]);
  return (
    <button
      ref={card}
      type="button"
      className="map-card"
      data-testid={`map-card-${map.id}`}
      data-map={map.id}
      data-sound="select"
      aria-pressed={props.isSelected}
      onClick={props.onSelect}
      onDoubleClick={props.onUse}
    >
      <span className="map-card-picture" style={shapeOf(map)}>
        {isDrawn ? <MapPicture map={map} pieces={pieces} /> : null}
      </span>
      <span className="map-card-head">
        <span className="map-card-name" title={map.name}>
          {map.name}
        </span>
        {level === null ? null : (
          <span className="muted" title={`Faction operation level ${groupDigits(level)}`}>
            Level {groupDigits(level)}
          </span>
        )}
      </span>
      <span className="map-card-purpose" title={belongsTo(entry) || undefined}>
        {purposeOf(entry, props.isCustom)}
      </span>
      <Facts facts={facts} />
    </button>
  );
}

/** The figure of an EnemyArchetype, as the replay of a Quick combat draws its Enemies. */
function EnemyFigure(props: { order: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const element = canvas.current;
    const pen = element?.getContext('2d') ?? null;
    if (element === null || pen === null) {
      return;
    }
    const scale = window.devicePixelRatio || 1;
    element.width = Math.round(element.clientWidth * scale);
    element.height = Math.round(element.clientHeight * scale);
    pen.scale(scale, scale);
    const [width, height] = [element.clientWidth, element.clientHeight];
    drawFigureBody(
      pen,
      { look: enemyLook(props.order), health: 1, armor: 0, condition: 'ableToFight' },
      [width / 2, height / 2],
      width,
      1,
      readPalette(element),
    );
  }, [props.order]);
  return <canvas ref={canvas} className="map-enemy-figure" aria-hidden="true" />;
}

/** The selected Combat map: its picture as large as there is room for, its Mission, and the Enemies who are on it. */
function SelectedMap(props: {
  entry: MapEntry;
  pieces: PieceCatalog;
  isCustom: boolean;
  hasTeams: boolean;
  onUse: (withEnemies: boolean) => void;
}) {
  const { entry, pieces } = props;
  const { map, mission } = entry;
  const facts = useMemo(() => detailFacts(entry, pieces), [entry, pieces]);
  const whole = belongsTo(entry);
  return (
    <section className="map-details" aria-label={map.name} data-testid="map-details" data-map={map.id}>
      <header>
        <h2>{map.name}</h2>
        <p data-testid="map-details-purpose">
          {purposeOf(entry, props.isCustom)}
          {whole === '' ? null : <span className="muted">{` · ${whole}`}</span>}
        </p>
      </header>
      <div className="map-details-picture" style={shapeOf(map)}>
        <MapPicture map={map} pieces={pieces} />
      </div>
      <AreaKey tellOf={(side) => areaText(map, pieces, side)} />
      <Facts facts={facts} />
      {mission === null ? null : (
        <div className="map-enemies" data-testid="map-enemies">
          <h3 title="Their level in each of the twelve Attributes">Enemies and their level</h3>
          <ul>
            {mission.enemies.map(({ archetype, name, level, order, count }) => (
              <li key={archetype}>
                <EnemyFigure order={order} />
                <span className="figure">{groupDigits(count)}</span>
                <span className="map-enemy-name">{name}</span>
                <span className="figure muted">{level}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="map-details-actions">
        <Button
          kind="primary"
          testId="map-use"
          tooltip={`Show this Combat map in the simulator${props.hasTeams ? '. Both teams stay as they are' : ''}`}
          onClick={() => {
            props.onUse(false);
          }}
        >
          Use this map
        </Button>
        {mission === null || !props.hasTeams ? null : (
          <Button
            testId="map-use-enemies"
            tooltip={`Show this Combat map in the simulator, and make its Enemies' side the ${groupDigits(mission.enemyCount)} Enemies of this Mission`}
            onClick={() => {
              props.onUse(true);
            }}
          >
            Use with its Enemies
          </Button>
        )}
      </div>
    </section>
  );
}

/** The card that an arrow key leads to from the selected one: the next or the one before, or the nearest above or below. */
function cardToward(key: string, cards: readonly HTMLElement[], from: HTMLElement): HTMLElement | null {
  const at = cards.indexOf(from);
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    return cards[at + (key === 'ArrowLeft' ? -1 : 1)] ?? null;
  }
  const own = from.getBoundingClientRect();
  const way = key === 'ArrowUp' ? -1 : 1;
  const beyond = cards
    .map((card) => ({ card, box: card.getBoundingClientRect() }))
    .filter(({ box }) => (box.top - own.top) * way > 1)
    .toSorted(
      (a, b) =>
        Math.abs(a.box.top - own.top) - Math.abs(b.box.top - own.top) ||
        Math.abs(a.box.left - own.left) - Math.abs(b.box.left - own.left),
    );
  return beyond[0]?.card ?? null;
}

export function CombatMapSelection(props: {
  groups: readonly MapGroup[];
  pieces: PieceCatalog;
  /** The `id` of the Combat map that the simulator shows, at which the screen opens; null while it shows none. */
  shown: string | null;
  /** Whether the simulator has two teams, which the Enemies of a Mission can join; it has unless this says otherwise. */
  hasTeams?: boolean;
  /** Shows a Combat map in the simulator, with the Enemies of its Mission as the Enemies' side where asked for. */
  onUse: (entry: MapEntry, withEnemies: boolean) => void;
  onClose: () => void;
}) {
  const { groups, pieces, shown, onUse, onClose } = props;
  const entries = groups.flatMap((group) => group.entries);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected =
    entries.find(({ id }) => id === selectedId) ?? entries.find(({ map }) => map.id === shown) ?? entries[0];
  const isCustom = (entry: MapEntry): boolean =>
    groups.some((group) => group.id === 'custom' && group.entries.includes(entry));
  const list = useRef<HTMLDivElement>(null);
  // The screen opens at the Combat map that the simulator shows, whose card has the keys.
  useLayoutEffect(() => {
    const card = list.current?.querySelector<HTMLElement>('.map-card[aria-pressed="true"]');
    card?.scrollIntoView({ block: 'center' });
    card?.focus({ preventScroll: true });
  }, []);
  // The keys of the simulator beneath wait. An arrow key goes to the next card, Enter uses that of the card with the keys,
  // and Escape goes back.
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keys.current = (event) => {
    event.stopImmediatePropagation();
    const cards = [...(list.current?.querySelectorAll<HTMLElement>('.map-card') ?? [])];
    const card = cards.find((each) => each === document.activeElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      playSound(SOUND.back);
      onClose();
    } else if (event.key === 'Enter' && card !== undefined && selected !== undefined) {
      event.preventDefault();
      playSound(SOUND.main);
      onUse(entries[cards.indexOf(card)] ?? selected, false);
    } else if (event.key.startsWith('Arrow') && card !== undefined) {
      event.preventDefault();
      const next = cardToward(event.key, cards, card);
      if (next !== null) {
        playSound(SOUND.select);
        setSelectedId(entries[cards.indexOf(next)]?.id ?? null);
        next.focus();
      }
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      keys.current(event);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
  return (
    <div
      className="map-selection"
      role="dialog"
      aria-modal="true"
      aria-label="Combat maps"
      data-testid="map-selection"
    >
      <header className="map-selection-head">
        <h1>Combat maps</h1>
        <AreaKey />
        <CloseControl testId="map-selection-close" onClose={onClose} />
      </header>
      <div className="map-selection-body">
        <div className="map-groups" ref={list}>
          {groups.map((group) => (
            <section key={group.id} data-testid={`map-group-${group.id}`}>
              <h2>
                {group.name} <span className="figure muted">{groupDigits(group.entries.length)}</span>
              </h2>
              <div className="map-cards">
                {group.entries.map((entry) => (
                  <MapCard
                    key={entry.id}
                    entry={entry}
                    pieces={pieces}
                    isCustom={group.id === 'custom'}
                    isSelected={entry === selected}
                    onSelect={() => {
                      setSelectedId(entry.id);
                    }}
                    onUse={() => {
                      onUse(entry, false);
                    }}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
        {selected === undefined ? null : (
          <SelectedMap
            entry={selected}
            pieces={pieces}
            isCustom={isCustom(selected)}
            hasTeams={props.hasTeams ?? true}
            onUse={(withEnemies) => {
              onUse(selected, withEnemies);
            }}
          />
        )}
      </div>
    </div>
  );
}
