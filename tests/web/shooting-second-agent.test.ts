/**
 * SSIM, Shooter and target, Second Agent: where the Shooting simulator places it, and the share of the shots that hits
 * it.
 */
import { describe, expect, it } from 'vite-plus/test';
import { shootingGround, type TilePosition } from '../../src/engine/index.ts';
import { pieceCatalogOfTools } from '../../src/web/tactical-combat/map-model.ts';
import { placedCombat, shotPictureOf, type PlacedCombat } from '../../src/web/shooting/measure.ts';
import {
  openingShootingControls,
  shootingControlsOf,
  type ShootingControls,
  type ShootingValues,
} from '../../src/web/shooting/options.ts';
import { handlingOf } from '../../src/web/shooting/shot.ts';
import { ok, startEngine } from '../helpers/engine.ts';

const SHOOTER: TilePosition = { x: 10, y: 23 };
const TARGET: TilePosition = { x: 10, y: 3 };

/** The screen's Tactical combat with the Second Agent on, with other controls than those it opens with. */
async function screenWith(controls: Partial<ShootingControls>) {
  const tools = (await startEngine()).engine.session.combatSimulator;
  const values: ShootingValues = {
    variant: null,
    handlings: ok(tools.getWeaponHandlings()),
    parameters: ok(tools.getTacticalCombatParameters()),
  };
  const all: ShootingControls = {
    ...openingShootingControls(),
    shooterTile: SHOOTER,
    targetTile: TARGET,
    secondAgent: true,
    ...controls,
  };
  const ground = shootingGround(pieceCatalogOfTools(tools), TARGET, {
    sandbags: false,
    edge: 'none',
    wallToLeanFrom: false,
  });
  const handling = handlingOf(all, values.handlings);
  const content = ok(tools.getContent());
  if (handling === null) {
    throw new Error('The Game build has no Weapon handling of the rifle.');
  }
  const combat = placedCombat(tools, content, ground, values, handling, all);
  if (!combat.ok) {
    throw new Error(combat.message);
  }
  return { tools, combat };
}

const secondOf = (combat: PlacedCombat) => (combat.ok ? combat.second : null);

describe('SSIM: Second Agent', () => {
  it('stands next to the shooter toward the target until it is dragged, and keeps the Tile it was dragged to while it may stand there', async () => {
    expect(secondOf((await screenWith({ secondAgent: false })).combat)).toBeNull();
    const { combat } = await screenWith({});
    expect(secondOf(combat)).toMatchObject({ tile: { x: 10, y: 22 }, follows: true });
    const dragged = { x: 11, y: 15 };
    expect(secondOf((await screenWith({ secondTile: dragged })).combat)).toMatchObject({
      tile: dragged,
      follows: false,
    });
    // On the Tile of the shooter it may not stand.
    expect(secondOf((await screenWith({ secondTile: SHOOTER })).combat)).toMatchObject({
      tile: { x: 10, y: 22 },
      follows: true,
    });
  });

  it('takes from a shot what its body stands in the way of: next to a shooter that is not Kneeling, nothing while it kneels and all while it stands', async () => {
    const chances = async (controls: Partial<ShootingControls>) => {
      const { tools, combat } = await screenWith(controls);
      const shown = shotPictureOf(tools, combat, { spread: 3, trained: 3 }, null, false);
      return shown.ok ? (shown.picture.ends[0] ?? null) : null;
    };
    const alone = await chances({ secondAgent: false });
    expect(await chances({})).toEqual(alone);
    expect((await chances({ secondKneeling: false }))?.hitChance ?? 0).toBe(0);
    // Halfway to the target the shots pass low enough to hit one that kneels.
    expect((await chances({ secondTile: { x: 10, y: 10 } }))?.combatant).toBeGreaterThan(0);
  });

  it('opens off and Kneeling where the setting kept before knows nothing of it', () => {
    const controls = shootingControlsOf(JSON.stringify({ controls: { shootingLevel: 620 } }));
    expect(controls).toMatchObject({
      shootingLevel: 620,
      secondAgent: false,
      secondKneeling: true,
      secondTile: null,
    });
  });
});
