import { readStudyStore } from "./features/study/studyStorage";
import { readStudyDeepLink } from "./utils/studyDeepLink";
import { BackupReminderDialog } from "./components/BackupReminderDialog";
import { backupReminder, BACKUP_REMINDER_CHANGED } from "./utils/backupReminder";
import { AppSettingsPage } from "./components/AppSettingsPage";
import { StudyDashboard } from "./features/study/StudyDashboard";
import { DonationPage } from "./features/donation/DonationPage";
import { DonationFooter } from "./features/donation/DonationFooter";
import { MaintenanceNotice } from "./features/maintenance/MaintenanceNotice";
import { MaintenanceLockPage } from "./features/maintenance/MaintenanceLockPage";
import { HIDDEN_MAINTENANCE_CONFIG, isMaintenanceLocked, loadMaintenanceConfig, type MaintenanceConfig } from "./features/maintenance/maintenanceConfig";
import { DISABLED_DONATION_CONFIG, loadDonationConfig, type DonationConfig } from "./features/donation/donationConfig";
import { ExtraActivities } from "./features/study/ExtraActivities";
import { useExtraActivity } from "./features/study/useExtraActivity";
import { changeExtraActivity } from "./features/study/extraActivityService";
import { studyTracker } from "./features/study/studyTrackingService";
import { effectiveStudyView, useStudyTracking, type StudySignal } from "./features/study/useStudyTracking";
import { t } from "./i18n";
import { useTranslation } from "react-i18next";
import { getSourceLanguage, getStudentLanguage, SOURCE_LANGUAGE_KEY, STUDENT_LANGUAGE_KEY, type SourceLanguage, type StudentLanguage } from "./config/languages";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { syncSourceLanguage } from "./i18n";
import "./App.css";
import { AppSettingsDialog } from "./components/AppSettingsDialog";
import { Header } from "./components/Header";
import { ScrollToTopButton } from "./components/ScrollToTopButton";
import { DesktopScrollToTopButton } from "./components/DesktopScrollToTopButton";
import { SearchPanel, type ChunkFilter, type HqImageFilter, type YoutubeFilter } from "./components/SearchPanel";
import { Sidebar, type AppView } from "./components/Sidebar";
import type { PracticeRecording } from "./features/recording/scripts";
import { RecordingStudio } from "./features/recording/RecordingStudio";
import { IndependentVideoStudio } from "./components/IndependentVideoStudio";
import { ExercisePanel } from "./components/ExercisePanel";
import { BasicTraining } from "./components/BasicTraining";
import { AdvancedTraining } from "./components/AdvancedTraining";
import { ReviewTraining } from "./components/ReviewTraining";
import { InterpretationPanel } from "./components/InterpretationPanel";
import { IntentionList } from "./components/IntentionList";
import { IntentionDetails } from "./components/IntentionDetails";
import { SpeakingGame } from "./components/SpeakingGame";
import { WouldYouRather } from "./features/would-you-rather/WouldYouRather";
import { MemoryFlashcards } from "./components/MemoryFlashcards";
import { DailyPhrases } from "./features/daily-phrases/DailyPhrases";
import { PersonalFlashcards } from "./features/personal-flashcards/PersonalFlashcards";
import { PERSONAL_CARDS_CHANGED, countPersonalFlashcards } from "./features/personal-flashcards/personalFlashcardStorage";
import { ChunkFlashcards } from "./components/ChunkFlashcards";
import { StoryShadowing } from "./components/StoryShadowing";
import { YouTubeShadowing } from "./features/youtube-shadowing/YouTubeShadowing";
import { YouTubeListening } from "./features/youtube-listening/YouTubeListening";
import { SmallTalkPage } from "./features/small-talk/SmallTalkPage";
import { FirstStepsPage } from "./features/first-steps/FirstStepsPage";
import { BrainLearningPage } from "./features/brain-learning/BrainLearningPage";
import "./features/small-talk/smallTalk.css";
import { fetchHashmap, getOriginalFilteredIntentions, loadHashmap } from "./services/hashmapService";
import type { HashmapData, MentalIntention } from "./types/hashmap";
import { normalizeText } from "./utils/normalizeText";
import { searchIntentions } from "./utils/searchIntentions";
import { AUTHOR_MODE_CHANGED, isAuthorMode } from "./utils/authorMode";
import { useAppTheme } from "./hooks/useAppTheme";
import { useFavoriteChunks } from "./hooks/useFavoriteChunks";
import { AchievementCelebration } from "./components/AchievementCelebration";
import { FirstAccessSyncNotice } from "./components/FirstAccessSyncNotice";
import { favoriteStudyItems } from "./utils/favoriteStudyItems";

type TrainingMode = "basic" | "advanced" | "review" | null;

const INTENTION_PAGE_SIZE = 100;

function App() {
  // Load maintenance policy before mounting the application, so locked sessions
  // never mount study modules, navigation, background study effects or dialogs.
  const [maintenanceConfig, setMaintenanceConfig] = useState<MaintenanceConfig | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    loadMaintenanceConfig(controller.signal).then(setMaintenanceConfig).catch(error => {
      if (!controller.signal.aborted) {
        console.warn("Maintenance configuration unavailable:", error);
        setMaintenanceConfig(HIDDEN_MAINTENANCE_CONFIG);
      }
    });
    return () => controller.abort();
  }, []);

  if (maintenanceConfig === null) return null;
  if (isMaintenanceLocked(maintenanceConfig)) {
    return <MaintenanceLockPage config={maintenanceConfig} language={getSourceLanguage()} />;
  }
  return <BejApp maintenanceConfig={maintenanceConfig} />;
}

