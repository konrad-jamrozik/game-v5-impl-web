/** COMPV: the Compendium View's categories, search, Article history, and Data sheets; TRVIEW, final condition. */
import { describe, expect, it } from 'vite-plus/test';
import {
  ATTRIBUTE_NAMES,
  ATTRIBUTES,
  type Attribute,
  type CompendiumArticleView,
} from '../../src/engine/index.ts';
import type { CampaignState } from '../../src/engine/state/types.ts';
import {
  articleForTermView,
  compendiumArticlesView,
  currentLiveWorldStateView,
  currentRetiredWorldStateView,
  gameDataView,
  revealedCompendiumView,
  revealedLeadsView,
} from '../../src/engine/views/views.ts';
import { groupDigits } from '../../src/web/format.ts';
import {
  articlesOf,
  categoryOf,
  compendiumCategories,
  currentArticle,
  dataSheet,
  effectParts,
  firstArticle,
  firstMatchingArticle,
  hasNextArticle,
  hasPreviousArticle,
  nextArticle,
  openHistory,
  previousArticle,
  searchArticles,
  sectioning,
  sectionsOf,
  showArticle,
  visibleHistory,
  type DataSheet,
  type SectionSources,
  type SheetPart,
} from '../../src/web/compendium.ts';
import { tutorialArticles } from '../../src/web/tutorials.ts';
import { q, roundDown, roundUp } from '../../src/kernel/index.ts';
import { catalogWith, completeLead, gdrs, newCampaign, tweak } from '../helpers/game.ts';

/** COMPV, Lead data sheet: the wording of each `investigate_again` value. */
const INVESTIGATE_AGAIN: Readonly<Record<string, string>> = {
  never: 'Never',
  until_mission_won: 'Until its Mission is won',
  always: 'Always',
};

/** COMPV, Mission site data sheet: `expires_in_turns` with "turns", and with "turn" for 1. */
const expiresText = (turns: number) => `${turns} ${turns === 1 ? 'turn' : 'turns'}`;

const article = (
  id: string,
  title: string,
  values: Partial<CompendiumArticleView> = {},
): CompendiumArticleView => ({
  id,
  category: 'guide',
  title,
  subject: null,
  subjectType: null,
  listedUnder: null,
  section: null,
  attribute: null,
  subjectOrder: null,
  subjectLead: null,
  body: [],
  formulas: [],
  seeAlso: [],
  ...values,
});
const subject = (id: string, title: string, subjectType: string) =>
  article(`${id}_article`, title, { category: 'subject', subject: id, subjectType });

/** A Data sheet value as text, with each Article link in square brackets. */
const text = (parts: readonly SheetPart[]) =>
  parts.map((part) => (part.article === undefined ? part.text : `[${part.text}]`)).join('');
const rowsOf = (sheet: DataSheet | null) =>
  Object.fromEntries((sheet?.rows ?? []).map((row) => [row.label, text(row.value)]));

/** The Data sheet of the Subject article about `id` in a World state, from what Player API reports of it. */
function sheetOf(state: CampaignState, id: string): DataSheet | null {
  const articles = compendiumArticlesView(state, gdrs);
  const shown = articles.find((item) => item.subject === id);
  if (shown === undefined) {
    throw new Error(`No Player-visible article about ${id}`);
  }
  return dataSheet(shown, {
    gameData: gameDataView(gdrs),
    state: currentLiveWorldStateView(state, gdrs),
    retired: currentRetiredWorldStateView(state, gdrs),
    articles,
    articleForTerm: (term) => articleForTermView(state, gdrs, term),
  });
}

/**
 * The Data sheet of the article about `id` under Reveal hidden content (COMPV): from the Revealed Compendium, its
 * Article term lookup, and the revealed Leads, as the GUI reads them through `developer.queries`.
 */
function revealedSheetOf(state: CampaignState, id: string): DataSheet | null {
  const revealed = revealedCompendiumView(state, gdrs);
  const shown = revealed.articles.find((item) => item.subject === id)!;
  return dataSheet(shown, {
    gameData: gameDataView(gdrs),
    state: currentLiveWorldStateView(state, gdrs),
    retired: { ...currentRetiredWorldStateView(state, gdrs), leads: revealedLeadsView(state, gdrs) },
    articles: revealed.articles,
    articleForTerm: (term) => revealed.terms[term.toLowerCase()] ?? null,
  });
}

/** A World state in which every Lead of the test Game build is discovered and both Response Mission sites exist. */
/** Every Lead discovered, and `red_dawn_profile` completed, which makes the article about Red Dawn Player-visible. */
function everythingVisible(): CampaignState {
  const state = tweak(completeLead(newCampaign(), 'red_dawn_profile'), (world) => {
    for (const lead of gdrs.leads) {
      if (!world.discoveredLeads.includes(lead.id)) {
        world.discoveredLeads.push(lead.id);
      }
    }
  });
  return state;
}

/** No Mission site or Upgrade to place: enough for the articles that need nothing beyond themselves. */
const plain = sectioning({ missionSiteArchetypes: [], upgrades: [] });

