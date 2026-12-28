/**
 * The bridge between React and the engine. The engine is the only owner of game state; this module caches the
 * results of its queries for one revision so that every component renders the same World state, and it reports
 * the outcome of each operation as a notice. It implements no gameplay rule.
 *
 * A snapshot is made again only when the engine's revision or a setting the GUI holds changes, never for a notice,
 * and each of its engine queries runs only when a component first reads it, so a query that no shown screen reads
 * costs nothing; notices are a store of their own, read with `useNotices`.
 */
import { useSyncExternalStore } from 'react';
import { AUTOPILOT_AIS } from '../ai/index.ts';
import {
  createEngine,
  type AutopilotStatus,
  type AvailableActionsView,
  type CompendiumArticleView,
  type CurrentLiveWorldStateView,
  type CurrentRetiredWorldStateView,
  type Engine,
  type GameDataView,
  type GameStorage,
  type GlobalConfigurationReport,
  type SettingValue,
  type HistoryView,
  type Result,
  type SessionStatus,
  type TimelineStatus,
  type TurnReport,
  type TutorialBubbleView,
} from '../engine/index.ts';
import { fightTacticalCombats } from './missions/mission-fights.ts';
import { canReveal, revealInEffect } from './reveal.ts';

export interface Notice {
  readonly id: number;
  readonly kind: 'info' | 'error' | 'warning';
  readonly text: string;
  /** Dismissed, but keeping its place so that the notices below it do not move. */
  readonly dismissed: boolean;
}

export interface Snapshot {
  readonly key: string;
  readonly status: SessionStatus;
  readonly configuration: GlobalConfigurationReport;
  /** Absent without a Current campaign. */
  readonly state: CurrentLiveWorldStateView | null;
  /** Absent without a Current campaign. */
  readonly retired: CurrentRetiredWorldStateView | null;
  readonly actions: AvailableActionsView | null;
  readonly report: TurnReport | null;
  readonly history: HistoryView | null;
  readonly gameData: GameDataView | null;
  /**
   * COMP: the Player-visible Compendium articles, in their resolved form; under Revealed presentation, the Revealed
   * Compendium (COMPV).
   */
  readonly articles: readonly CompendiumArticleView[] | null;
  /** TUTOR, TutorialBubble: every Tutorial bubble, with whether its `visible_when` holds; absent without a Campaign. */
  readonly tutorialBubbles: readonly TutorialBubbleView[] | null;
  /**
   * GUI, Reveal hidden content: whether its checkbox is checked. `revealed` says whether the GUI presents the Current
   * campaign under Revealed presentation now, which it does not while Autopilot is engaged; `retired.leads` and
   * `articles` then hold the revealed values, read through `developer.queries`.
   */
  readonly revealHiddenContent: boolean;
  readonly revealed: boolean;
  /**
   * COMP, Revealed Compendium: the Article term lookup over every article, by Article term in lower case, while
   * `revealed`; otherwise null, and the Article term lookup is Player API's.
   */
  readonly revealedTerms: Readonly<Record<string, string>> | null;
  readonly timeline: TimelineStatus | null;
  readonly autopilot: AutopilotStatus | null;
  /**
   * MENU, Layout: the Campaign the Player left from the Campaign screen to reach the Main menu, which its close button
   * resumes; absent for a Main menu reached otherwise.
   */
  readonly leftCampaign: string | null;
}

const RESUME_KEY = 'game-v5-impl-web.campaign';

let engine: Engine | null = null;
let localRevision = 0;
let cached: Snapshot | null = null;
let notices: Notice[] = [];
let nextNoticeId = 1;
const noticeListeners = new Set<() => void>();
let lastEngagementId: string | null = null;
let leftCampaign: string | null = null;
/** While true, `snapshot()` keeps returning the last snapshot, e.g. while the Main menu saves a Campaign it shows. */
let holding = false;
/**
 * GUI, Developer tools, Kept across Sessions: the Dev mode on setting as the GUI last acted on it, so that turning it
 * off, by its checkbox or by Reset in Changed settings, disables Dev mode; null before the first look.
 */
