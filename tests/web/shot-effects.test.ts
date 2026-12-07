/**
 * Tests of CSIM2, Combatants on the Map view, Fire: what is drawn of a shot at each time of the Tactical combat, that
 * it is the same whenever it is drawn, and how a hit shakes the figure of its target, on the module that decides them
 * without a browser.
 */
import { describe, expect, it } from 'vite-plus/test';
import { shotFamily, type ShotKind } from '../../src/web/combat-replay.ts';
import { shotGain, shotLook } from '../../src/web/combat-replay-shots.ts';
import type { ScenePoint } from '../../src/web/combat-v2/combat-view.ts';
import { SHOT_KINDS } from '../../src/web/combat-v2/figure-parts.ts';
import {
  DUST_PUFFS,
  SHAKE_REACH,
  SHOT_EFFECT_TIME,
  FLASH_LEAST,
  SHOT_TIMES,
  hitFlash,
  hitShake,
  impactPoint,
  landsAfter,
  shotEffectParts,
  shotEffects,
  shotLine,
  type EffectParts,
  type EffectPart,
  type ShotEffect,
} from '../../src/web/combat-v2/shot-effects.ts';

const SHOTS: readonly ShotKind[] = SHOT_KINDS;
const KINETIC = SHOTS.filter((shot) => shotFamily(shot) === 'kinetic');
const ENERGY = SHOTS.filter((shot) => shotFamily(shot) === 'energy');

const MUZZLE: ScenePoint = { x: 2.5, y: 1.25, z: 2.5 };
const TARGET: ScenePoint = { x: 2.5, y: 1, z: 10.5 };

/** A fixture shot: a rifle fired south at the start of the Tactical combat, which hits a Combatant where it ends. */
const shotOf = (values: Partial<ShotEffect> = {}): ShotEffect => ({
  firedAt: 0,
  muzzle: MUZZLE,
  target: TARGET,
  shot: 'rifle',
  hit: true,
  stopped: false,
  first: true,
  damage: 10,
  index: 3,
  targetId: 'target',
  harm: null,
  ...values,
});

/** What is drawn of a shot this many Time Units after its Fire. */
const after = (shot: ShotEffect, age: number): EffectParts => shotEffectParts(shot, shot.firedAt + age);

const NOTHING: EffectParts = { streaks: [], balls: [], lights: [], smoke: [] };

/** The parts of a shot that are drawn as streaks and balls. */
const drawn = (parts: EffectParts): Set<EffectPart> =>
  new Set([...parts.streaks, ...parts.balls].map((item) => item.part));

const streaksOf = (parts: EffectParts, part: EffectPart) =>
  parts.streaks.filter((item) => item.part === part);
const ballsOf = (parts: EffectParts, part: EffectPart) => parts.balls.filter((item) => item.part === part);

const distance = (a: ScenePoint, b: ScenePoint): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const along = (from: ScenePoint, toward: ScenePoint, far: number): ScenePoint => ({
  x: from.x + toward.x * far,
  y: from.y + toward.y * far,
  z: from.z + toward.z * far,
});

function expectPoint(point: ScenePoint, expected: ScenePoint): void {
  expect(point.x).toBeCloseTo(expected.x);
  expect(point.y).toBeCloseTo(expected.y);
  expect(point.z).toBeCloseTo(expected.z);
}

/** The look of a kinetic shot and of an energy shot, as the Combat replay holds it. */
function kineticLook(shot: ShotKind) {
  const look = shotLook(shot);
  if (look.family !== 'kinetic') {
    throw new Error(`${shot} is no kinetic shot`);
  }
  return look;
}
function energyLook(shot: ShotKind) {
  const look = shotLook(shot);
  if (look.family !== 'energy') {
    throw new Error(`${shot} is no energy shot`);
  }
  return look;
}

/** A time so short that nothing drawn changes in it, added to a sum of two times to be past it whatever its rounding. */
const JUST = 1e-9;

/** Times from the Fire of a shot to past the end of everything drawn of it, a tenth of a Time Unit apart. */
const AGES = Array.from({ length: Math.ceil(SHOT_EFFECT_TIME * 10) + 20 }, (_, step) => step / 10);

