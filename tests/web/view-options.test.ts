/**
 * Tests of CSIM2, View options: what the Global configuration setting Combat simulator V2 view options holds, and what
 * the screen opens with.
 */
import { describe, expect, it } from 'vite-plus/test';
import { SETTINGS } from '../../src/engine/session/global-configuration.ts';
import {
  OPENING_VIEW_OPTIONS,
  VIEW_OPTIONS_SETTING,
  viewOptionsOf,
  viewOptionsText,
} from '../../src/web/combat-v2/view-options.ts';

describe('CSIM2: View options', () => {
  it('the Game build default is what each control is said to open at', () => {
    const setting = SETTINGS.find((item) => item.setting === VIEW_OPTIONS_SETTING);
    expect(setting?.name).toBe('Combat simulator V2 view options');
    expect(viewOptionsOf(setting?.gameBuildDefault)).toEqual(OPENING_VIEW_OPTIONS);
    expect(OPENING_VIEW_OPTIONS).toEqual({
      mapId: '',
      teams: null,
      // Setup, Explosives: no field is set, so each holds what it opens at.
      explosives: { agents: {}, enemies: {} },
      seed: '1',
      plainViewOn: false,
      logExpanded: false,
      cutWalls: true,
      look: 'textured',
      roofsShown: true,
      crownsShown: true,
      gridShown: true,
      legendExpanded: true,
      panel: 'wide',
      speed: 1,
      tileScoresOn: false,
      scoreTerm: 'score',
      scoresWhole: false,
      sightOf: 'selected',
      sightLinesOn: true,
      aimLinesOn: true,
      spreadConeOn: false,
      knowledge: 'everything',
      contactsOn: true,
      taskSymbolsOn: true,
      exposureSymbolsOn: true,
      healthBarsOn: true,
      strainBarsOn: true,
      namesOn: false,
      goToMarks: 'tiles',
      ordersByPointerOn: false,
      agentsFolded: false,
      enemiesFolded: false,
      sidesFolded: false,
      selectedFolded: false,
      strainFolded: false,
      // PCAT, Panel: Show opens at "One kind", Voxel outlines off, Break at "Nothing", and the Kinds with the first.
      catalogueShow: 'oneKind',
      catalogueOutlines: false,
      catalogueBreak: 'nothing',
      catalogueKind: '',
    });
  });

  it('the setting holds what each control was last set to, and permits it', () => {
    const values = {
      baseSkill: '100',
      currentHealth: '30',
      maxHealth: '30',
      exhaustion: '0',
      weaponDamage: '12',
      armor: '5',
    };
    const left = {
      ...OPENING_VIEW_OPTIONS,
      mapId: 'depot',
      seed: '17',
      logExpanded: true,
      teams: {
        team: 'squad',
        site: 'cult_base',
        agents: [
          {
            weapon: 'rifle',
            armorItem: 'vest',
            values,
            profile: 'marksman_profile',
            attributes: { stealth: '160' },
          },
        ],
        enemies: [{ archetype: 'initiate', values, attributes: { composure: '20' } }],
      },
      explosives: { agents: { frag_grenade: 3, rocket: 1 }, enemies: { frag_grenade: 0 } },
      legendExpanded: false,
      crownsShown: false,
      panel: 'hidden' as const,
      speed: 0.1,
      aimLinesOn: false,
      spreadConeOn: true,
      plainViewOn: true,
      knowledge: 'enemies' as const,
      contactsOn: false,
      strainBarsOn: false,
      strainFolded: true,
      exposureSymbolsOn: false,
      goToMarks: 'paths' as const,
      catalogueShow: 'allKinds' as const,
      catalogueOutlines: true,
      catalogueBreak: 'explosive:rocket',
      catalogueKind: 'sedan',
    };
    const text = viewOptionsText(left);
    expect(viewOptionsOf(text)).toEqual(left);
    const setting = SETTINGS.find((item) => item.setting === VIEW_OPTIONS_SETTING)!;
    expect(setting.isPermitted(text)).toBe(true);
    expect(setting.isPermitted('')).toBe(true);
    expect(setting.isPermitted('[]')).toBe(false);
    expect(setting.isPermitted(true)).toBe(false);
  });

  it('an option the setting does not hold, or holds a value for that its control does not offer, opens as it does', () => {
    expect(
      viewOptionsOf(
        '{"speed":3,"watched":"nobody","cutWalls":"no","legendExpanded":false,"catalogueShow":"everything"}',
      ),
    ).toEqual({
      ...OPENING_VIEW_OPTIONS,
      legendExpanded: false,
    });
    // Teams that are not whole, e.g. a row without its values, are dropped for the teams the setup opens with.
    expect(
      viewOptionsOf('{"seed":5,"teams":{"team":"a","site":"b","agents":[{"weapon":"rifle"}],"enemies":[]}}'),
    ).toEqual(OPENING_VIEW_OPTIONS);
    // Setup, Explosives: a count that is no whole number from 0 to 9 is dropped, so that its field opens as it does.
    expect(
      viewOptionsOf('{"explosives":{"agents":{"frag_grenade":10,"rocket":2,"c4_charge":1.5},"enemies":7}}'),
    ).toEqual({ ...OPENING_VIEW_OPTIONS, explosives: { agents: { rocket: 2 }, enemies: {} } });
    expect(viewOptionsOf('not JSON')).toEqual(OPENING_VIEW_OPTIONS);
    expect(viewOptionsOf(null)).toEqual(OPENING_VIEW_OPTIONS);
  });
});
