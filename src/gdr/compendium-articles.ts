/**
 * COMP (Compendium): reads a CompendiumArticle GDR, checks it as COMP, CompendiumArticle requires, and replaces every
 * Placeholder of its templated texts by the value of the GDR property it names. A Placeholder shows a value of the
 * Game build, never of Campaign state, so it is replaced once, when the catalog is built.
 */
import {
  ATTRIBUTES,
  type ArticleCategory,
  type ArticleTemplate,
  type Attribute,
  type CatalogCompendiumArticle,
  type CompendiumArticleGdr,
  type Condition,
  type TemplatePart,
} from './types.ts';
import { groupDigitString } from '../kernel/index.ts';

/** A GDR as `scripts/build-gdr.ts` writes it: its properties as authored, with `id` and `type`. */
export type RawGdr = Readonly<Record<string, unknown>>;

const CATEGORIES: readonly ArticleCategory[] = ['guide', 'mechanics', 'subject'];
/** COMP, CompendiumArticle: the topic that `listed_under` may name instead of a Type. */
const COMBAT_TOPIC = 'combat';
const PROPERTIES = [
  'id',
  'type',
  'category',
  'title',
  'body',
  'subject',
  'formulas',
  'terms',
  'see_also',
  'listed_under',
  'section',
  'attribute',
  'visible_when',
];

/** How a GDR names an Attribute, e.g. `shooting_accuracy`. */
export const authoredName = (attribute: Attribute): string =>
  attribute.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/**
 * COMPV, Article sections: the `section` names the Compendium View accepts for a Mechanics article, in the order it
 * lists them. A Mechanics article without `listed_under` whose `section` is none of them is a data defect.
 */
export const MECHANICS_SECTIONS = ['Campaign', 'Leads and Missions'] as const;

/**
 * COMPV, Article sections: the `section` names the Compendium View accepts for a Mechanics article listed under a Type,
 * by that Type, in the order it lists them. Such an article with a `section` that is none of them is a data defect.
 */
export const LISTED_UNDER_SECTIONS: Readonly<Record<string, readonly string[]>> = {
  AgentArchetype: ['Agent mechanics', 'Attributes', 'Assignments'],
};