describe('COMPV: Panes', () => {
  const articles = [
    subject('rifle', 'Rifle', 'Weapon'),
    article('mechanics_panic', 'Panic', { category: 'mechanics', section: 'Campaign' }),
    article('mechanics_agents', 'agents', { category: 'mechanics', section: 'Campaign' }),
    subject('soldier', 'Soldier', 'EnemyArchetype'),
    article('guide_b', 'b guide'),
    article('guide_a', 'A guide'),
    subject('red_dawn', 'Red Dawn', 'FactionArchetype'),
    subject('agency', 'The Agency', 'AgencyArchetype'),
    subject('apprehend_member', 'Apprehend member', 'MissionSiteArchetype'),
  ];

  it('lists Guide first, then Mechanics, then the subject categories by name, each with its count', () => {
    expect(compendiumCategories(articles)).toEqual([
      { name: 'Guide', count: 2 },
      { name: 'Mechanics', count: 2 },
      { name: 'Enemies', count: 1 },
      { name: 'Factions', count: 1 },
      { name: 'Mission sites', count: 1 },
      { name: 'Other', count: 1 },
      { name: 'Weapons', count: 1 },
    ]);
    // A Subject article whose subject has a Type without a Data sheet is listed under Other.
    expect(categoryOf(subject('agency', 'The Agency', 'AgencyArchetype'))).toBe('Other');
    expect(categoryOf(subject('field_agent', 'Field agent', 'AgentArchetype'))).toBe('Agents');
    expect(categoryOf(subject('agent_cap', 'Agent cap', 'Upgrade'))).toBe('Upgrades');
    expect(categoryOf(subject('standard_uniform', 'Standard uniform', 'Armor'))).toBe('Armor');
    expect(categoryOf(subject('lead', 'A lead', 'Lead'))).toBe('Leads');
  });

  it('sorts the articles of a category by displayed title ignoring case', () => {
    expect(articlesOf(articles, 'Guide', plain).map((item) => item.title)).toEqual(['A guide', 'b guide']);
    expect(articlesOf(articles, 'Mechanics', plain).map((item) => item.title)).toEqual(['agents', 'Panic']);
    // When the Compendium View opens, the Guide category and its first article are selected.
    expect(firstArticle(articles, plain)).toBe('guide_a');
    expect(firstArticle([], plain)).toBeNull();
  });

  it('lists every Weapon, then every AmmoType, then every Explosive, under Weapons', () => {
    const weapons = [
      subject('frag_grenade', 'Frag grenade', 'Explosive'),
      subject('rifle_ammo', 'Rifle ammo', 'AmmoType'),
      subject('rifle', 'Rifle', 'Weapon'),
      subject('pistol_ammo', 'Pistol ammo', 'AmmoType'),
      subject('basic_pistol', 'Basic pistol', 'Weapon'),
    ];
    expect(categoryOf(weapons[0]!)).toBe('Weapons');
    expect(articlesOf(weapons, 'Weapons', plain).map((item) => item.title)).toEqual([
      'Basic pistol',
      'Rifle',
      'Pistol ammo',
      'Rifle ammo',
      'Frag grenade',
    ]);
  });

  it('lists a Mechanics article with listed_under in that Type category, after its Subject articles', () => {
    const agents = [
      article('mechanics_deployable_agent', 'Deployable Agent', {
        category: 'mechanics',
        listedUnder: 'AgentArchetype',
      }),
      subject('field_agent', 'Field agent', 'AgentArchetype'),
      article('mechanics_away_agent', 'Away Agent', { category: 'mechanics', listedUnder: 'AgentArchetype' }),
      article('mechanics_panic', 'Panic', { category: 'mechanics' }),
    ];
    expect(compendiumCategories(agents)).toEqual([
      { name: 'Mechanics', count: 1 },
      { name: 'Agents', count: 3 },
    ]);
    expect(articlesOf(agents, 'Agents', plain).map((item) => item.title)).toEqual([
      'Field agent',
      'Away Agent',
      'Deployable Agent',
    ]);
  });

  it('lists the articles listed under the topic combat in Combat, right after Agents', () => {
    const combat = [
      subject('rifle', 'Rifle', 'Weapon'),
      article('mechanics_retreat', 'Retreat', { category: 'mechanics', listedUnder: 'combat' }),
      subject('soldier', 'Soldier', 'EnemyArchetype'),
      article('mechanics_damage', 'Damage', { category: 'mechanics', listedUnder: 'combat' }),
      subject('field_agent', 'Field agent', 'AgentArchetype'),
      subject('standard_uniform', 'Standard uniform', 'Armor'),
      article('mechanics_panic', 'Panic', { category: 'mechanics' }),
    ];
    expect(compendiumCategories(combat).map((category) => category.name)).toEqual([
      'Mechanics',
      'Agents',
      'Combat',
      'Armor',
      'Enemies',
      'Weapons',
    ]);
    expect(articlesOf(combat, 'Combat', plain).map((item) => item.title)).toEqual(['Damage', 'Retreat']);
  });

  it('searches the displayed titles of every category, ignoring case, and leaves out an empty category', () => {
    const found = searchArticles(articles, 'GUI');
    expect(found.map((item) => item.id)).toEqual(['guide_b', 'guide_a']);
    expect(compendiumCategories(found)).toEqual([{ name: 'Guide', count: 2 }]);
    // While the search field holds text, the categories show the numbers of matching articles.
    expect(compendiumCategories(searchArticles(articles, 'r'))).toEqual([
      { name: 'Enemies', count: 1 },
      { name: 'Factions', count: 1 },
      { name: 'Mission sites', count: 1 },
      { name: 'Weapons', count: 1 },
    ]);
    expect(searchArticles(articles, '')).toHaveLength(articles.length);
    expect(searchArticles(articles, 'no such title')).toEqual([]);
  });

  it('Enter in the search field shows the first article of the first category listed, or nothing', () => {
    // "r" matches no Guide or Mechanics article, so the first category listed is Enemies.
    expect(firstMatchingArticle(articles, 'r', plain)).toBe('soldier_article');
    expect(firstMatchingArticle(articles, 'GUI', plain)).toBe('guide_a');
    expect(firstMatchingArticle(articles, 'panic', plain)).toBe('mechanics_panic');
    expect(firstMatchingArticle(articles, 'no such title', plain)).toBeNull();
    // An empty search lists every article, so Enter shows the first article of Guide.
    expect(firstMatchingArticle(articles, '', plain)).toBe('guide_a');
  });
});