describe('CSIM2: Combatants on the Map view, Fire', () => {
  it('draws nothing of a shot before its Fire, and nothing once the longest of its parts has ended', () => {
    for (const shot of SHOTS) {
      for (const hit of [true, false]) {
        const fired = shotOf({ shot, hit, firedAt: 40 });
        expect(shotEffectParts(fired, 39.99)).toEqual(NOTHING);
        expect(shotEffectParts(fired, 0)).toEqual(NOTHING);
        expect(after(fired, SHOT_EFFECT_TIME)).toEqual(NOTHING);
        expect(after(fired, SHOT_EFFECT_TIME * 3)).toEqual(NOTHING);
        // A kinetic shot and an energy shot are drawn from the Fire on.
        expect(drawn(after(fired, 0)).size > 0).toBe(shotFamily(shot) !== 'blade');
      }
    }
    // The time is that of the part seen longest: some shot is still drawn, or still makes its target flash, just
    // before it.
    const late = SHOTS.map((shot) => {
      const fired = shotOf({ shot, harm: { took: 'health', share: 1 } });
      const parts = after(fired, SHOT_EFFECT_TIME - 0.01);
      return (
        parts.smoke.length + parts.streaks.length + parts.balls.length > 0 ||
        hitFlash([fired], SHOT_EFFECT_TIME - 0.01, 'target') !== null
      );
    });
    expect(late.some(Boolean)).toBe(true);
    expect(SHOT_EFFECT_TIME).toBeGreaterThanOrEqual(Math.max(...Object.values(SHOT_TIMES)));
  });

  it('draws nothing of a blade, which is no shot of a Tactical combat', () => {
    const blade = shotOf({ shot: 'blade' });
    for (const age of AGES) {
      expect(after(blade, age)).toEqual(NOTHING);
    }
    expect(hitShake([blade], 0, 'target')).toEqual({ x: 0, z: 0 });
  });

  it('a kinetic shot that hits: the flash and its light, the round on its way, then the glow and the sparks', () => {
    const shot = shotOf();
    const look = kineticLook(shot.shot);
    const { flash, light, flight, glow, sparks } = SHOT_TIMES;

    // At the Fire: the flash and its light at the muzzle, and the round still in the weapon.
    const fired = after(shot, 0);
    expect(drawn(fired)).toEqual(
      new Set<EffectPart>(['flash', 'round', ...(look.trail ? (['trail'] as const) : [])]),
    );
    expect(ballsOf(fired, 'flash').every((ball) => distance(ball.at, MUZZLE) === 0)).toBe(true);
    expect(fired.lights).toHaveLength(1);
    expect(fired.lights[0]!.strength).toBeGreaterThan(0);
    expectPoint(ballsOf(fired, 'round')[0]!.at, MUZZLE);

    // The flash and the light fade, and are gone after their times.
    const glowOf = (age: number) => Math.max(...ballsOf(after(shot, age), 'flash').map((ball) => ball.glow));
    expect(glowOf(flash / 2)).toBeLessThan(glowOf(0));
    expect(drawn(after(shot, flash)).has('flash')).toBe(false);
    expect(after(shot, light / 2).lights[0]!.strength).toBeLessThan(fired.lights[0]!.strength);
    expect(after(shot, light).lights).toEqual([]);

    // The round crosses from the muzzle to its target in the time of its flight, at a steady pace.
    for (const share of [0.25, 0.5, 0.75]) {
      const flying = after(shot, flight * share);
      const head = ballsOf(flying, 'round');
      expect(head).toHaveLength(1);
      expectPoint(head[0]!.at, {
        x: MUZZLE.x + (TARGET.x - MUZZLE.x) * share,
        y: MUZZLE.y + (TARGET.y - MUZZLE.y) * share,
        z: MUZZLE.z + (TARGET.z - MUZZLE.z) * share,
      });
      // Its streak ends at its head and trails behind it, toward the muzzle.
      const streak = streaksOf(flying, 'round')[0]!;
      expectPoint(streak.to, head[0]!.at);
      expect(distance(streak.from, MUZZLE)).toBeLessThan(distance(streak.to, MUZZLE));
      // Nothing of the hit shows before the round lands.
      expect(drawn(flying).has('glow')).toBe(false);
      expect(drawn(flying).has('spark')).toBe(false);
    }

    // As it lands the round is gone, and the glow and every spark start on the side of the target it came from.
    const landed = after(shot, flight);
    expect(drawn(landed).has('round')).toBe(false);
    const impact = impactPoint(shot);
    expect(ballsOf(landed, 'glow')).toHaveLength(1);
    expectPoint(ballsOf(landed, 'glow')[0]!.at, impact);
    expect(streaksOf(landed, 'spark')).toHaveLength(look.sparks);
    for (const spark of streaksOf(landed, 'spark')) {
      expectPoint(spark.to, impact);
    }
    // The sparks fly back toward the shooter and away from where they started.
    for (const spark of streaksOf(after(shot, flight + 0.5), 'spark')) {
      expect(spark.to.z).toBeLessThan(impact.z);
      expect(distance(spark.to, impact)).toBeGreaterThan(0.05);
    }
    // The glow and the sparks are gone after their times, counted from the landing.
    expect(drawn(after(shot, flight + glow / 2)).has('glow')).toBe(true);
    expect(drawn(after(shot, flight + glow + JUST)).has('glow')).toBe(false);
    expect(drawn(after(shot, flight + sparks / 2)).has('spark')).toBe(true);
    expect(drawn(after(shot, flight + sparks + JUST)).has('spark')).toBe(false);
  });

  it('the smoke of a kinetic shot rises from its muzzle, and is gone after its time', () => {
    for (const kind of KINETIC) {
      const shot = shotOf({ shot: kind });
      const look = kineticLook(kind);
      const early = after(shot, 1);
      const later = after(shot, 3);
      expect(early.smoke).toHaveLength(look.smoke);
      early.smoke.forEach((puff, index) => {
        expect(puff.opacity).toBeGreaterThan(0);
        expect(puff.at.y).toBeGreaterThan(MUZZLE.y);
        // Each puff has risen and spread further two Time Units on.
        expect(later.smoke[index]!.at.y).toBeGreaterThan(puff.at.y);
        expect(later.smoke[index]!.radius).toBeGreaterThan(puff.radius);
      });
      expect(after(shot, SHOT_TIMES.smoke).smoke).toEqual([]);
    }
    // An energy shot leaves none.
    for (const kind of ENERGY) {
      expect(AGES.every((age) => after(shotOf({ shot: kind }), age).smoke.length === 0)).toBe(true);
    }
  });

  it('a kinetic shot that hits no Combatant crosses to the point at which it ended, and neither glows nor sparks', () => {
    const shot = shotOf({ hit: false, targetId: null });
    const { flight } = SHOT_TIMES;
    // Its line runs from the muzzle to that point, whatever it hit there, as the line of a hit does.
    for (const line of [shotLine(shot), shotLine(shotOf())]) {
      expectPoint(along(MUZZLE, line.toward, line.reach), TARGET);
    }
    // The round is halfway there at half its flight, and is gone once it is there.
    const halfway = ballsOf(after(shot, flight / 2), 'round');
    expect(halfway).toHaveLength(1);
    expectPoint(halfway[0]!.at, along(MUZZLE, shotLine(shot).toward, shotLine(shot).reach / 2));
    expect(drawn(after(shot, flight)).has('round')).toBe(false);
    // Its trail never runs past that point.
    for (const age of AGES) {
      for (const trail of streaksOf(after(shot, age), 'trail')) {
        expect(distance(MUZZLE, trail.to)).toBeLessThanOrEqual(shotLine(shot).reach + 1e-9);
      }
    }

    for (const age of AGES) {
      const parts = drawn(after(shot, age));
      expect(parts.has('glow')).toBe(false);
      expect(parts.has('spark')).toBe(false);
    }
  });

  it('a shot that a Piece or the ground stopped ends in a small puff of dust, and no other shot does', () => {
    const { dust } = SHOT_TIMES;
    // The smoke of a muzzle stays near the muzzle, so what is near the point at which the shot ended is its dust.
    const dustOf = (shot: ShotEffect, age: number) =>
      after(shot, age).smoke.filter((puff) => distance(puff.at, TARGET) < 1);
    for (const kind of [...KINETIC, ...ENERGY]) {
      const lands = landsAfter(kind);
      const stopped = shotOf({ shot: kind, hit: false, targetId: null, stopped: true });
      // Nothing of it shows before the shot lands, and nothing once its time is over.
      if (lands > 0) {
        expect(dustOf(stopped, lands - 0.01), kind).toEqual([]);
      }
      expect(dustOf(stopped, lands + dust + JUST), kind).toEqual([]);
      const early = dustOf(stopped, lands + 0.5);
      const late = dustOf(stopped, lands + 3);
      expect(early, kind).toHaveLength(DUST_PUFFS);
      expect(late, kind).toHaveLength(DUST_PUFFS);
      early.forEach((puff, index) => {
        expect(puff.opacity, kind).toBeGreaterThan(0);
        // It is thrown back toward the shooter, and then spreads and thins.
        expect(puff.at.z, kind).toBeLessThan(TARGET.z);
        expect(late[index]!.radius, kind).toBeGreaterThan(puff.radius);
        expect(late[index]!.opacity, kind).toBeLessThan(puff.opacity);
      });
      // A shot that nothing stopped, and one that hit a Combatant, end in no dust.
      for (const other of [shotOf({ shot: kind, hit: false, targetId: null }), shotOf({ shot: kind })]) {
        expect(
          AGES.every((age) => dustOf(other, age).length === 0),
          kind,
        ).toBe(true);
      }
    }
  });

  it('a Fire of several shots flashes, lights, and smokes once, with the first of its shots', () => {
    for (const kind of [...KINETIC, ...ENERGY]) {
      const further = shotOf({ shot: kind, first: false, index: 3.5 });
      for (const age of AGES) {
        const parts = after(further, age);
        expect(drawn(parts).has('flash'), kind).toBe(false);
        expect(parts.lights, kind).toEqual([]);
        expect(parts.smoke, kind).toEqual([]);
      }
      expect(drawn(after(shotOf({ shot: kind }), 0)).has('flash'), kind).toBe(true);
      // Each of its shots crosses, and shows what it hit.
      expect(drawn(after(further, 0)).has(shotFamily(kind) === 'kinetic' ? 'round' : 'beam'), kind).toBe(
        true,
      );
      expect(drawn(after(further, landsAfter(kind))).has('glow'), kind).toBe(true);
    }
    // The eight shots of one Fire of a `shotgun`: one light, and eight rounds, each a streak without a dot.
    const shots = Array.from({ length: 8 }, (_, place) =>
      shotOf({ shot: 'shotgun', first: place === 0, index: 3 + place / 64 }),
    );
    expect(shotEffects(shots, 0).lights).toHaveLength(1);
    const flying = shotEffects(shots, SHOT_TIMES.flight / 2);
    expect(streaksOf(flying, 'round')).toHaveLength(8);
    expect(ballsOf(flying, 'round')).toEqual([]);
    expect(kineticLook('shotgun').head).toBe(0);
    // Every other kinetic shot has a round with a dot.
    for (const kind of KINETIC.filter((item) => item !== 'shotgun')) {
      expect(ballsOf(after(shotOf({ shot: kind }), SHOT_TIMES.flight / 2), 'round'), kind).toHaveLength(1);
    }
  });

  it('an energy shot: the beam is there at once from the muzzle to its target, holds, and fades', () => {
    const { beamHold, beamFade, glow, embers } = SHOT_TIMES;
    for (const kind of ENERGY) {
      const shot = shotOf({ shot: kind });
      const look = energyLook(kind);
      const fired = after(shot, 0);
      const beams = streaksOf(fired, 'beam');
      expect(beams.length).toBeGreaterThan(0);
      for (const beam of beams) {
        expect(beam.from).toEqual(MUZZLE);
        expectPoint(beam.to, TARGET);
      }
      // Only the strongest beam has a halo.
      expect(beams.some((beam) => beam.colour === 'beamFringe')).toBe(look.fringe);
      expect(fired.lights).toHaveLength(1);
      // No round crosses: the hit shows at the Fire, on the side of the target the beam came from.
      expect(drawn(fired).has('round')).toBe(false);
      expectPoint(ballsOf(fired, 'glow')[0]!.at, impactPoint(shot));
      expect(ballsOf(fired, 'ember')).toHaveLength(look.embers);

      // The beam is as bright through its hold, fades after it, and is gone after its fade.
      const brightest = (age: number) =>
        Math.max(...streaksOf(after(shot, age), 'beam').map((beam) => beam.glow));
      expect(brightest(beamHold / 2)).toBe(brightest(0));
      expect(brightest(beamHold + beamFade / 2)).toBeLessThan(brightest(0));
      expect(drawn(after(shot, beamHold + beamFade)).has('beam')).toBe(false);
      expect(drawn(after(shot, glow)).has('glow')).toBe(false);
      expect(drawn(after(shot, embers)).has('ember')).toBe(false);

      // A beam that hits no Combatant ends at the point at which the shot ended, and nothing of a hit shows.
      const missed = shotOf({ shot: kind, hit: false, targetId: null });
      for (const beam of streaksOf(after(missed, 0), 'beam')) {
        expectPoint(beam.to, TARGET);
      }
      for (const age of AGES) {
        const parts = drawn(after(missed, age));
        expect(parts.has('glow')).toBe(false);
        expect(parts.has('ember')).toBe(false);
      }
    }
  });

  it('a hit shows between the shooter and its target, where the figure of the target does not hide it', () => {
    for (const kind of [...KINETIC, ...ENERGY]) {
      const shot = shotOf({ shot: kind, muzzle: { x: 0.5, y: 1.25, z: 9.5 } });
      const impact = impactPoint(shot);
      const whole = distance(shot.muzzle, shot.target);
      // On the line of the shot, short of the target, and far nearer to it than to the shooter.
      expect(distance(shot.muzzle, impact) + distance(impact, shot.target)).toBeCloseTo(whole);
      expect(distance(impact, shot.target)).toBeGreaterThan(0);
      expect(distance(impact, shot.target)).toBeLessThan(whole / 4);
    }
  });

  it('a round glows in Tracer, and that of a sighted shot in Tracer red', () => {
    for (const kind of KINETIC) {
      const round = streaksOf(after(shotOf({ shot: kind }), SHOT_TIMES.flight / 2), 'round')[0]!;
      expect(round.colour).toBe(kineticLook(kind).red ? 'tracerRed' : 'tracer');
    }
    expect(KINETIC.some((kind) => kineticLook(kind).red)).toBe(true);
  });

  it('the higher the effective weapon damage, the longer the streak of a round and the thicker a beam', () => {
    const damages = [0, 10, 40];
    for (const kind of KINETIC) {
      // Late in its flight a round has come farther than its streak is long.
      const lengths = damages.map((damage) => {
        const streak = streaksOf(after(shotOf({ shot: kind, damage }), SHOT_TIMES.flight * 0.9), 'round')[0]!;
        expect(distance(streak.from, streak.to)).toBeCloseTo(kineticLook(kind).streak * shotGain(damage));
        return distance(streak.from, streak.to);
      });
      expect(lengths.toSorted((a, b) => a - b)).toEqual(lengths);
      expect(lengths[2]).toBeGreaterThan(lengths[0]!);
    }
    for (const kind of ENERGY) {
      const widths = damages.map((damage) =>
        Math.max(...streaksOf(after(shotOf({ shot: kind, damage }), 0), 'beam').map((beam) => beam.width)),
      );
      expect(widths.toSorted((a, b) => a - b)).toEqual(widths);
      expect(widths[2]).toBeGreaterThan(widths[0]!);
      expect(widths[1]! / widths[0]!).toBeCloseTo(shotGain(10) / shotGain(0));
    }
  });
});

