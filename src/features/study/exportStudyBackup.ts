import {deviceId} from "./deviceId";
import {profileSnapshot} from "../teleprompter/profileBackup";
import {recordingSnapshot} from "../recording/recordingStore";
import { serializeStudyBackup, backupOf, readStudyStore } from "./studyStorage";
import { studyTracker } from "./studyTrackingService";
import { backupReminder } from "../../utils/backupReminder";

/** Resolves after generation and download initiation, not physical file storage. */
export async function exportStudyBackup() {
    await studyTracker.seal();
    const recording=await recordingSnapshot();
    const backup = {...backupOf(readStudyStore()),recording,teleprompter:profileSnapshot(deviceId())};
    const stamp = backup.exportedAt.replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
    const mobile = window.matchMedia("(pointer: coarse) and (max-width: 820px)").matches;
    const device = mobile ? "mobile" : "desktop";
    const url = URL.createObjectURL(new Blob([serializeStudyBackup(backup)], { type: "application/json" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `bej-study-backup-${device}-${stamp}.json`;
    try { document.body.appendChild(anchor); anchor.click(); }
    finally { anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
    backupReminder.exported();
}
