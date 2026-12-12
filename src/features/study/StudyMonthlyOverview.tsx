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

/** Read-only yearly projection: never writes to the study store. */
export function StudyMonthlyOverview({ data, now, language, allSectionsExpanded, moduleLabel }: { data: StudyData; now: Date; language: StudentLanguage | "all"; allSectionsExpanded?: boolean; moduleLabel: (module: string) => string }) {
  const { t, i18n } = useTranslation();
  const currentYear = now.getFullYear();
  const [selectedYear, setSelectedYear] = useState(currentYear);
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
  const years = useMemo(() => {
    const available = new Set(entries.map(entry => Number(entry.date.slice(0, 4))));
    available.add(currentYear);
    available.add(selectedYear);
    return [...available].sort((a, b) => b - a);
  }, [entries, currentYear, selectedYear]);
  const months = useMemo(() => {
    const totals = Array.from({ length: 12 }, () => ({ seconds: 0, moduleSeconds: 0 }));
    for (const entry of entries) {
      if (Number(entry.date.slice(0, 4)) !== selectedYear) continue;
      const month = Number(entry.date.slice(5, 7)) - 1;
      if (month < 0 || month > 11) continue;
      totals[month].seconds += entry.seconds;
      if (selectedModule !== "all" && matchesMonthlyModule(entry, selectedModule)) totals[month].moduleSeconds += entry.seconds;
    }
    return totals.map((value, month) => ({ month, ...value })).filter(item => item.seconds > 0);
  }, [entries, selectedYear, selectedModule]);
  const comparing = selectedModule !== "all";
  const selectedLabel = selectedModule.startsWith(EXTRA_MODULE_PREFIX) || selectedModule.startsWith(OTHER_SUBCATEGORY_MODULE_PREFIX) ? `Extras — ${moduleLabel(selectedModule)}` : moduleLabel(selectedModule);
  // Both bars use the same scale; the module bar is part of the total, not additional study time.
  const max = Math.max(1, ...months.map(item => item.seconds));
  const total = months.reduce((sum, item) => sum + item.seconds, 0);
  const moduleTotal = months.reduce((sum, item) => sum + item.moduleSeconds, 0);
  const monthName = (month: number) => new Date(Date.UTC(selectedYear, month, 1)).toLocaleDateString(i18n.language, { month: "short", timeZone: "UTC" }).replace(".", "");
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
        <label className="bej-monthly-year">{t("bejOverview.year")}
          <select value={selectedYear} onChange={event => setSelectedYear(Number(event.target.value))}>
            {years.map(year => <option key={year} value={year}>{year}</option>)}
          </select>
        </label>
      </div>
    </div>
    <div className="bej-monthly-total"><span>{t("bejOverview.yearTotal")}</span><strong>{compactTime(total) || "0min"}</strong></div>
    {comparing && <div className="bej-monthly-module-total"><span>{selectedLabel} · {t("bejOverview.yearTotal")}</span><strong>{compactTime(moduleTotal) || "0min"}</strong></div>}
    {comparing && <div className="bej-monthly-legend" aria-label={t("bejOverview.monthlyStudyTime")}>
      <span><i className="bej-monthly-legend-total" aria-hidden="true" />{t("bejOverview.allStudyTime")}</span>
      <span><i className="bej-monthly-legend-module" aria-hidden="true" />{selectedLabel}</span>
    </div>}
    {months.length ? <div className={`bej-month-bars${comparing ? " bej-month-bars-comparison" : ""}`} role="list" aria-label={t("bejOverview.monthlyStudyTime")}>
      {months.map(({ month, seconds, moduleSeconds }) => <div className="bej-month-column" key={month} role="listitem" aria-label={`${monthName(month)}: ${compactTime(seconds)}${comparing ? `; ${selectedLabel}: ${compactTime(moduleSeconds) || "0min"}` : ""}`}>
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
        <span className="bej-month-name">{monthName(month)}</span>
      </div>)}
    </div> : <p className="bej-monthly-empty">{t("bejOverview.noMonthlyStudy")}</p>}
    </>}
  </section>;
}