describe('CSIM2: Combatants on the Map view, Fire, the same whenever it is drawn', () => {
  it('draws a shot the same at the same time, in whatever order the times are asked for', () => {
    for (const shot of SHOTS) {
      for (const hit of [true, false]) {
        const fired = shotOf({ shot, hit, firedAt: 12 });
        const forward = AGES.map((age) => after(fired, age));
        // E.g. the slider of the replay dragged back over the same shot.
        const backward = AGES.toReversed().map((age) => after(fired, age));
        expect(backward.toReversed()).toEqual(forward);
      }
    }
  });

  it('draws a shot by the time since its Fire alone, whenever it was fired', () => {
    for (const shot of SHOTS) {
      for (const hit of [true, false]) {
        // Times whose difference is exact in binary, so that the two are compared at the very same age.
        for (const age of [0, 0.25, 0.5, 0.75, 1.5, 3]) {
          expect(shotEffectParts(shotOf({ shot, hit, firedAt: 64 }), 64 + age)).toEqual(
            shotEffectParts(shotOf({ shot, hit, firedAt: 0 }), age),
          );
        }
      }
    }
  });

  it('gives each shot what differs from shot to shot by its place in the Tactical log', () => {
    const landedFor = SHOT_TIMES.flight + 0.5;
    const sparksOf = (index: number) => streaksOf(after(shotOf({ index }), landedFor), 'spark');
    expect(sparksOf(3)).toEqual(sparksOf(3));
    expect(sparksOf(4)).not.toEqual(sparksOf(3));
    // Sparks fly each their own way.
    const ends = sparksOf(3).map(
      (spark) => `${spark.to.x.toFixed(3)},${spark.to.y.toFixed(3)},${spark.to.z.toFixed(3)}`,
    );
    expect(new Set(ends).size).toBe(ends.length);
  });

  it('draws some shots as each of them alone is drawn, and leaves out those that are over or not yet fired', () => {
    const rifle = shotOf({ firedAt: 10 });
    const laser = shotOf({ shot: 'laser_rifle', firedAt: 10.5, index: 4, hit: false });
    const over = shotOf({ firedAt: 10 - SHOT_EFFECT_TIME, index: 5 });
    const coming = shotOf({ firedAt: 30, index: 6 });
    const time = 11;
    const both = shotEffects([rifle, over, laser, coming], time);
    const first = shotEffectParts(rifle, time);
    const second = shotEffectParts(laser, time);
    expect(both).toEqual({
      streaks: [...first.streaks, ...second.streaks],
      balls: [...first.balls, ...second.balls],
      lights: [...first.lights, ...second.lights],
      smoke: [...first.smoke, ...second.smoke],
    });
    expect(both.streaks.length).toBeGreaterThan(first.streaks.length);
    expect(shotEffects([], time)).toEqual(NOTHING);
  });
});