/** COMP, Displayed title: two texts are equal ignoring case exactly when they are equal in lower case. */
function ignoringCase(text: string): string {
  return text.toLowerCase();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** A nested mapping as `scripts/build-gdr.ts` writes it, or null for any other value. */
function entriesOf(value: unknown): [string, unknown][] | null {
  if (!isRecord(value) || !Array.isArray(value['$entries']) || Object.keys(value).length !== 1) {
    return null;
  }
  return value['$entries'] as [string, unknown][];
}

/**
 * COMP, CompendiumArticle: the rules of one article, including the form of `terms` and `see_also`:
 * the article as authored, or the rules it violates.
 */
export function parseCompendiumArticle(
  raw: RawGdr,
  parseCondition: (raw: unknown) => Condition | null,
): { readonly article: CompendiumArticleGdr } | { readonly problems: readonly string[] } {
  const problems: string[] = [];
  // Category is valid.
  const category = CATEGORIES.find((item) => item === raw['category']);
  if (category === undefined) {
    return { problems: ['Category is valid'] };
  }
  // Exact properties.
  const extra = Object.keys(raw).filter((key) => !PROPERTIES.includes(key));
  if (extra.length > 0) {
    problems.push(`Exact properties (${extra.join(', ')})`);
  }
  const required = (key: string, needed: boolean): boolean => {
    const present = raw[key] !== undefined;
    if (present !== needed) {
      problems.push(`Exact properties (${key})`);
    }
    return present && needed;
  };
  // Text is present.
  const text = (key: string): string => {
    const value = raw[key];
    if (!isText(value)) {
      problems.push(`Text is present (${key})`);
      return '';
    }
    return value;
  };
  const body = required('body', true) ? text('body') : '';
  const title = required('title', category !== 'subject') ? text('title') : null;
  let subject: string | null = null;
  if (required('subject', category === 'subject')) {
    if (isText(raw['subject'])) {
      subject = raw['subject'];
    } else {
      problems.push('Subject exists');
    }
  }
  const formulas: { label: string; text: string }[] = [];
  if (required('formulas', category === 'mechanics')) {
    const rows: readonly unknown[] = Array.isArray(raw['formulas']) ? raw['formulas'] : [];
    for (const row of rows) {
      const entries = new Map(entriesOf(row) ?? []);
      const label = entries.get('label');
      const rowText = entries.get('text');
      if (entries.size === 2 && isText(label) && isText(rowText)) {
        formulas.push({ label, text: rowText });
      }
    }
    if (rows.length === 0 || formulas.length !== rows.length) {
      problems.push('Text is present (formulas)');
    }
  }
  // Article terms are valid; that no two are equal is checked across the Game build.
  const terms: string[] = [];
  if (raw['terms'] !== undefined) {
    const list: readonly unknown[] | null = Array.isArray(raw['terms']) ? raw['terms'] : null;
    for (const term of list ?? []) {
      if (isText(term) && !/[{}]/.test(term) && !/^\s|\s$/u.test(term)) {
        terms.push(term);
      } else {
        problems.push(`Article terms are valid (${JSON.stringify(term)})`);
      }
    }
    if (list === null) {
      problems.push('Article terms are valid');
    }
  }
  // See also is valid; what each identifier names is checked across the Game build.
  const seeAlso: string[] = [];
  if (raw['see_also'] !== undefined) {
    const list: readonly unknown[] | null = Array.isArray(raw['see_also']) ? raw['see_also'] : null;
    for (const target of list ?? []) {
      if (isText(target) && !seeAlso.includes(target)) {
        seeAlso.push(target);
      } else {
        problems.push(`See also is valid (${JSON.stringify(target)})`);
      }
    }
    if (list === null) {
      problems.push('See also is valid');
    }
  }
  // COMP, CompendiumArticle: `listed_under`, only for a Guide article or a Mechanics article, is a Type name; that the
  // subject of some Subject article has that Type is checked across the Game build.
  let listedUnder: string | null = null;
  if (raw['listed_under'] !== undefined) {
    if (category === 'subject' || !isText(raw['listed_under'])) {
      problems.push('Listed under is valid');
    } else {
      listedUnder = raw['listed_under'];
    }
  }
  // COMP, CompendiumArticle: `section`, only for a Mechanics article without `listed_under` or listed under a Type, is
  // a non-empty name. COMPV, Article sections: an article without `listed_under` and without a `section` the
  // Mechanics category names, and an article listed under a Type with a `section` its category does not name, is a
  // data defect.
  let section: string | null = null;
  const rawSection = raw['section'];
  if (rawSection !== undefined) {
    if (
      category !== 'mechanics' ||
      raw['listed_under'] === 'combat' ||
      !isText(rawSection) ||
      rawSection.trim() === ''
    ) {
      problems.push('Section is valid');
    } else {
      section = rawSection;
    }
  }
  if (
    category === 'mechanics' &&
    raw['listed_under'] === undefined &&
    (section === null || !(MECHANICS_SECTIONS as readonly string[]).includes(section)) &&
    !problems.includes('Section is valid')
  ) {
    problems.push(`Section is valid (${section ?? 'none'} is not a section of the Compendium View)`);
  }
  const listedUnderType = raw['listed_under'];
  if (
    section !== null &&
    isText(listedUnderType) &&
    !(LISTED_UNDER_SECTIONS[listedUnderType] ?? []).includes(section)
  ) {
    problems.push(`Section is valid (${section} is not a section of the Compendium View)`);
  }
  // COMP, CompendiumArticle: `attribute`, only for a Mechanics article, names one of the twelve; that no two articles
  // name the same one is checked across the Game build.
  const attribute = ATTRIBUTES.find((item) => authoredName(item) === raw['attribute']) ?? null;
  if (raw['attribute'] !== undefined && (category !== 'mechanics' || attribute === null)) {
    problems.push('Attribute is valid');
  }
  // Visibility Condition is valid: a valid Condition of the Condition kind `lead_completed` only. That the
  // Lead it names exists is checked across the Game build.
  let visibleWhen: Condition | null = null;
  if (raw['visible_when'] !== undefined) {
    visibleWhen = parseCondition(raw['visible_when']);
    if (visibleWhen === null || usesFactionCondition(visibleWhen)) {
      problems.push('Visibility Condition is valid');
    }
  }
  if (problems.length > 0) {
    return { problems };
  }
  return {
    article: {
      type: 'CompendiumArticle',
      id: String(raw['id']),
      category,
      title,
      body,
      subject,
      formulas,
      terms,
      seeAlso,
      listedUnder,
      section,
      attribute,
      visibleWhen,
    },
  };
}

/** Whether a Condition uses a Condition kind other than `lead_completed` at any depth. */
export function usesFactionCondition(condition: Condition): boolean {
  switch (condition.kind) {
    case 'all':
    case 'any':
      return condition.conditions.some(usesFactionCondition);
    case 'not':
      return usesFactionCondition(condition.condition);
    case 'mission_won':
    case 'mission_won_with_enemy':
      return true;
    case 'lead_completed':
      return false;
  }
}

/** The Leads the `lead_completed` Conditions of a Condition name, at any depth. */
export function leadsNamed(condition: Condition): string[] {
  switch (condition.kind) {
    case 'all':
    case 'any':
      return condition.conditions.flatMap(leadsNamed);
    case 'not':
      return leadsNamed(condition.condition);
    case 'mission_won':
    case 'mission_won_with_enemy':
      return [];
    case 'lead_completed':
      return [condition.lead];
  }
}

type AuthoredPart =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'placeholder';
      readonly gdr: string;
      readonly property: string;
      /** The index of an entry of a list, or the key of an entry of a mapping. */
      readonly entry: number | string | null;
    };

