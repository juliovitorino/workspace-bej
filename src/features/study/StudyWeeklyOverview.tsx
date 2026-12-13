import { useMemo, useRef, useState, type CSSProperties } from "react";
import type { StudentLanguage } from "../../config/languages";
import { useTranslation } from "react-i18next";
import { EXTRA_CATEGORIES, STUDY_MODULES, type ExtraCategory, type StudyData, type StudyModule } from "./studyStorage";
import { STUDY_MODULE_COLORS, STUDY_MODULE_ICONS } from "./studyModuleColors";
import { currentWeekStart, previousDay, studyEntriesForLanguage } from "./studyStats";
import { localDay } from "./studyTrackingService";
import { useEffect } from "react";
import { celebrateAchievement } from "../../utils/achievements";

type WeekSelection = { kind: "category"; key: ExtraCategory } | { kind: "module"; key: StudyModule };

/** Read-only dashboard projection. Uses the same >=60s qualification as studyStats.streak. */
export function StudyWeeklyOverview({ data, language, now, hideZeroData = false, moduleLabel }: { data: StudyData; language: StudentLanguage | "all"; now: Date; hideZeroData?: boolean; moduleLabel: (module: StudyModule) => string }) {
  const { t, i18n } = useTranslation();
  const [selected, setSelected] = useState<WeekSelection | null>(null);
  const [streakExpanded, setStreakExpanded] = useState(false);
  // Keep the exact clicked card as the return destination, without relying on fixed IDs.
  const selectedCardRef = useRef<HTMLButtonElement | null>(null);
  const scrollBehavior = (): ScrollBehavior => window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
  const selectAndScroll = (selection: WeekSelection, card: HTMLButtonElement) => {
    const alreadySelected = selected?.kind === selection.kind && selected.key === selection.key;
    selectedCardRef.current = alreadySelected ? null : card;
    setSelected(alreadySelected ? null : selection);
    document.getElementById("bej-week-time-title")?.scrollIntoView({
      behavior: scrollBehavior(),
      block: "start"
    });
  };
  const returnToSelectedCard = () => {
    const card = selectedCardRef.current;
    if (!card?.isConnected) return;
    card.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
    // Restore keyboard orientation without cancelling the smooth scroll.
    card.focus({ preventScroll: true });
  };
  const week = useMemo(() => {
    const today = localDay(now);
    const monday = currentWeekStart(today);
    const days = Array.from({ length: 7 }, (_, i) => previousDay(monday, i));
    const entries = studyEntriesForLanguage(data, language);
    const byDay = new Map<string, number>();
    const byCategoryDay = new Map<ExtraCategory, Map<string, number>>(
      EXTRA_CATEGORIES.map(category => [category, new Map<string, number>()])
    );
    const byModuleDay = new Map<StudyModule, Map<string, number>>(
      STUDY_MODULES.filter(module => module !== "extra-activities").map(module => [module, new Map<string, number>()])
    );
    for (const entry of entries) if (entry.seconds > 0 && entry.date <= today) {
      byDay.set(entry.date, (byDay.get(entry.date) ?? 0) + entry.seconds);
      const moduleDay = byModuleDay.get(entry.module as StudyModule);
      if (moduleDay) moduleDay.set(entry.date, (moduleDay.get(entry.date) ?? 0) + entry.seconds);
      if (entry.module === "extra-activities" && entry.category && byCategoryDay.has(entry.category)) {
        const daily = byCategoryDay.get(entry.category)!;
        daily.set(entry.date, (daily.get(entry.date) ?? 0) + entry.seconds);
      }
    }
    let streak = 0;
    let cursor = (byDay.get(today) ?? 0) >= 60 ? today : previousDay(today, -1);
    // This card represents the current week: do not include days from a prior week.
    while (cursor >= monday && (byDay.get(cursor) ?? 0) >= 60) { streak++; cursor = previousDay(cursor, -1); }
    const categories = EXTRA_CATEGORIES.map(category => ({
      category,
      days: new Set(entries.filter(e => e.module === "extra-activities" && e.category === category && e.seconds > 0 && e.date >= monday && e.date <= today).map(e => e.date)).size
    }));
    const modules = STUDY_MODULES.filter(module => module !== "extra-activities").map(module => ({
      module,
      days: days.filter(day => (byModuleDay.get(module)?.get(day) ?? 0) > 0).length
    }));
    return { today, days, byDay, byCategoryDay, byModuleDay, streak, categories, modules };
  }, [data, language, now]);
  // A streak can cross Sundays: the celebration uses calendar days, not only the
  // seven columns in the current-week card.
  const hasSevenDayStreak = useMemo(() => {
    const totals = new Map<string, number>();
    for (const entry of studyEntriesForLanguage(data, language)) {
      if (entry.seconds > 0) totals.set(entry.date, (totals.get(entry.date) ?? 0) + entry.seconds);
    }
    const today = localDay(now);
    let cursor = (totals.get(today) ?? 0) >= 60 ? today : previousDay(today, -1);
    for (let i = 0; i < 7; i++) {
      if ((totals.get(cursor) ?? 0) < 60) return false;
      cursor = previousDay(cursor, -1);
    }
    return true;
  }, [data, language, now]);
  useEffect(() => {
    if (hasSevenDayStreak) celebrateAchievement("days-streak-7", "7 dias consecutivos!", "Você estudou por 7 dias seguidos. Keep going!");
  }, [hasSevenDayStreak]);
  const fmt = (day: string, options: Intl.DateTimeFormatOptions) => new Date(day + "T12:00:00").toLocaleDateString(i18n.language, options);
  const time = (seconds: number) => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (!hours && !minutes) return "0min";
    if (!hours) return `${minutes}min`;
    if (!minutes) return `${hours}h`;
    return `${hours}h ${minutes}min`;
  };
  // Compact labels prevent overlaps between the seven bars.
  const barTime = (seconds: number) => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (!hours && !minutes) return "";
    if (!hours) return `${minutes}min`;
    if (!minutes) return `${hours}h`;
    return `${hours}h ${minutes}m`;
  };
  const chartByDay = selected?.kind === "category" ? week.byCategoryDay.get(selected.key) ?? new Map<string, number>()
    : selected?.kind === "module" ? week.byModuleDay.get(selected.key) ?? new Map<string, number>() : week.byDay;
  const selectedLabel = selected?.kind === "category" ? t(`extras.categories.${selected.key}`)
    : selected?.kind === "module" ? moduleLabel(selected.key) : "";
  const selectedModuleColor = selected?.kind === "module" ? STUDY_MODULE_COLORS[selected.key] : undefined;
  const weekTotal = week.days.reduce((sum, day) => sum + (chartByDay.get(day) ?? 0), 0);
  const studiedDays = week.days.filter(day => (chartByDay.get(day) ?? 0) > 0).length;
  const dailyAverage = studiedDays > 0 ? weekTotal / studiedDays : 0;
  const max = Math.max(60, ...week.days.map(day => chartByDay.get(day) ?? 0));
  const averageHeight = `${dailyAverage / max * 100}%`;
  const categoryIcons: Record<string, string> = { conversation: "💬", reading: "📖", writing: "✏️", "active-listening": "🎧", "private-class": "🎓", other: "✨" };
  return <div className="bej-overview-grid">
    <section className="study-panel bej-streak-card" aria-labelledby="bej-streak-title">
      <div className="bej-card-heading"><div><h3 id="bej-streak-title"><span aria-hidden="true">🔥</span> Days Streak</h3><p>{t("bejOverview.currentWeek")} · {fmt(week.days[0], { day: "numeric", month: "short" })} – {fmt(week.days[6], { day: "numeric", month: "short", year: "numeric" })}</p></div><div className="bej-streak-value"><strong>{week.streak}</strong><span>{t("bejOverview.consecutiveDays")}</span></div><button type="button" className="bej-streak-toggle" aria-expanded={streakExpanded} aria-controls="bej-streak-details" aria-label={streakExpanded ? "Recolher Days Streak" : "Expandir Days Streak"} title={streakExpanded ? "Recolher Days Streak" : "Expandir Days Streak"} onClick={() => setStreakExpanded(value => !value)}><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={streakExpanded ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} /></svg></button></div>
      <div className="bej-week-days" role="list" aria-label={t("bejOverview.weeklyActivity")}>
        {week.days.map(day => { const seconds = week.byDay.get(day) ?? 0; const active = seconds >= 60; const future = day > week.today; const todayInProgress = day === week.today; return <div className="bej-week-day" key={day} role="listitem" aria-label={`${fmt(day, { weekday: "long", day: "numeric", month: "long" })}: ${future ? t("bejOverview.future") : todayInProgress ? `${t("bejOverview.inProgress")}${seconds > 0 ? ` · ${time(seconds)}` : ""}` : active ? time(seconds) : t("bejOverview.noStudy")}`}><span className="bej-week-day-name">{fmt(day, { weekday: "short" }).replace(".", "").slice(0, 3)}</span><span className="bej-week-day-number">{Number(day.slice(-2))}</span><span className={`bej-week-day-box${active && !todayInProgress ? " is-active" : ""}${todayInProgress ? " is-in-progress" : ""}`}>{todayInProgress ? "◷" : active ? "✓" : "—"}</span></div>; })}
      </div>
      <div id="bej-streak-details" hidden={!streakExpanded}>
      <div className="bej-streak-bottom"><h4>{t("bejOverview.weeklyExtra")}</h4><div className="bej-category-mini-grid">{week.categories.filter(({ days }) => !hideZeroData || days > 0).sort((a, b) => b.days - a.days).map(({ category, days }) => <button type="button" className={`bej-category-mini bej-category-${category}${days === 0 ? " is-zero-study" : ""}${selected?.kind === "category" && selected.key === category ? " is-selected" : ""}`} key={category} aria-pressed={selected?.kind === "category" && selected.key === category} aria-label={`${t(`extras.categories.${category}`)}: ${days} / 7 ${t("bejOverview.days")}`} onClick={event => selectAndScroll({ kind: "category", key: category }, event.currentTarget)}><div className="bej-category-mini-label"><span className="bej-category-icon" aria-hidden="true">{categoryIcons[category]}</span><span>{t(`extras.categories.${category}`)}</span></div><strong>{days} / 7 {t("bejOverview.days")}</strong><div className="bej-mini-track"><span style={{ width: `${days / 7 * 100}%` }} /></div></button>)}</div></div>
      <div className="bej-streak-bottom bej-streak-modules">
        <h4>{t("study.byModule")}</h4>
        <div className="bej-category-mini-grid bej-module-mini-grid">
          {week.modules.filter(({ days }) => !hideZeroData || days > 0).sort((a, b) => b.days - a.days).map(({ module, days }) => {
            const label = moduleLabel(module);
            const isSelected = selected?.kind === "module" && selected.key === module;
            return <button type="button" key={module}
              className={`bej-category-mini bej-module-mini${isSelected ? " is-selected" : ""}`}
              style={{ "--category-color": STUDY_MODULE_COLORS[module] ?? "#438cf5" } as CSSProperties}
              aria-pressed={isSelected}
              aria-label={`${label}: ${days} / 7 ${t("bejOverview.days")}`}
              onClick={event => selectAndScroll({ kind: "module", key: module }, event.currentTarget)}>
              <div className="bej-category-mini-label">
                <span className="bej-category-icon" aria-hidden="true">{STUDY_MODULE_ICONS[module] ?? "📘"}</span>
                <span>{label}</span>
              </div>
              <strong>{days} / 7 {t("bejOverview.days")}</strong>
              <div className="bej-mini-track"><span style={{ width: `${days / 7 * 100}%` }} /></div>
            </button>;
          })}
        </div>
      </div>
      </div>
    </section>
    <section className="study-panel bej-week-time" aria-labelledby="bej-week-time-title"><div className="bej-card-heading"><div><h3 id="bej-week-time-title"><span aria-hidden="true">◷</span> {t("bejOverview.studyTime")}</h3><p>{t("bejOverview.currentWeek")}{selected ? ` · ${selectedLabel}` : ""}</p></div>
      {selected && <button type="button" className="bej-week-return-button" onClick={returnToSelectedCard}
        aria-label={`Voltar ao card ${selectedLabel} no Days Streak`}
        title={`Voltar para ${selectedLabel}`}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m12 19 0-14" /><path d="m5 12 7-7 7 7" />
        </svg>
      </button>}
      </div><div className="bej-week-total">{time(weekTotal)}</div>
      <div className="bej-week-average" role="status" aria-label={`Média diária: ${time(Math.round(dailyAverage))}, calculada sobre ${studiedDays} dias estudados`}>
        <span className="bej-week-average-key" aria-hidden="true" />
        <span>Média por dia estudado: <strong>{time(Math.round(dailyAverage))}</strong> <span className="bej-week-average-days">({studiedDays} {studiedDays === 1 ? "dia" : "dias"})</span></span>
      </div>
      <div className={`bej-week-bars${studiedDays > 0 ? " has-average" : ""}`} role="list" aria-label={t("bejOverview.dailyTime")} style={{ "--bej-average-height": averageHeight } as CSSProperties}>
        {week.days.map(day => {
          const seconds = chartByDay.get(day) ?? 0;
          return <div className="bej-week-bar-column" role="listitem" key={day} aria-label={`${fmt(day, { weekday: "long" })}: ${barTime(seconds) || t("bejOverview.noStudy")}`}>
            <div className="bej-week-bar-space">
              <div className={`bej-week-bar-fill${seconds ? " has-study" : ""}${selected?.kind === "category" ? ` bej-week-bar-${selected.key}` : ""}`} style={{ height: `${seconds > 0 ? Math.max(3, seconds / max * 100) : 0}%`, ...(selectedModuleColor ? { background: selectedModuleColor } : {}) }} />
            </div>
            <span>{fmt(day, { weekday: "short" }).replace(".", "").slice(0, 3)}</span>
            <small>{barTime(seconds) || "\u00a0"}</small>
          </div>;
        })}
      </div></section>
  </div>;
}
