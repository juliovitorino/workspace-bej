import { monthlyOverview, parseMonthlyPeriod, type MonthlyPeriod } from "./monthlyPeriod";
import { StudyCollapseToggle } from "./StudyCollapseToggle";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { StudentLanguage } from "../../config/languages";
import { STUDY_MODULES, EXTRA_CATEGORIES, OTHER_STUDY_SUBCATEGORIES, type StudyData, type StudyModule } from "./studyStorage";
import { studyEntries, type StudyEntry } from "./studyStats";
import { EXTRA_MODULE_PREFIX, OTHER_SUBCATEGORY_MODULE_PREFIX } from "./studyModuleChart";

/** Extra activities remain stored under their original module; the filter is visual only. */
export type MonthlyModuleSelection = StudyModule | "all" | `extra-category:${typeof EXTRA_CATEGORIES[number]}` | `extra-other-subcategory:${typeof OTHER_STUDY_SUBCATEGORIES[number]}`;
export function matchesMonthlyModule(entry: StudyEntry, selection: MonthlyModuleSelection): boolean {
  if (selection === "all") return false;
  if (selection.startsWith(OTHER_SUBCATEGORY_MODULE_PREFIX)) return entry.module === "extra-activities" && entry.category === "other" && (entry.subcategory ?? "misc") === selection.slice(OTHER_SUBCATEGORY_MODULE_PREFIX.length);
  if (selection.startsWith(EXTRA_MODULE_PREFIX)) return entry.module === "extra-activities" && entry.category === selection.slice(EXTRA_MODULE_PREFIX.length);
  return entry.module === selection;
}


const compactTime = (seconds: number) => {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (!hours && !minutes) return seconds > 0 ? "<1min" : "";
  if (!hours) return `${minutes}min`;
  if (!minutes) return `${hours}h`;
  return `${hours}h ${minutes}m`;
};