/**
 * COMP, Placeholders: neither part contains a full stop, a brace, or white space; an index has no leading zero, and a
 * key begins with a letter.
 */
const PLACEHOLDER = /^([^.{}\s]+)\.([^.{}\s]+)(?:\.([1-9][0-9]*|[a-z][a-z0-9_]*))?$/u;

/**
 * COMP, Placeholders: splits templated text into authored text and Placeholders. `{{` stands for one literal `{` and
 * `}}` for one literal `}`; every other `{` begins a Placeholder, which ends at the next `}`, and every other `}` is
 * invalid. Returns what is wrong as text when the templated text breaks these rules.
 */
export function parseTemplate(text: string): readonly AuthoredPart[] | string {
  const parts: AuthoredPart[] = [];
  let literal = '';
  let position = 0;
  const flush = () => {
    if (literal !== '') {
      parts.push({ kind: 'text', text: literal });
      literal = '';
    }
  };
  while (position < text.length) {
    const character = text.charAt(position);
    if ((character === '{' || character === '}') && text.charAt(position + 1) === character) {
      literal += character;
      position += 2;
    } else if (character === '}') {
      return `a "}" at character ${position + 1} closes no Placeholder`;
    } else if (character === '{') {
      const end = text.indexOf('}', position);
      const match = end < 0 ? null : PLACEHOLDER.exec(text.slice(position + 1, end));
      const entry = match?.[3];
      if (match === null) {
        return `${JSON.stringify(text.slice(position, end < 0 ? undefined : end + 1))} is not a Placeholder`;
      }
      flush();
      parts.push({
        kind: 'placeholder',
        gdr: match[1] ?? '',
        property: match[2] ?? '',
        entry: entry === undefined ? null : /^[0-9]/.test(entry) ? Number(entry) : entry,
      });
      position = end + 1;
    } else {
      literal += character;
      position += 1;
    }
  }
  flush();
  return parts;
}

/**
 * COMP, Value formatting: the text a Placeholder shows for one value as `scripts/build-gdr.ts` writes it, or null for
 * a value of a shape that no Placeholder can show, e.g. a mapping or an absent value. A number is read as the exact
 * decimal number the GDR file states, and nothing is rounded; a decimal authored as a whole number, e.g. `0`, is shown
 * as that whole number. The whole part has its digits grouped as GUI, Digit grouping groups them, e.g. `1,000`.
 */
