import { PRESENTATION_DURATION_KEYS, readPresentationDuration, writePresentationDuration, type PresentationDurationKey } from "../utils/presentationDuration";
import termsOfUse from "../content/terms-of-use.md?raw";
import { StudyDataTransfer } from "../features/study/StudyDataTransfer";
import { StudyDangerZone } from "../features/study/StudyDangerZone";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ThemePreference } from "../theme";
import { LanguageSettingsFields, type LanguageSettingsProps } from "./LanguageSettingsFields";
import { NeuralVoiceSelect } from "./NeuralVoiceSelect";
import { SmallTalkPersonalImport } from "./SmallTalkPersonalImport";
import { AIProviderSettings } from "./AIProviderSettings";
import { StudyNotificationSettings } from "../features/study/StudyNotificationSettings";
import { readOfficialDailyPhrasesEnabled, setOfficialDailyPhrasesEnabled } from "../features/daily-phrases/officialDailyPhrases";

const categories = ["audio", "languages", "study", "presentation", "notifications", "appearance", "ai", "data"] as const;
const presentationLabels: Record<PresentationDurationKey, string> = {
  "hashmap-examples": "Hashmap Exemplos",
  "chunk-flashcards": "Chunk Flashcards",
  "chunk-favorites": "Chunk Favoritos",
  "daily-phrases": "Frases do Dia a Dia",
  "small-talk": "Small Talk",
  "interpretation": "Interpretação"
};
interface Props extends LanguageSettingsProps {
  notificationSettingsRequest?: number;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  onOpenStudy: () => void;
  onOpenData: (section: "settings" | "history") => void;
}

