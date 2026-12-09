import { StudyCollapseToggle } from "./StudyCollapseToggle";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { backupReminder } from "../../utils/backupReminder";
import { exportStudyBackup } from "./exportStudyBackup";
import { readStudyStore, STUDY_CHANGED, StudyError } from "./studyStorage";
import { chunkLikeTotal } from "../../utils/chunkLikes";
import type { StudentLanguage } from "../../config/languages";
import { languageName } from "../../i18n";
import { applySync, assertNoUncommittedCheckpoints, authorizeDrive, clearPendingDrivePublication, combineSyncFiles, createSnapshot, deviceId, folderId, GOOGLE_CLIENT_ID, listSyncFiles, markPendingDrivePublication, pendingDrivePublication, publishCurrentSnapshot, readSyncFile, saveFolder, studySyncDiagnostics, syncBaseline, type SyncBaseline, type SyncFile } from "./studyDriveSync";

type Preview = { baseline: SyncBaseline; local: SyncFile; merged: ReturnType<typeof combineSyncFiles>; token: string; folder: string; files: Awaited<ReturnType<typeof listSyncFiles>>; remoteCount: number; recoveredSeconds: number };
function formatSeconds(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  return hours + "h " + minutes + "min " + (seconds % 60) + "s";
}
export function StudyDriveSync({ allSectionsExpanded }: { allSectionsExpanded?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  useEffect(() => { if (allSectionsExpanded !== undefined) setOpen(allSectionsExpanded); }, [allSectionsExpanded]);
  const [folderInput, setFolderInput] = useState(() => folderId());
  const [folder, setFolder] = useState(() => folderId());
  const [busy, setBusy] = useState(false);
  type ProgressMode = "inspect" | "confirm" | "export" | "retry";
  type ProgressState = { mode: ProgressMode; active: number; done: number; failed: boolean; detail: string };
  const [progress, setProgress] = useState<ProgressState | null>(null);
  const progressLabels: Record<ProgressMode, string[]> = {
    inspect: [t("driveSync.progressAuthorize", { defaultValue: "Conectando ao Google Drive" }), t("driveSync.progressSnapshot", { defaultValue: "Preparando dados locais" }), t("driveSync.progressValidate", { defaultValue: "Verificando consistência dos dados" }), t("driveSync.progressList", { defaultValue: "Localizando arquivos no Drive" }), t("driveSync.progressDownload", { defaultValue: "Baixando arquivos do Drive" }), t("driveSync.progressMerge", { defaultValue: "Comparando e mesclando dados" })],
    confirm: [t("driveSync.progressBackup", { defaultValue: "Criando backup de segurança" }), t("driveSync.progressApply", { defaultValue: "Aplicando dados no dispositivo" }), t("driveSync.progressPublish", { defaultValue: "Publicando dados no Drive" })],
    export: [t("driveSync.progressAuthorize", { defaultValue: "Conectando ao Google Drive" }), t("driveSync.progressPublish", { defaultValue: "Publicando dados no Drive" })],
    retry: [t("driveSync.progressAuthorize", { defaultValue: "Conectando ao Google Drive" }), t("driveSync.progressPublish", { defaultValue: "Publicando dados no Drive" })],
  };
  function startProgress(mode: ProgressMode) { setProgress({ mode, active: 0, done: 0, failed: false, detail: "" }); }
  function nextProgress(index: number) { setProgress(p => p ? { ...p, active: index, done: index } : p); }
  function finishProgress() { setProgress(p => p ? { ...p, active: progressLabels[p.mode].length, done: progressLabels[p.mode].length } : p); }
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(() => pendingDrivePublication());
  const [diagnostics, setDiagnostics] = useState(() => studySyncDiagnostics());
  useEffect(() => {
    const refresh = () => setDiagnostics(studySyncDiagnostics());
    window.addEventListener(STUDY_CHANGED, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(STUDY_CHANGED, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  async function action(mode: ProgressMode, work: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(""); setMessage(""); setPreview(null); startProgress(mode);
    try { await work(); finishProgress(); } catch (e) { const detail = e instanceof StudyError ? t("study.errors." + e.code) : e instanceof Error ? e.message : String(e); setError(detail); setProgress(p => p ? { ...p, failed: true, detail } : p); }
    finally { setBusy(false); }
  }
  function registerFolder() {
    try { const id = saveFolder(folderInput); setFolder(id); setPreview(null); setError(""); setMessage(t("driveSync.folderSaved")); }
    catch { setError(t("driveSync.invalidFolder")); }
  }
  async function exportDrive() {
    const token = await authorizeDrive();
    nextProgress(1);
    await publishCurrentSnapshot(token, folder);
    clearPendingDrivePublication(folder);
    setPending(pendingDrivePublication());
    backupReminder.exported();
    setMessage(t("driveSync.exported"));
  }
  async function inspectDrive() {
    const token = await authorizeDrive();
    nextProgress(1);
    const checkpointSeconds = () => studySyncDiagnostics().rows.reduce((total, row) => total + row.checkpointSeconds, 0);
    const before = checkpointSeconds();
    const local = await createSnapshot();
    const recoveredSeconds = Math.max(0, before - checkpointSeconds());
    nextProgress(2);
    const baseline = syncBaseline();
    assertNoUncommittedCheckpoints();
    if (readStudyStore().extraActivity) throw new Error(t("study.errors.extraActive"));
    if (JSON.stringify(local.study.studyData) !== JSON.stringify(readStudyStore().studyData) ||
        JSON.stringify(local.favorites) !== baseline.favorites ||
        JSON.stringify(local.wyrAnswers ?? {}) !== baseline.wyrAnswers ||
        JSON.stringify(local.wyrProgress) !== baseline.wyrProgress ||
        JSON.stringify(local.smallTalk) !== baseline.smallTalk ||
        JSON.stringify(local.likes) !== baseline.likes ||
        JSON.stringify(local.dailyPhrases ?? {}) !== baseline.dailyPhrases) throw new Error(t("study.errors.stale"));
    nextProgress(3);
    const files = await listSyncFiles(token, folder);
    nextProgress(4);
    const incoming = await Promise.all(files.map(f => readSyncFile(token, f)));
    nextProgress(5);
    if (JSON.stringify(syncBaseline()) !== JSON.stringify(baseline)) throw new Error(t("study.errors.stale"));
    const merged = combineSyncFiles(local, incoming);
    setPreview({ baseline, local, merged, token, folder, files, remoteCount: incoming.length, recoveredSeconds });
  }
  async function confirmSync() {
    if (!preview) return;
    if (preview.merged.conflicts.length) throw new Error(t("study.errors.conflict"));
    // Safety copy is initiated before any local write.
    await exportStudyBackup();
    nextProgress(1);
    await applySync(preview.merged, preview.baseline);
    // The local merge is committed. A network failure is a publication failure,
    // not a rolled-back synchronization.
    nextProgress(2);
    const publication = markPendingDrivePublication(preview.folder);
    setPending(publication);
    try {
      await publishCurrentSnapshot(preview.token, preview.folder, preview.files);
      clearPendingDrivePublication(preview.folder);
      setPending(null);
      setMessage(t("driveSync.synced"));
    } catch (cause) {
      setMessage(t("driveSync.localSavedPending"));
      throw cause;
    }
  }
  async function retryPublication() {
    if (!pending || pending.folder !== folder) return;
    const token = await authorizeDrive(); // Do not reuse an expired OAuth token.
    nextProgress(1);
    await publishCurrentSnapshot(token, pending.folder);
    clearPendingDrivePublication(pending.folder);
    setPending(null);
    setMessage(t("driveSync.published"));
  }
  return <section className="study-panel bej-drive-sync">
    <StudyCollapseToggle expanded={open} onToggle={() => setOpen(v => !v)} title={t("driveSync.title")} />
    {open && <>
    <p>{t("driveSync.description")}</p>
    {!GOOGLE_CLIENT_ID && <p className="study-note" role="note">{t("driveSync.notConfigured")}</p>}
    <label>{t("driveSync.folderLabel")}
      <input type="text" value={folderInput} disabled={busy} onChange={e => setFolderInput(e.target.value)} placeholder="https://drive.google.com/drive/folders/..." />
    </label>
    <div className="study-actions">
      <button className="secondary-button" type="button" disabled={busy} onClick={registerFolder}>{t("driveSync.saveFolder")}</button>
    </div>
    {folder && <p className="study-note">{t("driveSync.device")}: <code>{deviceId()}</code></p>}
    {pending?.folder === folder && <div className="status-card" role="status">
      <p>{t("driveSync.localSavedPending")}</p>
      <div className="study-actions">
        <button className="primary-button" type="button" disabled={busy || !GOOGLE_CLIENT_ID}
          onClick={() => void action("retry", retryPublication)}>{t("driveSync.retryPublish")}</button>
      </div>
    </div>}
    {folder && <div className="study-actions">
      <button className="secondary-button" type="button" disabled={busy || !GOOGLE_CLIENT_ID} onClick={() => void action("export", exportDrive)}>{t("driveSync.export")}</button>
      <button className="primary-button" type="button" disabled={busy || !GOOGLE_CLIENT_ID} onClick={() => void action("inspect", inspectDrive)}>{t("driveSync.sync")}</button>
    </div>}
    {progress && createPortal(<div className="study-drive-progress-overlay" role="presentation">
      <div className="study-drive-progress-dialog" role="dialog" aria-modal="true" aria-labelledby="study-drive-progress-title">
        <h3 id="study-drive-progress-title">{t("driveSync.progressTitle", { defaultValue: "Sincronização Google Drive" })}</h3>
        <p role="status" aria-live="polite">{progress.failed ? t("driveSync.progressFailed", { defaultValue: "Ocorreu um problema nesta etapa." }) : progress.done === progressLabels[progress.mode].length ? t("driveSync.progressComplete", { defaultValue: "Etapas concluídas." }) : t("driveSync.progressRunning", { defaultValue: "Acompanhando a operação..." })}</p>
        <ol className="study-drive-progress-list">{progressLabels[progress.mode].map((label, index) => <li key={index} className={index < progress.done ? "completed" : index === progress.active ? progress.failed ? "failed" : "active" : "waiting"}>
          <span className="study-drive-progress-mark" aria-hidden="true">{index < progress.done ? "☑" : index === progress.active && progress.failed ? "✕" : index === progress.active ? "◌" : "☐"}</span><span>{label}</span>
        </li>)}</ol>
        {progress.failed && <p className="study-drive-progress-error" role="alert">{progress.detail}</p>}
        {!busy && <button type="button" className="secondary-button" onClick={() => setProgress(null)}>{t("driveSync.progressClose", { defaultValue: "Fechar" })}</button>}
      </div>
    </div>, document.body)}
    {error && <p className="status-card error-card" role="alert">{error}</p>}
    {message && <p className="study-feedback" role="status">{message}</p>}
    {preview && <div className="study-preview">
      <h4>{t("driveSync.preview")}</h4>
      {preview.recoveredSeconds > 0 && <p className="study-feedback" role="status">
        {t("driveSync.recoveredNote", { time: formatSeconds(preview.recoveredSeconds) })}
      </p>}
      <dl>
        <div><dt>{t("driveSync.files")}</dt><dd>{preview.remoteCount}</dd></div>
        <div><dt>{t("study.newSessions")}</dt><dd>{preview.merged.newSessions}</dd></div>
        <div><dt>{t("study.newAdjustments")}</dt><dd>{preview.merged.newAdjustments}</dd></div>
        <div><dt>{t("driveSync.favorites")}</dt><dd>{preview.merged.favorites.length}</dd></div>
        <div><dt>Would You Rather — favoritas</dt><dd>{Object.values(preview.merged.wyrProgress.favorites).filter(item => item.value).length}</dd></div>
        <div><dt>Would You Rather — alternativas A/B</dt><dd>{Object.keys(preview.merged.wyrProgress.choices).length}</dd></div>
        <div><dt>Small Talk — perguntas editadas</dt><dd>{Object.keys(preview.merged.smallTalk.questions).length}</dd></div>
        <div><dt>Small Talk — respostas editadas</dt><dd>{Object.keys(preview.merged.smallTalk.answers).length}</dd></div>
        <div><dt>Small Talk — cards pessoais</dt><dd>{Object.keys(preview.merged.smallTalk.customItems).length}</dd></div>
        <div><dt>Small Talk — respostas pessoais</dt><dd>{Object.keys(preview.merged.smallTalk.personalAnswers.answersByItemId).length}</dd></div>
        <div><dt>{t("driveSync.chunkLikes")}</dt><dd>{Object.entries(preview.merged.likes).reduce((sum, [lang, chunks]) =>
          sum + Object.keys(chunks ?? {}).reduce((total, id) => total + chunkLikeTotal(preview.merged.likes, lang as StudentLanguage, id), 0), 0)}</dd></div>
        <div><dt>{t("study.conflicts")}</dt><dd>{preview.merged.conflicts.length}</dd></div>
      </dl>
      {!!preview.merged.conflicts.length && <p role="alert">{t("driveSync.conflictNote")}</p>}
      <p className="study-note">{t("driveSync.mergeNote")}</p>
      <div className="study-actions">
        <button className="primary-button" type="button" disabled={busy || !!preview.merged.conflicts.length} onClick={() => void action("confirm", confirmSync)}>{t("driveSync.confirm")}</button>
        <button className="secondary-button" type="button" disabled={busy} onClick={() => setPreview(null)}>{t("study.cancel")}</button>
      </div>
    </div>}
    <details className="study-note">
      <summary>{t("driveSync.diagnosticTitle")}</summary>
      <p>{t("driveSync.diagnosticNote")}</p>
      {diagnostics.rows.map(row => <div key={row.language}>
        <strong>{languageName(row.language)}</strong>
        <dl>
          <div><dt>{t("driveSync.completedTime")}</dt><dd>{formatSeconds(row.completedSeconds)}</dd></div>
          <div><dt>{t("driveSync.checkpointTime")}</dt><dd>{formatSeconds(row.checkpointSeconds)}</dd></div>
          <div><dt>{t("driveSync.visibleTime")}</dt><dd>{formatSeconds(row.completedSeconds + row.checkpointSeconds)}</dd></div>
        </dl>
        {row.checkpoints.length > 0 && <ul>{row.checkpoints.map(item =>
          <li key={item.id}>{item.module} — {formatSeconds(item.activeSeconds)} (<code>{item.id}</code>)</li>
        )}</ul>}
      </div>)}
    </details>
    <p className="study-note">{t("driveSync.permissionNote")}</p>
    </>}
  </section>;
}