export function formatPlaceholderValue(value: unknown): string | null {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    const grouped = groupDigitString(String(Math.abs(value)));
    return value < 0 ? `−${grouped}` : grouped;
  }
  const decimal = isRecord(value) && Object.keys(value).length === 1 ? value['$decimal'] : undefined;
  const match = typeof decimal === 'string' ? /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(decimal) : null;
  if (match === null) {
    return null;
  }
  const whole = groupDigitString((match[2] ?? '').replace(/^0+(?=\d)/, ''));
  const fraction = (match[3] ?? '').replace(/0+$/, '');
  const digits = fraction === '' ? whole : `${whole}.${fraction}`;
  return match[1] === '-' && /[1-9]/.test(digits) ? `−${digits}` : digits;
}

/**
 * COMP, Placeholder sources: the properties of a GDR of each Type that a Placeholder may name, or `every`, and
 * whether only `{subject.…}` in a Subject article about the GDR may name them. The table is exhaustive.
 */
const PLACEHOLDER_SOURCES: Readonly<
  Record<string, { readonly properties: readonly string[] | 'every'; readonly subjectOnly: boolean }>
> = {
  AgentArchetype: { properties: 'every', subjectOnly: false },
  AgentParameters: { properties: 'every', subjectOnly: false },
  RecoveryParameters: { properties: 'every', subjectOnly: false },
  EnemyArchetype: { properties: 'every', subjectOnly: false },
  Weapon: {
    properties: ['name', 'base_weapon_damage', 'combat_rating', 'price', 'ammo_type'],
    subjectOnly: false,
  },
  Armor: { properties: ['name', 'base_armor', 'price'], subjectOnly: false },
  AmmoType: { properties: 'every', subjectOnly: false },
  Explosive: {
    properties: ['name', 'damage', 'stun', 'blast_radius', 'burn_radius', 'combat_rating', 'weight', 'price'],
    subjectOnly: false,
  },
  WeaponHandling: { properties: ['blow_damage', 'pellets', 'pellet_spread'], subjectOnly: false },
  EquipmentParameters: { properties: 'every', subjectOnly: false },
  CombatParameters: { properties: 'every', subjectOnly: false },
  CombatRatingParameters: { properties: 'every', subjectOnly: false },
  AttributeParameters: { properties: 'every', subjectOnly: false },
  TacticalCombatParameters: { properties: 'every', subjectOnly: false },
  TacticalDetectionParameters: { properties: 'every', subjectOnly: false },
  TacticalStrainParameters: { properties: 'every', subjectOnly: false },
  TacticalAiParameters: {
    properties: [
      'reaction_delay',
      'unseen_reaction_delay',
      'least_explosive_tokens',
      'combatants_per_explosive_token',
      'explosive_token_time',
    ],
    subjectOnly: false,
  },
  OddsModel: { properties: 'every', subjectOnly: false },
  QuickCombatModel: { properties: 'every', subjectOnly: false },
  EconomyParameters: { properties: 'every', subjectOnly: false },
  Upgrade: { properties: 'every', subjectOnly: false },
  InvestigationParameters: { properties: 'every', subjectOnly: false },
  EndingParameters: { properties: 'every', subjectOnly: false },
  FactionArchetype: { properties: ['name'], subjectOnly: true },
  Lead: { properties: ['name', 'description'], subjectOnly: true },
  MissionSiteArchetype: { properties: ['name', 'expires_in_turns'], subjectOnly: true },
};

/**
 * COMP, Value formatting: the properties whose value is a reference to a GDR, as the property table of the Type
 * defines them, with the Type of the GDR they reference. A Placeholder shows the `name` of the referenced GDR.
 */
const REFERENCE_PROPERTIES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  AgentArchetype: { weapon: 'Weapon', armor: 'Armor' },
  EnemyArchetype: { weapon: 'Weapon', armor: 'Armor' },
  Weapon: { ammo_type: 'AmmoType' },
  CombatParameters: { fallback_weapon: 'Weapon' },
  EquipmentParameters: { fallback_armor: 'Armor' },
};

/** The GDRs of a Game build as authored, by identifier; an identifier is unique only within a Type. */
type RawGdrs = ReadonlyMap<string, readonly RawGdr[]>;

/**
 * COMP, Placeholders: the text that replaces one Placeholder, or what is wrong with the
 * Placeholder.
 */
