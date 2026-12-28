/**
 * Tests of CSIM2, View options: what the Global configuration setting Combat simulator V2 view options holds, and what
 * the screen opens with.
 */
import { describe, expect, it } from 'vite-plus/test';
import { SETTINGS } from '../../src/engine/session/global-configuration.ts';
import {
  MISSION_VIEW_OPTIONS_SETTING,
  OPENING_MISSION_VIEW_OPTIONS,
  OPENING_VIEW_OPTIONS,
  VIEW_OPTIONS_SETTING,
  viewOptionsOf,
  viewOptionsText,
} from '../../src/web/combat-v2/view-options.ts';

describe('CSIM2: View options', () => {
  it('the Mission screen opens as it is said to where its own setting holds nothing else', () => {
    const setting = SETTINGS.find((item) => item.setting === MISSION_VIEW_OPTIONS_SETTING);
    const opens = (value: unknown) => viewOptionsOf(value, OPENING_MISSION_VIEW_OPTIONS);
    expect(opens(setting?.gameBuildDefault)).toEqual(OPENING_MISSION_VIEW_OPTIONS);
    expect(opens('{"namesOn":true}')).toEqual({ ...OPENING_MISSION_VIEW_OPTIONS, namesOn: true });
  });

  it('the Game build default is what each control is said to open at', () => {
    const setting = SETTINGS.find((item) => item.setting === VIEW_OPTIONS_SETTING);
    expect(setting?.name).toBe('Combat simulator V2 view options');
    expect(viewOptionsOf(setting?.gameBuildDefault)).toEqual(OPENING_VIEW_OPTIONS);
    expect(OPENING_VIEW_OPTIONS).toEqual({
      mapId: '',
      teams: null,
      archetypes: {},
      seed: '1',
      plainViewOn: false,
      combatMode: 'simultaneous',
      logExpanded: false,
      cutWalls: true,
      look: 'textured',
      roofsShown: true,
      crownsShown: true,
      voxelsShown: false,
      gridShown: true,
      legendExpanded: true,
      panel: 'wide',
      speed: 1,
      sightOf: 'selected',
      sightLinesOn: true,
      aimLinesOn: true,
      spreadConeOn: false,
      povOn: false,
      povEnlarged: false,
      aimCirclesOn: false,
      voxelsOfFireOn: false,
      knowledge: 'everything',
      contactsOn: true,
      taskSymbolsOn: true,
      exposureSymbolsOn: true,
      healthBarsOn: true,
      strainBarsOn: true,
      namesOn: false,
      goToMarksOn: true,
      jobsOn: true,
      fireTeamsOn: true,
      tacticianMarksOn: true,
      outlinesOn: true,
      switchesKept: null,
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
    const left = {
      ...OPENING_VIEW_OPTIONS,
      mapId: 'depot',
      seed: '17',
      logExpanded: true,
      teams: {
        agents: {
          team: 'field_team',
          rows: [
            {
              archetype: 'field_agent',
              given: { missions: 5, weapon: 'shotgun', explosives: { stun_grenade: 2 } },
              missions: '7',
              weapon: 'rifle',
              armor: 'padded_jacket',
              currentHealth: '12.5',
              exhaustion: '30',
              explosives: { frag_grenade: 0, rocket: 1 },
            },
          ],
        },
        enemies: { team: 'patrol_team', rows: [{ archetype: 'soldier' }] },
      },
      archetypes: { field_agent: { level: 330, terror: 5 } },
      legendExpanded: false,
      crownsShown: false,
      voxelsShown: true,
      panel: 'hidden' as const,
      speed: 0.1,
      aimLinesOn: false,
      spreadConeOn: true,
      povOn: true,
      povEnlarged: true,
      aimCirclesOn: true,
      voxelsOfFireOn: true,
      plainViewOn: true,
      knowledge: 'enemies' as const,
      contactsOn: false,
      strainBarsOn: false,
      strainFolded: true,
      exposureSymbolsOn: false,
      goToMarksOn: false,
      jobsOn: false,
      outlinesOn: false,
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
    // Teams that are not whole, e.g. a row that names no Combatant archetype, are dropped for the opening teams.
    expect(
      viewOptionsOf(
        '{"seed":5,"teams":{"agents":{"team":"a","rows":[{"weapon":"rifle"}]},"enemies":{"team":"b","rows":[]}}}',
      ),
    ).toEqual(OPENING_VIEW_OPTIONS);
    // Combatant archetypes: a value that its field would not take is dropped.
    expect(
      viewOptionsOf('{"archetypes":{"a":{"level":-5,"terror":12,"size":3},"b":{"terror":101},"c":7}}'),
    ).toEqual({ ...OPENING_VIEW_OPTIONS, archetypes: { a: { terror: 12 } } });
    expect(viewOptionsOf('not JSON')).toEqual(OPENING_VIEW_OPTIONS);
    expect(viewOptionsOf(null)).toEqual(OPENING_VIEW_OPTIONS);
  });
});