let lastDevModeOn: boolean | null = null;
/**
 * The choice of the "Dev mode" and "Reveal hidden content" checkboxes while Global configuration stores it, so that each
 * checkbox follows a click at once; null while none is being stored.
 */
let devModeChoice: boolean | null = null;
let revealChoice: boolean | null = null;
const listeners = new Set<() => void>();
/**
 * The value of each Global configuration setting that the GUI is storing now, so that the control that set it follows
 * at once: `snapshot().configuration` reports it until the store ends. Each value stands in an object of its own, so
 * that the end of one store never drops the same value set again since, while one set between the two is still stored.
 */
const pendingSettings = new Map<string, { readonly value: SettingValue }>();

/**
 * Stores a Global configuration setting that a control of the GUI sets where the Player uses it, e.g. whether the Side
 * panel is hidden (GUI, Settings panel, Other settings).
 */
export async function setSetting(setting: string, value: SettingValue): Promise<void> {
  const storing = { value };
  pendingSettings.set(setting, storing);
  changed();
  await run(() => theEngine().session.globalConfiguration.set(setting, value));
  if (pendingSettings.get(setting) === storing) {
    pendingSettings.delete(setting);
  }
  changed();
}

/** Makes a Global configuration setting follow its Game build default again, as `setSetting` stores a value. */
export async function resetSetting(setting: string): Promise<void> {
  const report = valueOf(theEngine().session.globalConfiguration.get());
  const fallback = report?.settings.find((item) => item.setting === setting)?.gameBuildDefault;
  const storing = fallback === undefined ? null : { value: fallback };
  if (storing !== null) {
    pendingSettings.set(setting, storing);
    changed();
  }
  await run(() => theEngine().session.globalConfiguration.reset(setting));
  if (pendingSettings.get(setting) === storing) {
    pendingSettings.delete(setting);
  }
  changed();
}

/**
 * GUI, Changed settings, "Reset all to defaults": removes every value stored in Global configuration, including those
 * the GUI records, e.g. Tutorial progress and the Player Turn count, so that the game looks as on opening it first.
 */
export async function resetAllSettings(): Promise<void> {
  const report = valueOf(theEngine().session.globalConfiguration.get());
  for (const setting of report?.settings ?? []) {
    if (setting.stored) {
      await resetSetting(setting.setting);
    }
  }
}

/** The Global configuration report with the values being stored in place of those stored before. */
function withPending(report: GlobalConfigurationReport): GlobalConfigurationReport {
  if (pendingSettings.size === 0) {
    return report;
  }
  return {
    ...report,
    settings: report.settings.map((item) => {
      const pending = pendingSettings.get(item.setting);
      return pending === undefined ? item : { ...item, effectiveValue: pending.value };
    }),
  };
}

/** The effective value of a Global configuration setting, as `snapshot().configuration` reports it. */
export function settingValue(configuration: GlobalConfigurationReport, setting: string): unknown {
  return configuration.settings.find((item) => item.setting === setting)?.effectiveValue;
}

/** Whether the boolean Global configuration setting `setting` is on. */
function settingOn(configuration: GlobalConfigurationReport | null, setting: string): boolean {
  return configuration?.settings.find((item) => item.setting === setting)?.effectiveValue === true;
}

/**
 * GUI, Reveal hidden content: checks or clears the checkbox, which stores Reveal hidden content on in Global
 * configuration. It can change only while Dev mode is enabled and Autopilot is not engaged; it changes no Campaign
 * state and adds no Timeline entry.
 */
export async function setRevealHiddenContent(on: boolean): Promise<void> {
  const status = engine === null ? null : valueOf(engine.session.getStatus());
  if (status === null || !canReveal(status)) {
    return;
  }
  revealChoice = on;
  changed();
  await run(() => theEngine().session.globalConfiguration.set('revealHiddenContentOn', on));
  revealChoice = null;
  changed();
}

