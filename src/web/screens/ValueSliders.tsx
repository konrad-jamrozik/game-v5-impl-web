/**
 * VALUES, Sliders: beside a value that a drawing shows better than its number stands a slider. While it is dragged, the
 * drawings follow what it holds, and once it is let go, by pointer, key, or leaving it, the value becomes part of the
 * Variant that is tried, as one typed into its field does.
 */
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { ValuePlace } from '../../simulators/variants/values.ts';
import { groupDigits } from '../format.ts';
import { sliderFill } from '../slider.ts';
import { placeText, type ValueEditing } from '../variants/value-editing.ts';

/** What the sliders of a tab hold while they are dragged, in the units of a Variant, by the key of each slider. */
export type Drafts = Readonly<Record<string, number>>;

/** From where to where a slider goes, and by which steps. */
export interface SliderRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export function ValueSlider({
  label,
  testId,
  value,
  range: { min, max, step },
  shown = groupDigits(value),
  onDrag,
  onRelease,
}: {
  label: string;
  testId: string;
  value: number;
  range: SliderRange;
  /** How the value reads beside the slider, e.g. "20%". */
  shown?: string;
  onDrag: (value: number) => void;
  onRelease: () => void;
}) {
  return (
    <label className="value-slider" title={label}>
      <span className="value-slider-name">{label}</span>
      <span className="slider" style={{ '--fill': sliderFill(value, min, max) } as CSSProperties}>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={label}
          data-testid={testId}
          onChange={(event) => {
            onDrag(Number(event.target.value));
          }}
          onPointerUp={onRelease}
          onKeyUp={onRelease}
          onBlur={onRelease}
        />
      </span>
      <span className="figure value-slider-value">{shown}</span>
    </label>
  );
}

/** The drafts of the sliders of a tab, and how each of them is handed over to the Variant once it is let go. */
export interface Sliding {
  readonly drafts: Drafts;
  readonly drag: (key: string, value: number) => void;
  /** Enters what a slider holds as the text that `textOf` makes of it, and lets the slider follow the value again. */
  readonly release: (key: string, place: ValuePlace, textOf?: (value: number) => string) => void;
}

export function useSliding(editing: ValueEditing): Sliding {
  const [drafts, setDrafts] = useState<Drafts>({});
  return {
    drafts,
    drag: (key, value) => {
      setDrafts((held) => ({ ...held, [key]: value }));
    },
    release: (key, place, textOf = String) => {
      const value = drafts[key];
      if (value === undefined) {
        return;
      }
      editing.enter([{ place, text: textOf(value) }]);
      setDrafts(({ [key]: _released, ...others }) => others);
    },
  };
}

/** The slider of one value of a group, in the units of the GDR file, in which a Variant holds it. */
export function PlaceSlider({
  sliding,
  place,
  label,
  range,
  current,
  unit = '',
}: {
  sliding: Sliding;
  place: ValuePlace;
  label: string;
  range: SliderRange;
  /** The value as the Variant that is tried has it, in the units of the GDR file. */
  current: number;
  /** What follows the number beside the slider, e.g. " Tiles". */
  unit?: string;
}) {
  const key = placeText(place);
  const value = sliding.drafts[key] ?? current;
  return (
    <ValueSlider
      label={label}
      testId={`slider-${key}`}
      value={value}
      range={range}
      shown={`${groupDigits(value)}${unit}`}
      onDrag={(next) => {
        sliding.drag(key, next);
      }}
      onRelease={() => {
        sliding.release(key, place);
      }}
    />
  );
}

/** The width that an element has on the screen, measured again whenever it changes, so that a drawing fills it. */
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const box = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const own = box.current;
    if (own === null) {
      return undefined;
    }
    const observer = new ResizeObserver(([entry]) => {
      setWidth(entry?.contentRect.width ?? 0);
    });
    observer.observe(own);
    return () => {
      observer.disconnect();
    };
  }, []);
  return [box, width];
}

/** A value of the catalog in the units of the GDR file, where the catalog holds it in hundredths. */
export const inFileUnits = (hundredths: number): number => hundredths / 100;

/** What a slider holds, or the value of the catalog, as the catalog holds it in hundredths. */
export const inHundredths = (drafts: Drafts, place: ValuePlace, hundredths: number): number => {
  const draft = drafts[placeText(place)];
  return draft === undefined ? hundredths : Math.round(100 * draft);
};
