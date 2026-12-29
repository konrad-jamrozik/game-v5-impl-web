/**
 * COMPV: the rules of the Compendium View that need no browser: its categories, the order and search of its articles,
 * its Article history, and the Data sheet of each kind of subject. Pure presentation over what Player API reports; it
 * replaces no Placeholder and finds no Article link in a resolved text.
 */
import {
  ATTRIBUTES,
  LISTED_UNDER_SECTIONS,
  MECHANICS_SECTIONS,
  type CompendiumArticleView,
  type CurrentLiveWorldStateView,
  type CurrentRetiredWorldStateView,
  type GameDataView,
} from '../engine/index.ts';
import { capUpgradeIds } from './agency-charts.ts';
import { weightText } from './agent-figures.ts';
import { tilesText } from './explosives.ts';
import { decimalText, groupDigits, wholeText } from './format.ts';
import { isTutorialArticle, TUTORIALS } from './tutorials.ts';

const GUIDE = 'Guide';
const MECHANICS = 'Mechanics';
/** COMPV, Panes, Category tabs: the category of the articles listed under the topic `combat`, right after Agents. */
const COMBAT = 'Combat';
const COMBAT_TOPIC = 'combat';
/** COMPV, Article sections: the articles on how each kind of Combat is fought, which are the Overview of Combat, in this order. */
const COMBAT_OVERVIEW: readonly string[] = ['mechanics_combat', 'mechanics_quick_combat'];
/** COMPV, Subject data sheets: the category of a Subject article whose subject has a Type without a Data sheet. */
const OTHER = 'Other';

/** COMPV, Subject data sheets: the category name and the Data sheet heading of each subject Type. */
const SUBJECT_TYPES: Readonly<Record<string, { readonly category: string; readonly heading: string }>> = {
  AgentArchetype: { category: 'Agents', heading: 'New Agent' },
  EnemyArchetype: { category: 'Enemies', heading: 'Enemy' },
  Weapon: { category: 'Weapons', heading: 'Weapon' },
  Armor: { category: 'Armor', heading: 'Armor' },
  AmmoType: { category: 'Weapons', heading: 'Ammo' },
  Explosive: { category: 'Weapons', heading: 'Explosive' },
  Upgrade: { category: 'Upgrades', heading: 'Upgrade' },
  FactionArchetype: { category: 'Factions', heading: 'Faction' },
  Lead: { category: 'Leads', heading: 'Lead' },
  MissionSiteArchetype: { category: 'Mission sites', heading: 'Mission site' },
};

type Article = CompendiumArticleView;