export function AppSettingsPage({ notificationSettingsRequest = 0, theme, onThemeChange, onOpenStudy, onOpenData, ...languages }: Props) {
  const { t } = useTranslation();
  const [category, setCategory] = useState<typeof categories[number]>("audio");
  const [consolidationVisible, setConsolidationVisible] = useState(false);
  const [officialDailyPhrases, setOfficialDailyPhrases] = useState(readOfficialDailyPhrasesEnabled);
  const [presentationValues, setPresentationValues] = useState<Record<PresentationDurationKey, string>>(() => Object.fromEntries(PRESENTATION_DURATION_KEYS.map(key => [key, String(readPresentationDuration(key))])) as Record<PresentationDurationKey, string>);
  function selectPresentationDuration(key: PresentationDurationKey, seconds: number) {
    try {
      writePresentationDuration(key, seconds);
      setPresentationValues(previous => ({ ...previous, [key]: String(seconds) }));
    } catch {
      // Do not show an unsaved selection if browser storage is unavailable.
    }
  }
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (notificationSettingsRequest > 0) setCategory("notifications"); }, [notificationSettingsRequest]);
  const categoryTitle = (key: typeof categories[number]) => key === 'ai' ? 'Inteligência Artificial' : key === 'presentation' ? 'Modo Apresentação' : t(`settingsPage.${key}`);
  return <section className="app-settings-page" aria-labelledby="app-settings-title">
    <header>
      <h2 ref={title} tabIndex={-1} id="app-settings-title">{t("settingsPage.title")}</h2>
      <p>{t("settingsPage.subtitle")}</p>
    </header>
    {!consolidationVisible && <nav className="settings-categories" aria-label={t("settingsPage.categories")}>
      {categories.map(key => <button type="button" key={key} aria-pressed={category === key}
        aria-controls="settings-category-content" onClick={() => setCategory(key)}>
        {categoryTitle(key)}
      </button>)}
    </nav>}
    <section id="settings-category-content" className="settings-category-content" aria-labelledby="settings-category-title">
      {!consolidationVisible && <h3 id="settings-category-title">{categoryTitle(category)}</h3>}
      {consolidationVisible && <StudyDataTransfer standalone onBack={() => setConsolidationVisible(false)} />}
      {!consolidationVisible && category === "audio" && <>
        <p>{t("settingsPage.audioHelp")}</p>
        <NeuralVoiceSelect />
      </>}
      {!consolidationVisible && category === "languages" && <LanguageSettingsFields {...languages} helpId="settings-page-language-help" />}
      {!consolidationVisible && category === "study" && <>
        <h4>{t("common.walkingMode")}</h4>
        <p>{t("settingsPage.walkingHelp")}</p>
        <p className="settings-dialog-help">{t("settingsPage.walkingLocal")}</p>
        <button type="button" className="secondary-button" onClick={onOpenStudy}>{t("settingsPage.openStudy")}</button>
      </>}
      {!consolidationVisible && category === "presentation" && <div className="presentation-duration-settings">
        <p>Tempo de apresentação (segundos)</p>
        {PRESENTATION_DURATION_KEYS.map(key => <div key={key} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "12px" }}>
          <span>{presentationLabels[key]}</span>
          <div role="group" aria-label={`Tempo de apresentação — ${presentationLabels[key]}`} style={{ display: "flex", gap: "6px" }}>
            {[10, 15, 20].map(seconds => <button key={seconds} type="button"
              aria-pressed={presentationValues[key] === String(seconds)}
              onClick={() => selectPresentationDuration(key, seconds)}
              style={{ borderRadius: "999px", padding: "6px 12px", minWidth: "44px", border: "1px solid var(--border-color, #888)", background: presentationValues[key] === String(seconds) ? "var(--accent-color, #356ac3)" : "transparent", color: presentationValues[key] === String(seconds) ? "#fff" : "inherit", cursor: "pointer" }}>
              {seconds}
            </button>)}
          </div>
        </div>)}
      </div>}
      {!consolidationVisible && category === "notifications" && <>
        <StudyNotificationSettings />
        <section className="study-notification-settings" aria-labelledby="official-daily-phrases-settings-title">
          <h4 id="official-daily-phrases-settings-title">Curadoria oficial BEJ</h4>
          <label className="study-notification-setting-row">
            <span><strong>Incluir frases do catálogo oficial BEJ automaticamente</strong>
              <small>Mostra as frases oficiais junto das suas frases pessoais, sem alterar a sincronização.</small>
            </span>
            <input type="checkbox" role="switch" className="study-notification-switch"
              checked={officialDailyPhrases}
              onChange={event => {
                const enabled = event.target.checked;
                setOfficialDailyPhrasesEnabled(enabled);
                setOfficialDailyPhrases(enabled);
              }} />
          </label>
        </section>
      </>}
      {!consolidationVisible && category === "appearance" && <label className="settings-theme-field">
        {t("theme.label")}
        <select value={theme} onChange={event => onThemeChange(event.target.value as ThemePreference)}>
          <option value="light">{t("theme.light")}</option>
          <option value="dark">{t("theme.dark")}</option>
          <option value="auto">{t("theme.auto")}</option>
        </select>
      </label>}
      {!consolidationVisible && category === 'ai' && <AIProviderSettings />}
      {!consolidationVisible && category === "data" && <>
        <StudyDataTransfer settings onOpenConsolidation={() => setConsolidationVisible(true)} />
        <div className="settings-shortcuts">
          <button type="button" className="secondary-button" onClick={() => onOpenData("settings")}>{t("settingsPage.openBackup")}</button>
          <button type="button" className="secondary-button" onClick={() => onOpenData("history")}>{t("study.history")}</button>
        </div>
        <details className="bej-terms-disclosure">
          <summary>Termos de Uso (PT-BR)</summary>
          <div className="bej-terms-text" role="document">{termsOfUse}</div>
        </details>
        <p className="bej-legal-links">
          <a href="/terms" target="_blank" rel="noopener noreferrer">Termos de Uso (página pública)</a>
          {" · "}
          <a href="/privacy" target="_blank" rel="noopener noreferrer">Política de Privacidade</a>
        </p>
        <SmallTalkPersonalImport />
        <StudyDangerZone language={languages.language} onChanged={() => undefined} />
      </>}
    </section>
  </section>;
}
