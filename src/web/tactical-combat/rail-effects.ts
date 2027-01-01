/**
 * CSIM, Demolition simulator, Rail weapons: what is seen of a shot of a rail weapon but for the chunks: its beam, the glow
 * at its muzzle and along its way, and at each Piece that it pierced the sparks and the dust, as "Combat Map Blast Lab"
 * draws them, an Artifact of 2026-12-06. Each follows from the shot and from the time of the Tactical combat alone, so that a
 * paused one holds it still. Nothing here reads a browser.
 */
import { hash } from '../../simulators/hash.ts';
import {
  DUST,
  GLOW,
  LAB_SECOND,
  putPuff,
  putSpark,
  type BlastLight,
  type PuffPlan,
  type Puffs,
  type SparkPlan,
  type Sparks,
} from './blast-effects.ts';
import type { ScenePoint } from './combat-view.ts';
import type { ShotLine, Wreck } from './voxel-holes.ts';

/** A beam, which grows thin and dark over its life. Each time of an effect is in seconds of the lab. */
interface BeamLook {
  readonly radius: number;
  readonly life: number;
  readonly colour: string;
  readonly glow: number;
}

/** How a rail weapon fires, as the lab draws it. */
export interface RailLook {
  readonly beams: readonly BeamLook[];
  /** The glow at the muzzle: how long, how wide as it starts and as it ends, and how bright. */
  readonly muzzle: {
    readonly life: number;
    readonly from: number;
    readonly to: number;
    readonly bright: number;
  };
  readonly light: { readonly strength: number; readonly life: number; readonly reach: number };
  /** The air glows along the way of the shot, one glow for each so many metres; null where it does not. */
  readonly trail: number | null;
}

const MUZZLE_COLOUR = [0.6, 0.9, 1] as const;
const TRAIL_COLOUR = [0.5, 0.78, 1] as const;
const LIGHT_COLOUR = '#7fd8f0';

export const RAIL_GUN_LOOK: RailLook = {
  beams: [
    { radius: 0.045, life: 0.5, colour: '#e6fbff', glow: 1 },
    { radius: 0.13, life: 0.32, colour: '#b99cff', glow: 0.45 },
  ],
  muzzle: { life: 0.16, from: 1.1, to: 1.8, bright: 1.5 },
  light: { strength: 22, life: 0.2, reach: 6 },
  trail: 0.45,
};

export const RAIL_MINIGUN_LOOK: RailLook = {
  beams: [{ radius: 0.02, life: 0.07, colour: '#bff0ff', glow: 0.9 }],
  muzzle: { life: 0.06, from: 0.45, to: 0.7, bright: 1.2 },
  light: { strength: 10, life: 0.08, reach: 5 },
  trail: null,
};

/** What is seen of one shot, or of what fell after it, from `at` on, in Time Units, for `lasts` seconds of the lab. */
export interface RailEffect {
  readonly at: number;
  readonly lasts: number;
  readonly puffs: readonly PuffPlan[];
  readonly sparks: readonly { readonly from: ScenePoint; readonly plan: SparkPlan }[];
  /** Null for what fell. */
  readonly shot: { readonly look: RailLook; readonly from: ScenePoint; readonly to: ScenePoint } | null;
}

/** A Piece that was hit gives sparks and dust for each so many Voxels that came off, and no more than for so many times that. */
const HIT = { voxels: 20, most: 8 } as const;
/** What falls raises dust from at most this many of its lumps. */
const FALL_DUST = { share: 0.3, most: 40 } as const;
const AT_REST = { vx: 0, vy: 0, vz: 0, delay: 0, drag: 0, lift: 0, heat: 0, grey: 0, opacity: 0, bright: 0 };

/** Numbers by chance, one after another, which are always the same for the same `seed`. */
function chances(seed: number): () => number {
  let drawn = 0;
  return () => {
    drawn += 1;
    return hash(seed * 7919 + Math.floor(drawn / 97) * 389, (drawn % 97) + 1);
  };
}