function BejApp({ maintenanceConfig }: { maintenanceConfig: MaintenanceConfig }) {
  const { t } = useTranslation();
  const { theme, changeTheme } = useAppTheme();
  const [recording,setRecording]=useState<PracticeRecording>();
  const incomingDeepLink = useRef(readStudyDeepLink());
  const [language, setLanguage] = useState<StudentLanguage>(() => incomingDeepLink.current?.target ?? getStudentLanguage());
  const [sourceLanguage, setSourceLanguage] = useState<SourceLanguage>(() => incomingDeepLink.current?.source ?? getSourceLanguage());
  useLayoutEffect(() => { syncSourceLanguage(sourceLanguage); }, [sourceLanguage]);
  const [settingsDialog, setSettingsDialog] = useState<"languages" | "about" | null>(null);
  const [walkingActive, setWalkingActive] = useState(false);
  const requestVersion = useRef(0);
  const [data, setData] = useState<HashmapData | null>(null);
  const { favorites, toggleFavorite, storageError: favoriteStorageError } = useFavoriteChunks();
  const favoriteChunkCount = useMemo(() => favoriteStudyItems(data?.metadata.language === language ? data.mentalMap : [], favorites, language, "all").length,
  [data, favorites, language]);
  const [source, setSource] = useState<"remote" | "cache">("remote");
  const [dashboardSection, setDashboardSection] = useState<"settings" | "history" | undefined>();
  const [notificationSettingsRequest, setNotificationSettingsRequest] = useState(0);
  const [currentView, commitView] = useState<AppView>(() => {
    const module = incomingDeepLink.current?.module;
    return module === "intention" ? "hashmap" : module === "chunk" ? "chunk-flashcards"
      : module === "wrg" ? "would-you-rather" : module === "small-talk" ? "small-talk"
      : module === "interpretation" ? "interpretation" : "study-dashboard";
  });
  const [floatingControlsHidden, setFloatingControlsHidden] = useState(false);
  useEffect(() => {
    // A mesma regra de navegação do Dashboard vale para os controles flutuantes
    // compartilhados pelos módulos. Durante a caminhada, os controles permanecem acessíveis.
    if (walkingActive) {
      setFloatingControlsHidden(false);
      return;
    }
    let revealTimer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      // Não ocultar controles enquanto o usuário interage com um diálogo.
      if (document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]')) {
        setFloatingControlsHidden(false);
        if (revealTimer !== undefined) clearTimeout(revealTimer);
        return;
      }
      setFloatingControlsHidden(true);
      if (revealTimer !== undefined) clearTimeout(revealTimer);
      revealTimer = setTimeout(() => setFloatingControlsHidden(false), 5000);
    };
    setFloatingControlsHidden(false);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (revealTimer !== undefined) clearTimeout(revealTimer);
    };
  }, [currentView, walkingActive]);
  const [donationConfig, setDonationConfig] = useState<DonationConfig>(DISABLED_DONATION_CONFIG);
  useEffect(() => {
    const controller = new AbortController();
    loadDonationConfig(controller.signal).then(setDonationConfig).catch(error => {
      if (!controller.signal.aborted) console.warn("Donation configuration unavailable:", error);
    });
    return () => controller.abort();
  }, []);
  const [mobileMenuOpenRequest, setMobileMenuOpenRequest] = useState(0);
  const [backupReminderOpen, setBackupReminderOpen] = useState(false);
  const pendingBackupNavigation = useRef<(() => void) | null>(null);
  function requestStudyNavigation(proceed: () => void) {
    if (backupReminder.due()) {
      pendingBackupNavigation.current = proceed;
      setBackupReminderOpen(true);
    } else proceed();
  }
  function openDonationPage() {
    requestStudyNavigation(() => {
      closeTraining();
      setSelected(null);
      window.speechSynthesis?.cancel();
      commitView("donation");
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    });
  }
  function setCurrentView(view: AppView) {
    if (view === "settings") setNotificationSettingsRequest(0);
    if (view === "settings" || view === "study-dashboard") commitView(view);
    else requestStudyNavigation(() => commitView(view));
  }
  function continueAfterBackup() {
    setBackupReminderOpen(false);
    const proceed = pendingBackupNavigation.current;
    pendingBackupNavigation.current = null;
    proceed?.();
  }
  const reminderContext = useRef({ currentView, walkingActive });
  reminderContext.current = { currentView, walkingActive };
  useEffect(() => {
    if (backupReminder.due()) setBackupReminderOpen(true);
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      if (!backupReminder.due()) {
        // Another tab may have exported or postponed while this dialog was open.
        continueAfterBackup();
        return;
      }
      const context = reminderContext.current;
      // Resume checks never interrupt an open study module, audio or timed activity.
      if (!context.walkingActive && ["settings", "study-dashboard"].includes(context.currentView)) {
        try { if (readStudyStore().extraActivity?.state === "running") return; } catch { return; }
        setBackupReminderOpen(true);
      }
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    window.addEventListener(BACKUP_REMINDER_CHANGED, refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);
      window.removeEventListener(BACKUP_REMINDER_CHANGED, refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const [personalCount, setPersonalCount] = useState(0);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      void countPersonalFlashcards().then(count => {
        if (active) setPersonalCount(count);
      }).catch(() => { if (active) setPersonalCount(0); });
    };
    refresh();
    window.addEventListener(PERSONAL_CARDS_CHANGED, refresh);
    return () => { active = false; window.removeEventListener(PERSONAL_CARDS_CHANGED, refresh); };
  }, []);
  useEffect(() => {
    if (personalCount === 0 && currentView === "personal-flashcards") setCurrentView("memory-flashcards");
  }, [personalCount, currentView]);
  const [filterScrollRequest, setFilterScrollRequest] = useState(0);
  const [filtersVisible, setFiltersVisible] = useState(true);
  const resultsRef = useRef<HTMLElement>(null);
  const [mentalSearch, setMentalSearch] = useState("");
  const [exactSearch, setExactSearch] = useState(false);
  const [englishSearch, setEnglishSearch] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [englishLevelSearch, setEnglishLevelSearch] = useState("");
  const [hqImageFilter, setHqImageFilter] = useState<HqImageFilter>("all");
  const [chunkFilter, setChunkFilter] = useState<ChunkFilter>("all");
  const [youtubeVideoFilter, setYoutubeVideoFilter] = useState<YoutubeFilter>("all");
  const [youtubeShortFilter, setYoutubeShortFilter] = useState<YoutubeFilter>("all");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [collectionCopyStatus, setCollectionCopyStatus] = useState<"idle" | "copying" | "success" | "error">("idle");
  const [selected, setSelected] = useState<MentalIntention | null>(null);
  const [trainingMode, setTrainingMode] = useState<TrainingMode>(null);
  const [trainingIntention, setTrainingIntention] = useState<MentalIntention | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [studySignal, setStudySignal] = useState<StudySignal | null>(null);
  const reportStudy = useCallback((active: boolean, mode: "manual" | "walking" = "manual", activeUntil?: number) => {
    setStudySignal(previous => previous?.view === currentView && previous.language === language && previous.active === active && previous.mode === mode && previous.activeUntil === activeUntil
      ? previous : { view: currentView, language, active, mode, activeUntil });
  }, [currentView, language]);
  const [trainingSignal, setTrainingSignal] = useState<StudySignal | null>(null);
  const studyView = effectiveStudyView(currentView, trainingMode);
  const reportTraining = useCallback((active: boolean, mode: "manual" | "walking" = "manual", activeUntil?: number) => {
    setTrainingSignal({ view: studyView, language, active, mode, activeUntil });
  }, [studyView, language]);
  const extraActivity = useExtraActivity();
  const paperTimerActive = extraActivity.draft?.module === "interpretation";
  const reportInterpretation = useCallback((active: boolean, mode: "manual" | "walking" = "manual", until?: number) => {
    reportStudy(active && !paperTimerActive, mode, until);
  }, [reportStudy, paperTimerActive]);
  useEffect(() => {
    const draft = extraActivity.draft;
    if (currentView === "interpretation" && draft?.language === language) return;
    if (draft?.module !== "interpretation" || draft.state !== "running" || draft.recoveryAt) return;
    // Navigating away pauses paper study; locking the screen keeps it running.
    void studyTracker.acquireExtraControl()
      .then(() => changeExtraActivity(draft.id, "pause"))
      .catch(error => console.warn("[Interpretation] Could not pause paper study:", error));
  }, [currentView, language, extraActivity.draft?.id, extraActivity.draft?.state]);
  const studyWarning = useStudyTracking(studyView, language, sourceLanguage, trainingMode ? trainingSignal : studySignal,
    backupReminderOpen || !!settingsDialog || (studyView === "interpretation" && extraActivity.draft?.module === "interpretation") || (!["shadowing", "would-you-rather", "small-talk"].includes(studyView) && (loading || !data)));

  // Mesma verificacao de modo autor usada pelas ferramentas existentes.
  const [, refreshAuthorMode] = useState(0);
  useEffect(() => {
    const refresh = () => refreshAuthorMode(value => value + 1);
    window.addEventListener(AUTHOR_MODE_CHANGED, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(AUTHOR_MODE_CHANGED, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  const authorMode = isAuthorMode();
  const recordPractice = authorMode ? (input:PracticeRecording)=>requestStudyNavigation(()=>{
    closeTraining();
    setSelected(null);
    window.speechSynthesis?.cancel();
    setRecording(input);
    commitView("recording-studio");
    window.scrollTo(0,0);
  }) : undefined;
  useEffect(() => {
    if (currentView!=="recording-studio") setRecording(undefined);
    if (!authorMode && currentView === "recording-studio") commitView("hashmap");
  }, [authorMode, currentView]);

  useEffect(() => {
    if (!filterScrollRequest || currentView !== "hashmap" || loading || !data || trainingMode) return;
    const frame = window.requestAnimationFrame(() => {
      if (window.matchMedia("(max-width: 820px)").matches) {
        (filtersVisible ? document.getElementById("hashmap-search-filters") : resultsRef.current)?.scrollIntoView({
          block: "start",
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
        });
      }
      setFilterScrollRequest(0);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [filterScrollRequest, filtersVisible, currentView, loading, data, trainingMode]);

  useEffect(() => {
    let active = true;
    const version = ++requestVersion.current;

    async function initialize() {
      setLoading(true);
      setError(null);

      try {
        const result = await loadHashmap(language, sourceLanguage);
        if (!active || version !== requestVersion.current) return;

        setData(result.data);
        setSource(result.source);
      } catch (err) {
        if (!active || version !== requestVersion.current) return;
        setError(
          err instanceof Error
            ? err.message
            : t("app.couldNotLoadMentalHashmap")
        );
      } finally {
        if (active && version === requestVersion.current) {
          setLoading(false);
        }
      }
    }

    initialize();

    return () => {
      active = false;
    };
  }, [language, sourceLanguage]);

  const [deepLinkNotice, setDeepLinkNotice] = useState("");
  useEffect(() => {
    const link = incomingDeepLink.current;
    if (!link || link.module !== "intention" || loading || !data) return;
    const found = data.mentalMap.find(item => item.id === link.id);
    if (found) setSelected(found);
    else setDeepLinkNotice("Esta intenção não está disponível neste catálogo. Você pode explorar outras intenções.");
  }, [data, loading]);

  // O botão de coleção usa exatamente os IDs da listagem já filtrada,
  // sem recalcular a busca nem limitar a exportação aos cards visíveis.
  async function copyFilteredCollection() {
    if (!isAuthorMode() || !data || filteredItems.length === 0 || collectionCopyStatus === "copying") return;

    const ids = filteredItems.map(item => item.id);
    const selectedLanguage = language;
    setCollectionCopyStatus("copying");
    try {
      const originals = await getOriginalFilteredIntentions(selectedLanguage, ids);
      const json = JSON.stringify({ "collection-filtered": originals }, null, 2);
      let copied = false;

      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(json);
          copied = true;
        } catch {
          // Fallback para navegadores que bloqueiam a Clipboard API.
        }
      }

      if (!copied) {
        const textarea = document.createElement("textarea");
        textarea.value = json;
        textarea.readOnly = true;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        textarea.style.pointerEvents = "none";
        document.body.appendChild(textarea);
        try {
          textarea.focus();
          textarea.select();
          if (!document.execCommand("copy")) throw new Error("Não foi possível copiar a coleção.");
        } finally {
          textarea.remove();
        }
      }

      setCollectionCopyStatus("success");
    } catch (error) {
      console.error("Erro ao copiar coleção filtrada:", error);
      setCollectionCopyStatus("error");
    }
  }

  const availableTags = useMemo(() => {
    if (!data) return [];

    return Array.from(
      new Set(
        data.mentalMap.flatMap((item) => item.tags ?? [])
      )
    ).sort((a, b) => a.localeCompare(b));
  }, [data]);

  const filteredItems = useMemo(() => {
    if (!data) return [];

    const searchedItems = searchIntentions(
      data.mentalMap,
      mentalSearch,
      englishSearch,
      categorySearch,
      selectedTags,
      englishLevelSearch,
      sourceLanguage,
      exactSearch
    );

    return searchedItems.filter((item) => {
      if (chunkFilter !== "all") {
        const isChunk = item.allowLanguageChunkPractice === true;
        if (chunkFilter === "with" && !isChunk) return false;
        if (chunkFilter === "without" && isChunk) return false;
      }

      // Entre os filtros de YouTube selecionados, aplica OU (OR).
      // "all" é neutro: não participa da combinação.
      // Os demais filtros de busca continuam combinados com E (AND).
      if (authorMode && (youtubeVideoFilter !== "all" || youtubeShortFilter !== "all")) {
        const hasYoutubeVideo = typeof item.youtubeVideo === "string" && item.youtubeVideo.trim().length > 0;
        const hasYoutubeShort = typeof item.youtubeShort === "string" && item.youtubeShort.trim().length > 0;

        const matchesVideo = youtubeVideoFilter !== "all" &&
          (youtubeVideoFilter === "with" ? hasYoutubeVideo : !hasYoutubeVideo);
        const matchesShort = youtubeShortFilter !== "all" &&
          (youtubeShortFilter === "with" ? hasYoutubeShort : !hasYoutubeShort);

        if (!matchesVideo && !matchesShort) return false;
      }

      if (hqImageFilter !== "all") {
        const hasHqImage = (item.examples ?? []).some(
          (example) =>
            typeof example.hqImage === "string" &&
            example.hqImage.trim().length > 0
        );
        if (hqImageFilter === "with" && !hasHqImage) return false;
        if (hqImageFilter === "without" && hasHqImage) return false;
      }

      return true;
    });
  }, [
    data,
    mentalSearch,
    englishSearch,
    exactSearch,
    categorySearch,
    selectedTags,
    englishLevelSearch,
    sourceLanguage,
    hqImageFilter,
    chunkFilter,
    authorMode,
    youtubeVideoFilter,
    youtubeShortFilter
  ]);


  // Only paginate the cards. Search and collection export use the complete result.
  const [expandedResults, setExpandedResults] = useState<{
    items: MentalIntention[];
    limit: number;
  } | null>(null);
  const visibleLimit = expandedResults?.items === filteredItems
    ? expandedResults.limit
    : INTENTION_PAGE_SIZE;
  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleLimit),
    [filteredItems, visibleLimit]
  );
  const nextBatchSize = Math.min(INTENTION_PAGE_SIZE, filteredItems.length - visibleItems.length);

  useEffect(() => { setCollectionCopyStatus("idle"); }, [filteredItems, language]);
  async function retry() {
    const version = ++requestVersion.current;
    setRetrying(true);
    setError(null);

    try {
      const remoteData = await fetchHashmap(language, sourceLanguage);
      if (version !== requestVersion.current) return;
      setData(remoteData);
      setSource("remote");
    } catch (err) {
      if (version !== requestVersion.current) return;
      setError(
        err instanceof Error
          ? err.message
          : t("app.couldNotLoadMentalHashmap")
      );
    } finally {
      if (version === requestVersion.current) {
        setRetrying(false);
        setLoading(false);
      }
    }
  }

  function changeLanguage(nextLanguage: StudentLanguage) {
    if (walkingActive) return;
    if (nextLanguage === language) return;
    ++requestVersion.current;
    if (nextLanguage === sourceLanguage) {
      setSourceLanguage(language); // Troca automaticamente origem e estudo.
      try { localStorage.setItem(SOURCE_LANGUAGE_KEY, language); } catch { /* Storage optional. */ }
    }
    setLanguage(nextLanguage);
    try { localStorage.setItem(STUDENT_LANGUAGE_KEY, nextLanguage); } catch { /* Storage may be unavailable. */ }
    setData(null);
    setSelected(null);
    closeTraining();
    clearFilters();
    setLoading(true);
    setRetrying(false);
    setError(null);
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }

  function changeSourceLanguage(nextSource: SourceLanguage) {
    if (walkingActive || nextSource === sourceLanguage) return;
    ++requestVersion.current;
    if (nextSource === language) {
      setLanguage(sourceLanguage); // Troca automaticamente origem e estudo.
      try { localStorage.setItem(STUDENT_LANGUAGE_KEY, sourceLanguage); } catch { /* Storage optional. */ }
    }
    setSourceLanguage(nextSource);
    try { localStorage.setItem(SOURCE_LANGUAGE_KEY, nextSource); } catch { /* Storage optional. */ }
    setData(null);
    setSelected(null);
    closeTraining();
    clearFilters();
    setLoading(true);
    setRetrying(false);
    setError(null);
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }

  function clearFilters() {
    setExactSearch(false);
    setMentalSearch("");
    setEnglishSearch("");
    setCategorySearch("");
    setEnglishLevelSearch("");
    setHqImageFilter("all");
    setChunkFilter("all");
    setYoutubeVideoFilter("all");
    setYoutubeShortFilter("all");
    setSelectedTags([]);
  }

  function startTraining(
    item: MentalIntention,
    mode: Exclude<TrainingMode, null>
  ) {
    requestStudyNavigation(() => {
      setTrainingIntention(item);
      setTrainingMode(mode);
      setSelected(null);
    });
  }

  function closeTraining() {
    setTrainingMode(null);
    setTrainingIntention(null);
  }

  return (
    <main className="app-layout">
      <AchievementCelebration />
      <FirstAccessSyncNotice language={sourceLanguage} />
      {backupReminderOpen && <BackupReminderDialog onContinue={continueAfterBackup}
        onDismiss={() => { backupReminder.dismiss(); continueAfterBackup(); }} />}
      <Sidebar
        authorMode={authorMode}
        donationEnabled={donationConfig.enabled}
        mobileMenuOpenRequest={mobileMenuOpenRequest}
        theme={theme}
        onThemeChange={changeTheme}
        onOpenLanguages={() => setSettingsDialog("languages")}
        onOpenAbout={() => setSettingsDialog("about")}
        currentView={currentView}
        personalCount={personalCount}
        favoriteChunkCount={favoriteChunkCount}
        onViewChange={view => {
          if ((view === "video-studio" || view === "recording-studio") && !authorMode) return;
          const navigate = () => {
            setDashboardSection(undefined);
            if (view === "hashmap" && window.matchMedia("(max-width: 820px)").matches) {
              closeTraining();
              setSelected(null);
              window.speechSynthesis?.cancel();
              setFilterScrollRequest(request => request + 1);
            } else {
              setFilterScrollRequest(0);
            }
            if (view === "free-writing" || view === "recording-studio" || view === "first-steps" || view === "video-studio" || view === "settings" || view === "shadowing" || view === "youtube-shadowing" || view === "youtube-listening" || view === "small-talk" || view === "brain-learning" || view === "would-you-rather" || view === "favorite-chunks" || view === "study-dashboard" || view === "extra-activities" || view === "donation") {
              closeTraining();
              setSelected(null);
              window.speechSynthesis?.cancel();
            }
            commitView(view);
            if (view === "free-writing" || view === "donation" || view === "recording-studio") window.scrollTo({ top: 0, left: 0, behavior: "instant" });
          };
          if (view === "settings" || view === "study-dashboard") navigate();
          else requestStudyNavigation(navigate);
        }}
      />

      <div className="app-content">
        <div className="page-shell">
          <div className="container">
            <Header language={language} sourceLanguage={sourceLanguage} onOpenLanguages={() => setSettingsDialog("languages")} />
            <MaintenanceNotice config={maintenanceConfig} language={sourceLanguage} />
            {settingsDialog && <AppSettingsDialog
              kind={settingsDialog}
              language={language}
              sourceLanguage={sourceLanguage}
              languageLocked={walkingActive}
              onLanguageChange={changeLanguage}
              onSourceLanguageChange={changeSourceLanguage}
              metadata={data?.metadata}
              source={data ? source : undefined}
              onClose={() => setSettingsDialog(null)}
            />}
            {studyWarning && (studyWarning !== "compatibility" || currentView === "study-dashboard") && <p className="warning-banner" role="status">{t(`study.warning.${studyWarning}`)}</p>}
            {currentView === "donation" && donationConfig.enabled && <DonationPage config={donationConfig} />}
            {currentView === "settings" && <AppSettingsPage notificationSettingsRequest={notificationSettingsRequest}
              language={language} sourceLanguage={sourceLanguage} languageLocked={walkingActive}
              onLanguageChange={changeLanguage} onSourceLanguageChange={changeSourceLanguage}
              theme={theme} onThemeChange={changeTheme}
              onOpenStudy={() => setCurrentView("chunk-flashcards")}
              onOpenData={section => { setDashboardSection(section); setCurrentView("study-dashboard"); }}
            />}
            {currentView === "study-dashboard" && <StudyDashboard language={language} sourceLanguage={sourceLanguage} initialSection={dashboardSection}
              onOpenNotificationSettings={() => { setNotificationSettingsRequest(value => value + 1); commitView("settings"); }}
              onOpenMobileMenu={() => {
              window.scrollTo({ top: 0, left: 0, behavior: "instant" });
              setMobileMenuOpenRequest(request => request + 1);
            }} />}
            {extraActivity.draft && currentView !== (extraActivity.draft.module === "interpretation" ? "interpretation" : "extra-activities") && <p className="warning-banner" role="status">{extraActivity.draft.module === "interpretation" ? "Sessão de Interpretação em andamento." : t("extras.activeNotice")} <button type="button" className="secondary-button" onClick={() => { closeTraining(); setSelected(null); setCurrentView(extraActivity.draft?.module === "interpretation" ? "interpretation" : "extra-activities"); }}>{t("extras.open")}</button></p>}
            {currentView === "extra-activities" && <ExtraActivities language={language} state={extraActivity} />}
            {currentView === "would-you-rather" && <WouldYouRather onRecord={recordPractice} key={`${sourceLanguage}-${language}`} language={language} sourceLanguage={sourceLanguage} onStudyState={reportStudy} deepLinkId={incomingDeepLink.current?.module === "wrg" ? incomingDeepLink.current.id : undefined} />}
            {currentView === "brain-learning" && <BrainLearningPage />}
            {currentView === "recording-studio" && authorMode && <RecordingStudio initial={recording} />}
            {currentView === "first-steps" && <FirstStepsPage language={language} sourceLanguage={sourceLanguage} />}
            {currentView === "video-studio" && authorMode && <IndependentVideoStudio />}
            {currentView === "small-talk" && <SmallTalkPage onRecord={recordPractice} onStudyState={reportStudy} onWalkingChange={setWalkingActive} language={language} sourceLanguage={sourceLanguage} deepLink={incomingDeepLink.current?.module === "small-talk" ? incomingDeepLink.current : undefined} />}
            {currentView === "youtube-shadowing" && <YouTubeShadowing language={language} />}
            {currentView === "youtube-listening" && <YouTubeListening language={language} />}
            {currentView === "shadowing" && <StoryShadowing key={`${sourceLanguage}-${language}`} language={language} onStudyState={reportStudy} onMenu={() => setCurrentView("hashmap")} />}

        {loading && currentView !== "shadowing" && currentView !== "youtube-shadowing" && currentView !== "youtube-listening" && currentView !== "small-talk" && currentView !== "brain-learning" && currentView !== "video-studio" && currentView !== "recording-studio" && currentView !== "first-steps" && currentView !== "would-you-rather" && currentView !== "study-dashboard" && currentView !== "extra-activities" && currentView !== "settings" && currentView !== "donation" && (
          <div className="status-card">
            <div className="spinner" />
            <p>{t("app.loadingMentalHashmap")}</p>
          </div>
        )}

        {!loading && error && !data && currentView !== "shadowing" && currentView !== "small-talk" && currentView !== "brain-learning" && currentView !== "first-steps" && currentView !== "would-you-rather" && currentView !== "study-dashboard" && currentView !== "extra-activities" && currentView !== "settings" && currentView !== "donation" && (
          <div className="status-card error-card">
            <h2>{t("app.couldNotLoadMentalHashmap")}</h2>
            <p>{error}</p>
            <button
              className="primary-button"
              type="button"
              onClick={retry}
              disabled={retrying}
            >
              {retrying ? t("app.tryingAgain") : t("app.tryAgain")}
            </button>
          </div>
        )}

            {!loading && data && currentView === "hashmap" && !trainingMode && (
              <>
                {source === "cache" && (
              <div className="warning-banner">
                
                {t("app.couldNotAccessTheExternalSourceShowingTheLatestVersion")}
                <button
                  type="button"
                  onClick={retry}
                  disabled={retrying}
                >
                  {retrying ? t("app.updating") : t("app.checkForUpdates")}
                </button>
              </div>
            )}

            <SearchPanel
              mobileCollapsed={!filtersVisible}
              sourceLanguage={sourceLanguage}
              language={language}
              mentalSearch={mentalSearch}
              exactSearch={exactSearch}
              englishSearch={englishSearch}
              categorySearch={categorySearch}
              englishLevelSearch={englishLevelSearch}
              hqImageFilter={hqImageFilter}
              chunkFilter={chunkFilter}
              isAuthor={authorMode}
              youtubeVideoFilter={youtubeVideoFilter}
              youtubeShortFilter={youtubeShortFilter}
              availableTags={availableTags}
              selectedTags={selectedTags}
              onMentalSearchChange={setMentalSearch}
              onExactSearchChange={setExactSearch}
              onEnglishSearchChange={setEnglishSearch}
              onCategorySearchChange={setCategorySearch}
              onEnglishLevelSearchChange={setEnglishLevelSearch}
              onHqImageFilterChange={setHqImageFilter}
              onChunkFilterChange={setChunkFilter}
              onYoutubeVideoFilterChange={setYoutubeVideoFilter}
              onYoutubeShortFilterChange={setYoutubeShortFilter}
              onTagsChange={setSelectedTags}
              onClear={clearFilters}
            />

            <section ref={resultsRef} className="results-header hashmap-results-header">
              <div>
                <p className="eyebrow">{t("app.results")}</p>
                <h2 aria-live="polite" aria-atomic="true">
                  {filteredItems.length > INTENTION_PAGE_SIZE
                    ? t("hashmap.showingResults", { shown: visibleItems.length, count: filteredItems.length })
                    : t("hashmap.results", { count: filteredItems.length })}
                </h2>
              </div>

              <div className="hashmap-results-actions">
                <p>{t("hashmap.totalAvailable", { count: data.mentalMap.length })}</p>
                {authorMode && (
                  <div className="hashmap-collection-control">
                    <button type="button" className="secondary-button hashmap-collection-button"
                      onClick={() => { void copyFilteredCollection(); }}
                      disabled={filteredItems.length === 0 || collectionCopyStatus === "copying"}
                      title={`Copiar coleção com ${filteredItems.length} intenção(ões) completas`}
                      aria-label={`Copiar coleção filtrada com ${filteredItems.length} intenções completas`}>
                      <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24"
                        fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="4" y="4" width="11" height="11" rx="2" />
                        <path d="M9 19h9a2 2 0 0 0 2-2V8" />
                        <path d="M8 8h3m-1.5-1.5v3" />
                      </svg>
                      <span>{collectionCopyStatus === "copying" ? "Copiando..." : "Coleção"}</span>
                    </button>
                    {collectionCopyStatus === "success" && (
                      <span className="hashmap-collection-feedback" role="status">
                        {filteredItems.length} intenção(ões) completas copiadas!
                      </span>
                    )}
                    {collectionCopyStatus === "error" && (
                      <span className="hashmap-collection-feedback hashmap-collection-feedback--error" role="alert">
                        Não foi possível copiar a coleção. Tente novamente.
                      </span>
                    )}
                  </div>
                )}
              </div>
            </section>

                <IntentionList
                  items={visibleItems}
                  filters={{ englishLevelSearch, categorySearch, selectedTags,
                    onLevelToggle: level => setEnglishLevelSearch(current => normalizeText(current) === normalizeText(level) ? "" : level),
                    onCategoryToggle: category => setCategorySearch(current => normalizeText(current) === normalizeText(category) ? "" : category),
                    onTagToggle: tag => setSelectedTags(current => current.some(value => normalizeText(value) === normalizeText(tag))
                      ? current.filter(value => normalizeText(value) !== normalizeText(tag)) : [...current, tag])
                  }}
                  favorites={favorites}
                  onToggleFavorite={(id, type) => toggleFavorite(id, language, type)}
                  sourceLanguage={sourceLanguage}
                  language={language}
                  onSelect={setSelected}
                />
                {nextBatchSize > 0 && (
                  <div style={{ display: "flex", justifyContent: "center", marginBlock: "1.5rem" }}>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setExpandedResults({
                        items: filteredItems,
                        limit: visibleItems.length + nextBatchSize
                      })}
                    >
                      {t("hashmap.showMoreResults", { count: nextBatchSize })}
                    </button>
                  </div>
                )}
              </>
            )}

            {!loading && data && currentView === "exercises" && !trainingMode && (
              <ExercisePanel
                intentions={data.mentalMap}
                onStartTraining={startTraining}
              />
            )}

            {favoriteStorageError && <p role="alert">{t("favorites.storageError")}</p>}
            {!loading && data && (currentView === "chunk-flashcards" || currentView === "favorite-chunks") && (
              <div style={{ display: trainingMode ? "none" : undefined }}>
                <ChunkFlashcards
                  onStudyState={reportStudy}
                  sourceLanguage={sourceLanguage}
                  key={`${sourceLanguage}-${language}-${currentView}`}
                  mode={currentView === "favorite-chunks" ? "favorites" : "all"}
                  favorites={favorites}
                  onToggleFavorite={(id, type) => toggleFavorite(id, language, type)}
                  onBackToAll={() => setCurrentView("chunk-flashcards")}
                  language={language}
                  onWalkingChange={setWalkingActive}
                  intentions={data.mentalMap}
                  deepLinkId={incomingDeepLink.current?.module === "chunk" ? incomingDeepLink.current.id : undefined}
                  onShowDetails={setSelected}
                  onBasicTraining={(item) => startTraining(item, "basic")}
                  onAdvancedTraining={(item) => startTraining(item, "advanced")}
                />
              </div>
            )}

            {!loading && data && currentView === "memory-flashcards" && (
              <div style={{ display: trainingMode ? "none" : undefined }}>
                <MemoryFlashcards onStudyState={reportStudy} key={sourceLanguage + "-" + language}
                  favorites={favorites}
                  onToggleFavorite={(id, type) => toggleFavorite(id, language, type)}
                  intentions={data.mentalMap} language={language} sourceLanguage={sourceLanguage}
                  onShowDetails={setSelected}
                  onBasicTraining={item => startTraining(item, "basic")}
                  onAdvancedTraining={item => startTraining(item, "advanced")} />
              </div>
            )}

            {!loading && data && currentView === "daily-phrases" && !trainingMode && (
              <DailyPhrases intentions={data.mentalMap} language={language} sourceLanguage={sourceLanguage} onStudyState={reportStudy} onShowDetails={setSelected} />
            )}

            {currentView === "personal-flashcards" && !trainingMode && (
              <PersonalFlashcards key={`${sourceLanguage}-${language}`}
                sourceLanguage={sourceLanguage} targetLanguage={language} />
            )}

            {!loading && currentView === "speaking-game" && !trainingMode && (
              <SpeakingGame onStudyState={reportStudy} key={`${sourceLanguage}-${language}`} language={language} sourceLanguage={sourceLanguage} />
            )}

            {currentView === "interpretation" &&
              !trainingMode && (
                <InterpretationPanel
                  onStudyState={reportInterpretation}
                  language={language}
                  sourceLanguage={sourceLanguage}
                  intentions={data?.mentalMap ?? []}
                  deepLink={incomingDeepLink.current?.module === "interpretation" ? incomingDeepLink.current : undefined}
                  onSelectIntention={setSelected}
                />
              )}
            {!loading && data && currentView === "free-writing" && !trainingMode && (
              <BasicTraining
                key={`${sourceLanguage}-${language}`}
                catalog={data.mentalMap}
                onStudyState={reportStudy}
                sourceLanguage={sourceLanguage}
                language={language}
                onBack={() => setCurrentView("hashmap")}
              />
            )}
            {!loading &&
              data &&
              trainingMode === "basic" &&
              trainingIntention && (
                <BasicTraining
                  catalog={data.mentalMap}
                  onStudyState={reportTraining}
                  sourceLanguage={sourceLanguage}
                  language={language}
                  intention={trainingIntention}
                  onBack={closeTraining}
                />
              )}

            {!loading &&
              data &&
              trainingMode === "advanced" &&
              trainingIntention && (
                <AdvancedTraining
                  catalog={data.mentalMap}
                  onStudyState={reportTraining}
                  language={language}
                  intention={trainingIntention}
                  onBack={closeTraining}
                />
              )}

            {!loading &&
              data &&
              trainingMode === "review" &&
              trainingIntention && (
                <ReviewTraining
                  onStudyState={reportTraining}
                  language={language}
                  intention={trainingIntention}
                  onBack={closeTraining}
                />
              )}
            {currentView !== "donation" && <DonationFooter config={donationConfig} onDonate={openDonationPage} />}
          </div>
        </div>
      </div>

      {deepLinkNotice && <div role="status" className="warning-banner">{deepLinkNotice}</div>}
      <IntentionDetails
        donationConfig={donationConfig}
        onDonate={openDonationPage}
        favorites={favorites}
        onToggleFavorite={(id, type) => toggleFavorite(id, language, type)}
        sourceLanguage={sourceLanguage}
        language={language}
        item={
          (
            currentView === "hashmap" ||
            currentView === "chunk-flashcards" ||
            currentView === "favorite-chunks" ||
            currentView === "memory-flashcards" ||
            currentView === "daily-phrases" ||
            currentView === "interpretation"
          ) &&
          !trainingMode
            ? selected
            : null
        }
        allItems={data?.mentalMap ?? []}
        onClose={() => setSelected(null)}
        onSelectRelated={setSelected}
        onBasicTraining={(item) => startTraining(item, "basic")}
        onAdvancedTraining={(item) => startTraining(item, "advanced")}
        onReviewTraining={(item) => startTraining(item, "review")}
      />
      <div id="app-floating-controls" className={`mobile-floating-controls${floatingControlsHidden ? " floating-controls-scrolling" : ""}`}>
        {currentView === "hashmap" && !loading && data && !trainingMode &&
          Boolean(englishLevelSearch || categorySearch || selectedTags.length) && (
          <button type="button" className="hashmap-clear-card-filters"
            aria-label={t("filters.clearLevelCategoryTags")} title={t("filters.clearLevelCategoryTags")}
            onClick={() => {
              setEnglishLevelSearch("");
              setCategorySearch("");
              setSelectedTags([]);
              document.querySelector<HTMLButtonElement>("#app-floating-controls .hashmap-filter-toggle")?.focus({ preventScroll: true });
            }}>
            <svg aria-hidden="true" focusable="false" width="24" height="24" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 3H4l6 7v9l4 2v-8M16 15l5 5m0-5-5 5" />
            </svg>
          </button>
        )}
        {currentView === "hashmap" && !loading && data && !trainingMode && (
          <button type="button" className="hashmap-filter-toggle"
            aria-label={t(filtersVisible ? "navigation.hideFilters" : "navigation.showFilters")}
            title={t(filtersVisible ? "navigation.hideFilters" : "navigation.showFilters")}
            aria-expanded={filtersVisible}
            aria-controls="hashmap-search-filters"
            onClick={() => {
              setFiltersVisible(visible => !visible);
              setFilterScrollRequest(request => request + 1);
            }}>
            <svg aria-hidden="true" focusable="false" width="24" height="24" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m16 16 5 5" />
            </svg>
          </button>
        )}
        <ScrollToTopButton />
      </div>
      <DesktopScrollToTopButton active={currentView === "hashmap" && !selected && !trainingMode && !loading && !!data} />
    </main>
  );
}

export default App;