/** COMP, Displayed title: equality and order ignoring case compare the texts in lower case. */
function byTitle(a: Article, b: Article): number {
  const left = a.title.toLowerCase();
  const right = b.title.toLowerCase();
  return left < right ? -1 : left > right ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

const TYPE_ORDER = Object.keys(SUBJECT_TYPES);

/**
 * COMPV, Panes and Subject order: Subject articles first, in Subject order, i.e. by the order of their Types in the
 * table of Subject data sheets and, within a Type, by the place Player API reports; then Subject articles of a Type
 * without a Data sheet, and then the other articles, each by displayed title ignoring case, except that the articles
 * about an Attribute come last, in the order of the Attributes, and those of the Overview of Combat first, in theirs.
 */
function listOrder(a: Article, b: Article): number {
  const rank = (article: Article): readonly number[] => {
    const type = TYPE_ORDER.indexOf(article.subjectType ?? '');
    if (type >= 0 && article.subjectOrder !== null) {
      return [0, type, article.subjectOrder];
    }
    const overview = COMBAT_OVERVIEW.indexOf(article.id);
    if (overview >= 0) {
      return [2, overview - COMBAT_OVERVIEW.length];
    }
    return article.attribute === null
      ? [article.category === 'subject' ? 1 : 2]
      : [2, 1 + ATTRIBUTES.indexOf(article.attribute)];
  };
  const left = rank(a);
  const right = rank(b);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return byTitle(a, b);
}

/**
 * COMPV, Panes: the category an article is listed under: a Guide or Mechanics article with a `listed_under` is in the
 * category of that Type, or in Combat when it is listed under the topic `combat`.
 */
export function categoryOf(article: Article): string {
  if (article.listedUnder === COMBAT_TOPIC) {
    return COMBAT;
  }
  if (article.listedUnder !== null) {
    return SUBJECT_TYPES[article.listedUnder]?.category ?? OTHER;
  }
  if (article.category === 'guide') {
    return GUIDE;
  }
  if (article.category === 'mechanics') {
    return MECHANICS;
  }
  return SUBJECT_TYPES[article.subjectType ?? '']?.category ?? OTHER;
}

/** COMPV, Article sections: the Article sections of each category that has them, in the order they stand. */
const CATEGORY_SECTIONS: Readonly<Record<string, readonly string[]>> = {
  [GUIDE]: ['Guides', TUTORIALS],
  [MECHANICS]: MECHANICS_SECTIONS,
  Agents: ['Overview', ...(LISTED_UNDER_SECTIONS['AgentArchetype'] ?? []), 'Agent properties'],
  [COMBAT]: ['Overview', 'Combat mechanics'],
  Weapons: ['Weapons', 'Ammo', 'Explosives'],
  Upgrades: ['Cap upgrades', 'Other upgrades'],
  'Mission sites': ['Initiative', 'Response'],
  Leads: ['One-time', 'Initiative', 'Interrogations'],
};

/** What places an article in an Article section, beyond the article itself: what Player API reports of its subject. */
export interface SectionSources {
  /** The MissionSiteArchetypes, each with its `kind`, as Game data reports them. */
  readonly missionSiteArchetypes: readonly { readonly id: string; readonly kind: string }[];
  /** The Upgrades, each with its `effect`, as the Agency reports them. */
  readonly upgrades: readonly { readonly id: string; readonly effect: string }[];
}

/** The name of the Article section an article is in within its category, or null when it is in none. */
type SectionOf = (article: Article) => string | null;

/**
 * COMPV, Article sections: the Article section of each article, read from its GDRs as Player API reports them. A Lead
 * is Initiative when its `on_completion` creates a Mission site, otherwise Interrogations when its identifier starts
 * with `interrogate`, otherwise One-time when it can be investigated only once, and otherwise in no section.
 */
export function sectioning(sources: SectionSources): SectionOf {
  const caps = capUpgradeIds(sources.upgrades);
  const kinds = new Map(sources.missionSiteArchetypes.map((site) => [site.id, site.kind]));
  return (article) => {
    switch (categoryOf(article)) {
      case GUIDE:
        return isTutorialArticle(article) ? TUTORIALS : 'Guides';
      case MECHANICS:
        return article.section;
      case 'Agents':
        return article.subjectType === 'AgentArchetype'
          ? 'Overview'
          : article.listedUnder === 'AgentArchetype'
            ? (article.section ?? 'Agent properties')
            : null;
      case 'Weapons':
        return article.subjectType === 'Weapon'
          ? 'Weapons'
          : article.subjectType === 'AmmoType'
            ? 'Ammo'
            : article.subjectType === 'Explosive'
              ? 'Explosives'
              : null;
      case 'Upgrades':
        return article.subjectType === 'Upgrade' && caps.has(article.subject ?? '')
          ? 'Cap upgrades'
          : 'Other upgrades';
      case 'Mission sites': {
        const kind =
          article.subjectType === 'MissionSiteArchetype' ? kinds.get(article.subject ?? '') : undefined;
        return kind === 'initiative' ? 'Initiative' : kind === 'response' ? 'Response' : null;
      }
      case 'Leads': {
        const lead = article.subjectLead;
        if (lead === null) {
          return null;
        }
        if (lead.createsMissionSite) {
          return 'Initiative';
        }
        if ((article.subject ?? '').startsWith('interrogate')) {
          return 'Interrogations';
        }
        return lead.investigatedOnlyOnce ? 'One-time' : null;
      }
      case COMBAT:
        return COMBAT_OVERVIEW.includes(article.id) ? 'Overview' : 'Combat mechanics';
      default:
        return null;
    }
  };
}

/** One Article section as the Articles pane lists it: its name, or null for a list without a heading. */
interface ArticleSection {
  readonly name: string | null;
  readonly articles: readonly Article[];
}

/**
 * COMPV, Panes and Article sections: the articles of one category, in its Article sections in their order, each in
 * the order of `listOrder`; a section with no article is left out. A category without Article sections is one
 * list without a heading, and so are, after the sections, the articles of a category with sections that are in none of
 * them, e.g. a Mechanics article whose `section` the GDR checks reported as a data defect.
 */
export function sectionsOf(
  articles: readonly Article[],
  category: string,
  sectionOf: SectionOf,
): ArticleSection[] {
  const listed = articles.filter((article) => categoryOf(article) === category).sort(listOrder);
  const names = CATEGORY_SECTIONS[category] ?? [];
  const sections: ArticleSection[] = names.map((name) => ({
    name,
    articles: listed.filter((article) => sectionOf(article) === name),
  }));
  const rest = listed.filter((article) => !names.includes(sectionOf(article) ?? ''));
  return [...sections, { name: null, articles: rest }].filter((section) => section.articles.length > 0);
}

/** COMPV, Panes: the articles of one category in the order the Articles pane lists them. */
export function articlesOf(articles: readonly Article[], category: string, sectionOf: SectionOf): Article[] {
  return sectionsOf(articles, category, sectionOf).flatMap((section) => section.articles);
}

/** COMPV, Panes: the articles whose displayed title contains the search text, ignoring case. */
export function searchArticles(articles: readonly Article[], search: string): Article[] {
  const text = search.trim().toLowerCase();
  return articles.filter((article) => text === '' || article.title.toLowerCase().includes(text));
}

/**
 * COMPV, Panes: Guide first, then Mechanics, then the categories of the Subject articles sorted by name, except that
 * Combat stands right after Agents, each with the number of its articles; a category with none is left out.
 */
export function compendiumCategories(
  articles: readonly Article[],
): { readonly name: string; readonly count: number }[] {
  const counts = new Map<string, number>();
  for (const article of articles) {
    counts.set(categoryOf(article), (counts.get(categoryOf(article)) ?? 0) + 1);
  }
  const rank = (name: string) => (name === GUIDE ? 0 : name === MECHANICS ? 1 : 2);
  // Combat sorts as if it were named right after Agents.
  const key = (name: string) => (name === COMBAT ? 'Agents\u0000' : name);
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort(
      (a, b) =>
        rank(a.name) - rank(b.name) || (key(a.name) < key(b.name) ? -1 : key(a.name) > key(b.name) ? 1 : 0),
    );
}

/**
 * COMPV, Article pane, Category button: the category whose tab the button of `article` selects, i.e. the other
 * category named by the displayed title of an article of the Mechanics category, e.g. Agents; otherwise null.
 */
export function categoryButtonTarget(
  article: Article,
  categories: readonly { readonly name: string }[],
): string | null {
  if (categoryOf(article) !== MECHANICS || article.title === MECHANICS) {
    return null;
  }
  return categories.some((category) => category.name === article.title) ? article.title : null;
}

/**
 * COMPV, Panes: the article selected when the Compendium View opens: the first article of the Guide category, i.e. the
 * first of its Guides section.
 */
export function firstArticle(articles: readonly Article[], sectionOf: SectionOf): string | null {
  return (
    (
      articlesOf(articles, GUIDE, sectionOf)[0] ??
      articlesOf(articles, compendiumCategories(articles)[0]?.name ?? '', sectionOf)[0]
    )?.id ?? null
  );
}

/**
 * COMPV, Panes: the article the Enter key in the search field shows, i.e. the first article listed under the search
 * text: the first of the first Article section of the first category listed, or null when no article matches.
 */
export function firstMatchingArticle(
  articles: readonly Article[],
  search: string,
  sectionOf: SectionOf,
): string | null {
  const matching = searchArticles(articles, search);
  const category = compendiumCategories(matching)[0];
  return category === undefined ? null : (articlesOf(matching, category.name, sectionOf)[0]?.id ?? null);
}

/**
 * COMPV, Following links: the Article history, a list of articles with one of them current, the article shown. It is
 * empty only while no article is Player-visible.
 */
export interface ArticleHistory {
  readonly articles: readonly string[];
  /** The place of the current article in `articles`. */
  readonly current: number;
}

/** COMPV, Following links, Open: the Article history holds only the article selected, which is current. */
export function openHistory(article: string | null): ArticleHistory {
  return article === null ? { articles: [], current: 0 } : { articles: [article], current: 0 };
}

/** The article shown, or null when the Article history is empty. */
export function currentArticle(history: ArticleHistory): string | null {
  return history.articles[history.current] ?? null;
}

/**
 * COMPV, Following links, Show another article: every article after the current one is removed, and the article shown
 * is added at the end and becomes current. Showing the current article again changes nothing.
 */
export function showArticle(history: ArticleHistory, article: string): ArticleHistory {
  if (currentArticle(history) === article) {
    return history;
  }
  const articles = [...history.articles.slice(0, history.current + 1), article];
  return { articles, current: articles.length - 1 };
}

export function hasPreviousArticle(history: ArticleHistory): boolean {
  return history.current > 0;
}

export function hasNextArticle(history: ArticleHistory): boolean {
  return history.current < history.articles.length - 1;
}

/** COMPV, Following links, Previous article: the article before the current one becomes current. */
export function previousArticle(history: ArticleHistory): ArticleHistory {
  return hasPreviousArticle(history) ? { ...history, current: history.current - 1 } : history;
}

/** COMPV, Following links, Next article: the article after the current one becomes current. */
export function nextArticle(history: ArticleHistory): ArticleHistory {
  return hasNextArticle(history) ? { ...history, current: history.current + 1 } : history;
}

/**
 * COMPV, Following links, No longer Player-visible: an article that is no longer Player-visible is removed. When it
 * was the current one, the article before it becomes current, or else the article after it, or else `fallback`, the
 * first article of the Guide category, is shown as in Open. Returns the same Article history when nothing changes.
 */
export function visibleHistory(
  history: ArticleHistory,
  visible: ReadonlySet<string>,
  fallback: string | null,
): ArticleHistory {
  if (history.articles.length === 0) {
    return fallback === null ? history : openHistory(fallback);
  }
  if (history.articles.every((article) => visible.has(article))) {
    return history;
  }
  const kept = history.articles
    .map((article, index) => ({ article, index }))
    .filter((item) => visible.has(item.article));
  if (kept.length === 0) {
    return openHistory(fallback);
  }
  // The current article when it stays, else the last kept article before it, else the first kept article after it.
  const before = kept.findLastIndex((item) => item.index <= history.current);
  return { articles: kept.map((item) => item.article), current: before >= 0 ? before : 0 };
}

/**
 * One piece of a Data sheet value: text, in the Figure style when it is a number, in a tone, or an Article link when
 * `article` names the article it links to.
 */
export interface SheetPart {
  readonly text: string;
  readonly style?: 'figure' | 'muted' | 'good' | 'bad';
  readonly article?: string;
  /** COMPV, Subject data sheets, Items: the break between two items of a list, each shown on a line of its own. */
  readonly separator?: true;
}

interface SheetRow {
  readonly label: string;
  /** COMPV, Subject data sheets, Labels: the article that the Article term lookup reports for the label, or null. */
  readonly labelArticle: string | null;
  readonly value: readonly SheetPart[];
}

export interface DataSheet {
  readonly heading: string;
  readonly rows: readonly SheetRow[];
}

/** What a Data sheet is built from: everything Player API reports that a Data sheet shows. */
interface SheetSources {
  readonly gameData: GameDataView;
  readonly state: CurrentLiveWorldStateView;
  readonly retired: CurrentRetiredWorldStateView;
  /** The Player-visible articles. */
  readonly articles: readonly Article[];
  /**
   * COMP, Player-visible information, Article term lookup: the identifier of the Player-visible article with that
   * Article term, or null.
   */
  readonly articleForTerm: (text: string) => string | null;
}

const SEPARATOR: SheetPart = { text: ' · ', separator: true };
const MINUS = '−';

/** A value held in hundredths as its GDR states it and as a Placeholder shows it, e.g. 150 as "1.5". */
const factorText = (hundredths: number): string => groupDigits(hundredths / 100);

/** A share from 0 to 1 as a percentage with at most one decimal, e.g. 0.294 as "29.4%". */
const shareText = (share: number): string => `${groupDigits(Math.round(1000 * share) / 10)}%`;

function figure(value: number | string): SheetPart {
  return { text: typeof value === 'number' ? groupDigits(value) : value, style: 'figure' };
}

function joined(items: readonly (readonly SheetPart[])[]): SheetPart[] {
  return items.flatMap((item, index) => (index === 0 ? item : [SEPARATOR, ...item]));
}

/** A value with a plus sign, or with the minus sign U+2212. */
function signed(value: number): string {
  return value < 0 ? `${MINUS}${groupDigits(-value)}` : `+${groupDigits(value)}`;
}

/**
 * COMPV, Effects shown: the Effects of an Effect list in the order money, funding, Panic, Faction elimination, and
 * defeat, each on a line of its own, or "None" when it holds none. Panic is shown with two decimals, e.g. "−0.10% Panic", under
 * GUI, Decimal quantities shown, and `defeat` as "Loses the Campaign". A gain for the Player is in Positive and a loss
 * in Danger.
 */
export function effectParts(effects: {
  readonly money?: number;
  readonly funding?: number;
  /** The `panic` value, a Decimal quantity in hundredths of a percentage point; negative lowers Panic. */
  readonly panicHundredths?: number;
  readonly eliminateFaction?: boolean;
  /** Whether a `defeat` Effect loses the Campaign. */
  readonly defeat?: boolean;
}): SheetPart[] {
  const parts: SheetPart[][] = [];
  const tone = (gain: boolean) => (gain ? 'good' : 'bad');
  if (effects.money !== undefined && effects.money !== 0) {
    parts.push([{ text: `${signed(effects.money)} money`, style: tone(effects.money > 0) }]);
  }
  if (effects.funding !== undefined && effects.funding !== 0) {
    parts.push([{ text: `${signed(effects.funding)} funding`, style: tone(effects.funding > 0) }]);
  }
  const panic = effects.panicHundredths;
  if (panic !== undefined && panic !== 0) {
    const sign = panic < 0 ? MINUS : '+';
    parts.push([{ text: `${sign}${decimalText(Math.abs(panic))}% Panic`, style: tone(panic < 0) }]);
  }
  if (effects.eliminateFaction === true) {
    parts.push([{ text: 'Eliminates the Faction', style: 'good' }]);
  }
  if (effects.defeat === true) {
    parts.push([{ text: 'Loses the Campaign', style: 'bad' }]);
  }
  return parts.length === 0 ? [{ text: 'None' }] : joined(parts);
}

/** COMPV, Subject data sheets: the wording of one acquisition by the `effect` of the Upgrade. */
const UPGRADE_WORDING: Readonly<Record<string, { readonly rate: boolean; readonly after: string }>> = {
  agent_cap: { rate: false, after: ' to the Agent cap' },
  transport_cap: { rate: false, after: ' to the Transport cap' },
  training_cap: { rate: false, after: ' to the Training cap' },
  training_gain: { rate: false, after: ' Attribute points in each Attribute for each turn of Training' },
  exhaustion_recovery: { rate: true, after: ' exhaustion recovered each turn' },
  health_recovery: { rate: true, after: '% of Health recovered each turn' },
};

const INVESTIGATE_AGAIN: Readonly<Record<string, string>> = {
  never: 'Never',
  until_mission_won: 'Until its Mission is won',
  always: 'Always',
};

/**
 * COMPV, Subject data sheets: the Data sheet of a Subject article, or null when the article has none: a Guide article,
 * a Mechanics article, a subject of a Type without a Data sheet, or a Data sheet without a row.
 */
export function dataSheet(article: Article, sources: SheetSources): DataSheet | null {
  const type = SUBJECT_TYPES[article.subjectType ?? ''];
  const subject = article.subject;
  if (article.category !== 'subject' || type === undefined || subject === null) {
    return null;
  }
  const { gameData, state, retired, articles } = sources;
  const aboutSubject = (subjectType: string, id: string) =>
    articles.find((item) => item.subjectType === subjectType && item.subject === id);
  /** Referenced GDRs: shown by its `name`, as an Article link to the Subject article about it when there is one. */
  const reference = (subjectType: string, id: string, name: string): SheetPart => {
    const about = aboutSubject(subjectType, id);
    return about === undefined ? { text: name } : { text: name, article: about.id };
  };
  /** Subject articles listed: each by its displayed title as an Article link, in Subject order, one a line. */
  const listed = (subjectType: string | readonly string[], includes: (id: string) => boolean): SheetPart[] =>
    joined(
      articles
        .filter(
          (item) =>
            item.subject !== null &&
            (typeof subjectType === 'string' ? [subjectType] : subjectType).includes(
              item.subjectType ?? '',
            ) &&
            includes(item.subject),
        )
        .sort(listOrder)
        .map((item) => [{ text: item.title, article: item.id }]),
    );
  const weaponValue = (id: string): SheetPart[] => {
    const weapon = gameData.weapons.find((item) => item.id === id);
    return weapon === undefined
      ? []
      : [reference('Weapon', id, weapon.name), { text: ' · damage ' }, figure(weapon.damage)];
  };
  /** COMPV, Subject data sheets: the Armor, followed by "· armor" and its `base_armor`. */
  const armorValue = (id: string): SheetPart[] => {
    const armor = gameData.armors.find((item) => item.id === id);
    return armor === undefined
      ? []
      : [reference('Armor', id, armor.name), { text: ' · armor ' }, figure(armor.armor)];
  };
  /** COMPV, Subject data sheets: the one level that somebody has in every Attribute, e.g. "3 in all twelve". */
  const attributesValue = (level: number): SheetPart[] => [
    figure(String(level / 100)),
    { text: ' in all twelve' },
  ];
  /** COMPV, Subject data sheets: how many of each Explosive, one a line, e.g. "2 × Frag grenade". */
  const explosivesValue = (explosives: Readonly<Record<string, number>>): SheetPart[] =>
    joined(
      Object.entries(explosives).map(([id, count]) => [
        figure(count),
        { text: ' × ' },
        reference('Explosive', id, gameData.explosives.find((item) => item.id === id)?.name ?? id),
      ]),
    );
  /** ODDS, OddsModel: how many times as strong something makes an Agent. */
  const times = (factor: number): SheetPart[] => [{ text: '× ' }, figure(String(factor))];
  const rows: [string, readonly SheetPart[]][] = [];

  switch (article.subjectType) {
    case 'AgentArchetype': {
      const agent = gameData.agentArchetype;
      if (agent.id === subject) {
        rows.push(['Attributes', attributesValue(agent.level)]);
        rows.push(['Health', [figure(wholeText(agent.mostHealthHundredths))]]);
        rows.push(['Weapon', weaponValue(agent.weapon)]);
        rows.push(['Armor', armorValue(agent.armor)]);
      }
      break;
    }
    case 'EnemyArchetype': {
      const enemy = gameData.enemyArchetypes.find((item) => item.id === subject);
      if (enemy !== undefined) {
        rows.push(['Attributes', attributesValue(enemy.level)]);
        rows.push(['Health', [figure(wholeText(enemy.mostHealthHundredths))]]);
        rows.push(['Weapon', weaponValue(enemy.weapon)]);
        rows.push(['Armor', armorValue(enemy.armor)]);
        rows.push(['Explosives', explosivesValue(enemy.explosives)]);
        if (enemy.terror > 0) {
          rows.push(['Terror', [figure(enemy.terror)]]);
        }
        rows.push([
          'Appears at',
          listed(
            'MissionSiteArchetype',
            (id) =>
              gameData.missionSiteArchetypes
                .find((site) => site.id === id)
                ?.enemies.some((item) => item.enemyArchetype === subject) === true,
          ),
        ]);
      }
      break;
    }
    case 'Weapon': {
      const weapon = gameData.weapons.find((item) => item.id === subject);
      if (weapon !== undefined) {
        rows.push(['Damage', [figure(weapon.damage)]]);
        rows.push([
          'Damage of a hit',
          [figure(`${groupDigits(weapon.damageOfAHit.min)}–${groupDigits(weapon.damageOfAHit.max)}`)],
        ]);
        // COMPV, Subject data sheets: the AmmoType it spends, or "None".
        const ammo = gameData.ammoTypes.find((item) => item.id === weapon.ammoType);
        rows.push([
          'Ammo',
          ammo === undefined ? [{ text: 'None' }] : [reference('AmmoType', ammo.id, ammo.name)],
        ]);
        // COMP, Formulas in full: each value of a Weapon that a formula of a Mechanics article names.
        rows.push(['Combat rating', [figure(weapon.combatRating)]]);
        const shooting = weapon.handling?.shooting ?? null;
        if (shooting !== null) {
          const degrees = (hundredths: number) => figure(`${factorText(hundredths)}°`);
          rows.push(['Full magazine', [figure(shooting.magazine), { text: ' rounds' }]]);
          rows.push(['Spread before an Aim', [degrees(shooting.startSpreadHundredths)]]);
          rows.push(['Best Spread', [degrees(shooting.bestSpreadHundredths)]]);
          rows.push(['Kick', [degrees(shooting.kickHundredths)]]);
          rows.push(['Tracking', [degrees(shooting.trackingHundredths), { text: ' in a Time Unit' }]]);
          rows.push(['Time to raise it', [figure(shooting.raise), { text: ' Ticks' }]]);
          rows.push(['Aim half-time', [figure(shooting.aimHalfTime), { text: ' Ticks' }]]);
        }
        if (weapon.quickCombat !== null) {
          const { often, fires, spread } = weapon.quickCombat;
          rows.push([
            'In a Quick combat',
            joined([
              [{ text: 'odds ' }, figure(often)],
              [figure(fires), { text: ' shots in a Phase' }],
              [{ text: 'Spread ' }, figure(`${groupDigits(spread)}°`)],
            ]),
          ]);
        }
        const inOdds = gameData.oddsModel.weapons[subject];
        if (inOdds !== undefined) {
          rows.push(['In the odds', times(inOdds)]);
        }
        if (weapon.handling !== null) {
          rows.push(['Weight', [figure(weightText(weapon.handling.weightHundredths)), { text: ' kg' }]]);
        }
        rows.push([
          'Carried by',
          listed(['AgentArchetype', 'EnemyArchetype'], (id) =>
            [gameData.agentArchetype, ...gameData.enemyArchetypes].some(
              (carrier) => carrier.id === id && carrier.weapon === subject,
            ),
          ),
        ]);
      }
      break;
    }
    case 'AmmoType': {
      // COMPV, Subject data sheets: what its rounds cost and which Weapons spend them.
      const ammo = gameData.ammoTypes.find((item) => item.id === subject);
      if (ammo !== undefined) {
        rows.push([
          'Price',
          [
            figure(ammo.price),
            { text: ' money for ' },
            figure(state.agency.equipment.ammoPackRounds),
            { text: ' rounds' },
          ],
        ]);
        rows.push([
          'Used by',
          listed('Weapon', (id) =>
            gameData.weapons.some((weapon) => weapon.id === id && weapon.ammoType === subject),
          ),
        ]);
      }
      break;
    }
    case 'Explosive': {
      const explosive = gameData.explosives.find((item) => item.id === subject);
      if (explosive !== undefined) {
        const tiles = (hundredths: number): SheetPart[] => [
          figure(tilesText(hundredths)),
          { text: ' Tiles' },
        ];
        rows.push(['Damage', [explosive.damage === 0 ? { text: 'None' } : figure(explosive.damage)]]);
        rows.push(['Stun', [explosive.stun === 0 ? { text: 'None' } : figure(explosive.stun)]]);
        rows.push(['Radius', tiles(explosive.blastRadiusHundredths)]);
        if (explosive.burnRadiusHundredths !== null) {
          rows.push(['Radius of its flames', tiles(explosive.burnRadiusHundredths)]);
        }
        if (explosive.range !== null) {
          rows.push(['Range', [figure(explosive.range), { text: ' Tiles' }]]);
        }
        rows.push(['Weight', [figure(weightText(explosive.weightHundredths)), { text: ' kg' }]]);
        rows.push(['Combat rating', [figure(explosive.combatRating)]]);
        const inOdds = gameData.oddsModel.explosives[subject];
        if (inOdds !== undefined) {
          rows.push([
            'In the odds',
            joined([
              [...times(inOdds.first), { text: ' for the first' }],
              [...times(inOdds.further), { text: ' for each further one' }],
            ]),
          ]);
        }
        if (explosive.price !== null) {
          rows.push(['Price', [figure(explosive.price), { text: ' money' }]]);
        }
        rows.push([
          'Carried by',
          listed('EnemyArchetype', (id) =>
            gameData.enemyArchetypes.some((enemy) => enemy.id === id && (enemy.explosives[subject] ?? 0) > 0),
          ),
        ]);
      }
      break;
    }
    case 'Armor': {
      const armor = gameData.armors.find((item) => item.id === subject);
      if (armor !== undefined) {
        rows.push(['Armor', [figure(armor.armor)]]);
        rows.push(['Combat rating', [figure(armor.combatRating)]]);
        rows.push([
          'Worn by',
          listed(['AgentArchetype', 'EnemyArchetype'], (id) =>
            [gameData.agentArchetype, ...gameData.enemyArchetypes].some(
              (wearer) => wearer.id === id && wearer.armor === subject,
            ),
          ),
        ]);
      }
      break;
    }
    case 'Upgrade': {
      const upgrade = state.agency.upgrades.find((item) => item.id === subject);
      const wording = UPGRADE_WORDING[upgrade?.effect ?? ''];
      if (upgrade !== undefined) {
        rows.push(['Price', [figure(upgrade.price), { text: ' money' }]]);
        if (wording !== undefined) {
          // GUI, Decimal quantities shown: the Increment of a Rate Upgrade is shown with two decimals.
          const increment = wording.rate
            ? decimalText(upgrade.incrementHundredths)
            : groupDigits(upgrade.incrementHundredths / 100);
          rows.push(['Each purchase', [figure(`+${increment}`), { text: wording.after }]]);
        }
        // COMPV, Subject data sheets: e.g. "8 at most", left out for an Upgrade without a `max_acquisitions`.
        if (upgrade.maxAcquisitions !== null) {
          rows.push(['Purchases', [figure(groupDigits(upgrade.maxAcquisitions)), { text: ' at most' }]]);
        }
      }
      break;
    }
    case 'FactionArchetype':
      rows.push([
        'Leads',
        listed('Lead', (id) =>
          retired.leads.some((lead) => lead.id === id && lead.factionArchetype === subject),
        ),
      ]);
      break;
    case 'Lead': {
      const lead = retired.leads.find((item) => item.id === subject);
      if (lead !== undefined) {
        // COMPV, Subject data sheets: a Lead without `faction` has no Faction row.
        const archetype = lead.factionArchetype;
        if (archetype !== null) {
          const faction =
            state.factions.find((item) => item.archetype === archetype)?.name ??
            aboutSubject('FactionArchetype', archetype)?.title;
          rows.push([
            'Faction',
            faction === undefined ? [] : [reference('FactionArchetype', archetype, faction)],
          ]);
        }
        rows.push([
          'Required progress',
          typeof lead.requiredProgress === 'number'
            ? [figure(lead.requiredProgress)]
            : [{ text: 'Unknown', style: 'muted' }],
        ]);
        // COMPV, Subject data sheets: a Lead without a `create_mission_site` Effect has no Reveals row.
        const created = lead.createsMissionSite;
        if (created !== null) {
          const site = gameData.missionSiteArchetypes.find((item) => item.id === created);
          rows.push(['Reveals', [reference('MissionSiteArchetype', created, site?.name ?? created)]]);
        }
        // COMPV, Subject data sheets: the `eliminate_faction`, `unlock_contracting`, and `win_campaign` Effects, each in
        // Positive.
        const completion: SheetPart[][] = [];
        if (lead.eliminatesFaction) {
          completion.push([{ text: 'Eliminates the Faction', style: 'good' }]);
        }
        if (lead.unlocksContracting) {
          completion.push([{ text: 'Unlocks Contracting', style: 'good' }]);
        }
        if (lead.winsCampaign) {
          completion.push([{ text: 'Wins the Campaign', style: 'good' }]);
        }
        if (completion.length > 0) {
          rows.push(['On completion', joined(completion)]);
        }
        rows.push(['Can be investigated again', [{ text: INVESTIGATE_AGAIN[lead.investigateAgain] ?? '' }]]);
      }
      break;
    }
    case 'MissionSiteArchetype': {
      const site = gameData.missionSiteArchetypes.find((item) => item.id === subject);
      if (site !== undefined) {
        const level = gameData.factionOperationLevels.find((item) => item.level === site.operationLevel);
        const response = site.kind === 'response';
        rows.push([
          'Appears',
          response
            ? level === undefined
              ? []
              : [
                  { text: 'When a Faction carries out an operation of level ' },
                  figure(level.level),
                  { text: ` (${level.name})` },
                ]
            : [{ text: 'When an Investigation completes' }],
        ]);
        // COMPV, Subject data sheets: the singular for 1, e.g. "1 turn" or "3 turns".
        rows.push([
          'Expires in',
          [figure(site.expiresInTurns), { text: site.expiresInTurns === 1 ? ' turn' : ' turns' }],
        ]);
        rows.push(['Team limit', [figure(site.teamLimit), { text: ' Agents' }]]);
        // COMPV, Subject order: by the Combat rating of an Enemy of each EnemyArchetype as created, ties in the
        // EnemyArchetype order, i.e. the order Game data reports them in.
        const enemyPlace = (id: string) => {
          const index = gameData.enemyArchetypes.findIndex((enemy) => enemy.id === id);
          return { rating: gameData.enemyArchetypes[index]?.combatRating ?? 0, index };
        };
        const siteEnemies = site.enemies.toSorted((a, b) => {
          const left = enemyPlace(a.enemyArchetype);
          const right = enemyPlace(b.enemyArchetype);
          return left.rating - right.rating || left.index - right.index;
        });
        rows.push([
          'Enemies',
          joined(
            siteEnemies.map((item) => {
              const enemy = gameData.enemyArchetypes.find((other) => other.id === item.enemyArchetype);
              return [
                figure(item.count),
                { text: ' × ' },
                reference('EnemyArchetype', item.enemyArchetype, enemy?.name ?? item.enemyArchetype),
              ];
            }),
          ),
        ]);
        if (response) {
          if (level !== undefined) {
            rows.push(['Reward for a win', effectParts(level.onWin)]);
            rows.push([
              // MISSION, Loss severity: an expired Mission site costs all of it, and a lost Mission may cost less.
              'Full penalty',
              effectParts({
                panicHundredths: level.onIgnoredOrLost.panicIncreaseHundredths,
                funding: level.onIgnoredOrLost.funding,
                defeat: level.onIgnoredOrLost.defeat,
              }),
            ]);
          }
        } else {
          rows.push([
            'Reward for a win',
            effectParts({
              money: site.onWin?.money ?? 0,
              funding: site.onWin?.fundingChange ?? 0,
              panicHundredths:
                (site.onWin?.panicIncreaseHundredths ?? 0) - (site.onWin?.panicReductionHundredths ?? 0),
              eliminateFaction: site.onWin?.eliminatesTargetFaction === true,
            }),
          ]);
          rows.push([
            'Revealed by',
            listed('Lead', (id) =>
              retired.leads.some((lead) => lead.id === id && lead.createsMissionSite === subject),
            ),
          ]);
        }
        // Last, since only whoever works out the odds or a Quick combat by hand needs them.
        const inOdds = gameData.oddsModel.missionSites[subject];
        if (inOdds !== undefined) {
          rows.push([
            'In the odds',
            joined([
              [{ text: 'even at an Odds strength of ' }, figure(String(inOdds.even))],
              [{ text: 'd ' }, figure(String(inOdds.slope))],
            ]),
          ]);
        }
        if (site.quickCombat !== null) {
          const { people, distance, cover, room, first, retreatRounds } = site.quickCombat;
          const ofSides = (agents: string, enemies: string): SheetPart[] =>
            joined([
              [figure(agents), { text: ' for Agents' }],
              [figure(enemies), { text: ' for Enemies' }],
            ]);
          rows.push([
            'In a Quick combat',
            joined([
              [{ text: 'measured for sides of ' }, figure(people)],
              [{ text: 'distance ' }, figure(distance), { text: ' Tiles' }],
              [{ text: 'your team is first ' }, figure(shareText(first)), { text: ' of the time' }],
              [figure(retreatRounds), { text: ' Phases of the Enemies during a retreat' }],
            ]),
          ]);
          rows.push(['Room in a Quick combat', ofSides(groupDigits(room.agents), groupDigits(room.enemies))]);
          rows.push(['Cover in a Quick combat', ofSides(shareText(cover.agents), shareText(cover.enemies))]);
        }
      }
      break;
    }
    default:
      break;
  }
  // Rows: a row whose value is absent or empty is left out, and a Data sheet without a row is left out.
  const kept = rows.filter(([, value]) => value.length > 0 && value.some((part) => part.text !== ''));
  if (kept.length === 0) {
    return null;
  }
  return {
    heading: type.heading,
    rows: kept.map(([label, value]) => ({ label, labelArticle: sources.articleForTerm(label), value })),
  };
}
