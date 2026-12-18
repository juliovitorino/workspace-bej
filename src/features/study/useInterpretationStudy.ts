import { useEffect, useState } from "react";
import { useTrainingStudy, type TrainingStudyReporter } from "./useTrainingStudy";
import { IDLE_MS, studyTracker } from "./studyTrackingService";

// null = ordinary story interactions. The reader owns the signal until it closes.
export function useInterpretationStudy(identity: string, ready: boolean, pending: boolean, report?: TrainingStudyReporter) {
  const [reading, setReading] = useState<boolean | null>(null);
  const open = reading !== null;
  const study = useTrainingStudy(
    identity + (open ? ":reader" : ":story"), ready && !open, pending, false, open ? undefined : report
  );

  useEffect(() => {
    if (!open) return;
    const active = ready && reading === true;
    report?.(active, "manual", active ? Infinity : 0);
    if (!active) return;
    // Keep the same manual session alive during hands-free reading.
    const timer = window.setInterval(() => {
      if (!document.hidden) studyTracker.interact();
    }, IDLE_MS / 3);
    return () => {
      window.clearInterval(timer);
      report?.(false, "manual", 0);
    };
  }, [identity, open, ready, reading, report]);

  return { ...study, setReading, readerOpen: open };
}