describe('COMPV: Article sections', () => {
  /** The sections of a category as [name, displayed titles] pairs. */
  const shownSections = (
    list: readonly CompendiumArticleView[],
    category: string,
    sources: SectionSources = { missionSiteArchetypes: [], upgrades: [] },
  ) =>
    sectionsOf(list, category, sectioning(sources)).map((section) => [
      section.name,
      section.articles.map((item) => item.title),
    ]);
  const mechanics = (id: string, title: string, section: string | null) =>
    article(id, title, { category: 'mechanics', section });
  const lead = (id: string, title: string, createsMissionSite: boolean, investigatedOnlyOnce: boolean) =>
    article(`${id}_article`, title, {
      category: 'subject',
      subject: id,
      subjectType: 'Lead',
      subjectLead: { createsMissionSite, investigatedOnlyOnce },
    });

  it('Guide: the Guides, then the Tutorial bubbles, each sorted by displayed title ignoring case', () => {
    const bubbles = tutorialArticles(
      [
        {
          id: 'b',
          anchor: 'campaign_screen.panic',
          title: 'b bubble',
          text: [],
          article: null,
          visible: true,
        },
        { id: 'a', anchor: 'agents_view.hire', title: 'A bubble', text: [], article: null, visible: true },
      ],
      false,
      [],
    );
    const list = [article('guide_z', 'Z guide'), ...bubbles, article('guide_y', 'y guide')];
    expect(shownSections(list, 'Guide')).toEqual([
      ['Guides', ['y guide', 'Z guide']],
      ['Tutorials', ['A bubble', 'b bubble']],
    ]);
    // When the Compendium View opens, the first article of the Guides section is selected.
    expect(firstArticle(list, plain)).toBe('guide_y');
  });

  it('Mechanics: Campaign, then Leads and Missions, by each article’s section', () => {
    const list = [
      mechanics('missions', 'Missions', 'Leads and Missions'),
      mechanics('turns', 'Turns', 'Campaign'),
      mechanics('agents', 'Agents', 'Campaign'),
      mechanics('panic', 'Panic', 'Campaign'),
    ];
    expect(shownSections(list, 'Mechanics')).toEqual([
      ['Campaign', ['Agents', 'Panic', 'Turns']],
      ['Leads and Missions', ['Missions']],
    ]);
    // A section with no article is left out with its heading.
    expect(shownSections([list[0]!], 'Mechanics')).toEqual([['Leads and Missions', ['Missions']]]);
  });

  it('Mechanics: an article in no section the table names, a data defect, is listed after the sections', () => {
    const list = [
      mechanics('turns', 'Turns', 'Campaign'),
      mechanics('lore', 'Lore', 'Lore'),
      mechanics('x', 'X', null),
    ];
    expect(shownSections(list, 'Mechanics')).toEqual([
      ['Campaign', ['Turns']],
      [null, ['Lore', 'X']],
    ]);
  });

  /** A Mechanics article listed under AgentArchetype. */
  const listedWithAgents = (
    id: string,
    title: string,
    section: string | null,
    attribute: Attribute | null = null,
  ) => article(id, title, { category: 'mechanics', listedUnder: 'AgentArchetype', section, attribute });

  it('Agents: the AgentArchetypes, Agent mechanics, Attributes, Assignments, then the other articles listed under AgentArchetype', () => {
    const list = [
      listedWithAgents('deployable', 'Deployable Agent', null),
      listedWithAgents('training', 'Training', 'Assignments'),
      listedWithAgents('attributes', 'Attributes', 'Attributes'),
      subject('field_agent', 'Field agent', 'AgentArchetype'),
      listedWithAgents('growth', 'Growth', 'Agent mechanics'),
      article('away', 'Away Agent', { category: 'guide', listedUnder: 'AgentArchetype' }),
      listedWithAgents('exhaustion', 'Exhaustion', 'Agent mechanics'),
    ];
    expect(shownSections(list, 'Agents')).toEqual([
      ['Overview', ['Field agent']],
      ['Agent mechanics', ['Exhaustion', 'Growth']],
      ['Attributes', ['Attributes']],
      ['Assignments', ['Training']],
      ['Agent properties', ['Away Agent', 'Deployable Agent']],
    ]);
  });

  it('Attributes: the other articles by displayed title, then the article about each Attribute, in the order of the Attributes', () => {
    const list = [
      listedWithAgents('words', 'Words of the levels', 'Attributes'),
      // By title Speed would stand before Toughness; the order of the Attributes is Toughness, Strength, and Speed.
      listedWithAgents('attribute_speed', 'Speed', 'Attributes', 'speed'),
      listedWithAgents('attribute_strength', 'Strength', 'Attributes', 'strength'),
      listedWithAgents('attribute_toughness', 'Toughness', 'Attributes', 'toughness'),
      listedWithAgents('attributes', 'Attributes', 'Attributes'),
    ];
    expect(shownSections(list, 'Agents')).toEqual([
      ['Attributes', ['Attributes', 'Words of the levels', 'Toughness', 'Strength', 'Speed']],
    ]);
    // The Game build has one for each of the twelve, titled with the name of the Attribute.
    const build = articlesOf(revealedCompendiumView(newCampaign(), gdrs).articles, 'Agents', plain).filter(
      (item) => item.attribute !== null,
    );
    expect(build.map((item) => item.attribute)).toEqual(ATTRIBUTES);
    expect(build.map((item) => item.title)).toEqual(ATTRIBUTES.map((item) => ATTRIBUTE_NAMES[item]));
  });

  it('Weapons: the Weapons, then the AmmoTypes, then the Explosives', () => {
    const list = [
      subject('rocket', 'Rocket', 'Explosive'),
      subject('rifle_ammo', 'Rifle ammo', 'AmmoType'),
      subject('rifle', 'Rifle', 'Weapon'),
      subject('knife', 'Knife', 'Weapon'),
    ];
    expect(shownSections(list, 'Weapons')).toEqual([
      ['Weapons', ['Knife', 'Rifle']],
      ['Ammo', ['Rifle ammo']],
      ['Explosives', ['Rocket']],
    ]);
  });

  it('Upgrades: the Cap Upgrades, which raise the Agent, Transport, or Training cap, then the rest', () => {
    const upgrades = [
      { id: 'agent_cap', effect: 'agent_cap' },
      { id: 'transport_cap', effect: 'transport_cap' },
      { id: 'training_cap', effect: 'training_cap' },
      { id: 'training_gain', effect: 'training_gain' },
      { id: 'health_recovery', effect: 'health_recovery' },
    ];
    const list = upgrades.map((item) => subject(item.id, item.id.replace('_', ' '), 'Upgrade'));
    expect(shownSections(list, 'Upgrades', { missionSiteArchetypes: [], upgrades })).toEqual([
      ['Cap upgrades', ['agent cap', 'training cap', 'transport cap']],
      ['Other upgrades', ['health recovery', 'training gain']],
    ]);
  });

  it('Mission sites: the Initiative, then the Response MissionSiteArchetypes, by their kind', () => {
    const missionSiteArchetypes = [
      { id: 'raid', kind: 'initiative' },
      { id: 'foil', kind: 'response' },
      { id: 'apprehend', kind: 'initiative' },
    ];
    const list = missionSiteArchetypes.map((item) => subject(item.id, item.id, 'MissionSiteArchetype'));
    expect(shownSections(list, 'Mission sites', { missionSiteArchetypes, upgrades: [] })).toEqual([
      ['Initiative', ['apprehend', 'raid']],
      ['Response', ['foil']],
    ]);
  });

  it('Leads: Initiative first, then Interrogations by identifier, then One-time when investigated only once', () => {
    const list = [
      lead('interrogate_member', 'Interrogate member', false, true),
      lead('interrogate_hq', 'Interrogate HQ', true, true),
      lead('profile', 'Profile', false, true),
      lead('locate_member', 'Locate member', true, false),
      lead('recurring', 'Recurring', false, false),
    ];
    expect(shownSections(list, 'Leads')).toEqual([
      ['One-time', ['Profile']],
      ['Initiative', ['Interrogate HQ', 'Locate member']],
      ['Interrogations', ['Interrogate member']],
      // A Lead of none of these kinds is listed after the sections, without a heading.
      [null, ['Recurring']],
    ]);
  });

  it('Combat: Overview for the articles on how each kind of Combat is fought, then Combat mechanics', () => {
    const list = [
      article('mechanics_retreat', 'Retreat', { category: 'mechanics', listedUnder: 'combat' }),
      article('mechanics_quick_combat', 'Quick combat', { category: 'mechanics', listedUnder: 'combat' }),
      article('mechanics_combat', 'Tactical combat', { category: 'mechanics', listedUnder: 'combat' }),
      article('mechanics_damage', 'Damage', { category: 'mechanics', listedUnder: 'combat' }),
    ];
    // The Tactical combat comes first whatever the titles are, since it decides nearly every Mission.
    expect(shownSections(list, 'Combat')).toEqual([
      ['Overview', ['Tactical combat', 'Quick combat']],
      ['Combat mechanics', ['Damage', 'Retreat']],
    ]);
    // The Game build has these articles too, so its Overview is never left out.
    const build = sectionsOf(revealedCompendiumView(newCampaign(), gdrs).articles, 'Combat', plain);
    expect(build[0]).toMatchObject({
      name: 'Overview',
      articles: [{ id: 'mechanics_combat' }, { id: 'mechanics_quick_combat' }],
    });
    expect(build[1]!.name).toBe('Combat mechanics');
  });

  it('Leads: each Lead of the Game build is of the kind its GDR tells', () => {
    const state = newCampaign();
    const revealed = revealedCompendiumView(state, gdrs).articles;
    const sectionOf = sectioning({
      missionSiteArchetypes: gameDataView(gdrs).missionSiteArchetypes,
      upgrades: currentLiveWorldStateView(state, gdrs).agency.upgrades,
    });
    for (const item of gdrs.leads) {
      const about = revealed.find((other) => other.subjectType === 'Lead' && other.subject === item.id);
      if (about === undefined) {
        continue;
      }
      const expected =
        item.onCompletion.createMissionSite !== null
          ? 'Initiative'
          : item.id.startsWith('interrogate')
            ? 'Interrogations'
            : item.investigateAgain === 'never'
              ? 'One-time'
              : null;
      expect(sectionOf(about), item.id).toBe(expected);
    }
    // Every article of the Game build is in a section of a category that has them.
    for (const item of revealed) {
      const category = categoryOf(item);
      if (
        ['Guide', 'Mechanics', 'Agents', 'Combat', 'Weapons', 'Upgrades', 'Mission sites', 'Leads'].includes(
          category,
        )
      ) {
        expect(sectionOf(item), item.id).not.toBeNull();
      }
    }
  });

  it('Subject order: Subject articles by the place Player API reports, by Type, then the others by title', () => {
    const ranked = (id: string, title: string, subjectType: string, subjectOrder: number) =>
      article(`${id}_article`, title, { category: 'subject', subject: id, subjectType, subjectOrder });
    const list = [
      ranked('raid_hq', 'Raid HQ', 'MissionSiteArchetype', 5),
      ranked('apprehend_member', 'Apprehend member', 'MissionSiteArchetype', 0),
      ranked('raid_outpost', 'Raid outpost', 'MissionSiteArchetype', 2),
    ];
    expect(articlesOf(list, 'Mission sites', plain).map((item) => item.title)).toEqual([
      'Apprehend member',
      'Raid outpost',
      'Raid HQ',
    ]);
    // Within a category of two Types, the Types stand in the order of the table of Subject data sheets, and an
    // article that is not a Subject article stands after the Subject articles.
    const weapons = [
      ranked('pistol_ammo', 'Pistol ammo', 'AmmoType', 0),
      article('mechanics_ammo', 'About ammo', { category: 'mechanics', listedUnder: 'Weapon' }),
      ranked('rifle', 'Rifle', 'Weapon', 3),
      ranked('knife', 'Knife', 'Weapon', 0),
    ];
    expect(articlesOf(weapons, 'Weapons', plain).map((item) => item.title)).toEqual([
      'Knife',
      'Rifle',
      'Pistol ammo',
      'About ammo',
    ]);
  });

  it('Subject order: the Game build, e.g. Raid HQ last, Peace on Earth last, and Enemies by Combat rating', () => {
    const state = newCampaign();
    const revealed = revealedCompendiumView(state, gdrs).articles;
    const sectionOf = sectioning({
      missionSiteArchetypes: gameDataView(gdrs).missionSiteArchetypes,
      upgrades: currentLiveWorldStateView(state, gdrs).agency.upgrades,
    });
    const section = (category: string, name: string | null) =>
      sectionsOf(revealed, category, sectionOf)
        .find((item) => item.name === name)!
        .articles.map((item) => item.subject);
    const initiative = section('Mission sites', 'Initiative');
    expect(initiative[0]).toBe('apprehend_member');
    expect(initiative.at(-1)).toBe('raid_hq');
    // Response MissionSiteArchetypes by `operation_level`, ties in authored order.
    const levels = section('Mission sites', 'Response').map(
      (id) => gdrs.missionSiteArchetypes.find((site) => site.id === id)!.operationLevel!,
    );
    expect(levels).toEqual(levels.toSorted((a, b) => a - b));
    expect(section('Leads', 'One-time').at(-1)).toBe('peace_on_earth');
    // Every EnemyArchetype by the Combat rating of an Enemy of it as created, ascending.
    const ratings = new Map(
      gameDataView(gdrs).enemyArchetypes.map((enemy) => [enemy.id, enemy.combatRating]),
    );
    const enemies = section('Enemies', null).map((id) => ratings.get(id!)!);
    expect(enemies.length).toBe(gdrs.enemyArchetypes.size);
    expect(enemies).toEqual(enemies.toSorted((a, b) => a - b));
    // Weapons in authored order, e.g. the Knife first.
    const weapons = section('Weapons', 'Weapons');
    expect(weapons).toEqual([...gdrs.weapons.keys()].filter((id) => weapons.includes(id)));
  });

  it('a category without Article sections is one list without a heading', () => {
    const list = [
      subject('soldier', 'Soldier', 'EnemyArchetype'),
      subject('elite', 'elite', 'EnemyArchetype'),
    ];
    expect(shownSections(list, 'Enemies')).toEqual([[null, ['elite', 'Soldier']]]);
  });

  it('the search leaves out a section without a match, and Enter shows the first article of the first section', () => {
    const list = [
      mechanics('zeta', 'Zeta rate', 'Campaign'),
      mechanics('alpha', 'Alpha rate', 'Leads and Missions'),
      mechanics('turns', 'Turns', 'Campaign'),
    ];
    expect(shownSections(searchArticles(list, 'alpha'), 'Mechanics')).toEqual([
      ['Leads and Missions', ['Alpha rate']],
    ]);
    expect(firstMatchingArticle(list, 'rate', plain)).toBe('zeta');
    expect(firstMatchingArticle(list, '', plain)).toBe('turns');
  });
});

