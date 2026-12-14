import { StudyCollapseToggle } from "./StudyCollapseToggle";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { StudyData } from "./studyStorage";
import type { StudyFilters } from "./studyStats";
import { averageStudySecondsOnActiveDays, studyEntries, previousDay, currentWeekStart } from "./studyStats";
import { localDay } from "./studyTrackingService";

/** Read-only averages per day with study activity. */
export function StudyAverageOverview({ data, now, language, hideZeroData = false, allSectionsExpanded }: { data: StudyData; now: Date; language: StudyFilters["language"]; hideZeroData?: boolean; allSectionsExpanded?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  useEffect(() => { if (allSectionsExpanded !== undefined) setOpen(allSectionsExpanded); }, [allSectionsExpanded]);
  const values = useMemo(() => {
    const today = localDay(now);
    const monday = currentWeekStart(today);
    const month = `${today.slice(0, 7)}-01`;
    const entries = studyEntries(data).filter(entry => entry.date <= today && (language === "all" || entry.language === language));
    const first = entries.reduce((earliest, entry) => entry.date < earliest ? entry.date : earliest, today);
    const average = (from: string) => averageStudySecondsOnActiveDays(entries, from, today);
    return [
      ["thisWeek", average(monday)],
      ["last7Days", average(previousDay(today, -6))],
      ["thisMonth", average(month)],
      ["last90Days", average(previousDay(today, -89))],
      ["allTime", average(first)],
    ] as const;
  }, [data, now, language]);

  const duration = (seconds: number) => {
    const minutes = Math.round(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const remaining = minutes % 60;
    if (!hours && !remaining) return t("study.zeroDuration");
    return [
      hours ? t("study.durationHours", { count: hours }) : "",
      remaining ? t("study.durationMinutes", { count: remaining }) : "",
    ].filter(Boolean).join(" ");
  };

  return <section className="study-panel bej-study-average" aria-labelledby="bej-study-average-title">
    <StudyCollapseToggle expanded={open} onToggle={() => setOpen(v => !v)} title={t("studyAverages.title")}><h3 id="bej-study-average-title">{t("studyAverages.title")}</h3></StudyCollapseToggle>
    {open && <>
    <div className="bej-study-average-rows">
      {values.filter(([, seconds]) => !hideZeroData || Math.round(seconds / 60) > 0).map(([key, seconds]) => <div className="bej-study-average-row" key={key}>
        <span>{t(`studyAverages.${key}`)}</span>
        <strong>{duration(seconds)}</strong>
      </div>)}
    </div>
    <p className="study-note">{t("studyAverages.note")}</p>
    </>}
  </section>;
}