function resolvePlaceholder(
  part: Extract<AuthoredPart, { kind: 'placeholder' }>,
  subject: RawGdr | null,
  gdrs: RawGdrs,
): { readonly text: string } | { readonly problem: string } {
  const written = `{${part.gdr}.${part.property}${part.entry === null ? '' : `.${part.entry}`}}`;
  // `subject` never names a GDR whose identifier is `subject`.
  const ofSubject = part.gdr === 'subject';
  let gdr: RawGdr | null;
  if (ofSubject) {
    gdr = subject;
  } else {
    const named = gdrs.get(part.gdr) ?? [];
    if (named.length > 1) {
      return { problem: `${written} names GDRs of more than one Type` };
    }
    gdr = named[0] ?? null;
  }
  if (gdr === null) {
    return { problem: `${written} names no GDR` };
  }
  const type = String(gdr['type']);
  if (part.property === 'id' || part.property === 'type' || !Object.hasOwn(gdr, part.property)) {
    return { problem: `${written} names no property of the ${type}` };
  }
  const source = PLACEHOLDER_SOURCES[type];
  if (source === undefined || (source.subjectOnly && !ofSubject)) {
    return {
      problem: `${written} names a GDR of a Type that Placeholder sources does not allow in that form`,
    };
  }
  if (source.properties !== 'every' && !source.properties.includes(part.property)) {
    return { problem: `${written} names a property that Placeholder sources does not allow` };
  }
  let value = gdr[part.property];
  const mapping = entriesOf(value);
  if (Array.isArray(value)) {
    const list: readonly unknown[] = value;
    if (typeof part.entry !== 'number') {
      return { problem: `${written} names a list and has no index` };
    }
    if (part.entry > list.length) {
      return { problem: `${written} has an index beyond the ${list.length} entries of the list` };
    }
    value = list[part.entry - 1];
  } else if (mapping !== null) {
    if (typeof part.entry !== 'string') {
      return { problem: `${written} names a mapping and has no key` };
    }
    const found = mapping.find(([key]) => key === part.entry);
    if (found === undefined) {
      return { problem: `${written} has a key that the mapping lacks` };
    }
    value = found[1];
  } else if (typeof part.entry === 'number') {
    return { problem: `${written} has an index and names no list` };
  } else if (part.entry !== null) {
    return { problem: `${written} has a key and names no mapping` };
  }
  const referencedType = REFERENCE_PROPERTIES[type]?.[part.property];
  if (referencedType !== undefined) {
    const referenced = (typeof value === 'string' ? (gdrs.get(value) ?? []) : []).find(
      (item) => item['type'] === referencedType,
    );
    const name = referenced?.['name'];
    return isText(name) ? { text: name } : { problem: `${written} references no GDR that has a name` };
  }
  const text = formatPlaceholderValue(value);
  return text === null ? { problem: `${written} names a value that Value formatting cannot show` } : { text };
}

/** The GDRs of a Game build as authored, by identifier. */
export function gdrsById(gdrs: readonly RawGdr[]): RawGdrs {
  const byId = new Map<string, RawGdr[]>();
  for (const gdr of gdrs) {
    const id = String(gdr['id']);
    byId.set(id, [...(byId.get(id) ?? []), gdr]);
  }
  return byId;
}

/**
 * COMP, Placeholders: a templated text with every Placeholder replaced, as a Compendium article's texts are; `subject`
 * is the GDR that `{subject.…}` names, or none. Reports each Placeholder that is not valid.
 */
export function resolveTemplate(
  text: string,
  subject: RawGdr | null,
  byId: RawGdrs,
  report: (message: string) => void,
): ArticleTemplate {
  const parts = parseTemplate(text);
  if (typeof parts === 'string') {
    report(`Placeholders are valid (${parts})`);
    return [];
  }
  return parts.map((part): TemplatePart => {
    if (part.kind === 'text') {
      return part;
    }
    const resolved = resolvePlaceholder(part, subject, byId);
    if ('problem' in resolved) {
      report(`Placeholders are valid (${resolved.problem})`);
      return { kind: 'value', text: '' };
    }
    return { kind: 'value', text: resolved.text };
  });
}

/**
 * COMP, CompendiumArticle, Displayed title, and Placeholders: the rules that relate articles, across the Game build.
 * Returns each article with its displayed title, the Type of its subject, and every Placeholder replaced. `gdrs`
 * holds every GDR of the Game build as authored. A `subject` or a Placeholder that identifies GDRs of more than one
 * Type identifies no single GDR and is a data defect.
 */