/**
 * GUI, Developer tools, Gated by Dev mode: the "Dev mode" checkbox enables or disables Dev mode at once and stores Dev
 * mode on in Global configuration; should the store fail, Dev mode follows the stored setting again.
 */
export async function setDevMode(on: boolean): Promise<void> {
  devModeChoice = on;
  syncDevMode();
  changed();
  await run(() => theEngine().session.globalConfiguration.set('devModeOn', on));
  devModeChoice = null;
  syncDevMode();
  changed();
}

/**
 * GUI, Developer tools, Kept across Sessions: while Dev mode on is on, enables Dev mode whenever a Campaign is current
 * and Dev mode is disabled, e.g. after a create or a load, which disable it, and in a new Session; once it is turned
 * off, disables Dev mode. Dev mode cannot change while Autopilot is engaged, so this waits for the engagement to end.
 */
function syncDevMode(): void {
  if (engine === null) {
    return;
  }
  const status = valueOf(engine.session.getStatus());
  if (status === null || status.autopilot !== null) {
    return;
  }
  const on = devModeChoice ?? settingOn(valueOf(engine.session.globalConfiguration.get()), 'devModeOn');
  const turnedOff = (lastDevModeOn === true || devModeChoice === false) && !on;
  lastDevModeOn = on;
  if (!status.hasCurrentCampaign) {
    return;
  }
  if (on && !status.devMode) {
    engine.session.developer.enable();
  } else if (turnedOff && status.devMode) {
    engine.session.developer.disable();
  }
}

/** MENU, Layout: leaves the Current campaign for the Main menu from the Campaign screen, which then offers to close. */
export async function leaveCampaign(): Promise<void> {
  const campaignId = theEngine().session.getStatus();
  const left = campaignId.ok ? campaignId.value.campaignId : null;
  // `close()` succeeds with the value null, which `run` also returns on failure, so success is read from the Result.
  let closed = false;
  await run(async () => {
    const result = await theEngine().session.campaign.close();
    closed = result.ok;
    return result;
  });
  if (closed) {
    leftCampaign = left;
    changed();
  }
}

/**
 * MENU, Layout: Save in the Last Campaign panel writes a Campaign save of the Campaign as play left it, by loading the
 * Campaign save that Resume would load, saving, and closing the Campaign again. The snapshot is held meanwhile, so
 * that the Main menu stays shown, with its close control when it had one.
 */
export async function saveFromMainMenu(saveId: string): Promise<void> {
  const { session } = theEngine();
  const left = leftCampaign;
  holding = true;
  try {
    await run(async () => {
      const loaded = await session.saves.load(saveId);
      if (!loaded.ok) {
        return loaded;
      }
      const saved = await session.saves.save();
      const closed = await session.campaign.close();
      return saved.ok && !closed.ok ? closed : saved;
    }, 'Campaign saved.');
  } finally {
    holding = false;
    leftCampaign = left;
    changed();
  }
}

function changed(): void {
  localRevision += 1;
  for (const listener of listeners) {
    listener();
  }
}

export function theEngine(): Engine {
  if (engine === null) {
    throw new Error('The engine has not started');
  }
  return engine;
}

function valueOf<T>(result: Result<T>): T | null {
  return result.ok ? result.value : null;
}

function remember(campaignId: string | null): void {
  try {
    if (campaignId === null) {
      sessionStorage.removeItem(RESUME_KEY);
    } else {
      sessionStorage.setItem(RESUME_KEY, campaignId);
    }
  } catch {
    // Without session storage a reload returns to the Main menu, where Continue loads the Current Autosave.
  }
}

/** The most notices shown at once, counting the places of dismissed ones that are kept. */
const MAX_NOTICES = 4;

/**
 * Shows a notice. So that no notice on the screen ever moves, a new one takes the place of the topmost dismissed
 * one, and otherwise goes below the others; only when every place is taken by a notice still shown does the oldest
 * make room.
 */
