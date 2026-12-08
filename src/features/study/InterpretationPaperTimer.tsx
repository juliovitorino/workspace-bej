import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { StudentLanguage } from "../../config/languages";
import { changeExtraActivity, startExtraActivity } from "./extraActivityService";
import { extraEstimate } from "./extraActivityTime";
import { useExtraActivity } from "./useExtraActivity";
import { studyTracker } from "./studyTrackingService";

function clock(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60]
    .map(value => String(value).padStart(2, "0")).join(":");
}

/** The paper timer uses the durable extra-activity clock, but records time as interpretation. */
export function InterpretationPaperTimer({ language }: { language: StudentLanguage }) {
  const { t } = useTranslation();
  const { draft: activeDraft, available, error: storageError } = useExtraActivity();
  const draft = activeDraft?.module === "interpretation" ? activeDraft : null;
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState("");
  const [savedSeconds, setSavedSeconds] = useState<number | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const recovering = !!draft && (!!draft.recoveryAt || draft.owner !== studyTracker.extraOwner);
  const maximum = draft ? Math.floor(extraEstimate(draft, Math.max(now, Date.parse(draft.updatedAt))).accumulatedMs / 1000) : 0;
  const confirmedValue = Number(confirmed);
  const validConfirmation = /^\d+$/.test(confirmed) && confirmedValue > 0 && confirmedValue <= maximum;

  useEffect(() => {
    if (recovering) setConfirmed(String(maximum));
  }, [recovering, draft?.id, draft?.recoveryAt]);

  async function run(action: () => Promise<unknown>, finished = false) {
    setBusy(true); setError("");
    try {
      await action();
      if (finished) setSavedSeconds(maximum);
      else setSavedSeconds(null);
      setNow(Date.now());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("interpretationPaper.failure"));
    } finally {
      setBusy(false);
    }
  }

  const disabled = busy || !available || !!storageError;
  return (
    <section className="study-panel" aria-label={t("interpretationPaper.title")} style={{ margin: "1rem 0", padding: "1rem", borderRadius: "0.8rem" }}>
      <strong>{t("interpretationPaper.title")}</strong>
      <p style={{ margin: "0.4rem 0" }}>{t("interpretationPaper.intro")}</p>
      <time className="extra-activity-clock" aria-label={t("interpretationPaper.timer")} style={{ display: "block", margin: "0.6rem 0" }}>{clock(draft ? maximum : savedSeconds ?? 0)}</time>
      {(error || storageError) && <p role="alert" className="warning-banner">{error || storageError}</p>}
      {activeDraft && !draft && <p role="status">{t("interpretationPaper.conflict")}</p>}
      {draft && <p role="status">{recovering ? t("interpretationPaper.recovered") : draft.state === "running" ? t("interpretationPaper.running") : t("interpretationPaper.paused")}</p>}
      {recovering && draft ? (
        <div className="study-actions" style={{ flexWrap: "wrap" }}>
          <label>{t("interpretationPaper.seconds")}
            <input type="number" min="1" max={maximum} step="1" value={confirmed} onChange={event => setConfirmed(event.target.value)} disabled={disabled || !draft.recoveryAt} />
          </label>
          <button type="button" className="primary-button" disabled={disabled || !draft.recoveryAt || !validConfirmation}
            onClick={() => void run(() => changeExtraActivity(draft.id, "confirm", confirmedValue), true)}>{t("interpretationPaper.confirm")}</button>
          <button type="button" className="secondary-button" disabled={disabled}
            onClick={() => { if (window.confirm(t("interpretationPaper.discardRecovered"))) void run(() => changeExtraActivity(draft.id, "discard")); }}>{t("interpretationPaper.discard")}</button>
        </div>
      ) : (
        <div className="study-actions" style={{ flexWrap: "wrap" }}>
          {!draft ? (
            <button type="button" className="primary-button" disabled={disabled || !!activeDraft}
              onClick={() => void run(() => startExtraActivity(language, "reading", "", undefined, "interpretation"))}>{t("interpretationPaper.start")}</button>
          ) : (
            <>
              <button type="button" className="secondary-button" disabled={disabled}
                onClick={() => void run(() => changeExtraActivity(draft.id, draft.state === "running" ? "pause" : "resume"))}>
                {draft.state === "running" ? t("interpretationPaper.pause") : t("interpretationPaper.resume")}
              </button>
              <button type="button" className="primary-button" disabled={disabled || maximum === 0}
                onClick={() => void run(() => changeExtraActivity(draft.id, "stop"), true)}>{t("interpretationPaper.finish")}</button>
              <button type="button" className="secondary-button" disabled={disabled}
                onClick={() => { if (maximum === 0 || window.confirm(t("interpretationPaper.discardTime"))) void run(() => changeExtraActivity(draft.id, "discard")); }}>{t("interpretationPaper.discard")}</button>
            </>
          )}
        </div>
      )}
      <small>{t("interpretationPaper.hint")}</small>
    </section>
  );
}