const lastsOf = (puffs: readonly PuffPlan[], sparks: RailEffect['sparks'], least: number): number =>
  Math.max(least, ...puffs.map(({ life }) => life), ...sparks.map(({ plan }) => plan.life));

const turned = (chance: () => number): Pick<PuffPlan, 'turn' | 'spin' | 'seed'> => ({
  turn: chance() * 2 * Math.PI,
  spin: (chance() - 0.5) * 1.6,
  seed: chance(),
});

/** A shot along `line`, which leaves the muzzle at `muzzle` and did `wrecks`; `ground` is whether the ground ended it. */
export function shotEffect(
  look: RailLook,
  shot: {
    readonly seed: number;
    readonly at: number;
    readonly muzzle: ScenePoint;
    readonly line: ShotLine;
    readonly wrecks: readonly Wreck[];
    readonly ground: boolean;
  },
): RailEffect {
  const { muzzle, line, wrecks } = shot;
  const chance = chances(shot.seed);
  const { toward } = line;
  const to = {
    x: line.from.x + toward.x * line.length,
    y: line.from.y + toward.y * line.length,
    z: line.from.z + toward.z * line.length,
  };
  const puffs: PuffPlan[] = [];
  const sparks: { from: ScenePoint; plan: SparkPlan }[] = [];
  puffs.push({
    ...AT_REST,
    ...turned(chance),
    ...muzzle,
    kind: GLOW,
    colour: MUZZLE_COLOUR,
    life: look.muzzle.life,
    from: look.muzzle.from,
    to: look.muzzle.to,
    bright: look.muzzle.bright,
  });
  if (look.trail !== null) {
    const length = Math.hypot(to.x - muzzle.x, to.y - muzzle.y, to.z - muzzle.z);
    for (let along = 0.4; along < length; along += look.trail) {
      puffs.push({
        ...AT_REST,
        ...turned(chance),
        kind: GLOW,
        colour: TRAIL_COLOUR,
        x: muzzle.x + toward.x * along + (chance() - 0.5) * 0.1,
        y: muzzle.y + toward.y * along + (chance() - 0.5) * 0.1,
        z: muzzle.z + toward.z * along + (chance() - 0.5) * 0.1,
        vx: (chance() - 0.5) * 0.5,
        vy: (chance() - 0.5) * 0.5,
        vz: (chance() - 0.5) * 0.5,
        life: 0.35 + chance() * 0.6,
        from: 0.12,
        to: 0.45,
        bright: 0.55,
      });
    }
  }
  for (const { at, lumps, voxels } of wrecks) {
    const cells = Math.min(HIT.most, Math.ceil(voxels / HIT.voxels));
    for (let cell = 0; cell < cells; cell += 1) {
      const lump = lumps[Math.floor(chance() * lumps.length)];
      const from = lump === undefined ? at : { x: lump.x, y: lump.y, z: lump.z };
      for (let spark = 0; spark < 3; spark += 1) {
        const speed = 3 + chance() * 9;
        sparks.push({
          from,
          plan: {
            vx: toward.x * speed + (chance() - 0.5) * 6,
            vy: chance() * 4,
            vz: toward.z * speed + (chance() - 0.5) * 6,
            life: 0.15 + chance() * 0.35,
          },
        });
      }
      if (chance() < 0.5) {
        puffs.push({
          ...AT_REST,
          ...turned(chance),
          ...from,
          kind: DUST,
          vx: toward.x * (0.5 + chance() * 1.5),
          vy: 0.2 + chance() * 0.5,
          vz: toward.z * (0.5 + chance() * 1.5),
          life: 0.8 + chance(),
          from: 0.25,
          to: 0.9 + chance() * 0.5,
          drag: 2,
          opacity: 0.26,
        });
      }
    }
  }
  if (shot.ground) {
    for (let spark = 0; spark < 5; spark += 1) {
      sparks.push({
        from: { x: to.x, y: 0.05, z: to.z },
        plan: {
          vx: (chance() - 0.5) * 6,
          vy: 1 + chance() * 4,
          vz: (chance() - 0.5) * 6,
          life: 0.2 + chance() * 0.3,
        },
      });
    }
    puffs.push({
      ...AT_REST,
      ...turned(chance),
      kind: DUST,
      x: to.x,
      y: 0.1,
      z: to.z,
      vy: 0.6,
      life: 0.7 + chance() * 0.5,
      from: 0.2,
      to: 0.8,
      drag: 2,
      opacity: 0.25,
    });
  }
  return {
    at: shot.at,
    lasts: lastsOf(puffs, sparks, Math.max(look.light.life, ...look.beams.map(({ life }) => life))),
    puffs,
    sparks,
    shot: { look, from: muzzle, to },
  };
}