describe('CSIM2: Combatants on the Map view, Fire, the shake of a hit', () => {
  it('lands a round after its flight, and a beam at once', () => {
    for (const kind of KINETIC) {
      expect(landsAfter(kind)).toBe(SHOT_TIMES.flight);
    }
    for (const kind of ENERGY) {
      expect(landsAfter(kind)).toBe(0);
    }
    expect(SHOT_TIMES.flight).toBeGreaterThan(0);
  });

  it('knocks the figure of the target back along the shot as it lands, and lets it sway back to where it stands', () => {
    const shot = shotOf();
    const lands = landsAfter(shot.shot);
    const shaken = (age: number) => hitShake([shot], age, 'target');
    // Nothing before the round lands.
    expect(shaken(0)).toEqual({ x: 0, z: 0 });
    expect(shaken(lands * 0.9)).toEqual({ x: 0, z: 0 });
    // As it lands: the whole reach, away from the shooter, which stands to the north.
    const knock = SHAKE_REACH * shotGain(shot.damage);
    expect(shaken(lands).x).toBeCloseTo(0);
    expect(shaken(lands).z).toBeCloseTo(knock);
    // It sways to both sides of where it stands, never farther than the knock, and comes to rest.
    const sway = Array.from({ length: 48 }, (_, step) => shaken(lands + (SHOT_TIMES.shake * step) / 48).z);
    expect(Math.min(...sway)).toBeLessThan(0);
    expect(Math.max(...sway.map(Math.abs))).toBeCloseTo(knock);
    expect(Math.abs(sway.at(-1)!)).toBeLessThan(knock / 10);
    expect(shaken(lands + SHOT_TIMES.shake + JUST)).toEqual({ x: 0, z: 0 });
    // The same at the same time, whenever it is asked for.
    expect(shaken(lands + 0.4)).toEqual(shaken(lands + 0.4));
  });

  it('a hit that took armor or health makes its target flash, the stronger the greater the share it took', () => {
    const lands = landsAfter('rifle');
    const flashOf = (shot: ShotEffect, time = lands) => hitFlash([shot], time, 'target');
    // A hit that took nothing, a miss, and a shot at another Combatant flash nothing.
    expect(flashOf(shotOf())).toBeNull();
    expect(flashOf(shotOf({ hit: false, harm: { took: 'armor', share: 1 } }))).toBeNull();
    expect(hitFlash([shotOf({ harm: { took: 'armor', share: 1 } })], lands, 'another')).toBeNull();
    // All the armor: a full flash as the shot lands, and none before.
    const whole = shotOf({ harm: { took: 'armor', share: 1 } });
    expect(flashOf(whole)).toEqual({ took: 'armor', strength: 1 });
    expect(flashOf(whole, lands - JUST)).toBeNull();
    // A tenth of the armor: a faint one, yet seen.
    const tenth = flashOf(shotOf({ harm: { took: 'armor', share: 0.1 } }))!;
    expect(tenth.strength).toBeCloseTo(FLASH_LEAST + (1 - FLASH_LEAST) * 0.1);
    // It fades, and is gone.
    expect(flashOf(whole, lands + SHOT_TIMES.hitFlash / 2)!.strength).toBeLessThan(0.5);
    expect(flashOf(whole, lands + SHOT_TIMES.hitFlash)).toBeNull();
    // Of several hits the strongest flash is seen.
    const health = shotOf({ harm: { took: 'health', share: 0.5 } });
    expect(hitFlash([shotOf({ harm: { took: 'armor', share: 0.1 } }), health], lands, 'target')?.took).toBe(
      'health',
    );
  });

  it('shakes only the figure a hit landed on, the farther the higher the effective weapon damage', () => {
    const lands = landsAfter('rifle');
    expect(hitShake([shotOf()], lands, 'another')).toEqual({ x: 0, z: 0 });
    expect(hitShake([shotOf({ targetId: null })], lands, 'target')).toEqual({ x: 0, z: 0 });
    expect(hitShake([shotOf({ hit: false })], lands, 'target')).toEqual({ x: 0, z: 0 });
    const light = hitShake([shotOf({ damage: 5 })], lands, 'target').z;
    const heavy = hitShake([shotOf({ damage: 35 })], lands, 'target').z;
    expect(heavy).toBeGreaterThan(light);
    expect(heavy / light).toBeCloseTo(shotGain(35) / shotGain(5));
    // A beam shakes its target at the Fire.
    const beam = shotOf({ shot: 'laser_rifle' });
    expect(hitShake([beam], 0, 'target').z).toBeCloseTo(SHAKE_REACH * shotGain(beam.damage));
  });

  it('adds the shakes of the hits that land on one figure', () => {
    const fromNorth = shotOf();
    const fromWest = shotOf({ muzzle: { x: -5.5, y: 1.25, z: 10.5 }, index: 4 });
    const lands = landsAfter('rifle');
    const knock = SHAKE_REACH * shotGain(fromNorth.damage);
    const both = hitShake([fromNorth, fromWest], lands, 'target');
    expect(both.x).toBeCloseTo(knock);
    expect(both.z).toBeCloseTo(knock);
  });
});