describe('COMPV: Following links, the Article history', () => {
  it('Open: holds only the article selected, which is current', () => {
    const history = openHistory('a');
    expect(history).toEqual({ articles: ['a'], current: 0 });
    expect(currentArticle(history)).toBe('a');
    expect(hasPreviousArticle(history)).toBe(false);
    expect(hasNextArticle(history)).toBe(false);
  });

  it('Show another article: removes every article after the current one and adds the article shown', () => {
    let history = showArticle(showArticle(openHistory('a'), 'b'), 'c');
    expect(history).toEqual({ articles: ['a', 'b', 'c'], current: 2 });
    // Showing the current article again changes nothing.
    expect(showArticle(history, 'c')).toBe(history);
    history = previousArticle(previousArticle(history));
    expect(currentArticle(history)).toBe('a');
    expect(hasNextArticle(history)).toBe(true);
    history = showArticle(history, 'd');
    expect(history).toEqual({ articles: ['a', 'd'], current: 1 });
    // An article may be shown again later; it is added once more.
    expect(showArticle(history, 'a')).toEqual({ articles: ['a', 'd', 'a'], current: 2 });
  });

  it('Previous article and Next article move the current one, and stop at either end', () => {
    const history = showArticle(showArticle(openHistory('a'), 'b'), 'c');
    const back = previousArticle(history);
    expect(currentArticle(back)).toBe('b');
    expect(back.articles).toEqual(['a', 'b', 'c']);
    expect(currentArticle(nextArticle(back))).toBe('c');
    expect(nextArticle(history)).toBe(history);
    const first = previousArticle(back);
    expect(previousArticle(first)).toBe(first);
    expect(hasPreviousArticle(first)).toBe(false);
  });

  it('No longer Player-visible: the article leaves, and the one before it, or else after it, becomes current', () => {
    const history = { articles: ['a', 'b', 'c', 'd'], current: 2 };
    const visible = (...ids: string[]) => new Set(ids);
    // Nothing changes while every article is Player-visible.
    expect(visibleHistory(history, visible('a', 'b', 'c', 'd'), 'g')).toBe(history);
    // Another article leaves: the current one stays current.
    expect(visibleHistory(history, visible('a', 'c', 'd'), 'g')).toEqual({
      articles: ['a', 'c', 'd'],
      current: 1,
    });
    expect(visibleHistory(history, visible('a', 'b', 'c'), 'g')).toEqual({
      articles: ['a', 'b', 'c'],
      current: 2,
    });
    // The current one leaves: the article before it becomes current.
    expect(visibleHistory(history, visible('a', 'b', 'd'), 'g')).toEqual({
      articles: ['a', 'b', 'd'],
      current: 1,
    });
    // No article before it: the article after it.
    expect(visibleHistory(history, visible('d'), 'g')).toEqual({ articles: ['d'], current: 0 });
    // Neither: the first article of the Guide category is shown as in Open.
    expect(visibleHistory(history, visible('g'), 'g')).toEqual({ articles: ['g'], current: 0 });
    expect(visibleHistory({ articles: [], current: 0 }, visible('g'), 'g')).toEqual(openHistory('g'));
  });
});

