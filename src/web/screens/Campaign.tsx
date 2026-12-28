/**
 * CSCR: the Campaign screen. The status bar spans the top; the Side panel on the right holds the navigation to every
 * Detail view, the compact Situation panel, and the Autopilot footer; the Globe stage fills the rest, holds the Music
 * control, and the open Detail view covers it. The globe, a decoration, is drawn in the Globe stage behind every
 * Detail view.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { nearLimitColor } from '../condition-scale.ts';
import type {
  AutosaveStatus,
  CurrentLiveWorldStateView,
  MissionCombat,
  PlayedMission,
} from '../../engine/index.ts';
import { askToConfirm } from '../confirm.ts';
import { keepFought } from '../missions/mission-fights.ts';
import type { MissionSiteTitle } from '../mission-gains.ts';
import {
  watchedMission,
  type MissionOnScreen,
  type QuickMissionWatched,
} from '../missions/mission-on-screen.ts';
import { keepPlayedFights } from '../missions/played-missions.ts';
import { PLACE_NAME_KEY, PlaceContext, type PlaceContextValue } from '../place.tsx';
import { playSound } from '../sound-player.ts';
import {
  backLabel,
  closeReturnsTo,
  follow,
  fromTurnSummary,
  goBack,
  TURN_SUMMARY,
  type Place,
  type ViewTrail,
} from '../view-trail.ts';
import { SOUND } from '../sounds.ts';
import { autopilotSettings } from '../autopilot-controls.ts';
import {
  devastationControlsShown,
  panicDevastation,
  shownDevastation,
  useHeldDevastation,
} from '../globe-devastation.ts';
import { setSidePanelHidden, useSidePanelHidden } from '../side-panel.ts';
import { useCtrlHeld } from '../key-held.ts';
import { undoRedoStep } from '../undo-redo.ts';
import { activeInvestigationRows, leadsToInvestigate, lostMissionSites } from '../situation.ts';
import {
  act,
  leaveCampaign,
  notify,
  resetSetting,
  run,
  setSetting,
  theEngine,
  type Snapshot,
} from '../store.ts';
import {
  campaignStartEvent,
  clearCampaignStart,
  closingEmptiesTutorialProgress,
  eventAfter,
  pendingCampaignStart,
  type SpecialEventView,
} from '../special-events.ts';
import { playerTurnCountAfter, tutorialSettings } from '../tutorials.ts';
import { showsTurnSummary, turnSummary, turnSummaryHasContent } from '../turn-summary.ts';
import { Button, Fact, Meter, typingIn, withShortcut } from '../ui.tsx';
import { turnsSinceLastFactionActivity } from '../faction-activity.ts';
import { decimalText, groupDigits, panicText } from '../format.ts';
import { AgentsView } from './AgentsView.tsx';
import { AutopilotBar } from './AutopilotBar.tsx';
import { ChartsView } from './ChartsView.tsx';
import { CompendiumView } from './CompendiumView.tsx';
import {
  DETAIL_VIEW_GROUPS,
  DETAIL_VIEWS,
  detailViewOfKey,
  numberKeyOf,
  type DetailViewId,
} from './DetailView.tsx';
import { DeveloperDrawer } from './DeveloperDrawer.tsx';
import { FoughtMissionsContext, type FoughtMissions } from './FoughtMission.tsx';
import { MusicControl } from './MusicControl.tsx';
import { Globe } from './Globe.tsx';
import { GlobeDevastationControls } from './GlobeDevastationControls.tsx';
import { HistoryView } from './HistoryView.tsx';
import { KeyboardShortcutsDialog } from './KeyboardShortcuts.tsx';
import { LeadsView } from './LeadsView.tsx';
import { MissionScreen, QuickMissionScreen } from './MissionScreen.tsx';
import { MissionsView } from './MissionsView.tsx';
import { Cogwheel, SettingsDialog } from './SettingsPanel.tsx';
import { SituationPanel, type SituationTarget } from './SituationPanel.tsx';
import { TurnEndMissions } from './TurnEndMissions.tsx';
import { TurnReportView, type ReportTarget } from './TurnReportView.tsx';
import { SpecialEvent } from './SpecialEvent.tsx';
import { TutorialBubble, TutorialLinks } from './TutorialBubble.tsx';
import { TurnSummary } from './TurnSummary.tsx';
import { UndoRedoButtons, type UndoRedo } from './UndoRedo.tsx';
import { UpgradesView } from './UpgradesView.tsx';
import { StorageView } from './EquipmentViews.tsx';

const REASONS: Record<string, string> = {
  CampaignObjectiveAchieved: 'the Campaign objective is achieved',
  ExistentialOperationNotStopped: 'an existential operation was not stopped',
  PanicAtTheLimit: 'Panic reached its limit',
  MoneyBelowZero: 'money fell below zero',
};

/** The open Detail view, and the item a Situation panel or Turn report item selected in it. */
interface OpenView {
  readonly id: DetailViewId;
  readonly item: string | null;
  /** Changes whenever an item is shown, so that the Detail view starts again with that item selected. */
  readonly serial: number;
  /** CSCR, View trail, Go back: what the place shown again remembered, and its scroll position. */
  readonly restored: Readonly<Record<string, unknown>>;
  readonly scrollTop: number;
}

const NOTHING_RESTORED: Readonly<Record<string, unknown>> = {};

/** CSCR, View trail: a place is a Detail view's, or the Turn summary's together with the place it was shown over. */
type TrailId = DetailViewId | typeof TURN_SUMMARY;