/** The dust of what fell, one puff for some of its lumps, which sinks with them. */
export function fallEffect(seed: number, at: number, wrecks: readonly Wreck[]): RailEffect {
  const chance = chances(seed + 0.5);
  const lumps = wrecks.flatMap((wreck) => wreck.lumps);
  const share = Math.min(FALL_DUST.share, FALL_DUST.most / Math.max(1, lumps.length));
  const puffs = lumps
    .filter(() => chance() < share)
    .map(({ x, y, z }): PuffPlan => ({
      ...AT_REST,
      ...turned(chance),
      kind: DUST,
      x,
      y,
      z,
      vx: chance() - 0.5,
      vy: -0.5,
      vz: chance() - 0.5,
      life: 1 + chance(),
      from: 0.4,
      to: 1.3,
      drag: 1.5,
      opacity: 0.28,
    }));
  return { at, lasts: lastsOf(puffs, [], 0), puffs, sparks: [], shot: null };
}

/** Whether anything of an effect is still seen at a time, in Time Units. */
export const isSeen = ({ at, lasts }: RailEffect, time: number): boolean => (time - at) / LAB_SECOND < lasts;

/** A beam as it is drawn at one time: `glow` is how bright it is, from 0 to 1. */
interface RailBeam {
  readonly from: ScenePoint;
  readonly to: ScenePoint;
  readonly width: number;
  readonly colour: string;
  readonly glow: number;
}

const NOWHERE = { x: 0, z: 0 } as const;

/**
 * The beams and the lights of the effects at a time. Their puffs and sparks are written into `room`, after those of the
 * Blasts, and where there is no room for more, the rest is left out.
 */
export function railParts(
  effects: readonly RailEffect[],
  time: number,
  room: { readonly puffs: Puffs; readonly sparks: Sparks },
): { readonly beams: readonly RailBeam[]; readonly lights: readonly BlastLight[] } {
  const { puffs, sparks } = room;
  const beams: RailBeam[] = [];
  const lights: BlastLight[] = [];
  // The latest first, so that of more than there is room for those are left out that fade already.
  for (let place = effects.length - 1; place >= 0; place -= 1) {
    const effect = effects[place] as RailEffect;
    const since = (time - effect.at) / LAB_SECOND;
    if (since < 0 || since >= effect.lasts) {
      continue;
    }
    for (const plan of effect.puffs) {
      if (since < plan.life && puffs.count < puffs.most) {
        putPuff(puffs, puffs.count, plan, NOWHERE, 1, since);
        puffs.count += 1;
      }
    }
    for (const { from, plan } of effect.sparks) {
      if (since < plan.life && sparks.count < sparks.most) {
        putSpark(sparks, sparks.count, plan, from, 1, since, false);
        sparks.count += 1;
      }
    }
    if (effect.shot === null) {
      continue;
    }
    const { look, from, to } = effect.shot;
    for (const { radius, life, colour, glow } of look.beams) {
      const share = since / life;
      if (share < 1) {
        beams.push({
          from,
          to,
          width: 2 * radius * (1 - 0.8 * share),
          colour,
          glow: glow * (1 - share) ** 2,
        });
      }
    }
    const { strength, life, reach } = look.light;
    if (since < life) {
      lights.push({
        at: from,
        strength: strength * (1 - since / life) ** 2,
        reach,
        decay: 1.4,
        heat: 1,
        colour: LIGHT_COLOUR,
      });
    }
  }
  return { beams, lights };
}