const periodKey = "bej.dashboard.monthlyPeriod";
function savedPeriod(): MonthlyPeriod {
  try { return parseMonthlyPeriod(localStorage.getItem(periodKey)); }
  catch { return "12"; }
}
export function StudyMonthlyOverview({ data, now, language, allSectionsExpanded, moduleLabel }: { data: StudyData; now: Date; language: StudentLanguage | "all"; allSectionsExpanded?: boolean; moduleLabel: (module: string) => string }) {
  const { t, i18n } = useTranslation();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const [selection, setSelection] = useState(savedPeriod);
  const chart = useRef<HTMLDivElement>(null);
  const [selectedModule, setSelectedModule] = useState<MonthlyModuleSelection>("all");
  const [open, setOpen] = useState(true);
  const previousAllSectionsExpanded = useRef(allSectionsExpanded);
  useEffect(() => {
    if (allSectionsExpanded !== undefined && allSectionsExpanded !== previousAllSectionsExpanded.current) {
      setOpen(allSectionsExpanded);
    }
    previousAllSectionsExpanded.current = allSectionsExpanded;
  }, [allSectionsExpanded]);
  const entries = useMemo(() => studyEntries(data).filter(entry => language === "all" || entry.language === language), [data, language]);
  const { months, period, hasPrevious, crossesYear } = useMemo(() =>
    monthlyOverview(entries, currentYear, currentMonth, selection, entry => matchesMonthlyModule(entry, selectedModule)),
    [entries, currentYear, currentMonth, selection, selectedModule]);
  const lastMonth = months.at(-1)?.key;
  useEffect(() => {
    if (chart.current) chart.current.scrollLeft = chart.current.scrollWidth;
  }, [open, period, lastMonth, selectedModule, language]);
  function changePeriod(value: string) {
    const next = parseMonthlyPeriod(value);
    setSelection(next);
    try { localStorage.setItem(periodKey, next); } catch { /* Keep in-memory preference. */ }
  }
  const comparing = selectedModule !== "all";
  const selectedLabel = selectedModule.startsWith(EXTRA_MODULE_PREFIX) || selectedModule.startsWith(OTHER_SUBCATEGORY_MODULE_PREFIX) ? `Extras — ${moduleLabel(selectedModule)}` : moduleLabel(selectedModule);
  // Both bars use the same scale; the module bar is part of the total, not additional study time.
  const max = Math.max(1, ...months.map(item => item.seconds));
  const total = months.reduce((sum, item) => sum + item.seconds, 0);
  const moduleTotal = months.reduce((sum, item) => sum + item.moduleSeconds, 0);
  const monthName = (year: number, month: number) => new Date(Date.UTC(year, month, 1)).toLocaleDateString(i18n.language, { month: "short", timeZone: "UTC" }).replace(".", "") + (crossesYear ? "/" + String(year).slice(-2) : "");
  return <section className="study-panel bej-monthly-overview" aria-labelledby="bej-monthly-title">
    <StudyCollapseToggle expanded={open} onToggle={() => setOpen(v => !v)} title={t("bejOverview.monthlyStudyTime")}><h3 id="bej-monthly-title">{t("bejOverview.monthlyStudyTime")}</h3></StudyCollapseToggle>
    {open && <>
    <div className="bej-monthly-heading">
      <div><p>{t("bejOverview.monthlyDescription")}</p></div>
      <div className="bej-monthly-filters">
        <label className="bej-monthly-module">{t("study.module")}
          <select value={selectedModule} onChange={event => setSelectedModule(event.target.value as MonthlyModuleSelection)}>
            <option value="all">{t("study.allModules")}</option>
            {STUDY_MODULES.filter(module => module !== "extra-activities").map(module => <option key={module} value={module}>{moduleLabel(module)}</option>)}
            {EXTRA_CATEGORIES.filter(category => category !== "other").map(category => {
              const key = `${EXTRA_MODULE_PREFIX}${category}`;
              return <option key={key} value={key}>Extras — {moduleLabel(key)}</option>;
            })}
            {OTHER_STUDY_SUBCATEGORIES.map(subcategory => {
              const key = `${OTHER_SUBCATEGORY_MODULE_PREFIX}${subcategory}`;
              return <option key={key} value={key}>Extras — {moduleLabel(key)}</option>;
            })}
          </select>
        </label>
        <label className="bej-monthly-period">{t("bejOverview.period")}
          <select value={period} onChange={event => changePeriod(event.target.value)}>
            <option value="current">{t("bejOverview.currentYear")} ({currentYear})</option>
            {hasPrevious && <option value="previous">{t("bejOverview.previousYear")} ({currentYear - 1})</option>}
            {["3", "6", "12"].map(count => <option key={count} value={count}>-{count} M</option>)}
          </select>
        </label>
      </div>
    </div>
    <div className="bej-monthly-total"><span>{t("bejOverview.periodTotal")}</span><strong>{compactTime(total) || "0min"}</strong></div>
    {comparing && <div className="bej-monthly-module-total"><span>{selectedLabel} · {t("bejOverview.periodTotal")}</span><strong>{compactTime(moduleTotal) || "0min"}</strong></div>}
    {comparing && <div className="bej-monthly-legend" aria-label={t("bejOverview.monthlyStudyTime")}>
      <span><i className="bej-monthly-legend-total" aria-hidden="true" />{t("bejOverview.allStudyTime")}</span>
      <span><i className="bej-monthly-legend-module" aria-hidden="true" />{selectedLabel}</span>
    </div>}
    {months.length ? <div ref={chart} className={`bej-month-bars${comparing ? " bej-month-bars-comparison" : ""}`} role="list" aria-label={t("bejOverview.monthlyStudyTime")}>
      {months.map(({ key, year, month, seconds, moduleSeconds }) => <div className="bej-month-column" key={key} role="listitem" aria-label={`${monthName(year, month)}: ${compactTime(seconds)}${comparing ? `; ${selectedLabel}: ${compactTime(moduleSeconds) || "0min"}` : ""}`}>
        {comparing ? <>
          <div className="bej-month-paired-values"><span>{compactTime(seconds)}</span><span>{compactTime(moduleSeconds) || "0min"}</span></div>
          <div className="bej-month-bar-space bej-month-bar-pair">
            <div className="bej-month-bar-fill" style={{ height: `${Math.max(3, seconds / max * 100)}%` }} title={`${t("bejOverview.allStudyTime")}: ${compactTime(seconds)}`} />
            <div className="bej-month-bar-fill bej-month-bar-module" style={{ height: `${moduleSeconds > 0 ? Math.max(3, moduleSeconds / max * 100) : 0}%` }} title={`${selectedLabel}: ${compactTime(moduleSeconds) || "0min"}`} />
          </div>
        </> : <>
          <div className="bej-month-value">{compactTime(seconds)}</div>
          <div className="bej-month-bar-space"><div className="bej-month-bar-fill" style={{ height: `${Math.max(3, seconds / max * 100)}%` }} /></div>
        </>}
        <span className="bej-month-name">{monthName(year, month)}</span>
      </div>)}
    </div> : <p className="bej-monthly-empty">{t("bejOverview.emptyPeriod")}</p>}
    </>}
  </section>;
}