export function notify(kind: Notice['kind'], text: string): void {
  const notice: Notice = { id: nextNoticeId, kind, text, dismissed: false };
  nextNoticeId += 1;
  const free = notices.findIndex((shown) => shown.dismissed);
  notices =
    free === -1
      ? [...notices.slice(-(MAX_NOTICES - 1)), notice]
      : notices.map((shown, index) => (index === free ? notice : shown));
  noticesChanged();
}

function noticesChanged(): void {
  for (const listener of noticeListeners) {
    listener();
  }
}

/** The notices, a store of their own so that showing or dismissing one makes no new snapshot. */
export function useNotices(): readonly Notice[] {
  return useSyncExternalStore(
    (listener) => {
      noticeListeners.add(listener);
      return () => {
        noticeListeners.delete(listener);
      };
    },
    () => notices,
  );
}

/**
 * Dismisses a notice. It keeps its place, unseen, while any notice is still shown, so that the notices below it never
 * move up; once none is, all their places are freed.
 */
export function dismissNotice(id: number): void {
  const marked = notices.map((notice) => (notice.id === id ? { ...notice, dismissed: true } : notice));
  notices = marked.every((notice) => notice.dismissed) ? [] : marked;
  noticesChanged();
}

/** Starts the Session, and after a reload continues the Campaign that was being played from its Current Autosave. */
export async function boot(storage: GameStorage): Promise<void> {
  engine = await createEngine(
    {
      storage,
      newId: () => crypto.randomUUID(),
      randomNumbers: (count) => Array.from(crypto.getRandomValues(new Uint32Array(count))),
      yieldToHost: () => new Promise((resolve) => setTimeout(resolve, 0)),
      // MISSION, Mission resolution: without Web Workers, e.g. in a test, the engine fights the Tactical combats itself.
      ...(typeof Worker === 'undefined' ? {} : { fightTacticalCombats }),
    },
    { autopilotAis: [...AUTOPILOT_AIS] },
  );
  // GUI, Developer tools, Kept across Sessions: Dev mode follows Dev mode on, which Global configuration keeps.
  lastDevModeOn = null;
  pendingSettings.clear();
  devModeChoice = null;
  revealChoice = null;
  engine.subscribe(() => {
    syncDevMode();
    changed();
  });
  syncDevMode();
  let resume: string | null = null;
  try {
    resume = sessionStorage.getItem(RESUME_KEY);
  } catch {
    resume = null;
  }
  if (resume !== null) {
    const saves = valueOf(await engine.session.saves.list()) ?? [];
    const current = saves.find((save) => save.campaignId === resume && save.autosaveKind === 'current');
    // MENU, Layout: a Campaign save the Game build rejects stays on the Main menu, which says why.
    if (current !== undefined && !current.rejectedByGameBuild) {
      const loaded = await engine.session.saves.load(current.saveId);
      if (!loaded.ok) {
        notify('error', `The Campaign could not be continued: ${loaded.error.message}`);
      }
    }
  }
  changed();
}