/** ATTR: the most Health of somebody whose twelve Attributes are all at `level`, in hundredths, as a whole number. */
const healthOf = (level: number) =>
  String(Math.floor((gdrs.tacticalCombatParameters.healthPerLevel * level) / 100));

describe('COMPV: Subject data sheets', () => {
  it('Agent data sheet: what a newly hired Agent starts with', () => {
    const state = newCampaign();
    const agent = gdrs.agentArchetype;
    const weapon = gdrs.weapons.get(agent.weapon)!;
    const armor = gdrs.armors.get(agent.armor)!;
    const sheet = sheetOf(state, agent.id);
    expect(sheet?.heading).toBe('New Agent');
    expect(rowsOf(sheet)).toEqual({
      Attributes: `${agent.level / 100} in all twelve`,
      Health: healthOf(agent.level),
      Weapon: `[${weapon.name}] · damage ${weapon.damage}`,
      // E.g. "Standard uniform · armor 0", linked to the Subject article about the Armor.
      Armor: `[${armor.name}] · armor ${armor.armor}`,
    });
    // Labels: a label is an Article link to the article that the Article term lookup reports for its text.
    expect(sheet?.rows.map((row) => row.labelArticle)).toEqual([
      'mechanics_attributes',
      'mechanics_health',
      null,
      'mechanics_damage',
    ]);
    // Numbers are in the Figure style.
    expect(sheet?.rows[0]?.value).toEqual([
      { text: String(agent.level / 100), style: 'figure' },
      { text: ' in all twelve' },
    ]);
    expect(sheet?.rows[1]?.value).toEqual([{ text: healthOf(agent.level), style: 'figure' }]);
  });

  it('Enemy data sheet: lists only the Player-visible Mission sites it appears at', () => {
    const soldier = gdrs.enemyArchetypes.get('soldier')!;
    const weapon = gdrs.weapons.get(soldier.weapon)!;
    const armor = gdrs.armors.get(soldier.armor)!;
    // At campaign creation no Player-visible Mission site holds a Soldier, so its article is not Player-visible (COMP,
    // Met subjects).
    expect(() => sheetOf(newCampaign(), 'soldier')).toThrow(/No Player-visible article about soldier/);
    // Under Reveal hidden content every article counts as Player-visible, so the row names every MissionSiteArchetype
    // that holds a Soldier.
    const revealed = rowsOf(revealedSheetOf(newCampaign(), 'soldier'));
    expect(revealed).toMatchObject({
      Attributes: `${soldier.level / 100} in all twelve`,
      Health: healthOf(soldier.level),
      Weapon: `[${weapon.name}] · damage ${weapon.damage}`,
      // BOOT: the Soldier wears the Ballistic vest, which has a Subject article.
      Armor: `[${armor.name}] · armor ${armor.armor}`,
    });
    const holding = gdrs.missionSiteArchetypes.filter((site) =>
      site.enemies.some(([enemy]) => enemy === 'soldier'),
    );
    expect(revealed['Appears at']?.split(' · ')).toHaveLength(holding.length);
    const sheet = sheetOf(everythingVisible(), 'soldier');
    expect(sheet?.heading).toBe('Enemy');
    const appears = sheet?.rows.find((row) => row.label === 'Appears at');
    // COMPV, Subject order: the Initiative MissionSiteArchetypes in authored order, e.g. Raid HQ last.
    const names = gdrs.missionSiteArchetypes
      .filter((site) => site.kind === 'initiative' && site.enemies.some(([enemy]) => enemy === 'soldier'))
      .map((site) => site.name);
    expect(names.length).toBeGreaterThan(0);
    expect(text(appears?.value ?? [])).toBe(names.map((name) => `[${name}]`).join(' · '));
  });

  it('Enemy data sheet: how many of each Explosive they carry, and no such row for an Enemy without one', () => {
    const explosivesOf = (id: string) => rowsOf(revealedSheetOf(newCampaign(), id))['Explosives'];
    const enemies = [...gdrs.enemyArchetypes.values()];
    const [several, none] = [
      enemies.find((enemy) => Object.values(enemy.explosives).some((count) => count > 1))!,
      enemies.find((enemy) => Object.keys(enemy.explosives).length === 0)!,
    ];
    expect(explosivesOf(several.id)).toBe(
      Object.entries(several.explosives)
        .map(([id, count]) => `${count} × [${gdrs.explosives.find((item) => item.id === id)!.name}]`)
        .join(' · '),
    );
    expect(explosivesOf(none.id)).toBeUndefined();
  });

  it('Enemy data sheet: the Terror of an Enemy who has some, and no such row for any other', () => {
    for (const enemy of gdrs.enemyArchetypes.values()) {
      expect(rowsOf(revealedSheetOf(newCampaign(), enemy.id))['Terror'], enemy.id).toBe(
        enemy.terror > 0 ? String(enemy.terror) : undefined,
      );
    }
  });

  it('Weapon data sheet: its damage, the range of a hit, and who carries it', () => {
    const sidearm = gdrs.weapons.get(gdrs.agentArchetype.weapon)!;
    const sheet = sheetOf(newCampaign(), sidearm.id);
    expect(sheet?.heading).toBe('Weapon');
    const rows = rowsOf(sheet);
    expect(rows['Damage']).toBe(String(sidearm.damage));
    // COMBAT, Damage: from weapon damage × (1 − weapon_damage_range), rounded up, to weapon damage ×
    // (1 + weapon_damage_range), rounded down, joined by an en dash, e.g. "5–15" for 10 and a range of 0.5.
    const range = gdrs.combatParameters.weaponDamageRange;
    const min = roundUp(q(sidearm.damage).mul(q(1).sub(range)));
    const max = roundDown(q(sidearm.damage).mul(q(1).add(range)));
    expect(rows['Damage of a hit']).toBe(`${min}–${max}`);
    expect(gameDataView(gdrs).weapons.find((item) => item.id === sidearm.id)?.damageOfAHit).toEqual({
      min,
      max,
    });
    expect(rows['Carried by']).toContain(`[${gdrs.agentArchetype.name}]`);
  });

  it('Weapon data sheet: every value that a formula of a Mechanics article reads of it', () => {
    const rows = (id: string) => rowsOf(revealedSheetOf(newCampaign(), id));
    const rifle = gdrs.weaponHandlings.find((handling) => handling.weapon === 'rifle')!;
    expect(rows('rifle')).toMatchObject({
      'Combat rating': String(gdrs.weapons.get('rifle')!.combatRating),
      'Full magazine': `${rifle.magazine} rounds`,
      'Spread before an Aim': `${rifle.startSpread / 100}°`,
      'Best Spread': `${rifle.bestSpread / 100}°`,
      Kick: `${rifle.kick / 100}°`,
      Tracking: `${rifle.tracking / 100}° in a Time Unit`,
      'Time to raise it': `${rifle.raise} Ticks`,
      'Aim half-time': `${rifle.aimHalfTime} Ticks`,
      Weight: `${rifle.weight / 100} kg`,
    });
    const quick = gdrs.quickCombatModel.weapons['rifle']!;
    expect(rows('rifle')['In a Quick combat']).toBe(
      `odds ${quick.often} · ${quick.fires} shots in a Phase · Spread ${quick.spread}°`,
    );
    // Nobody shoots with a Knife, so it has none of the values of a shot.
    const knife = rows('knife');
    expect(knife['Combat rating']).toBe(String(gdrs.weapons.get('knife')!.combatRating));
    expect(knife['Weight']).toMatch(/ kg$/);
    expect(knife['Best Spread']).toBeUndefined();
    expect(knife['Full magazine']).toBeUndefined();
    expect(knife['In a Quick combat']).toBeUndefined();
  });

  it('Explosive data sheet: what it does, how far, and which Enemies carry it', () => {
    const rows = (id: string) => rowsOf(revealedSheetOf(newCampaign(), id));
    const { damage, stun, price } = gdrs.explosives.find((item) => item.id === 'frag_grenade')!;
    const frag = rows('frag_grenade');
    expect(frag).toMatchObject({ Damage: String(damage), Stun: String(stun), Price: `${price} money` });
    expect(frag['Carried by']?.split(' · ')).toHaveLength(
      [...gdrs.enemyArchetypes.values()].filter((enemy) => enemy.explosives['frag_grenade'] !== undefined)
        .length,
    );
    // Only one that leaves flames tells how far they reach, and one that harms nobody does no damage.
    expect(frag['Radius of its flames']).toBeUndefined();
    expect(rows('incendiary_grenade')['Radius of its flames']).toMatch(/^\d+(\.\d)? Tiles$/);
    expect(rows('stun_grenade')['Damage']).toBe('None');
    // What the formulas of the Mechanics articles read of it.
    const { range, combatRating } = gdrs.explosives.find((item) => item.id === 'frag_grenade')!;
    expect(frag).toMatchObject({ Range: `${range} Tiles`, 'Combat rating': String(combatRating) });
  });

  it('Armor data sheet: its armor, its Combat rating, and who wears it', () => {
    const armor = gdrs.armors.get(gdrs.agentArchetype.armor)!;
    const sheet = sheetOf(newCampaign(), armor.id);
    expect(sheet?.heading).toBe('Armor');
    expect(rowsOf(sheet)).toEqual({
      Armor: String(armor.armor),
      'Combat rating': String(gameDataView(gdrs).armors.find(({ id }) => id === armor.id)!.combatRating),
      'Worn by': `[${gdrs.agentArchetype.name}]`,
    });
  });

  it('Upgrade data sheet: the price and what one acquisition adds, worded by its effect', () => {
    const state = newCampaign();
    const each = (id: string) => rowsOf(sheetOf(state, id))['Each purchase'];
    const upgrade = (id: string) => gdrs.upgrades.find((item) => item.id === id)!;
    expect(sheetOf(state, 'agent_cap')?.heading).toBe('Upgrade');
    expect(rowsOf(sheetOf(state, 'agent_cap'))['Price']).toBe(
      `${groupDigits(upgrade('agent_cap').price)} money`,
    );
    expect(each('agent_cap')).toBe(`+${upgrade('agent_cap').incrementHundredths / 100} to the Agent cap`);
    expect(each('transport_cap')).toMatch(/^\+\d+ to the Transport cap$/);
    expect(each('training_cap')).toMatch(/^\+\d+ to the Training cap$/);
    // Attribute points are whole, and so is what the Training gain Upgrade adds to them.
    expect(each('training_gain')).toBe(
      `+${upgrade('training_gain').incrementHundredths / 100} Attribute points in each Attribute for each turn of Training`,
    );
    // GUI, Decimal quantities shown: the Increment of a Rate Upgrade is shown with two decimals.
    expect(each('exhaustion_recovery')).toMatch(/^\+\d+\.\d\d exhaustion recovered each turn$/);
    expect(each('health_recovery')).toMatch(/^\+\d+\.\d\d% of Health recovered each turn$/);
    // Only an Upgrade that can be acquired a limited number of times tells how many.
    expect(rowsOf(sheetOf(state, 'training_gain'))['Purchases']).toBe(
      `${upgrade('training_gain').maxAcquisitions} at most`,
    );
    expect(upgrade('agent_cap').maxAcquisitions).toBeNull();
    expect(rowsOf(sheetOf(state, 'agent_cap'))['Purchases']).toBeUndefined();
  });

  it('Faction data sheet: leads on to the Leads the Player has learned of', () => {
    // COMP, Article visibility: the article about Red Dawn waits for its profile Lead to be completed.
    expect(compendiumArticlesView(newCampaign(), gdrs).some((item) => item.subject === 'red_dawn')).toBe(
      false,
    );
    const profiled = completeLead(newCampaign(), 'red_dawn_profile');
    // The Leads of Red Dawn discovered so far, by the titles of their articles in alphabetical order.
    const ofRedDawn = gdrs.leads.filter((lead) => lead.faction === 'red_dawn').map((lead) => lead.id);
    const learned = profiled.world.current.discoveredLeads.filter((id) => ofRedDawn.includes(id));
    expect(learned.length).toBeGreaterThan(0);
    expect(learned.length).toBeLessThan(ofRedDawn.length);
    const titles = compendiumArticlesView(profiled, gdrs)
      .filter((item) => item.subject !== null && learned.includes(item.subject))
      .map((item) => item.title)
      .sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1));
    expect(titles).toHaveLength(learned.length);
    expect(rowsOf(sheetOf(profiled, 'red_dawn'))).toEqual({
      Leads: titles.map((title) => `[${title}]`).join(' · '),
    });
    const all = rowsOf(sheetOf(everythingVisible(), 'red_dawn'))['Leads'] ?? '';
    expect(all.split(' · ')).toHaveLength(ofRedDawn.length);
  });

  it('Lead data sheet: its Faction, its Required progress once Assessed, and what it reveals', () => {
    const state = newCampaign();
    const lead = gdrs.leads.find((item) => item.id === 'locate_red_dawn_member')!;
    const site = gdrs.missionSiteArchetypes.find((item) => item.id === lead.onCompletion.createMissionSite)!;
    const sheet = sheetOf(state, lead.id);
    expect(sheet?.heading).toBe('Lead');
    const faction = gdrs.factionArchetypes.find((item) => item.id === lead.faction)!;
    // The Faction is no Article link while the article about it is not Player-visible.
    expect(rowsOf(sheet)).toEqual({
      Faction: faction.name,
      'Required progress': 'Unknown',
      Reveals: `[${site.name}]`,
      'Can be investigated again': INVESTIGATE_AGAIN[lead.investigateAgain],
    });
    expect(rowsOf(sheetOf(completeLead(state, 'red_dawn_profile'), lead.id))['Faction']).toBe(
      `[${faction.name}]`,
    );
    // "Unknown" is in Text muted until the Lead is an Assessed Lead.
    expect(sheet?.rows[1]?.value).toEqual([{ text: 'Unknown', style: 'muted' }]);
  });

  it('Lead data sheet: no Faction or Reveals row for a Lead without them, and On completion for its other Effects', () => {
    const state = everythingVisible();
    // A Lead without `faction` and with an empty `on_completion`.
    expect(Object.keys(rowsOf(sheetOf(state, 'criminal_organizations')))).toEqual([
      'Required progress',
      'Can be investigated again',
    ]);
    // An `eliminate_faction` Effect, in Positive.
    const terminate = sheetOf(state, 'terminate_red_dawn');
    expect(rowsOf(terminate)['On completion']).toBe('Eliminates the Faction');
    expect(rowsOf(terminate)['Reveals']).toBeUndefined();
    expect(terminate?.rows.find((row) => row.label === 'On completion')?.value).toEqual([
      { text: 'Eliminates the Faction', style: 'good' },
    ]);
    // A `win_campaign` Effect, in Positive, for a Lead that concerns no Faction.
    const peace = rowsOf(sheetOf(state, 'peace_on_earth'));
    expect(peace['On completion']).toBe('Wins the Campaign');
    expect(peace['Faction']).toBeUndefined();
    // A Lead with only a `create_mission_site` Effect has no On completion row.
    expect(rowsOf(sheetOf(state, 'locate_red_dawn_member'))['On completion']).toBeUndefined();
  });

  it('Mission site data sheet: what awaits a team there and what is at stake', () => {
    const state = everythingVisible();
    const site = gdrs.missionSiteArchetypes.find((item) => item.id === 'apprehend_member')!;
    const sheet = sheetOf(state, site.id);
    expect(sheet?.heading).toBe('Mission site');
    const rows = rowsOf(sheet);
    expect(rows['Appears']).toBe('When an Investigation completes');
    // COMPV, Mission site data sheet: `expires_in_turns` with "turns", and with "turn" for 1, as below.
    expect(rows['Expires in']).toBe(expiresText(site.expiresInTurns));
    // MISSION: the most Agents that a Mission there can have.
    expect(rows['Team limit']).toBe(`${site.teamLimit} Agents`);
    expect(rows['Ground factor']).toBe(String(site.groundFactor / 100));
    // QCOMBAT, QuickCombatGround: the numbers that the formulas of the article Quick combat read of its Combat map.
    const ground = gdrs.quickCombatGrounds.get(site.combatMap)!;
    const percent = (share: number) => `${Math.round(1000 * share) / 10}%`;
    expect(rows['In a Quick combat']).toBe(
      `measured for sides of ${ground.people} · distance ${ground.distance} Tiles · your team is first ` +
        `${percent(ground.first)} of the time · ${ground.retreatRounds} Phases of the Enemies during a retreat`,
    );
    expect(rows['Room in a Quick combat']).toBe(
      `${ground.room.agents} for Agents · ${ground.room.enemies} for Enemies`,
    );
    expect(rows['Cover in a Quick combat']).toBe(
      `${percent(ground.cover.agents)} for Agents · ${percent(ground.cover.enemies)} for Enemies`,
    );
    // COMPV, Subject order: by the Combat rating of an Enemy of each EnemyArchetype as created, ties in the
    // EnemyArchetype order.
    const enemyOrder = gameDataView(gdrs).enemyArchetypes;
    const place = (id: string) => enemyOrder.findIndex((enemy) => enemy.id === id);
    const rating = (id: string) => enemyOrder[place(id)]!.combatRating;
    expect(rows['Enemies']).toBe(
      site.enemies
        .toSorted(([a], [b]) => rating(a) - rating(b) || place(a) - place(b))
        .map(([enemy, count]) => `${count} × [${gdrs.enemyArchetypes.get(enemy)!.name}]`)
        .join(' · '),
    );
    expect(rows['Reward for a win']).toBe(
      effectText({
        money: site.onWin.money,
        funding: site.onWin.funding,
        panicHundredths: -site.onWin.panicReductionHundredths,
        eliminateFaction: site.onWin.eliminateTargetFaction,
      }),
    );
    const revealers = gdrs.leads
      .filter((lead) => lead.onCompletion.createMissionSite === site.id)
      .map((lead) => `[${lead.name}]`);
    expect(revealers.length).toBeGreaterThan(0);
    expect(rows['Revealed by']).toBe(revealers.join(' · '));
    expect(rows['Full penalty']).toBeUndefined();
    // No Initiative Mission site eliminates a Faction any more: a Terminate Lead does.
    expect(rowsOf(sheetOf(state, 'raid_hq'))['Reward for a win']).not.toMatch(/Eliminates/);

    // A Response Mission site is Player-visible only while a Mission site of it exists.
    const response = gdrs.missionSiteArchetypes.find((item) => item.kind === 'response')!;
    const level = gdrs.factionOperationLevels.find((item) => item.level === response.operationLevel)!;
    const withSite = tweak(newCampaign(), (world) => {
      const existing = Object.values(world.missionSites)[0];
      expect(existing).toBeUndefined();
      world.missionSites['mission-site-1'] = {
        id: 'mission-site-1',
        archetype: response.id,
      } as (typeof world.missionSites)[string];
    });
    const articles = compendiumArticlesView(withSite, gdrs);
    const shown = articles.find((item) => item.subject === response.id)!;
    // A Fixture value of 1 for `expires_in_turns` shows the singular.
    const expiringAtOnce = catalogWith((raw) => {
      raw.get(response.id)['expires_in_turns'] = 1;
    });
    const responseRows = rowsOf(
      dataSheet(shown, {
        gameData: gameDataView(expiringAtOnce),
        state: currentLiveWorldStateView(newCampaign(), gdrs),
        retired: currentRetiredWorldStateView(newCampaign(), gdrs),
        articles,
        articleForTerm: () => null,
      }),
    );
    expect(responseRows['Appears']).toBe(
      `When a Faction carries out an operation of level ${level.level} (${level.name})`,
    );
    expect(responseRows['Expires in']).toBe(expiresText(1));
    expect(expiresText(1)).toBe('1 turn');
    expect(responseRows['Reward for a win']).toBe(
      effectText({ money: level.onWin.money, funding: level.onWin.funding }),
    );
    expect(responseRows['Full penalty']).toBe(
      effectText({
        funding: level.onIgnoredOrLost.funding,
        panicHundredths: level.onIgnoredOrLost.panicIncreaseHundredths,
      }),
    );
    expect(responseRows['Revealed by']).toBeUndefined();
  });

  it('a Guide article, a Mechanics article, and a subject of another Type have no Data sheet', () => {
    const state = newCampaign();
    const sources = {
      gameData: gameDataView(gdrs),
      state: currentLiveWorldStateView(state, gdrs),
      retired: currentRetiredWorldStateView(state, gdrs),
      articles: compendiumArticlesView(state, gdrs),
      articleForTerm: () => null,
    };
    expect(dataSheet(article('guide_a', 'A guide'), sources)).toBeNull();
    expect(dataSheet(article('mechanics_a', 'A mechanic', { category: 'mechanics' }), sources)).toBeNull();
    expect(dataSheet(subject('agency', 'The Agency', 'AgencyArchetype'), sources)).toBeNull();
  });
});