export function validateCompendiumArticles(
  articles: readonly CompendiumArticleGdr[],
  gdrs: readonly RawGdr[],
  problems: string[],
): CatalogCompendiumArticle[] {
  const byId = gdrsById(gdrs);
  const articleIds = new Set(articles.map((article) => article.id));
  const titles = new Set<string>();
  const subjects = new Set<string>();
  const attributes = new Set<Attribute>();
  const terms = new Set<string>();
  // COMP, CompendiumArticle: the Types that the subject of some Subject article has, which `listed_under` may name, and
  // the topic `combat`, which it may name instead.
  const subjectTypes = new Set<string>(
    articles.flatMap((article) =>
      article.subject === null
        ? []
        : (byId.get(article.subject) ?? [])
            .filter((gdr) => gdr['type'] !== 'CompendiumArticle')
            .map((gdr) => String(gdr['type'])),
    ),
  );
  subjectTypes.add(COMBAT_TOPIC);

  return articles.map((article) => {
    const report = (message: string) => {
      problems.push(`CompendiumArticle ${article.id}: ${message}`);
    };
    if (article.listedUnder !== null && !subjectTypes.has(article.listedUnder)) {
      report(`Listed under is valid (${article.listedUnder})`);
    }
    // Subject exists, is not a CompendiumArticle, and has a `name` that is non-empty text.
    let subject: RawGdr | null = null;
    let title = article.title ?? '';
    if (article.subject !== null) {
      const named = (byId.get(article.subject) ?? []).filter((gdr) => gdr['type'] !== 'CompendiumArticle');
      const name = named[0]?.['name'];
      if (named.length > 1) {
        report(`Subject exists (${article.subject} identifies GDRs of more than one Type)`);
      } else if (named[0] === undefined) {
        report(`Subject exists (${article.subject})`);
      } else if (!isText(name)) {
        report(`Subject exists (${article.subject} has no name)`);
      } else {
        subject = named[0];
        title = name;
      }
      // One article per subject.
      if (subjects.has(article.subject)) {
        report(`One article per subject (${article.subject})`);
      }
      subjects.add(article.subject);
    }
    // One article per Attribute.
    if (article.attribute !== null) {
      if (attributes.has(article.attribute)) {
        report(`One article per Attribute (${authoredName(article.attribute)})`);
      }
      attributes.add(article.attribute);
    }
    // COMP, Displayed title: unique displayed titles, ignoring case.
    if (title !== '') {
      if (titles.has(ignoringCase(title))) {
        report(`Unique displayed titles (${title})`);
      }
      titles.add(ignoringCase(title));
    }
    // No two Article terms of the Game build are equal ignoring case.
    for (const term of article.terms) {
      if (terms.has(ignoringCase(term))) {
        report(`Article terms are valid (${term} is an Article term twice)`);
      }
      terms.add(ignoringCase(term));
    }
    // Each See also identifier names a CompendiumArticle other than the article itself.
    for (const target of article.seeAlso) {
      if (target === article.id || !articleIds.has(target)) {
        report(`See also is valid (${target})`);
      }
    }
    // Each Lead a `lead_completed` Condition of `visible_when` names is a Lead of the Game build, as LEAD,
    // Lead completed Condition kind, permits.
    for (const lead of article.visibleWhen === null ? [] : leadsNamed(article.visibleWhen)) {
      if (!(byId.get(lead) ?? []).some((gdr) => gdr['type'] === 'Lead')) {
        report(`Visibility Condition is valid (${lead})`);
      }
    }
    const template = (text: string): ArticleTemplate => resolveTemplate(text, subject, byId, report);
    return {
      type: article.type,
      id: article.id,
      category: article.category,
      title,
      subject: article.subject,
      subjectType: subject === null ? null : (subject['type'] as CatalogCompendiumArticle['subjectType']),
      body: template(article.body),
      formulas: article.formulas.map((row) => ({ label: template(row.label), text: template(row.text) })),
      terms: article.terms,
      seeAlso: article.seeAlso,
      listedUnder: article.listedUnder,
      section: article.section,
      attribute: article.attribute,
      visibleWhen: article.visibleWhen,
    };
  });
}