export function Campaign({ snapshot, state }: { snapshot: Snapshot; state: CurrentLiveWorldStateView }) {
  const { session, player } = theEngine();
  const [open, setOpen] = useState<OpenView | null>(null);
  /**
   * CSCR, Hiding the Side panel: the Agents View, the Compendium View, and the Storage View cover the whole screen,
   * status bar and Side panel included.
   */
  const wholeScreenOpen = open?.id === 'agents' || open?.id === 'compendium' || open?.id === 'storage';
  // CSCR, View trail: empty whenever the Campaign screen is shown anew, e.g. after a Campaign is loaded.
  const [trail, setTrail] = useState<ViewTrail<TrailId>>([]);
  const live = useRef<Record<string, unknown>>({});
  // CSCR, View trail, New Turn: the View trail is emptied, and the open place stays open, when the Turn changes.
  const [trailTurn, setTrailTurn] = useState(state.turn);
  if (trailTurn !== state.turn) {
    setTrailTurn(state.turn);
    setTrail([]);
  }
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [drawer, setDrawer] = useState(false);
  const [help, setHelp] = useState(false);
  const [settings, setSettings] = useState(false);
  // CSCR, Hiding the Side panel.
  const sidePanelHidden = useSidePanelHidden();
  // CSCR, Undo and redo: while Ctrl is held, Undo and Redo take their step across Turns.
  const ctrlHeld = useCtrlHeld();
  // CSCR, Globe devastation: the globe shows Panic as a share of the Panic limit. CSCR, Globe devastation controls:
  // shown while their setting is on and Dev mode is enabled, they can set the devastation by hand instead.
  const devastationControls = devastationControlsShown(snapshot.configuration, snapshot.status);
  const devastation = shownDevastation(
    useHeldDevastation(),
    devastationControls,
    panicDevastation(state.panicHundredths, state.panicLimit),
  );
  const [autosaves, setAutosaves] = useState<AutosaveStatus | null>(null);
  /**
   * TSUM, Showing and dismissing: the Turn ended by the Advance turn the Player requested through this screen, until
   * the Player dismisses its Turn summary. Loading, Timeline navigation, and Autopilot never set it.
   */
  const [requestedTurn, setRequestedTurn] = useState<number | null>(null);

  const actions = snapshot.actions;
  const timeline = snapshot.timeline;
  const autopilotActive = snapshot.status.autopilot !== null;
  const locked = autopilotActive ? 'Unavailable while Autopilot is engaged.' : null;

  // The selection of the Agents View holds only Agents that still serve.
  const selected = useMemo(
    () => state.agents.filter((agent) => picked.has(agent.id)).map((agent) => agent.id),
    [state.agents, picked],
  );

  useEffect(() => {
    let live = true;
    void session.timeline.getAutosaveStatus().then((result) => {
      if (live) {
        setAutosaves(result.ok ? result.value : null);
      }
    });
    return () => {
      live = false;
    };
  }, [session, snapshot.key]);

  // TSUM, Special events: the Special event of campaign_start, shown once as the GUI first shows a Campaign just
  // created, until the Player closes it.
  const [specialEvent, setSpecialEvent] = useState<SpecialEventView | null>(null);
  // TUTOR, Tutorials settings: whether the Special event shown is the welcome as first shown for a new Campaign.
  const firstShowing = useRef(false);
  const { gameData } = snapshot;
  useEffect(() => {
    const pending = pendingCampaignStart(gameData);
    if (pending !== null) {
      clearCampaignStart();
      firstShowing.current = true;
      setSpecialEvent(pending);
    }
  }, [gameData]);
  /**
   * TUTOR, Tutorial intro: closing the welcome shows the Tutorial intro in the same dialog, while Tutorials on; and
   * TUTOR, Tutorials settings: closing it as first shown for a new Campaign, while Tutorials on, first empties Tutorial
   * progress, so that every Tutorial bubble is new again.
   */
  const dismissSpecialEvent = () => {
    const tutorialsOn = tutorialSettings(snapshot.configuration).on;
    if (
      specialEvent !== null &&
      closingEmptiesTutorialProgress(specialEvent, firstShowing.current, tutorialsOn)
    ) {
      void resetSetting('tutorialProgress');
    }
    firstShowing.current = false;
    setSpecialEvent((current) =>
      current === null ? null : eventAfter(current, snapshot.gameData, tutorialsOn),
    );
  };

  // TSUM, Showing and dismissing: the Player reopens the Turn summary from the Turn Report View, at any time.
  const [reopened, setReopened] = useState(false);
  // TSUM, Stepping through events: the Summary event shown; it opens at the first, and the View trail keeps it.
  const [summaryIndex, setSummaryIndex] = useState(0);
  const summaryOpen =
    !autopilotActive &&
    (showsTurnSummary(requestedTurn, snapshot.report) ||
      (reopened && snapshot.report !== null && turnSummaryHasContent(snapshot.report)));
  const dismissSummary = () => {
    setRequestedTurn(null);
    setReopened(false);
    setSummaryIndex(0);
  };

  // CSCR, Missions dialog: the Missions of the Turn that the dialog asks about. It closes in the same render as the Turn
  // changes, and Autopilot, which plays no Mission, never shows it.
  const [missionsAsked, setMissionsAsked] = useState<{
    readonly turn: number;
    readonly combats: readonly MissionCombat[];
  } | null>(null);
  const asked = autopilotActive || missionsAsked?.turn !== state.turn ? null : missionsAsked;
  /** Whether an Advance turn that the Player requested is worked out now. */
  const [turnEnding, setTurnEnding] = useState(false);
  // CSIM2, Mission screen: the Tactical combat that it shows.
  const [missionShown, setMissionShown] = useState<MissionOnScreen | null>(null);
  // CRPLAY, Whole screen: the Quick combat of a Mission that is watched.
  const [quickShown, setQuickShown] = useState<QuickMissionWatched | null>(null);
  const fightCovers = missionShown !== null || quickShown !== null;

  /** Ends the Turn, with the Missions that the Player has played. */
  const endTurn = (played: readonly PlayedMission[]) => {
    const ending = state.turn;
    const audible = !autopilotActive && actions?.advanceTurn.available === true;
    // Set before the Advance turn commits, so that the Turn summary appears in the same render as its new Turn.
    setRequestedTurn(ending);
    setTurnEnding(true);
    void run(() => player.actions.advanceTurn(played)).then((outcome) => {
      setTurnEnding(false);
      if (outcome !== null) {
        // An undo back to this Turn does not show the Missions dialog again.
        setMissionsAsked(null);
        keepPlayedFights(new Map());
      }
      // TUTOR, Tutorials settings: an Advance turn the Player requested through the GUI adds 1 to the Player Turn
      // count once it is committed; Global configuration is read again, so that the count never goes back.
      const configuration = session.globalConfiguration.get();
      if (configuration.ok) {
        const count = tutorialSettings(configuration.value).playerTurnCount;
        const next = playerTurnCountAfter(count, outcome);
        if (next !== count) {
          void setSetting('playerTurnCount', next);
        }
      }
      const report = player.queries.getTurnReport();
      // SOUNDS, Turn summary: the Advance turn plays one Sound, chosen when it ends: interesting-turn-summary at
      // once as the Turn summary appears, and main-click otherwise.
      if (!report.ok || !showsTurnSummary(ending, report.value)) {
        setRequestedTurn(null);
        if (audible) {
          playSound(SOUND.main);
        }
      } else if (audible) {
        playSound(SOUND.turnSummary);
      }
    });
  };

  /** MISSION, Mission resolution: the Advance turn button first asks how each Deployed Mission is fought. */
  const advance = () => {
    const available = !autopilotActive && actions?.advanceTurn.available === true;
    const combats = available ? session.missions.getTacticalCombats() : null;
    if (combats?.ok === true && combats.value.length > 0) {
      playSound(SOUND.main);
      setMissionsAsked({ turn: state.turn, combats: combats.value });
    } else {
      endTurn([]);
    }
  };

  // MISSION, Redoing a Mission: what each Mission of the last Turn that can be redone was auto-resolved from. It depends
  // on the Campaign, which the snapshot key names.
  const redoable = useMemo(() => {
    const known = session.missions.getRedoable();
    return new Map(known.ok ? known.value.map(({ mission, setupSeed }) => [mission, setupSeed]) : []);
  }, [session, snapshot.key]);
  /** Puts what the Player has fought in place of the Mission, with the Turn as it goes by the new Result. */
  const redoMission = async (mission: string, setupSeed: string) => {
    let isRedone = false;
    await run(async () => {
      const result = await session.missions.redo({ mission, setupSeed });
      isRedone = result.ok;
      return result;
    });
    if (isRedone) {
      // CSCR, View trail, New Turn: the Turn began anew.
      setTrail([]);
      setReopened(false);
      setSummaryIndex(0);
      setRequestedTurn(state.turn - 1);
      playSound(SOUND.turnSummary);
    }
  };
  /** Shows the Mission screen to redo a Mission, once the Player gives up what they have done in this Turn. */
  const askToRedo = async (mission: string, title: MissionSiteTitle) => {
    const setupSeed = redoable.get(mission);
    if (setupSeed === undefined) {
      return;
    }
    const goesOn =
      timeline?.canUndoAction !== true ||
      (await askToConfirm({
        title: `Redo the Mission ${title.name}?`,
        body: 'The last Turn ends anew with the new Result, and what you have done in this Turn is lost.',
        confirm: 'Redo',
        irreversible: true,
      }));
    if (goesOn) {
      setMissionShown({
        does: 'play',
        title,
        setupSeed,
        leaveNote: 'Nothing of it is kept, and the earlier Result stays.',
        onFought: (fought) => {
          const played = keepFought(setupSeed, fought);
          if (played.ok) {
            void redoMission(mission, played.value);
          } else {
            notify('error', played.error.message);
          }
        },
      });
    }
  };
  const foughtMissions: FoughtMissions = {
    watch: (report, title) => {
      if (report.quick !== true || report.setupSeed === null) {
        setMissionShown(watchedMission(report, title));
        return;
      }
      const fought = session.combatSimulator.fightQuickCombat(report.setupSeed);
      if (!fought.ok) {
        notify('error', `This Quick combat cannot be shown: ${fought.error.message}`);
        return;
      }
      if (fought.value.result.outcome !== report.outcome || fought.value.result.time !== report.time) {
        notify('info', 'The game has changed since, so this Quick combat goes otherwise than it did then.');
      }
      setQuickShown({ title, report: fought.value });
    },
    canRedo: ({ mission }) => redoable.has(mission),
    redo: ({ mission }, title) => {
      void askToRedo(mission, title);
    },
  };

  /** Opens a place afresh, or shows a place of the View trail again as it was left. */
  const openPlace = (
    id: DetailViewId,
    item: string | null,
    restored: Readonly<Record<string, unknown>> = NOTHING_RESTORED,
    scrollTop = 0,
  ) => {
    live.current = {};
    setOpen((current) => ({ id, item, serial: (current?.serial ?? 0) + 1, restored, scrollTop }));
  };

  /** CSCR, View trail: the place the open Detail view shows, as it would be added to the View trail. */
  const shownPlace = (): Place<DetailViewId> | null => {
    if (open === null) {
      return null;
    }
    const name = live.current[PLACE_NAME_KEY];
    const body = document.querySelector<HTMLElement>(`[data-testid="view-${open.id}"] .detail-body`);
    return {
      id: open.id,
      item: open.item,
      memo: { ...live.current },
      scrollTop: body?.scrollTop ?? 0,
      name:
        typeof name === 'string' ? name : (DETAIL_VIEWS.find((view) => view.id === open.id)?.name ?? open.id),
    };
  };
  /** CSCR, View trail, Follow: the place the Player leaves is added to the end of the View trail. */
  const followFrom = () => {
    const left = shownPlace();
    if (left !== null) {
      setTrail((current) => follow(current, left));
    }
  };
  /** Shows a place of the View trail again as it was left, or the globe for null. */
  const showPlace = (place: Place<TrailId> | null | undefined) => {
    if (place === null || place === undefined || place.id === TURN_SUMMARY) {
      setOpen(null);
    } else {
      openPlace(place.id, place.item, place.memo, place.scrollTop);
    }
  };
  /** CSCR, View trail: the Turn summary shows again, over the place it was shown over. */
  const showSummaryAgain = (summary: Place<TrailId>) => {
    showPlace(summary.under);
    setReopened(true);
    // TSUM, Showing and dismissing: the View trail leads back to the Summary event the Turn summary was showing.
    setSummaryIndex(typeof summary.memo.index === 'number' ? summary.memo.index : 0);
  };
  /** CSCR, View trail, Go back: the last place leaves the View trail and is shown as the Player left it. */
  const back = () => {
    const step = goBack(trail);
    if (step !== null) {
      setTrail(step.trail);
      if (step.place.id === TURN_SUMMARY) {
        showSummaryAgain(step.place);
      } else {
        showPlace(step.place);
      }
    }
  };
  /**
   * CSCR, View trail, From the Turn summary: the Turn summary closes, the Detail view opens, by default the Turn
   * Report View showing `restored`, and the View trail holds the Turn summary, over the place it was shown over, as its
   * only place.
   */
  const openFromSummary = (
    restored: Readonly<Record<string, unknown>>,
    id: DetailViewId = 'report',
    item: string | null = null,
  ) => {
    setTrail(fromTurnSummary<DetailViewId>(shownPlace(), summaryIndex));
    openPlace(id, item, restored);
    dismissSummary();
  };

  /**
   * CSCR, Side panel: selecting the button of the open Detail view closes it, any other opens its Detail view; each
   * empties the View trail.
   */
  const toggleView = (id: DetailViewId) => {
    setTrail([]);
    if (open?.id === id) {
      setOpen(null);
    } else {
      openPlace(id, null);
    }
  };

  const placeOf = (target: SituationTarget | ReportTarget): { id: DetailViewId; item: string | null } =>
    target.kind === 'lead'
      ? { id: 'leads', item: target.lead }
      : target.kind === 'missionSite' || target.kind === 'deploy'
        ? { id: 'missions', item: target.missionSite }
        : target.kind === 'agent'
          ? { id: 'agents', item: target.agent }
          : target.kind === 'storage'
            ? { id: 'storage', item: null }
            : { id: 'agents', item: null };

  /**
   * SITP: selecting an item opens the Detail view that details it, with that item selected. CSCR, View trail, Start
   * afresh: opened from outside the open Detail view, it empties the View trail.
   */
  const show = (target: SituationTarget) => {
    const to = placeOf(target);
    setTrail([]);
    openPlace(to.id, to.item);
  };

  /**
   * TRVIEW, and HVIEW, Mission links: selecting an item opens the Detail view that details it, with it selected, as a
   * Follow.
   */
  const followTo = (target: ReportTarget) => {
    const to = placeOf(target);
    followFrom();
    // STVIEW, Equip button: the Agents View opens with its Equip table shown one step away.
    // AVIEW, Selecting and dragging: the Missions View opens with its Deploy table shown one step away, the dropped
    // Agents checked, so that the Player equips the team before deploying it.
    openPlace(
      to.id,
      to.item,
      target.kind === 'equip'
        ? { equip: true }
        : target.kind === 'deploy'
          ? { prepare: { site: target.missionSite }, deployPicked: target.agents }
          : NOTHING_RESTORED,
    );
  };

  /**
   * TUTOR, Tutorial notes, Compendium link: the Compendium View opens with that article shown, as a Follow from the
   * open Detail view, so that its Back control returns there, or afresh over the globe.
   */
  const tutorialLinks = {
    openArticle: (article: string) => {
      if (open === null) {
        setTrail([]);
      } else {
        followFrom();
      }
      openPlace('compendium', article);
    },
  };

  const placeContext: PlaceContextValue = {
    restored: open?.restored ?? NOTHING_RESTORED,
    restoredScrollTop: open?.scrollTop ?? 0,
    live,
    follow: followFrom,
    back:
      backLabel(trail) === null
        ? null
        : { label: backLabel(trail) ?? '', go: back, toSummary: goBack(trail)?.place.id === TURN_SUMMARY },
    closeShowsSummary: closeReturnsTo(trail) !== null,
  };

  /** AVIEW, Header: a shortcut presses the Agents View button, which is enabled only when pressing it would succeed. */
  const order = (assignment: 'Standby' | 'Contracting' | 'Training') => {
    const button = document.querySelector<HTMLButtonElement>(
      `[data-testid="order-${assignment.toLowerCase()}"]`,
    );
    if (button !== null && !button.disabled) {
      button.click();
    }
  };

  // The keyboard shortcuts read this render's values through a ref, so that one listener stays attached for the
  // Campaign screen's whole life: a listener swapped on every render misses a key pressed while a render that another
  // keydown listener caused runs its effects, e.g. that of useCtrlHeld.
  const onKeyRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      onKeyRef.current(event);
    };
    window.addEventListener('keydown', listener);
    return () => {
      window.removeEventListener('keydown', listener);
    };
  }, []);
  useEffect(() => {
    onKeyRef.current = (event: KeyboardEvent) => {
      const covered = asked !== null || fightCovers;
      // CSCR, Status bar controls: the F5 key writes a Campaign save of the Current campaign in place of reloading the
      // page, and writes nothing while an Autopilot engagement is active, or while the Missions dialog or the Mission screen
      // is open. Ctrl+F5 still reloads.
      if (event.key === 'F5' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        if (!event.repeat && !autopilotActive && !covered) {
          act(() => session.saves.save(), 'Campaign saved.');
        }
        return;
      }
      // The Missions dialog and the Mission screen answer the keys themselves while they are open.
      if (covered) {
        return;
      }
      // A checkbox takes no typed text, so the keys work at once after the Player pressed one, e.g. T after Select all.
      const onCheckbox = event.target instanceof HTMLInputElement && event.target.type === 'checkbox';
      if ((typingIn(event.target) && !onCheckbox) || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const key = event.key.toLowerCase();
      // SOUNDS, When Sounds play: a key that does what a button does plays that button's Sound; opening plays a
      // Main click and closing a Go back.
      const toggled = (wasOpen: boolean) => {
        playSound(wasOpen ? SOUND.back : SOUND.main);
      };
      // While a Special event is shown, the screen behind it takes no shortcut; Escape closes it.
      if (specialEvent !== null) {
        if (key === 'escape') {
          playSound(SOUND.back);
          dismissSpecialEvent();
          event.preventDefault();
        }
        return;
      }
      // While the Turn summary is open, the screen behind it takes no shortcut; Escape dismisses it.
      if (summaryOpen) {
        if (key === 'escape') {
          playSound(SOUND.back);
          dismissSummary();
          event.preventDefault();
        }
        return;
      }
      // GUI, Settings panel: while it is open over its Scrim, the screen behind takes no shortcut; Escape closes it.
      if (settings) {
        if (key === 'escape') {
          playSound(SOUND.back);
          setSettings(false);
          event.preventDefault();
        }
        return;
      }
      // CSCR, Keyboard shortcuts: a dialog over its Scrim too; Escape, or its own key, closes it.
      if (help) {
        if (key === 'escape' || key === '?') {
          playSound(SOUND.back);
          setHelp(false);
          event.preventDefault();
        }
        return;
      }
      // MVIEW, Deploy table, and VIS, Charts: while either covers the whole screen, the Campaign screen takes no shortcut
      // but Escape and the key of Select all, because the Player would not see what the key did.
      if (key !== 'escape' && key !== 'a' && document.querySelector('.whole-screen') !== null) {
        return;
      }
      const numbered = detailViewOfKey(key);
      if (numbered !== undefined) {
        toggled(open?.id === numbered);
        toggleView(numbered);
      } else if (key === '`') {
        toggled(drawer);
        setDrawer((on) => !on);
      } else if (key === '?') {
        toggled(help);
        setHelp((on) => !on);
      } else if (key === 'escape') {
        // VIS, Close controls: Escape does what the close control of the topmost open view does. SOUNDS, Go back:
        // Escape with nothing to close plays no Sound.
        if (drawer) {
          playSound(SOUND.back);
          setDrawer(false);
        } else if (help) {
          playSound(SOUND.back);
          setHelp(false);
        } else if (open !== null) {
          // VIS, Close controls, and CSCR, View trail: in a Detail view that shows a Back control, Escape does what
          // the Back control does; with an empty View trail it closes the Detail view. SOUNDS, Turn summary: showing
          // the Turn summary again is a Main click.
          const showsSummary =
            trail.length > 0 ? goBack(trail)?.place.id === TURN_SUMMARY : closeReturnsTo(trail) !== null;
          playSound(showsSummary ? SOUND.main : SOUND.back);
          if (trail.length > 0) {
            back();
          } else {
            close();
          }
        }
      } else if (key === 'v') {
        // CSCR, Hiding the Side panel: the V key hides or shows it wherever the Player is on the Campaign screen,
        // except while a view that covers the whole screen, which leaves the Side panel out, is open.
        if (!wholeScreenOpen) {
          playSound(SOUND.select);
          setSidePanelHidden(!sidePanelHidden);
        }
      } else if (key === 'a') {
        // The A key presses the Select all checkbox of the open Detail view's table, when it has an enabled one; the
        // checkbox plays its own Sound (SOUNDS, Select click, Select all).
        const selectAll = document.querySelector<HTMLInputElement>(
          '[data-testid="select-all"], [data-testid="deploy-select-all"]',
        );
        if (selectAll !== null && !selectAll.disabled) {
          selectAll.click();
        }
      } else if (autopilotActive) {
        return;
      } else if (wholeScreenOpen && (key === 'n' || (open.id !== 'agents' && (key === 'u' || key === 'r')))) {
        // CSCR, Hiding the Side panel: the keys of the status bar controls do nothing while a view hides the status bar,
        // so that the Campaign never changes behind it; the Agents View shows Undo and Redo itself.
        return;
      } else if (key === 'n') {
        advance();
      } else if (key === 'u') {
        if (steps.undo !== null) {
          playSound(SOUND.main);
        }
        takeStep('undo');
      } else if (key === 'r') {
        if (steps.redo !== null) {
          playSound(SOUND.main);
        }
        takeStep('redo');
      } else if (key === 'h') {
        if (actions?.hireAgents.available === true) {
          playSound(SOUND.main);
        }
        act(() => player.actions.hireAgents(1));
      } else if (key === 's') {
        order('Standby');
      } else if (key === 'c') {
        order('Contracting');
      } else if (key === 't') {
        order('Training');
      } else {
        return;
      }
      event.preventDefault();
    };
  });

  /**
   * CSCR, Undo and redo: each button takes an Action step while Action navigation is available, and otherwise a Turn
   * step through Autosave navigation; null when neither is available.
   */
  const steps = {
    undo: undoRedoStep('undo', timeline?.canUndoAction === true, autosaves?.undoToAutosave ?? null, ctrlHeld),
    redo: undoRedoStep('redo', timeline?.canRedoAction === true, autosaves?.redoToAutosave ?? null, ctrlHeld),
  };
  const takeStep = (which: 'undo' | 'redo') => {
    const step = steps[which];
    if (step === null || autopilotActive) {
      return;
    }
    if (which === 'undo') {
      act(() => (step.form === 'action' ? session.timeline.undoAction() : session.timeline.undoToAutosave()));
    } else {
      act(() => (step.form === 'action' ? session.timeline.redoAction() : session.timeline.redoToAutosave()));
    }
  };

  const undoRedo: UndoRedo = { steps, locked, acrossTurns: ctrlHeld, take: takeStep };

  const leads = snapshot.retired?.leads ?? [];
  /** CSCR, Detail views: the counts the navigation buttons show. */
  const counts: Partial<Record<DetailViewId, number>> = {
    missions: state.missionSites.filter((site) => site.lifecycle === 'Active').length,
    leads: activeInvestigationRows(state, leads).length + leadsToInvestigate(state, leads).length,
    agents: state.agency.servingAgents,
  };
  /**
   * CSCR, View trail, Close: the View trail is emptied when the open Detail view closes, which shows the globe, or the
   * Turn summary again when it is the first place of the View trail.
   */
  function close() {
    const summary = closeReturnsTo(trail);
    setTrail([]);
    if (summary === null) {
      setOpen(null);
    } else {
      showSummaryAgain(summary);
    }
  }

  return (
    <TutorialLinks value={tutorialLinks}>
      <FoughtMissionsContext value={foughtMissions}>
        {/* CSCR, Hiding the Side panel: while a view that covers the whole screen is open, the status bar and the Side
        panel are left out. */}
        <div className={wholeScreenOpen ? 'campaign whole-screen-open' : 'campaign'}>
          {wholeScreenOpen ? null : (
            <header className="statusbar">
              <div className="status-facts">
                {/* CSCR, Status bar values: the Turn number stands right-aligned in the width of "999". */}
                <Fact label="Turn">
                  <span className="fixed-width" data-width="999">
                    <span data-testid="turn">{groupDigits(state.turn)}</span>
                  </span>
                </Fact>
                <div className="fact">
                  <span className="fact-label">Money</span>
                  <span className="fact-value">
                    {/* CSCR, Status bar values: the money stands right-aligned in the width of "9,999,999", and its
                  projected income and upkeep in that of "+999,999", so that no value after them moves. */}
                    <span className="fixed-width" data-width="9,999,999">
                      <span data-testid="money">{groupDigits(state.agency.money)}</span>
                    </span>
                    {/* VIS, Status bar: the projected change of a value follows it in Positive or Danger; Money's gain
                  and loss stack in one column after it, the gain above the loss, so that they widen the bar once. */}
                    <span className="fact-changes">
                      <span
                        className="fact-change tone-good fixed-width"
                        data-width="+999,999"
                        title="Projected income"
                      >
                        <span>+{groupDigits(state.agency.projectedIncome)}</span>
                      </span>
                      <span
                        className="fact-change tone-bad fixed-width"
                        data-width="+999,999"
                        title="Projected upkeep"
                      >
                        <span>−{groupDigits(state.agency.projectedUpkeep)}</span>
                      </span>
                    </span>
                  </span>
                </div>
                {/* CSCR, Status bar values: the funding stands right-aligned in the width of "9,999". */}
                <Fact label="Funding">
                  <span className="fixed-width" data-width="9,999">
                    <span data-testid="funding">{groupDigits(state.agency.funding)}</span>
                  </span>
                </Fact>
                {/* CSCR, Status bar values: the Agents value stands right-aligned in the width of "999/999". */}
                <Fact label="Agents">
                  <span className="fixed-width" data-width="999/999">
                    <span data-testid="status-agents">
                      {groupDigits(state.agency.servingAgents)}/{groupDigits(state.agency.agentCap)}
                    </span>
                  </span>
                </Fact>
                <div className="fact">
                  <span className="fact-label">Panic</span>
                  <span
                    className="meter-figure"
                    data-testid="panic"
                    style={
                      {
                        '--meter-colour': nearLimitColor(state.panicHundredths, state.panicLimit * 100),
                      } as CSSProperties
                    }
                  >
                    <span>
                      {decimalText(state.panicHundredths)} / {groupDigits(state.panicLimit)}%
                    </span>
                    <Meter
                      value={state.panicHundredths}
                      max={state.panicLimit * 100}
                      label={`Panic ${panicText(state.panicHundredths)}`}
                    />
                    <TutorialBubble anchor="campaign_screen.panic" />
                  </span>
                </div>
                {/* CSCR, Status bar values, 6: Enemy quiet, written with "T", with its full name as its tooltip. VIS,
              Status bar: a unit follows its value in the 13 px Figure style and Text muted. */}
                <div className="fact" title="Turns since last enemy activity">
                  <span className="fact-label">Enemy quiet</span>
                  <span className="fact-value">
                    <span data-testid="turns-since-faction-activity">
                      {groupDigits(
                        turnsSinceLastFactionActivity(state.turn, [
                          ...state.missionSites,
                          ...(snapshot.retired?.missionSites ?? []),
                        ]),
                      )}
                    </span>
                    <span className="fact-unit">T</span>
                  </span>
                </div>
              </div>
              <div className="status-actions">
                <UndoRedoButtons undoRedo={undoRedo} />
                <Button
                  testId="to-menu"
                  disabledReason={locked}
                  onClick={() => {
                    void leaveCampaign();
                  }}
                >
                  Main menu
                </Button>
                {/* CSCR, Status bar controls: Settings, which stays enabled while an Autopilot engagement is active. */}
                <button
                  type="button"
                  className="btn btn-plain settings-button"
                  aria-label="Settings"
                  title="Settings"
                  data-testid="open-settings"
                  onClick={() => {
                    setSettings(true);
                  }}
                >
                  <Cogwheel />
                </button>
                <Button
                  kind="primary"
                  main
                  shortcut="N"
                  testId="advance-turn"
                  sound="none"
                  disabledReason={
                    locked ??
                    (actions?.advanceTurn.available === true
                      ? null
                      : (actions?.advanceTurn.message ?? 'Unavailable.'))
                  }
                  onClick={advance}
                >
                  Advance turn
                  <TutorialBubble anchor="campaign_screen.advance_turn" />
                </Button>
              </div>
            </header>
          )}

          {state.ending === null || wholeScreenOpen ? null : (
            <div
              className={`ending ending-${state.ending.ending.toLowerCase()}`}
              data-testid="ending"
              role="status"
            >
              <strong>{state.ending.ending}</strong> in Turn {groupDigits(state.ending.turn)}:{' '}
              {state.ending.reasons.map((reason) => REASONS[reason] ?? reason).join(' and ')}. The Campaign
              has ended; you can still look around, undo, or return to an Autosave.
            </div>
          )}

          {/* CSCR, Hiding the Side panel: a view that covers the whole screen leaves the Side panel out, with no strip, and
          takes the whole width; another place brings it back as the Player last left it. */}
          <div
            className={
              wholeScreenOpen
                ? 'campaign-body side-none'
                : sidePanelHidden
                  ? 'campaign-body side-hidden'
                  : 'campaign-body'
            }
          >
            <main className="globe-stage" data-testid="globe-stage">
              <Globe covered={open !== null || fightCovers} devastation={devastation} />
              {/* CSCR, Globe devastation controls: at its top left corner, hidden while a Detail view covers it. */}
              {open === null && devastationControls ? <GlobeDevastationControls shown={devastation} /> : null}
              {/* MUSIC, Music control on the Globe stage: at its bottom right corner, hidden while a Detail view covers
              it. */}
              {open === null ? <MusicControl snapshot={snapshot} over="globe-stage" /> : null}
              {open === null ? null : (
                <PlaceContext value={placeContext}>
                  <OpenDetailView
                    key={`${open.id}-${open.serial}`}
                    open={open}
                    snapshot={snapshot}
                    state={state}
                    locked={locked}
                    undoRedo={undoRedo}
                    selected={selected}
                    onSelect={(ids) => {
                      setPicked(new Set(ids));
                    }}
                    onShow={followTo}
                    onOpenSummary={() => {
                      // TRVIEW, Turn summary button: while there is no Turn report yet, it replays the Special event of
                      // campaign_start, and TUTOR, Tutorial intro: closing it shows the Tutorial intro while Tutorials on.
                      if (snapshot.report === null) {
                        setSpecialEvent(campaignStartEvent(snapshot.gameData));
                      } else {
                        setReopened(true);
                      }
                    }}
                    onClose={close}
                  />
                </PlaceContext>
              )}
            </main>

            {wholeScreenOpen ? null : sidePanelHidden ? (
              // CSCR, Hiding the Side panel: a strip along the right edge holds the button that shows it again.
              <aside className="side-strip" aria-label="Side panel hidden">
                <button
                  type="button"
                  className="btn side-toggle"
                  aria-label="Show the Side panel"
                  title={withShortcut('Show the Side panel', 'V')}
                  data-testid="show-side-panel"
                  data-sound="select"
                  onClick={() => {
                    setSidePanelHidden(false);
                  }}
                >
                  «
                </button>
              </aside>
            ) : (
              <aside className="side-panel" aria-label="Side panel">
                <nav className="side-nav">
                  {/* CSCR, Navigation: a button for every Detail view, in view at all times. VIS, Navigation groups: the
                  groups one under another, each its name over its buttons. */}
                  {DETAIL_VIEW_GROUPS.map((group, groupIndex) => (
                    <div key={group.name} className="nav-group">
                      <div className="nav-group-head">
                        <span className="label">
                          {group.name}
                          {group.name === 'Operations' ? (
                            <TutorialBubble anchor="campaign_screen.operations" />
                          ) : null}
                        </span>
                        {/* CSCR, Hiding the Side panel: the » button at the right end of the first group's line. */}
                        {groupIndex === 0 ? (
                          <button
                            type="button"
                            className="btn side-toggle"
                            aria-label="Hide the Side panel"
                            title={withShortcut('Hide the Side panel', 'V')}
                            data-testid="hide-side-panel"
                            data-sound="select"
                            onClick={() => {
                              setSidePanelHidden(true);
                            }}
                          >
                            »
                          </button>
                        ) : null}
                      </div>
                      <div className="nav-buttons">
                        {group.views.map((view) => {
                          const count = counts[view.id];
                          const numberKey = numberKeyOf(view.id);
                          return (
                            <button
                              key={view.id}
                              type="button"
                              className={`nav-button${open?.id === view.id ? ' nav-button-open' : ''}`}
                              aria-pressed={open?.id === view.id}
                              data-sound={open?.id === view.id ? 'back' : 'main'}
                              title={numberKey === null ? undefined : `Shortcut: ${numberKey}`}
                              data-testid={`nav-${view.id}`}
                              onClick={() => {
                                toggleView(view.id);
                              }}
                            >
                              <span>{view.name}</span>
                              {count === undefined || count === 0 ? null : (
                                <span className="count">{groupDigits(count)}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </nav>

                <SituationPanel
                  state={state}
                  leads={leads}
                  lost={lostMissionSites(snapshot.report, snapshot.retired)}
                  onShow={show}
                />

                {/* CSCR, Side panel: the footer holds the Autopilot controls while Autopilot controls shown is on;
                otherwise the Side panel has no footer. */}
                {autopilotSettings(snapshot.configuration.settings).shown ? (
                  <footer className="side-footer">
                    <AutopilotBar
                      snapshot={snapshot}
                      onOneTurn={() => {
                        // TSUM, Showing and dismissing: Autopilot playing one Turn shows its Turn summary once it ends.
                        setRequestedTurn(state.turn);
                      }}
                    />
                  </footer>
                ) : null}
              </aside>
            )}
          </div>

          {settings ? (
            <SettingsDialog
              snapshot={snapshot}
              onClose={() => {
                setSettings(false);
              }}
              tools={{
                onShortcuts: () => {
                  setSettings(false);
                  setHelp(true);
                },
                onDeveloper: () => {
                  setSettings(false);
                  setDrawer(true);
                },
              }}
            />
          ) : null}

          {help ? (
            <KeyboardShortcutsDialog
              onClose={() => {
                setHelp(false);
              }}
            />
          ) : null}

          {summaryOpen && snapshot.report !== null ? (
            <TurnSummary
              model={turnSummary(
                snapshot.report,
                state,
                snapshot.retired,
                (archetype) => siteArchetypeName(snapshot, archetype),
                snapshot.gameData,
              )}
              currentTurn={state.turn}
              index={summaryIndex}
              onIndexChange={setSummaryIndex}
              onDismiss={dismissSummary}
              onOpenReport={() => {
                openFromSummary(NOTHING_RESTORED);
              }}
              onFinish={() => {
                // TSUM, Showing and dismissing: the Turn summary is done with, so the Turn report opens on an empty View
                // trail.
                setTrail([]);
                openPlace('report', null, NOTHING_RESTORED);
                dismissSummary();
              }}

              onOpenSite={(missionSite) => {
                // TSUM, Links: the Missions View opens with that Mission site selected.
                openFromSummary(NOTHING_RESTORED, 'missions', missionSite);
              }}
              onOpenAgents={() => {
                // TSUM, Summary events: the line of an Investigation that unlocked Contracting opens the Agents View.
                openFromSummary(NOTHING_RESTORED, 'agents');
              }}
              onOpenLeads={(lead) => {
                // TSUM, Summary events, Lead discovered: the Leads View opens with that Lead selected.
                openFromSummary(NOTHING_RESTORED, 'leads', lead);
              }}
            />
          ) : null}

          {asked === null ? null : (
            <TurnEndMissions
              snapshot={snapshot}
              state={state}
              combats={asked.combats}
              covered={missionShown !== null}
              ending={turnEnding}
              onShow={setMissionShown}
              onNotYet={() => {
                setMissionsAsked(null);
              }}
              onContinue={endTurn}
            />
          )}

          {specialEvent !== null ? (
            <SpecialEvent
              key={specialEvent.id}
              event={specialEvent}
              snapshot={snapshot}
              onDismiss={dismissSpecialEvent}
            />
          ) : null}

          {drawer ? (
            <DeveloperDrawer
              snapshot={snapshot}
              onClose={() => {
                setDrawer(false);
              }}
            />
          ) : null}

          {missionShown === null ? null : (
            <MissionScreen
              mission={missionShown}
              onClose={() => {
                setMissionShown(null);
              }}
            />
          )}
          {quickShown === null ? null : (
            <QuickMissionScreen
              mission={quickShown}
              onClose={() => {
                setQuickShown(null);
              }}
            />
          )}
        </div>
      </FoughtMissionsContext>
    </TutorialLinks>
  );
}

function OpenDetailView(props: {
  open: OpenView;
  snapshot: Snapshot;
  state: CurrentLiveWorldStateView;
  locked: string | null;
  undoRedo: UndoRedo;
  selected: readonly string[];
  onSelect: (ids: readonly string[]) => void;
  onShow: (target: ReportTarget) => void;
  onOpenSummary: () => void;
  onClose: () => void;
}) {
  const { open, snapshot, state, locked, onClose } = props;
  switch (open.id) {
    case 'missions':
      return (
        <MissionsView
          snapshot={snapshot}
          state={state}
          locked={locked}
          initial={open.item}
          onShow={props.onShow}
          onClose={onClose}
        />
      );
    case 'leads':
      return (
        <LeadsView
          snapshot={snapshot}
          state={state}
          locked={locked}
          initial={open.item}
          onShow={props.onShow}
          onClose={onClose}
        />
      );
    case 'agents':
      return (
        <AgentsView
          snapshot={snapshot}
          state={state}
          selected={props.selected}
          locked={locked}
          undoRedo={props.undoRedo}
          initial={open.item}
          onSelect={props.onSelect}
          onShow={props.onShow}
          onClose={onClose}
        />
      );
    case 'storage':
      return <StorageView state={state} locked={locked} onShow={props.onShow} onClose={onClose} />;
    case 'upgrades':
      return <UpgradesView snapshot={snapshot} state={state} locked={locked} onClose={onClose} />;
    case 'report':
      return (
        <TurnReportView
          snapshot={snapshot}
          state={state}
          onOpen={props.onShow}
          onOpenSummary={props.onOpenSummary}
          onClose={onClose}
        />
      );
    case 'history':
      return (
        <HistoryView
          snapshot={snapshot}
          onOpenMissionSite={(missionSite) => {
            props.onShow({ kind: 'missionSite', missionSite });
          }}
          onClose={onClose}
        />
      );
    case 'charts':
      return <ChartsView snapshot={snapshot} onClose={onClose} />;
    case 'compendium':
      return <CompendiumView snapshot={snapshot} state={state} initial={open.item} onClose={onClose} />;
  }
}

function siteArchetypeName(snapshot: Snapshot, archetype: string): string {
  return snapshot.gameData?.missionSiteArchetypes.find((item) => item.id === archetype)?.name ?? archetype;
}