const effectText = (effects: Parameters<typeof effectParts>[0]) => text(effectParts(effects));

describe('COMPV: Effects shown', () => {
  it('words each Effect so that the Player reads at once whether it helps or harms', () => {
    expect(effectParts({ money: 100, funding: -1, panicHundredths: -200, eliminateFaction: true })).toEqual([
      { text: '+100 money', style: 'good' },
      { text: ' · ', separator: true },
      { text: '−1 funding', style: 'bad' },
      { text: ' · ', separator: true },
      { text: '−2.00% Panic', style: 'good' },
      { text: ' · ', separator: true },
      { text: 'Eliminates the Faction', style: 'good' },
    ]);
    expect(effectParts({ panicHundredths: 30, funding: 5, defeat: true })).toEqual([
      { text: '+5 funding', style: 'good' },
      { text: ' · ', separator: true },
      { text: '+0.30% Panic', style: 'bad' },
      { text: ' · ', separator: true },
      { text: 'Loses the Campaign', style: 'bad' },
    ]);
    // GUI, Decimal quantities shown: a Panic Effect always has two decimals, e.g. "−0.10% Panic".
    expect(effectText({ panicHundredths: -10 })).toBe('−0.10% Panic');
    expect(effectText({ panicHundredths: 500 })).toBe('+5.00% Panic');
    // An Effect list that holds no Effect.
    expect(effectParts({})).toEqual([{ text: 'None' }]);
  });
});