export function snapshot(): Snapshot {
  const game = theEngine();
  const key = `${game.getRevision()}.${localRevision}`;
  if (cached !== null && (holding || cached.key === key)) {
    return cached;
  }
  const status = valueOf(game.session.getStatus());
  if (status === null) {
    throw new Error('The Session status is unavailable');
  }
  const configuration = withPending(
    valueOf(game.session.globalConfiguration.get()) ?? { settings: [], problems: [] },
  );
  const has = status.hasCurrentCampaign;
  if (has) {
    leftCampaign = null;
  }
  if (status.autopilot !== null) {
    lastEngagementId = status.autopilot.engagementId;
  }
  // GUI, Developer tools, Kept across Sessions: Reveal hidden content is on exactly while its setting is.
  const revealHiddenContent = revealChoice ?? settingOn(configuration, 'revealHiddenContentOn');
  // DEV, Revealed presentation, Read through Developer API: every revealed value comes from `developer.queries`.
  const revealed = revealInEffect(revealHiddenContent, status);
  const engagementId = lastEngagementId;
  const compendium = lazy(() => (revealed ? valueOf(game.developer.queries.getRevealedCompendium()) : null));
  const queried = {
    state: () => (has ? valueOf(game.player.queries.getCurrentLiveWorldState()) : null),
    retired: () => {
      const retired = has ? valueOf(game.player.queries.getCurrentRetiredWorldState()) : null;
      const revealedLeads = revealed ? valueOf(game.developer.queries.getRevealedLeads()) : null;
      return retired === null || revealedLeads === null ? retired : { ...retired, leads: revealedLeads };
    },
    actions: () => (has ? valueOf(game.player.queries.getAvailableActions()) : null),
    report: () => (has ? valueOf(game.player.queries.getTurnReport()) : null),
    history: () => (has ? valueOf(game.player.queries.getHistory()) : null),
    gameData: () => (has ? valueOf(game.player.queries.getGameData()) : null),
    articles: () => {
      const revealedCompendium = compendium();
      return revealedCompendium !== null
        ? revealedCompendium.articles
        : has
          ? valueOf(game.player.queries.getCompendiumArticles())
          : null;
    },
    tutorialBubbles: () => (has ? valueOf(game.player.queries.getTutorialBubbles()) : null),
    revealedTerms: () => compendium()?.terms ?? null,
    timeline: () => (has ? valueOf(game.session.timeline.getStatus()) : null),
    autopilot: () =>
      has && engagementId !== null ? valueOf(game.session.autopilot.getStatus(engagementId)) : null,
  };
  const made = { key, status, configuration, revealHiddenContent, revealed, leftCampaign };
  // Each engine query runs once, when a component first reads it from this snapshot.
  for (const [name, query] of Object.entries(queried) as [string, () => unknown][]) {
    Object.defineProperty(made, name, { enumerable: true, get: lazy(query) });
  }
  cached = made as unknown as Snapshot;
  remember(status.campaignId);
  return cached;
}

/** A function that runs `make` the first time it is called and returns that value ever after. */
function lazy<T>(make: () => T): () => T {
  let done = false;
  let value: T;
  return () => {
    if (!done) {
      value = make();
      done = true;
    }
    return value;
  };
}

export function useSnapshot(): Snapshot {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, snapshot);
}

/**
 * Runs one engine API operation and reports its outcome: a failure as an error notice with the engine's own
 * message, an Autosave that could not be written as a warning. Returns the value, or null when it failed.
 */
export async function run<T>(
  operation: () => Promise<Result<T>> | Result<T>,
  success?: string,
): Promise<T | null> {
  // A change the engine reports, e.g. a committed Player action, makes a new snapshot by itself. Only an operation that
  // changed what the engine does not report, e.g. deleting a Campaign save, makes one when it ends.
  const revision = theEngine().getRevision();
  try {
    const result = await operation();
    if (!result.ok) {
      notify('error', result.error.message);
      return null;
    }
    for (const failure of result.autosaveFailures) {
      notify('warning', failure.message);
    }
    if (success !== undefined) {
      notify('info', success);
    }
    return result.value;
  } catch (error) {
    notify('error', error instanceof Error ? error.message : 'The operation failed.');
    return null;
  } finally {
    if (theEngine().getRevision() === revision) {
      changed();
    }
  }
}

/**
 * `act` started only after the browser paints what the event handler rendered, e.g. a dropdown it closed, so that the
 * operation's own work never delays that frame.
 */
export function actAfterPaint<T>(operation: () => Promise<Result<T>> | Result<T>, success?: string): void {
  requestAnimationFrame(() => {
    setTimeout(() => {
      act(operation, success);
    }, 0);
  });
}

/** `run` for an event handler: starts the operation and returns nothing. */
export function act<T>(operation: () => Promise<Result<T>> | Result<T>, success?: string): void {
  void run(operation, success);
}
