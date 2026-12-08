/**
 * SSIM, Values: the edits of the Shooting values that the setting Shooting simulator options keeps, and Copy as GDR
 * text, which copies `weapon_handlings.yaml` and `tactical_combat_parameters.yaml` with the Shooting values in them.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { parseAllDocuments } from 'yaml';
import { shootingValuesGdrText } from '../../src/engine/index.ts';
import { keptEdits, shootingValuesOf, type ShootingValues } from '../../src/web/shooting/options.ts';
import { combatSeeds } from '../../src/web/shooting/fire.ts';
import { gdrCopyText, valueOfText, valueText, withHandlingEdit } from '../../src/web/shooting/values.ts';
import { ok, startEngine } from '../helpers/engine.ts';

async function gameBuildValues(): Promise<ShootingValues> {
  const tools = (await startEngine()).engine.session.combatSimulator;
  return { handlings: ok(tools.getWeaponHandlings()), parameters: ok(tools.getTacticalCombatParameters()) };
}

/** The GDRs of a YAML text, as plain values. */
const documentsOf = (text: string): unknown[] => parseAllDocuments(text).map((document) => document.toJS());

/** The GDRs of a GDR file of the Game build, as plain values. */
const authored = (path: string): unknown[] =>
  documentsOf(readFileSync(join(import.meta.dirname, '..', '..', 'content', path), 'utf8'));

/** The text of each file of a copied text, by the path its line names. */
function filesOf(copied: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const part of copied.split(/^# content\//m).slice(1)) {
    const [path = '', ...lines] = part.split('\n');
    files.set(path, lines.join('\n'));
  }
  return files;
}

describe('SSIM: Values', () => {
  it('shows and reads a value in the units of its GDR', () => {
    expect(valueText(540, 'hundredths')).toBe('5.4');
    expect(valueText(46, 'hundredths')).toBe('0.46');
    expect(valueText(30, 'whole')).toBe('30');
    expect(valueText(null, 'hundredths')).toBe('');
    expect(valueOfText('5.4', 'hundredths', false)).toBe(540);
    expect(valueOfText('0.07', 'hundredths', false)).toBe(7);
    expect(valueOfText('', 'hundredths', true)).toBeNull();
    expect(valueOfText('', 'whole', false)).toBeNaN();
  });

  it('keeps no edit that sets the value of the Game build', async () => {
    const base = await gameBuildValues();
    const rifle = base.handlings.find((item) => item.weapon === 'rifle');
    const edits = withHandlingEdit({ handlings: {}, parameters: {} }, base, 'rifle', 'startSpread', 612);
    expect(edits.handlings).toEqual({ rifle: { startSpread: 612 } });
    const back = withHandlingEdit(edits, base, 'rifle', 'startSpread', rifle?.startSpread ?? null);
    expect(back.handlings).toEqual({});
  });

  it('gives each Volley a Tactical combat of its own unless Aim again is on', () => {
    expect(combatSeeds({ aimAgain: false, seed: 'S#2', volleys: 3 })).toEqual(['S#2#1', 'S#2#2', 'S#2#3']);
    expect(combatSeeds({ aimAgain: true, seed: 'S#2', volleys: 3 })).toEqual(['S#2']);
  });

  it('drops the edits of a Weapon or a property that the Game build no longer has', async () => {
    const base = await gameBuildValues();
    const kept = keptEdits(base, {
      handlings: { rifle: { startSpread: 600, aimTime: 3 }, no_such_weapon: { raise: 5 } },
      parameters: { burstInterval: 4, 'shotTypes.noSuchShot.aim': 2 },
    });
    expect(kept).toEqual({ handlings: { rifle: { startSpread: 600 } }, parameters: { burstInterval: 4 } });
  });

  it('copies both GDR files, each after a line naming it, with the edited values in the units of the GDR', async () => {
    const base = await gameBuildValues();
    const weaponHandlings = 'tactical-combat/weapon_handlings.yaml';
    const parameters = 'tactical-combat/tactical_combat_parameters.yaml';

    // Without an edit, the files hold the GDRs of the Game build.
    const unedited = filesOf(gdrCopyText(shootingValuesGdrText(base.handlings, base.parameters)));
    expect([...unedited.keys()]).toEqual([weaponHandlings, parameters]);
    expect(documentsOf(unedited.get(weaponHandlings) ?? '')).toEqual(authored(weaponHandlings));
    expect(documentsOf(unedited.get(parameters) ?? '')).toEqual(authored(parameters));

    // An edit stands in place of the value it changes, as its GDR authors it.
    const values = shootingValuesOf(base, {
      handlings: { rifle: { startSpread: 612 } },
      parameters: { 'shotTypes.snapShot.aim': 2, 'standardStep.unsteadiness': 175 },
    });
    const edited = filesOf(gdrCopyText(shootingValuesGdrText(values.handlings, values.parameters)));
    const handlings = documentsOf(edited.get(weaponHandlings) ?? '') as Record<string, unknown>[];
    const expected = (authored(weaponHandlings) as Record<string, unknown>[]).map((gdr) =>
      gdr['weapon'] === 'rifle' ? { ...gdr, start_spread: 6.12 } : gdr,
    );
    expect(handlings).toEqual(expected);
    const [tactical] = documentsOf(edited.get(parameters) ?? '') as Record<string, Record<string, unknown>>[];
    expect(tactical?.['snap_shot']).toEqual({ aim: 2, fires: 1 });
    expect(tactical?.['standard_step']?.['unsteadiness']).toBe(1.75);
  });
});
