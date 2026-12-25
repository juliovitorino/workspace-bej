import { completedInput } from "./framework/inputBoundary";
import { FrameworkAnalysis } from "./framework/FrameworkAnalysis";
import { speakStudyAudio, cancelStudyAudio } from "../features/study/studyAudio";
import { useTrainingStudy, type TrainingStudyReporter } from "../features/study/useTrainingStudy";
import { TrainingStudyTime } from "../features/study/TrainingStudyTime";
import { TrainingExampleNavigator } from "./TrainingExampleNavigator";
import { nextTrainingExampleIndex, trainingExampleIndex } from "../utils/trainingExampleNavigation";
import { t, languageName as localizedLanguageName } from "../i18n";
import { useTranslation } from "react-i18next";
import { isAuthorMode } from "../utils/authorMode";
import { GoogleTranslateIcon } from "./GoogleTranslateIcon";
import { LANGUAGES, type StudentLanguage } from "../config/languages";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MentalIntention } from "../types/hashmap";
import {
  evaluateTrainingWithAI,
  type AIEvaluationResult
} from "../services/aiEvaluationService";
import { translateStudentLanguageToPortuguese } from "../services/googleTranslateService";
import { validateIntention } from "../services/intentionValidator";

const AI_ENABLED = import.meta.env.VITE_AI_ENABLED === "true";

interface SpeechRecognitionResultEventLike extends Event {
  resultIndex: number;
  results: ArrayLike<{
    0: {
      transcript: string;
    };
    isFinal: boolean;
  }>;
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function isMobileDevice(): boolean {
  const userAgent = navigator.userAgent;

  const isPhoneOrTablet =
    /Android|iPhone|iPad|iPod|IEMobile|Opera Mini/i.test(userAgent);

  const isIPadOS =
    navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;

  return isPhoneOrTablet || isIPadOS;
}

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  const speechWindow = window as typeof window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };

  return (
    speechWindow.SpeechRecognition ??
    speechWindow.webkitSpeechRecognition ??
    null
  );
}


function renderHighlightedText(
  text: string,
  highlight?: string
) {
  if (!highlight) {
    return text;
  }

  const index = text.indexOf(highlight);

  if (index === -1) {
    return text;
  }

  const before = text.slice(0, index);
  const after = text.slice(index + highlight.length);

  return (
    <>
      {before}
      <strong className="intention-highlight">
        {highlight}
      </strong>
      {after}
    </>
  );
}

interface AdvancedTrainingProps {
  catalog?: readonly MentalIntention[];
  onStudyState?: TrainingStudyReporter;
  intention: MentalIntention;
  language: StudentLanguage;
  onBack: () => void;
}

interface VerbItem {
  id: string;
  base: string;
  type?: "regular" | "irregular";
  past?: string;
  pastParticiple?: string;
  thirdPerson?: string;
  gerund?: string;
  meanings?: string[];
}

interface NounItem {
  id: string;
  noun: string;
  meanings?: string[];
}

interface AdjectiveItem {
  id: string;
  adjective: string;
  meanings?: string[];
}

interface ConnectorItem {
  id: string;
  connector: string;
  meaning?: string;
  meanings?: string[];
  type?: string;
}

interface VerbData {
  verbs: VerbItem[];
}

interface NounData {
  nouns: NounItem[];
}

interface AdjectiveData {
  adjectives: AdjectiveItem[];
}

interface ConnectorData {
  connectors: ConnectorItem[];
}

function shuffle<T>(items: T[]): T[] {
  const result = [...items];

  for (let index = result.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));

    [result[index], result[randomIndex]] = [
      result[randomIndex],
      result[index]
    ];
  }

  return result;
}

function pickRandomItems<T>(items: T[], amount: number): T[] {
  return shuffle(items).slice(0, Math.min(amount, items.length));
}

function connectorMeaning(connector: ConnectorItem): string {
  if (connector.meanings && connector.meanings.length > 0) {
    return connector.meanings.join(" / ");
  }

  return connector.meaning ?? "";
}

/** Exibe o resultado da verificação local da intenção mental. */
function renderIntentionFeedback(validation: ReturnType<typeof validateIntention>) {
  if (validation.status === "empty") {
    return null;
  }

  return (
    <p
      role="status"
      aria-live="polite"
      style={{
        margin: "0.55rem 0 0",
        display: "inline-flex",
        alignItems: "center",
        maxWidth: "100%",
        boxSizing: "border-box",
        padding: "0.5rem 0.9rem",
        borderRadius: "999px",
        fontSize: "0.9rem",
        fontWeight: 600,
        lineHeight: 1.4,
        boxShadow: "0 2px 8px rgba(15, 23, 42, 0.06)",
        color:
          validation.status === "found"
            ? "var(--good)"
            : validation.status === "missing"
              ? "var(--warning)"
              : "var(--text-secondary)",
        backgroundColor:
          validation.status === "found"
            ? "var(--good-soft)"
            : validation.status === "missing"
              ? "var(--warning-soft)"
              : "var(--surface-soft)",
        border:
          validation.status === "found"
            ? "1px solid var(--good-border)"
            : validation.status === "missing"
              ? "1px solid var(--warning-border)"
              : "1px solid var(--text-secondary)"
      }}
    >
      {validation.status === "found"
        ? "✓ " + t("common.communicativeIntentionIdentified")
        : validation.status === "missing"
          ? "⚠ " + t("common.youHavenTUsedTheCommunicativeIntentionYet")
          : t("common.automaticValidationIsUnavailableForThisIntention")}
    </p>
  );
}

export function AdvancedTraining({
  catalog,
  onStudyState,
  intention,
  language,
  onBack
}: AdvancedTrainingProps) {
  const { t } = useTranslation();
  const languageName = localizedLanguageName(language).toLowerCase();
  const [verbs, setVerbs] = useState<VerbItem[]>([]);
  const [nouns, setNouns] = useState<NounItem[]>([]);
  const [adjectives, setAdjectives] = useState<AdjectiveItem[]>([]);
  const [connectors, setConnectors] = useState<ConnectorItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [selectedExampleIndex, setSelectedExampleIndex] = useState(0);
  const exampleCount = intention.examples?.length ?? 0;
  const currentExampleIndex = trainingExampleIndex(selectedExampleIndex, exampleCount);
  const referenceExample = intention.examples?.[currentExampleIndex];
  useEffect(() => { setSelectedExampleIndex(0); }, [intention.id]);
  const [sentenceOne, setSentenceOne] = useState("");
  const [sentenceOneSnapshot, setSentenceOneSnapshot] = useState("");
  const [sentenceTwo, setSentenceTwo] = useState("");
  const [sentenceTwoSnapshot, setSentenceTwoSnapshot] = useState("");
  const [combinedSentence, setCombinedSentence] = useState("");
  const [combinedSentenceSnapshot, setCombinedSentenceSnapshot] = useState("");
  // iOS keyboard dictation may revise spaces asynchronously; let the native
  // textarea retain its DOM value across React renders.
  const sentenceOneRef = useRef<HTMLTextAreaElement>(null);
  const sentenceTwoRef = useRef<HTMLTextAreaElement>(null);
  const combinedSentenceRef = useRef<HTMLTextAreaElement>(null);
  function updateSentenceOne(value: string) {
    if (sentenceOneRef.current) sentenceOneRef.current.value = value;
    setSentenceOne(value);
    setSentenceOneSnapshot(value);
  }
  function updateSentenceTwo(value: string) {
    if (sentenceTwoRef.current) sentenceTwoRef.current.value = value;
    setSentenceTwo(value);
    setSentenceTwoSnapshot(value);
  }
  function updateCombinedSentence(value: string) {
    if (combinedSentenceRef.current) combinedSentenceRef.current.value = value;
    setCombinedSentence(value);
    setCombinedSentenceSnapshot(value);
  }
  const combinedSentenceValidation = useMemo(
    () => validateIntention(combinedSentence, intention),
    [combinedSentence, intention]
  );
  const [evaluating, setEvaluating] = useState(false);
  const [evaluationError, setEvaluationError] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<AIEvaluationResult | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translationError, setTranslationError] = useState<string | null>(null);
  const [googleTranslation, setGoogleTranslation] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [evaluationSpeaking, setEvaluationSpeaking] = useState<
    "corrected" | "better" | null
  >(null);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [evaluationCopyStatus, setEvaluationCopyStatus] = useState<{
    target: "corrected" | "better";
    status: "copied" | "error";
  } | null>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const [draftCopyStatus, setDraftCopyStatus] = useState<
    Record<"sentenceOne" | "sentenceTwo", "idle" | "copied" | "error">
  >({ sentenceOne: "idle", sentenceTwo: "idle" });
  const [dictating, setDictating] = useState(false);
  const [dictationTarget, setDictationTarget] = useState<
    "sentenceOne" | "sentenceTwo" | "combined" | null
  >(null);
  const showDictationButton = !isMobileDevice();
  const [dictationError, setDictationError] = useState<string | null>(null);
  const { recordActivity: recordStudyActivity, studyPaused, toggleStudyPause, ...studyEvents } = useTrainingStudy(`advanced-training:${language}:${intention.id}`, !loading && !error,
    evaluating || translating, speaking || evaluationSpeaking !== null, onStudyState);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const trainingGridRef = useRef<HTMLDivElement | null>(null);

  const googleTranslationCardRef = useRef<HTMLElement | null>(null);
  const aiEvaluationCardRef = useRef<HTMLElement | null>(null);

  // O resultado precisa estar montado no DOM antes de posicionar a tela.
  useLayoutEffect(() => {
    if (googleTranslation) {
      googleTranslationCardRef.current?.scrollIntoView({ behavior: "auto", block: "start" });
    }
  }, [googleTranslation]);

  useLayoutEffect(() => {
    if (evaluation && AI_ENABLED) {
      aiEvaluationCardRef.current?.scrollIntoView({ behavior: "auto", block: "start" });
    }
  }, [evaluation]);

  useEffect(() => {
    let active = true;

    async function loadVocabulary() {
      setLoading(true);
      setError(null);

      try {
        const [
          verbsResponse,
          nounsResponse,
          adjectivesResponse,
          connectorsResponse
        ] = await Promise.all([
          fetch("/english-verbs-common.json"),
          fetch("/english-nouns-common.json"),
          fetch("/english-adjectives-common.json"),
          fetch("/english-connectors-common.json")
        ]);

        if (
          !verbsResponse.ok ||
          !nounsResponse.ok ||
          !adjectivesResponse.ok ||
          !connectorsResponse.ok
        ) {
          throw new Error(
            t("common.couldNotLoadTheVocabularyFiles")
          );
        }

        const verbsData = (await verbsResponse.json()) as VerbData;
        const nounsData = (await nounsResponse.json()) as NounData;
        const adjectivesData =
          (await adjectivesResponse.json()) as AdjectiveData;
        const connectorsData =
          (await connectorsResponse.json()) as ConnectorData;

        if (!active) {
          return;
        }

        setVerbs(verbsData.verbs ?? []);
        setNouns(nounsData.nouns ?? []);
        setAdjectives(adjectivesData.adjectives ?? []);
        setConnectors(connectorsData.connectors ?? []);
      } catch (err) {
        if (!active) {
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : t("common.anUnexpectedErrorOccurredWhileLoadingVocabulary")
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadVocabulary();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();

      if ("speechSynthesis" in window) {
        cancelStudyAudio();
      }
    };
  }, []);

  const trainingItems = useMemo(() => {
    return {
      verbs: pickRandomItems(verbs, 2),
      adjectives: pickRandomItems(adjectives, 2),
      nouns: pickRandomItems(nouns, 2),
      connectors: pickRandomItems(connectors, 4)
    };
  }, [verbs, nouns, adjectives, connectors, round]);

  const hasEnoughVocabulary =
    trainingItems.verbs.length === 2 &&
    trainingItems.adjectives.length === 2 &&
    trainingItems.nouns.length === 2 &&
    trainingItems.connectors.length === 4;

  function generateNewRound() {
    setRound((current) => current + 1);
    updateSentenceOne("");
    updateSentenceTwo("");
    updateCombinedSentence("");
    setEvaluation(null);
    setEvaluationCopyStatus(null);
    setEvaluationError(null);
    setGoogleTranslation(null);
    setTranslationError(null);
    setSpeechError(null);
    setSpeaking(false);
    setEvaluationSpeaking(null);
    setCopyStatus("idle");
    setDraftCopyStatus({ sentenceOne: "idle", sentenceTwo: "idle" });
    setDictationError(null);
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    setDictating(false);
    setDictationTarget(null);

    if ("speechSynthesis" in window) {
      cancelStudyAudio();
    }

    window.requestAnimationFrame(() => {
      trainingGridRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start"
      });
    });
  }

  function handleToggleDictation(
    target: "sentenceOne" | "sentenceTwo" | "combined"
  ) {
    if (dictating) {
      recognitionRef.current?.stop();
      return;
    }

    const SpeechRecognitionApi = getSpeechRecognitionConstructor();

    if (!SpeechRecognitionApi) {
      setDictationError(
        t("common.voiceDictationIsUnavailableInThisBrowserUseChromeOr")
      );
      return;
    }

    setDictationError(null);
    setDictationTarget(target);

    const recognition = new SpeechRecognitionApi();
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      recordStudyActivity();
      setDictating(true);
    };

    recognition.onresult = (event) => {
      recordStudyActivity();
      const transcripts: string[] = [];

      for (
        let index = event.resultIndex;
        index < event.results.length;
        index += 1
      ) {
        const result = event.results[index];

        if (result.isFinal && result[0]?.transcript) {
          transcripts.push(result[0].transcript.trim());
        }
      }

      const transcript = transcripts.join(" ").trim();

      if (!transcript) {
        return;
      }

      const appendTranscript = (current: string) => {
        const currentText = current.trimEnd();

        return currentText
          ? `${currentText} ${transcript}`
          : transcript;
      };

      if (target === "sentenceOne") {
        updateSentenceOne(appendTranscript(sentenceOneRef.current?.value ?? sentenceOne));
        setDraftCopyStatus((current) => ({ ...current, sentenceOne: "idle" }));
      } else if (target === "sentenceTwo") {
        updateSentenceTwo(appendTranscript(sentenceTwoRef.current?.value ?? sentenceTwo));
        setDraftCopyStatus((current) => ({ ...current, sentenceTwo: "idle" }));
      } else {
        updateCombinedSentence(appendTranscript(combinedSentenceRef.current?.value ?? combinedSentence));
        setCopyStatus("idle");
        setGoogleTranslation(null);
        setTranslationError(null);
        setSpeechError(null);
      }

      setEvaluation(null);
    setEvaluationCopyStatus(null);
      setEvaluationError(null);
    };

    recognition.onerror = (event) => {
      if (event.error === "aborted") {
        return;
      }

      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setDictationError(
          t("common.allowMicrophoneAccessInYourBrowserToUseDictation")
        );
        return;
      }

      if (event.error === "no-speech") {
        setDictationError(
          t("common.noSpeechDetectedClickTheMicrophoneAndTryAgain")
        );
        return;
      }

      setDictationError(t("common.couldNotRecognizeYourSpeechTryAgain"));
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      setDictating(false);
      setDictationTarget(null);
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setDictating(false);
      setDictationTarget(null);
      setDictationError(t("common.couldNotStartTheMicrophone"));
    }
  }


  function handleClearSentence(target: "sentenceOne" | "sentenceTwo") {
    setDraftCopyStatus((current) => ({ ...current, [target]: "idle" }));
    if (target === "sentenceOne") {
      updateSentenceOne("");
    } else {
      updateSentenceTwo("");
    }

    setEvaluation(null);
    setEvaluationCopyStatus(null);
    setEvaluationError(null);
    setDictationError(null);

    if (dictating && dictationTarget === target) {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      setDictating(false);
      setDictationTarget(null);
    }
  }

  function handleClearStudentText() {
    updateCombinedSentence("");
    setCopyStatus("idle");
    setEvaluation(null);
    setEvaluationCopyStatus(null);
    setEvaluationError(null);
    setGoogleTranslation(null);
    setTranslationError(null);
    setSpeechError(null);
    setSpeaking(false);
    setEvaluationSpeaking(null);
    setDictationError(null);
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    setDictating(false);
    setDictationTarget(null);

    if ("speechSynthesis" in window) {
      cancelStudyAudio();
    }
  }

  async function handleCopyDraftSentence(target: "sentenceOne" | "sentenceTwo") {
    const textToCopy = (target === "sentenceOne" ? sentenceOne : sentenceTwo).trim();
    if (!textToCopy) return;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        // Compatibilidade com navegadores que não disponibilizam Clipboard API.
        const textarea = document.createElement("textarea");
        textarea.value = textToCopy;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        textarea.style.pointerEvents = "none";
        document.body.appendChild(textarea);
        try {
          textarea.select();
          if (!document.execCommand("copy")) {
            throw new Error(t("common.couldNotCopyTheSentence"));
          }
        } finally {
          textarea.remove();
        }
      }
      setDraftCopyStatus((current) => ({ ...current, [target]: "copied" }));
    } catch {
      setDraftCopyStatus((current) => ({ ...current, [target]: "error" }));
    }
  }

  async function handleCopyStudentText() {
    const textToCopy = combinedSentence.trim();

    if (!textToCopy) {
      return;
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = textToCopy;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        textarea.style.pointerEvents = "none";
        document.body.appendChild(textarea);
        textarea.select();

        const copied = document.execCommand("copy");
        document.body.removeChild(textarea);

        if (!copied) {
          throw new Error(t("common.couldNotCopyTheSentence"));
        }
      }

      setCopyStatus("copied");
      window.setTimeout(() => {
        setCopyStatus("idle");
      }, 1500);
    } catch {
      setCopyStatus("error");
      window.setTimeout(() => {
        setCopyStatus("idle");
      }, 1500);
    }
  }

  function handleOpenGoogleTranslate() {
    const englishText = combinedSentence.trim();

    if (!englishText) {
      return;
    }

    const googleTranslateUrl = new URL("https://translate.google.com/");
    googleTranslateUrl.searchParams.set("hl", "pt-BR");
    googleTranslateUrl.searchParams.set("sl", language.split("-")[0]);
    googleTranslateUrl.searchParams.set("tl", "pt");
    googleTranslateUrl.searchParams.set("text", englishText);
    googleTranslateUrl.searchParams.set("op", "translate");

    window.open(
      googleTranslateUrl.toString(),
      "_blank",
      "noopener,noreferrer"
    );
  }

  function handleOpenEvaluationGoogleTranslate(text: string) {
    const englishText = text.trim();
    if (!englishText) return;

    const googleTranslateUrl = new URL("https://translate.google.com/");
    googleTranslateUrl.searchParams.set("hl", "pt-BR");
    googleTranslateUrl.searchParams.set("sl", language.split("-")[0]);
    googleTranslateUrl.searchParams.set("tl", "pt");
    googleTranslateUrl.searchParams.set("text", englishText);
    googleTranslateUrl.searchParams.set("op", "translate");

    window.open(googleTranslateUrl.toString(), "_blank", "noopener,noreferrer");
  }

  function handlePrintWorksheet() {
    // Imprime um documento isolado: evita páginas vazias causadas pelo layout do app.
    // O conteúdo já reflete o sorteio atual; nenhuma nova rodada é gerada.
    if (!hasEnoughVocabulary) return;

    const worksheet = document.querySelector<HTMLElement>(
      ".advanced-training-print-sheet"
    );
    const worksheetStyles = document.querySelector<HTMLStyleElement>(
      ".advanced-training > style"
    );
    if (!worksheet || !worksheetStyles) return;

    const printFrame = document.createElement("iframe");
    printFrame.setAttribute("title", t("advancedTraining.printAdvancedPractice"));
    printFrame.setAttribute("aria-hidden", "true");
    printFrame.style.position = "fixed";
    printFrame.style.width = "0";
    printFrame.style.height = "0";
    printFrame.style.border = "0";
    printFrame.style.opacity = "0";
    printFrame.style.pointerEvents = "none";

    printFrame.srcdoc = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Brazilian English Journey - Treino Avançado</title>
  <style>${worksheetStyles.textContent ?? ""}</style>
  <style>
    @media print {
      html, body { margin: 0 !important; padding: 0 !important; height: auto !important; min-height: 0 !important; overflow: visible !important; }
      .advanced-training-print-sheet { position: static !important; top: auto !important; left: auto !important; width: 100% !important; }
    }
  </style>
</head>
<body>${worksheet.outerHTML}</body>
</html>`;

    printFrame.onload = () => {
      const printWindow = printFrame.contentWindow;
      if (!printWindow) {
        printFrame.remove();
        return;
      }
      printWindow.addEventListener("afterprint", () => {
        window.setTimeout(() => printFrame.remove(), 500);
      }, { once: true });
      printWindow.focus();
      printWindow.print();
    };
    document.body.appendChild(printFrame);
  }

  async function handleEvaluate() {
    if (!isAuthorMode()) return;
    if (!hasEnoughVocabulary) {
      return;
    }

    if (
      !sentenceOne.trim() ||
      !sentenceTwo.trim() ||
      !combinedSentence.trim()
    ) {
      setEvaluationError(
        t("advancedTraining.completeBothSentencesAndTheCombinedVersionBeforeRequestingAn")
      );
      return;
    }

    setEvaluating(true);
    setEvaluationError(null);
    setEvaluation(null);
    setEvaluationCopyStatus(null);

    try {
      const studentText = [
        `Frase 1: ${sentenceOne}`,
        `Frase 2: ${sentenceTwo}`,
        `Frase combinada: ${combinedSentence}`
      ].join("\n");

      const result = await evaluateTrainingWithAI({
        mode: "advanced",
        language,
        intention,
        studentText,
        vocabulary: {
          verbs: trainingItems.verbs.map((verb) => verb.base),
          adjectives: trainingItems.adjectives.map(
            (adjective) => adjective.adjective
          ),
          nouns: trainingItems.nouns.map((noun) => noun.noun),
          connectors: trainingItems.connectors.map(
            (connector) => connector.connector
          )
        }
      });

      setEvaluation(result);
    } catch (err) {
      setEvaluationError(
        err instanceof Error
          ? err.message
          : t("advancedTraining.couldNotEvaluateTheAdvancedPractice")
      );
    } finally {
      setEvaluating(false);
    }
  }

  async function handleGoogleTranslate() {
    if (!isAuthorMode()) return;
    if (!combinedSentence.trim()) {
      setTranslationError(
        t("advancedTraining.writeTheCombinedSentenceBeforeRequestingATranslation")
      );
      return;
    }

    setTranslating(true);
    setTranslationError(null);
    setGoogleTranslation(null);

    try {
      const result = await translateStudentLanguageToPortuguese(combinedSentence, language);
      setGoogleTranslation(result.translatedText);
    } catch (err) {
      setTranslationError(
        err instanceof Error
          ? err.message
          : t("common.couldNotTranslateTheSentenceWithGoogle")
      );
    } finally {
      setTranslating(false);
    }
  }

  function handleSpeakEnglish() {
    const englishText = combinedSentence.trim();

    if (!englishText) {
      setSpeechError(t("common.thereIsNoSentenceInTargetlanguageToPlay", { targetLanguage: (languageName) }));
      return;
    }

    if (!("speechSynthesis" in window)) {
      setSpeechError(
        t("common.speechPlaybackIsUnavailableInThisBrowser")
      );
      return;
    }

    cancelStudyAudio();
    setSpeechError(null);
    setEvaluationSpeaking(null);

    const utterance = new SpeechSynthesisUtterance(englishText);
    const voices = window.speechSynthesis.getVoices();
    const americanVoice = voices.find(
      (voice) => voice.lang.toLowerCase() === language.toLowerCase()
    ) ?? voices.find(
      (voice) => voice.lang.toLowerCase().split("-")[0] === language.split("-")[0]
    );

    if (americanVoice) {
      utterance.voice = americanVoice;
    }

    utterance.lang = language;
    utterance.rate = 0.9;
    utterance.pitch = 1;

    utterance.onstart = () => {
      setSpeaking(true);
    };

    utterance.onend = () => {
      setSpeaking(false);
    };

    utterance.onerror = () => {
      setSpeaking(false);
      setSpeechError(t("common.couldNotPlayTheSentenceInTargetlanguage", { targetLanguage: (languageName) }));
    };

    speakStudyAudio(utterance);
  }

  async function handleCopyEvaluationSentence(
    text: string,
    target: "corrected" | "better"
  ) {
    const textToCopy = text.trim();
    if (!textToCopy) return;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        // Compatibilidade com navegadores sem Clipboard API.
        const textarea = document.createElement("textarea");
        textarea.value = textToCopy;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        textarea.style.pointerEvents = "none";
        document.body.appendChild(textarea);
        try {
          textarea.select();
          if (!document.execCommand("copy")) {
            throw new Error(t("common.failedToCopyTheSentence"));
          }
        } finally {
          textarea.remove();
        }
      }
      setEvaluationCopyStatus({ target, status: "copied" });
    } catch {
      setEvaluationCopyStatus({ target, status: "error" });
    }
  }

  function handleSpeakEvaluationSentence(
    text: string,
    target: "corrected" | "better"
  ) {
    const englishText = text.trim();

    if (!englishText) {
      setSpeechError(t("common.thereIsNoSentenceInTargetlanguageToPlay", { targetLanguage: (languageName) }));
      return;
    }

    if (!("speechSynthesis" in window)) {
      setSpeechError(
        t("common.speechPlaybackIsUnavailableInThisBrowser")
      );
      return;
    }

    cancelStudyAudio();
    setSpeechError(null);
    setSpeaking(false);
    setEvaluationSpeaking(null);

    const utterance = new SpeechSynthesisUtterance(englishText);
    const voices = window.speechSynthesis.getVoices();
    const americanVoice = voices.find(
      (voice) => voice.lang.toLowerCase() === language.toLowerCase()
    ) ?? voices.find(
      (voice) => voice.lang.toLowerCase().split("-")[0] === language.split("-")[0]
    );

    if (americanVoice) {
      utterance.voice = americanVoice;
    }

    utterance.lang = language;
    utterance.rate = 0.9;
    utterance.pitch = 1;

    utterance.onstart = () => {
      setSpeaking(false);
      setEvaluationSpeaking(target);
    };

    utterance.onend = () => {
      setEvaluationSpeaking(null);
    };

    utterance.onerror = () => {
      setEvaluationSpeaking(null);
      setSpeechError(t("common.couldNotPlayTheSentenceInTargetlanguage", { targetLanguage: (languageName) }));
    };

    speakStudyAudio(utterance);
  }

  return (
    <section className="advanced-training" onPointerDown={studyEvents.onPointerDown} onScrollCapture={studyEvents.onScrollCapture}>
      <TrainingStudyTime module="advanced-training" language={language} paused={studyPaused} onTogglePause={toggleStudyPause} />
      <div className="training-toolbar">
        <button
          type="button"
          className="secondary-button"
          onClick={onBack}
        >
          
          {t("common.backToHashmap")}
        </button>

        {!loading && !error && (
          <button
            type="button"
            className="primary-button"
            onClick={generateNewRound}
          >
            
            {t("common.drawAgain")}
          </button>
        )}
      </div>

      <div className="training-page-header">
        <p className="eyebrow">{t("common.advancedPractice")}</p>
        <h1>{intention.intention}</h1>
        <p className="detail-english">{intention.targetIntention ?? intention.english}</p>

        {referenceExample && (
          <section className="training-intention-example">
            <TrainingExampleNavigator
              index={currentExampleIndex}
              total={exampleCount}
              onNext={() => setSelectedExampleIndex((current) => nextTrainingExampleIndex(current, exampleCount))}
            />
            <div className="example">
              <p>
                {renderHighlightedText(
                  referenceExample.pt,
                  referenceExample.ptIntent
                )}
              </p>
              <p className="english">
                {renderHighlightedText(
                  referenceExample.en,
                  referenceExample.enIntent
                )}
              </p>
            </div>
          </section>
        )}

        {intention.pattern && (
          <p className="training-pattern">{intention.pattern}</p>
        )}

        <p className="training-instruction">
          
          {t("advancedTraining.createTwoIndependentSentencesUsingTheRandomlySelectedItemsThen")}
        </p>
      </div>

      {loading && (
        <div className="status-card">
          <div className="spinner" />
          <p>{t("common.loadingVocabulary")}</p>
        </div>
      )}

      {!loading && error && (
        <div className="status-card error-card">
          <h2>{t("common.couldNotLoadThePractice")}</h2>
          <p>{error}</p>
        </div>
      )}

      {!loading && !error && !hasEnoughVocabulary && (
        <div className="status-card error-card">
          <h2>{t("advancedTraining.notEnoughVocabulary")}</h2>
          <p>
            
            {t("advancedTraining.advancedPracticeRequiresAtLeast2Verbs2Adjectives2")}
          </p>
        </div>
      )}

      {!loading && !error && hasEnoughVocabulary && (
        <>
          <div className="advanced-training-grid" ref={trainingGridRef}>
            <article className="training-group-card">
              <p className="eyebrow">{t("advancedTraining.verbs")}</p>

              <div className="training-token-list">
                {trainingItems.verbs.map((verb) => (
                  <div className="training-token" key={verb.id}>
                    <strong>
                      {verb.base}
                      {verb.type && ` (${verb.type.toUpperCase()})`}
                    </strong>
                    <span>{verb.meanings?.join(" / ")}</span>

                    <div className="training-verb-forms">
                      <div className="training-verb-form">
                        <span>{t("common.present")}</span>
                        <strong>
                          {verb.thirdPerson
                            ? `${verb.base} / ${verb.thirdPerson}`
                            : verb.base}
                        </strong>
                      </div>

                      {verb.past && (
                        <div className="training-verb-form">
                          <span>{t("common.past")}</span>
                          <strong>{verb.past}</strong>
                        </div>
                      )}

                      {verb.pastParticiple && (
                        <div className="training-verb-form">
                          <span>{t("common.participle")}</span>
                          <strong>{verb.pastParticiple}</strong>
                        </div>
                      )}

                    </div>
                  </div>
                ))}
              </div>
            </article>

            <article className="training-group-card">
              <p className="eyebrow">{t("advancedTraining.adjectives")}</p>

              <div className="training-token-list">
                {trainingItems.adjectives.map((adjective) => (
                  <div className="training-token" key={adjective.id}>
                    <strong>{adjective.adjective}</strong>
                    <span>{adjective.meanings?.join(" / ")}</span>
                  </div>
                ))}
              </div>
            </article>

            <article className="training-group-card">
              <p className="eyebrow">{t("advancedTraining.nouns")}</p>

              <div className="training-token-list">
                {trainingItems.nouns.map((noun) => (
                  <div className="training-token" key={noun.id}>
                    <strong>{noun.noun}</strong>
                    <span>{noun.meanings?.join(" / ")}</span>
                  </div>
                ))}
              </div>
            </article>

            <article className="training-group-card connectors-card">
              <p className="eyebrow">{t("advancedTraining.availableConnectors")}</p>

              <div className="training-token-list">
                {trainingItems.connectors.map((connector) => (
                  <div className="training-token" key={connector.id}>
                    <strong>{connector.connector}</strong>

                    {connectorMeaning(connector) && (
                      <span>{connectorMeaning(connector)}</span>
                    )}

                    {connector.type && (
                      <small>{connector.type}</small>
                    )}
                  </div>
                ))}
              </div>
            </article>
          </div>

          <div className="advanced-writing-grid">
            <div className="training-writing-area">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.55rem",
                  marginBottom: "0.35rem"
                }}
              >
                <label htmlFor="advanced-sentence-one" style={{ margin: 0 }}>
                  
                  {t("advancedTraining.sentence1")}
                </label>

                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => handleCopyDraftSentence("sentenceOne")}
                  disabled={!sentenceOne.trim()}
                  title={draftCopyStatus.sentenceOne === "copied"
                    ? t("advancedTraining.sentence1Copied")
                    : draftCopyStatus.sentenceOne === "error"
                      ? t("advancedTraining.couldNotCopySentence1")
                      : t("advancedTraining.copySentence1")}
                  aria-label={draftCopyStatus.sentenceOne === "copied"
                    ? t("advancedTraining.sentence1CopiedToTheClipboard")
                    : t("advancedTraining.copySentence1ToTheClipboard")}
                  style={{
                    width: "2.25rem",
                    minWidth: "2.25rem",
                    height: "2.25rem",
                    minHeight: "2.25rem",
                    padding: 0,
                    borderRadius: "999px",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0
                  }}
                >
                  {draftCopyStatus.sentenceOne === "copied" ? (
                    <span aria-hidden="true">✓</span>
                  ) : draftCopyStatus.sentenceOne === "error" ? (
                    <span aria-hidden="true">!</span>
                  ) : (
                    <svg
                      aria-hidden="true"
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="9" y="9" width="13" height="13" rx="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                  )}
                </button>

                {sentenceOne.length > 0 && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => handleClearSentence("sentenceOne")}
                    title={t("advancedTraining.clearSentence1")}
                    aria-label={t("advancedTraining.clearSentence1")}
                    style={{
                      width: "2.25rem",
                      minWidth: "2.25rem",
                      height: "2.25rem",
                      minHeight: "2.25rem",
                      padding: 0,
                      borderRadius: "999px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0
                    }}
                  >
                    <svg
                      aria-hidden="true"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M3 6h18" />
                      <path d="M8 6V4h8v2" />
                      <path d="M19 6l-1 14H6L5 6" />
                      <path d="M10 11v5" />
                      <path d="M14 11v5" />
                    </svg>
                  </button>
                )}

                {showDictationButton && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => handleToggleDictation("sentenceOne")}
                    title={
                      dictating && dictationTarget === "sentenceOne"
                        ? t("common.stopDictation")
                        : t("advancedTraining.dictateSentence1InEnglish")
                    }
                    aria-label={
                      dictating && dictationTarget === "sentenceOne"
                        ? t("advancedTraining.stopDictatingSentence1")
                        : t("advancedTraining.dictateSentence1InEnglish")
                    }
                    aria-pressed={dictating && dictationTarget === "sentenceOne"}
                    style={{
                      width: "2.25rem",
                      minWidth: "2.25rem",
                      height: "2.25rem",
                      minHeight: "2.25rem",
                      padding: 0,
                      borderRadius: "999px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      color:
                        dictating && dictationTarget === "sentenceOne"
                          ? "var(--bad)"
                          : undefined,
                      boxShadow:
                        dictating && dictationTarget === "sentenceOne"
                          ? "0 0 0 2px rgba(220, 38, 38, 0.18)"
                          : undefined
                    }}
                  >
                    <svg
                      aria-hidden="true"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="9" y="2" width="6" height="11" rx="3" />
                      <path d="M5 10a7 7 0 0 0 14 0" />
                      <path d="M12 17v5" />
                      <path d="M8 22h8" />
                    </svg>
                  </button>
                )}
              </div>

              <textarea
                id="advanced-sentence-one"
                rows={4}
                placeholder={t("advancedTraining.createTheFirstSentenceInTargetlanguage", { targetLanguage: (languageName) })}
                ref={sentenceOneRef}
                defaultValue=""
                onBlur={(event) => setSentenceOne(event.currentTarget.value)}
                onCompositionEnd={(event) => setSentenceOne(event.currentTarget.value)}
                onChange={(event) => {
                  // Update the controlled value before notifying study tracking.
                  setSentenceOne(event.target.value);
                  const snapshot = completedInput(event.target.value, event.target.selectionStart, event.nativeEvent as InputEvent);
                  if (snapshot !== undefined) setSentenceOneSnapshot(snapshot);
                  setDraftCopyStatus((current) => ({ ...current, sentenceOne: "idle" }));
                  setEvaluation(null);
    setEvaluationCopyStatus(null);
                  setEvaluationError(null);
                  recordStudyActivity();
                }}
              />
              {language === "en-US" && <FrameworkAnalysis catalog={catalog} authorMode={isAuthorMode()} text={sentenceOneSnapshot} intention={intention} framework="Auto" />}
              {draftCopyStatus.sentenceOne !== "idle" && (
                <p role="status" aria-live="polite" style={{ margin: "0.35rem 0 0", fontSize: "0.85rem", color: draftCopyStatus.sentenceOne === "copied" ? "var(--good)" : "var(--bad)" }}>
                  {draftCopyStatus.sentenceOne === "copied" ? t("advancedTraining.sentence1Copied") : t("advancedTraining.couldNotCopySentence1")}
                </p>
              )}
            </div>

            <div className="training-writing-area">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.55rem",
                  marginBottom: "0.35rem"
                }}
              >
                <label htmlFor="advanced-sentence-two" style={{ margin: 0 }}>
                  
                  {t("advancedTraining.sentence2")}
                </label>

                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => handleCopyDraftSentence("sentenceTwo")}
                  disabled={!sentenceTwo.trim()}
                  title={draftCopyStatus.sentenceTwo === "copied"
                    ? t("advancedTraining.sentence2Copied")
                    : draftCopyStatus.sentenceTwo === "error"
                      ? t("advancedTraining.couldNotCopySentence2")
                      : t("advancedTraining.copySentence2")}
                  aria-label={draftCopyStatus.sentenceTwo === "copied"
                    ? t("advancedTraining.sentence2CopiedToTheClipboard")
                    : t("advancedTraining.copySentence2ToTheClipboard")}
                  style={{
                    width: "2.25rem",
                    minWidth: "2.25rem",
                    height: "2.25rem",
                    minHeight: "2.25rem",
                    padding: 0,
                    borderRadius: "999px",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0
                  }}
                >
                  {draftCopyStatus.sentenceTwo === "copied" ? (
                    <span aria-hidden="true">✓</span>
                  ) : draftCopyStatus.sentenceTwo === "error" ? (
                    <span aria-hidden="true">!</span>
                  ) : (
                    <svg
                      aria-hidden="true"
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="9" y="9" width="13" height="13" rx="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                  )}
                </button>

                {sentenceTwo.length > 0 && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => handleClearSentence("sentenceTwo")}
                    title={t("advancedTraining.clearSentence2")}
                    aria-label={t("advancedTraining.clearSentence2")}
                    style={{
                      width: "2.25rem",
                      minWidth: "2.25rem",
                      height: "2.25rem",
                      minHeight: "2.25rem",
                      padding: 0,
                      borderRadius: "999px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0
                    }}
                  >
                    <svg
                      aria-hidden="true"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M3 6h18" />
                      <path d="M8 6V4h8v2" />
                      <path d="M19 6l-1 14H6L5 6" />
                      <path d="M10 11v5" />
                      <path d="M14 11v5" />
                    </svg>
                  </button>
                )}

                {showDictationButton && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => handleToggleDictation("sentenceTwo")}
                    title={
                      dictating && dictationTarget === "sentenceTwo"
                        ? t("common.stopDictation")
                        : t("advancedTraining.dictateSentence2InEnglish")
                    }
                    aria-label={
                      dictating && dictationTarget === "sentenceTwo"
                        ? t("advancedTraining.stopDictatingSentence2")
                        : t("advancedTraining.dictateSentence2InEnglish")
                    }
                    aria-pressed={dictating && dictationTarget === "sentenceTwo"}
                    style={{
                      width: "2.25rem",
                      minWidth: "2.25rem",
                      height: "2.25rem",
                      minHeight: "2.25rem",
                      padding: 0,
                      borderRadius: "999px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      color:
                        dictating && dictationTarget === "sentenceTwo"
                          ? "var(--bad)"
                          : undefined,
                      boxShadow:
                        dictating && dictationTarget === "sentenceTwo"
                          ? "0 0 0 2px rgba(220, 38, 38, 0.18)"
                          : undefined
                    }}
                  >
                    <svg
                      aria-hidden="true"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="9" y="2" width="6" height="11" rx="3" />
                      <path d="M5 10a7 7 0 0 0 14 0" />
                      <path d="M12 17v5" />
                      <path d="M8 22h8" />
                    </svg>
                  </button>
                )}
              </div>

              <textarea
                id="advanced-sentence-two"
                rows={4}
                placeholder={t("advancedTraining.createTheSecondSentenceInTargetlanguage", { targetLanguage: (languageName) })}
                ref={sentenceTwoRef}
                defaultValue=""
                onBlur={(event) => setSentenceTwo(event.currentTarget.value)}
                onCompositionEnd={(event) => setSentenceTwo(event.currentTarget.value)}
                onChange={(event) => {
                  // Update the controlled value before notifying study tracking.
                  setSentenceTwo(event.target.value);
                  const snapshot = completedInput(event.target.value, event.target.selectionStart, event.nativeEvent as InputEvent);
                  if (snapshot !== undefined) setSentenceTwoSnapshot(snapshot);
                  setDraftCopyStatus((current) => ({ ...current, sentenceTwo: "idle" }));
                  setEvaluation(null);
    setEvaluationCopyStatus(null);
                  setEvaluationError(null);
                  recordStudyActivity();
                }}
              />
              {language === "en-US" && <FrameworkAnalysis catalog={catalog} authorMode={isAuthorMode()} text={sentenceTwoSnapshot} intention={intention} framework="Auto" />}
              {draftCopyStatus.sentenceTwo !== "idle" && (
                <p role="status" aria-live="polite" style={{ margin: "0.35rem 0 0", fontSize: "0.85rem", color: draftCopyStatus.sentenceTwo === "copied" ? "var(--good)" : "var(--bad)" }}>
                  {draftCopyStatus.sentenceTwo === "copied" ? t("advancedTraining.sentence2Copied") : t("advancedTraining.couldNotCopySentence2")}
                </p>
              )}
            </div>
          </div>

          <div className="training-writing-area combined-sentence-area">
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.55rem",
                marginBottom: "0.35rem"
              }}
            >
              <label htmlFor="advanced-combined-sentence" style={{ margin: 0 }}>
                
                {t("advancedTraining.combineTheTwoIdeas")}
              </label>

              {combinedSentence.length > 0 && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={handleClearStudentText}
                  title={t("common.clearSentence")}
                  aria-label={t("common.clearSentence")}
                  style={{
                    width: "2.25rem",
                    minWidth: "2.25rem",
                    height: "2.25rem",
                    minHeight: "2.25rem",
                    padding: 0,
                    borderRadius: "999px",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0
                  }}
                >
                  <svg
                    aria-hidden="true"
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M3 6h18" />
                    <path d="M8 6V4h8v2" />
                    <path d="M19 6l-1 14H6L5 6" />
                    <path d="M10 11v5" />
                    <path d="M14 11v5" />
                  </svg>
                </button>
              )}

              {showDictationButton && (
                <button
                type="button"
                className="secondary-button"
                onClick={() => handleToggleDictation("combined")}
                title={dictating && dictationTarget === "combined" ? t("common.stopDictation") : t("common.dictateASentenceInEnglish")}
                aria-label={dictating && dictationTarget === "combined" ? t("common.stopDictation") : t("common.dictateASentenceInEnglish")}
                aria-pressed={dictating && dictationTarget === "combined"}
                style={{
                  width: "2.25rem",
                  minWidth: "2.25rem",
                  height: "2.25rem",
                  minHeight: "2.25rem",
                  padding: 0,
                  borderRadius: "999px",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  color: dictating && dictationTarget === "combined" ? "var(--bad)" : undefined,
                  boxShadow: dictating && dictationTarget === "combined"
                    ? "0 0 0 2px rgba(220, 38, 38, 0.18)"
                    : undefined
                }}
              >
                <svg
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="9" y="2" width="6" height="11" rx="3" />
                  <path d="M5 10a7 7 0 0 0 14 0" />
                  <path d="M12 17v5" />
                  <path d="M8 22h8" />
                </svg>
                </button>
              )}

              <button
                type="button"
                className="secondary-button"
                onClick={handleCopyStudentText}
                disabled={!combinedSentence.trim()}
                title={
                  copyStatus === "copied"
                    ? t("common.sentenceCopied")
                    : copyStatus === "error"
                      ? t("common.copyError")
                      : t("common.copySentence")
                }
                aria-label={
                  copyStatus === "copied"
                    ? t("common.sentenceCopied")
                    : copyStatus === "error"
                      ? t("common.errorCopyingTheSentence")
                      : t("common.copySentenceToTheClipboard")
                }
                style={{
                  width: "2.25rem",
                  minWidth: "2.25rem",
                  height: "2.25rem",
                  minHeight: "2.25rem",
                  padding: 0,
                  borderRadius: "999px",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0
                }}
              >
                {copyStatus === "copied" ? (
                  <span aria-hidden="true">✓</span>
                ) : (
                  <svg
                    aria-hidden="true"
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="9" y="9" width="13" height="13" rx="2" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                )}
              </button>

              <button
                type="button"
                className="secondary-button"
                onClick={handleOpenGoogleTranslate}
                disabled={!combinedSentence.trim()}
                title={t("common.openInGoogleTranslateEnglishPortuguese")}
                aria-label={t("common.openSentenceInGoogleTranslateFromEnglishToPortuguese")}
                style={{
                  width: "2.25rem",
                  minWidth: "2.25rem",
                  height: "2.25rem",
                  minHeight: "2.25rem",
                  padding: "0.28rem",
                  borderRadius: "999px",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  overflow: "hidden"
                }}
              >
                <GoogleTranslateIcon size={22} />
              </button>

              <button
                type="button"
                className="secondary-button"
                onClick={handlePrintWorksheet}
                disabled={!hasEnoughVocabulary}
                title={t("common.printWorksheetA4")}
                aria-label={t("advancedTraining.printAdvancedPracticeWorksheet")}
                style={{
                  width: "2.25rem",
                  minWidth: "2.25rem",
                  height: "2.25rem",
                  minHeight: "2.25rem",
                  padding: 0,
                  borderRadius: "999px",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0
                }}
              >
                <svg
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M6 9V3h12v6" />
                  <rect x="6" y="14" width="12" height="8" rx="1" />
                  <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                  <path d="M18 12h.01" />
                </svg>
              </button>
            </div>

            <textarea
              id="advanced-combined-sentence"
              rows={5}
              placeholder={t("advancedTraining.useOneOrMoreConnectorsToCombineYourTwoSentences")}
              ref={combinedSentenceRef}
              defaultValue=""
              onBlur={(event) => setCombinedSentence(event.currentTarget.value)}
              onCompositionEnd={(event) => setCombinedSentence(event.currentTarget.value)}
              onChange={(event) => {
                // Update the controlled value before notifying study tracking.
                setCombinedSentence(event.target.value);
                const snapshot = completedInput(event.target.value, event.target.selectionStart, event.nativeEvent as InputEvent);
                if (snapshot !== undefined) setCombinedSentenceSnapshot(snapshot);
                setCopyStatus("idle");
                setEvaluation(null);
    setEvaluationCopyStatus(null);
                setEvaluationError(null);
                setGoogleTranslation(null);
                setTranslationError(null);
                setSpeechError(null);
                setSpeaking(false);
                setEvaluationSpeaking(null);

                if ("speechSynthesis" in window) {
                  cancelStudyAudio();
                }
                recordStudyActivity();
              }}
            />
            {language === "en-US" && <FrameworkAnalysis catalog={catalog} authorMode={isAuthorMode()} text={combinedSentenceSnapshot} intention={intention} framework="Auto" />}

            {renderIntentionFeedback(combinedSentenceValidation)}

            {dictationError && (
              <p
                role="alert"
                style={{
                  margin: "0.45rem 0 0",
                  color: "var(--bad)",
                  fontSize: "0.9rem"
                }}
              >
                {dictationError}
              </p>
            )}

            <div className="training-action-buttons">
              {AI_ENABLED && isAuthorMode() && (
                <button
                  type="button"
                  className="primary-button"
                  onClick={handleEvaluate}
                  disabled={
                    evaluating ||
                    !sentenceOne.trim() ||
                    !sentenceTwo.trim() ||
                    !combinedSentence.trim()
                  }
                >
                  {evaluating
                    ? t("common.evaluatingWithAi")
                    : t("common.evaluateWithAi")}
                </button>
              )}

              {isAuthorMode() && (
                <button
                type="button"
                className="secondary-button"
                onClick={handleGoogleTranslate}
                disabled={translating || !combinedSentence.trim()}
              >
                <GoogleTranslateIcon size={18} />
                {" "}
                {translating
                  ? "Traduzindo..."
                  : t("common.translateWithGoogle")}
              </button>
              )}
            </div>
          </div>

          {isAuthorMode() && translationError && (
            <div className="status-card error-card google-translation-error">
              <h2>{t("common.couldNotTranslateTheSentence")}</h2>
              <p>{translationError}</p>
            </div>
          )}

          {isAuthorMode() && googleTranslation && (
            <>
              <section className="status-card google-translation-card" ref={googleTranslationCardRef}>
                <p className="eyebrow">{t("common.googleTranslation")}</p>
                <h2>{t("common.portugueseVersion")}</h2>
                <p>{googleTranslation}</p>
              </section>

              <div className="training-action-buttons">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={handleSpeakEnglish}
                  disabled={speaking || !combinedSentence.trim()}
                >
                  {speaking ? "🔊 " + t("common.playing") : "🔊 " + t("common.listenInTargetlanguage", { targetLanguage: (languageName) })}
                </button>
              </div>
            </>
          )}

          {speechError && (
            <div className="status-card error-card google-translation-error">
              <h2>{t("common.couldNotPlayTheAudio")}</h2>
              <p>{speechError}</p>
            </div>
          )}

          {AI_ENABLED && isAuthorMode() && evaluationError && (
            <div className="status-card error-card ai-evaluation-error">
              <h2>{t("advancedTraining.couldNotEvaluateThePractice")}</h2>
              <p>{evaluationError}</p>
            </div>
          )}

          {AI_ENABLED && isAuthorMode() && evaluation && (
            <section className="ai-evaluation-card" ref={aiEvaluationCardRef}>
              <div className="ai-evaluation-header">
                <div>
                  <p className="eyebrow">{t("common.aiEvaluation")}</p>
                  <h2>{t("advancedTraining.advancedPracticeResults")}</h2>
                </div>

                <div className="ai-score">
                  <strong>{evaluation.score}</strong>
                  <span>/ 10</span>
                </div>
              </div>

              <div className="ai-evaluation-grid">
                <div>
                  <span>{t("common.grammar")}</span>
                  <strong>{evaluation.grammar}</strong>
                </div>

                <div>
                  <span>{t("common.naturalness")}</span>
                  <strong>{evaluation.naturalness}</strong>
                </div>

                <div>
                  <span>{t("common.communicativeIntention")}</span>
                  <strong>
                    {evaluation.intentionUsedCorrectly
                      ? t("common.correct")
                      : t("common.needsImprovement")}
                  </strong>
                </div>

                <div>
                  <span>{t("advancedTraining.vocabularyAndConnectors")}</span>
                  <strong>
                    {evaluation.vocabularyUsedCorrectly
                      ? t("common.goodUse")
                      : t("common.needsImprovement")}
                  </strong>
                </div>
              </div>

              <div className="ai-feedback-section">
                <h3>{t("common.feedback")}</h3>
                <p>{evaluation.feedbackPt}</p>
              </div>

              <div className="ai-feedback-section">
                <h3>{t("common.correction")}</h3>

                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "flex-start",
                    gap: "0.6rem",
                    width: "100%"
                  }}
                >
                  <p className="english" style={{ margin: 0, width: "100%", overflowWrap: "anywhere" }}>
                    {evaluation.correctedSentence}
                  </p>

                  <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() =>
                      handleSpeakEvaluationSentence(
                        evaluation.correctedSentence,
                        "corrected"
                      )
                    }
                    disabled={evaluationSpeaking === "corrected"}
                    title={t("common.listenToTheCorrectionInEnglish")}
                    aria-label={t("common.listenToTheCorrectionInEnglish")}
                    style={{
                      width: "2.5rem",
                      minWidth: "2.5rem",
                      height: "2.5rem",
                      minHeight: "2.5rem",
                      padding: 0,
                      borderRadius: "999px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0
                    }}
                  >
                    <span aria-hidden="true">🔊</span>
                  </button>

                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() =>
                      handleCopyEvaluationSentence(
                        evaluation.correctedSentence,
                        "corrected"
                      )
                    }
                    disabled={!evaluation.correctedSentence.trim()}
                    title={
                      evaluationCopyStatus?.target === "corrected"
                        ? evaluationCopyStatus.status === "copied"
                          ? t("common.sentenceCopied")
                          : t("common.couldNotCopyTheSentence")
                        : t("common.copyCorrection")
                    }
                    aria-label={
                      evaluationCopyStatus?.target === "corrected" &&
                      evaluationCopyStatus.status === "copied"
                        ? t("common.sentenceCopiedToTheClipboard")
                        : t("common.copyCorrectionToTheClipboard")
                    }
                    style={{
                      width: "2.5rem",
                      minWidth: "2.5rem",
                      height: "2.5rem",
                      minHeight: "2.5rem",
                      padding: 0,
                      borderRadius: "999px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0
                    }}
                  >
                    {evaluationCopyStatus?.target === "corrected" &&
                    evaluationCopyStatus.status === "copied" ? (
                      <span aria-hidden="true" style={{ color: "var(--good)" }}>✓</span>
                    ) : (
                      <svg
                        aria-hidden="true"
                        width="19"
                        height="19"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <rect x="8" y="8" width="12" height="12" rx="2" />
                        <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
                      </svg>
                    )}
                  </button>

                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => handleOpenEvaluationGoogleTranslate(evaluation.correctedSentence)}
                    disabled={!evaluation.correctedSentence.trim()}
                    title={t("common.translateCorrectionInGoogleTranslateEnglishPortuguese")}
                    aria-label={t("common.openCorrectionInGoogleTranslateFromEnglishToPortuguese")}
                    style={{
                      width: "2.5rem",
                      minWidth: "2.5rem",
                      height: "2.5rem",
                      minHeight: "2.5rem",
                      padding: "0.32rem",
                      borderRadius: "999px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      overflow: "hidden"
                    }}
                  >
                    <GoogleTranslateIcon size={22} />
                  </button>
                  </div>
                </div>
              </div>

              <div className="ai-feedback-section">
                <h3>{t("common.moreNaturalVersion")}</h3>

                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "flex-start",
                    gap: "0.6rem",
                    width: "100%"
                  }}
                >
                  <p className="english" style={{ margin: 0, width: "100%", overflowWrap: "anywhere" }}>
                    {evaluation.betterVersion}
                  </p>

                  <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() =>
                      handleSpeakEvaluationSentence(
                        evaluation.betterVersion,
                        "better"
                      )
                    }
                    disabled={evaluationSpeaking === "better"}
                    title={t("common.listenToTheMoreNaturalVersionInEnglish")}
                    aria-label={t("common.listenToTheMoreNaturalVersionInEnglish")}
                    style={{
                      width: "2.5rem",
                      minWidth: "2.5rem",
                      height: "2.5rem",
                      minHeight: "2.5rem",
                      padding: 0,
                      borderRadius: "999px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0
                    }}
                  >
                    <span aria-hidden="true">🔊</span>
                  </button>

                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() =>
                      handleCopyEvaluationSentence(
                        evaluation.betterVersion,
                        "better"
                      )
                    }
                    disabled={!evaluation.betterVersion.trim()}
                    title={
                      evaluationCopyStatus?.target === "better"
                        ? evaluationCopyStatus.status === "copied"
                          ? t("common.sentenceCopied")
                          : t("common.couldNotCopyTheSentence")
                        : t("common.copyTheMoreNaturalVersion")
                    }
                    aria-label={
                      evaluationCopyStatus?.target === "better" &&
                      evaluationCopyStatus.status === "copied"
                        ? t("common.sentenceCopiedToTheClipboard")
                        : t("common.copyTheMoreNaturalVersionToTheClipboard")
                    }
                    style={{
                      width: "2.5rem",
                      minWidth: "2.5rem",
                      height: "2.5rem",
                      minHeight: "2.5rem",
                      padding: 0,
                      borderRadius: "999px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0
                    }}
                  >
                    {evaluationCopyStatus?.target === "better" &&
                    evaluationCopyStatus.status === "copied" ? (
                      <span aria-hidden="true" style={{ color: "var(--good)" }}>✓</span>
                    ) : (
                      <svg
                        aria-hidden="true"
                        width="19"
                        height="19"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <rect x="8" y="8" width="12" height="12" rx="2" />
                        <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
                      </svg>
                    )}
                  </button>

                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => handleOpenEvaluationGoogleTranslate(evaluation.betterVersion)}
                    disabled={!evaluation.betterVersion.trim()}
                    title={t("common.translateTheMoreNaturalVersionInGoogleTranslateEnglishPortuguese")}
                    aria-label={t("common.openTheMoreNaturalVersionInGoogleTranslateFromEnglish")}
                    style={{
                      width: "2.5rem",
                      minWidth: "2.5rem",
                      height: "2.5rem",
                      minHeight: "2.5rem",
                      padding: "0.32rem",
                      borderRadius: "999px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      overflow: "hidden"
                    }}
                  >
                    <GoogleTranslateIcon size={22} />
                  </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {AI_ENABLED && isAuthorMode() && evaluation && (
            <div className="training-toolbar" style={{ marginTop: "1rem", marginBottom: "1rem" }}>
              <button
                type="button"
                className="primary-button"
                onClick={generateNewRound}
              >
                
                {t("common.drawAgain")}
              </button>
            </div>
          )}
        </>
      )}

      {/* Folha A4 exclusiva para impressão, sem interferir na interface. */}
      <style>{`
        @media screen {
          .advanced-training-print-sheet { display: none !important; }
        }
        @media print {
          @page { size: A4 portrait; margin: 11mm 11mm 11mm 25.4mm; }
          body * { visibility: hidden !important; }
          .advanced-training > :not(.advanced-training-print-sheet):not(style) { display: none !important; }
          .advanced-training-print-sheet,
          .advanced-training-print-sheet * { visibility: visible !important; }
          .advanced-training-print-sheet {
            display: block !important;
            position: absolute !important;
            top: 0 !important;
            left: 0 !important;
            width: 100% !important;
            padding: 0 !important;
            margin: 0 !important;
            background: white !important;
            color: var(--text) !important;
            font: 9.5pt/1.27 Arial, Helvetica, sans-serif !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .advanced-training-print-sheet * { box-sizing: border-box; }
          .advanced-training-print-sheet h1,
          .advanced-training-print-sheet h2,
          .advanced-training-print-sheet p { margin: 0; }
          .advanced-training-print-sheet .worksheet-top {
            border-bottom: 2px solid var(--accent);
            padding-bottom: 2.5mm;
            margin-bottom: 3mm;
          }
          .advanced-training-print-sheet .worksheet-eyebrow {
            color: var(--accent);
            font-size: 8pt;
            letter-spacing: .7px;
            font-weight: 700;
            margin-bottom: 1mm;
          }
          .advanced-training-print-sheet .worksheet-intention {
            font-size: 16pt;
            line-height: 1.17;
            font-weight: 750;
            margin-bottom: 1mm;
          }
          .advanced-training-print-sheet .worksheet-english {
            color: var(--accent);
            font-size: 12pt;
            font-weight: 700;
          }
          .advanced-training-print-sheet .worksheet-section {
            margin-bottom: 3mm;
            break-inside: avoid;
          }
          .advanced-training-print-sheet .worksheet-section-title {
            font-size: 9pt;
            font-weight: 700;
            margin-bottom: 1.5mm;
          }
          .advanced-training-print-sheet .worksheet-example {
            background: var(--surface-soft) !important;
            padding: 2mm 3mm;
            border-radius: 2mm;
          }
          .advanced-training-print-sheet .worksheet-example p + p { margin-top: 1mm; }
          .advanced-training-print-sheet .worksheet-example-pt .intention-highlight {
            color: var(--warning) !important;
            background: var(--warning-soft) !important;
            font-weight: 700;
          }
          .advanced-training-print-sheet .worksheet-example-en { color: var(--accent-hover) !important; }
          .advanced-training-print-sheet .worksheet-example-en .intention-highlight {
            color: var(--accent-hover) !important;
            background: var(--accent-soft) !important;
            font-weight: 700;
          }
          .advanced-training-print-sheet .worksheet-pattern {
            font: 9pt/1.25 monospace;
            overflow-wrap: anywhere;
          }
          .advanced-training-print-sheet .worksheet-vocabulary {
            display: grid;
            grid-template-columns: 1.2fr 1fr 1fr;
            gap: 2.5mm;
            margin-bottom: 3mm;
            break-inside: avoid;
          }
          .advanced-training-print-sheet .worksheet-vocab-card {
            border: 1px solid var(--border-strong);
            border-radius: 2mm;
            padding: 2mm;
          }
          .advanced-training-print-sheet .worksheet-vocab-label {
            color: var(--accent);
            font-size: 8pt;
            font-weight: 700;
            letter-spacing: .5px;
            margin-bottom: 1mm;
          }
          .advanced-training-print-sheet .worksheet-vocab-item + .worksheet-vocab-item {
            border-top: 1px solid var(--border);
            margin-top: 2mm;
            padding-top: 2mm;
          }
          .advanced-training-print-sheet .worksheet-vocab-word {
            font-size: 10.5pt;
            font-weight: 700;
          }
          .advanced-training-print-sheet .worksheet-vocab-meaning {
            font-size: 8pt;
            color: var(--muted);
            overflow-wrap: anywhere;
            margin: .5mm 0 1mm !important;
          }
          .advanced-training-print-sheet .worksheet-verb-forms {
            font-size: 8pt;
            line-height: 1.32;
          }
          .advanced-training-print-sheet .worksheet-connectors {
            margin-bottom: 3mm;
            break-inside: avoid;
          }
          .advanced-training-print-sheet .worksheet-connector-grid {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 2mm;
          }
          .advanced-training-print-sheet .worksheet-connector {
            border: 1px solid var(--border-strong);
            border-radius: 2mm;
            padding: 2mm;
            min-width: 0;
          }
          .advanced-training-print-sheet .worksheet-connector strong {
            color: var(--accent-hover);
            font-size: 9pt;
            overflow-wrap: anywhere;
          }
          .advanced-training-print-sheet .worksheet-connector p {
            color: var(--muted);
            font-size: 8pt;
            overflow-wrap: anywhere;
            margin-top: 1mm;
          }
          .advanced-training-print-sheet .worksheet-writing-title {
            font-size: 9pt;
            font-weight: 700;
            margin-bottom: 1mm;
          }
          .advanced-training-print-sheet .worksheet-writing-instruction {
            color: var(--muted);
            font-size: 8pt;
            margin-bottom: 1mm;
          }
          .advanced-training-print-sheet .worksheet-writing-block {
            margin-top: 2mm;
            break-inside: avoid;
          }
          .advanced-training-print-sheet .worksheet-writing-line {
            height: 8mm;
            border-bottom: 1px solid var(--border-strong);
          }
        }
      `}</style>

      <div className="advanced-training-print-sheet" aria-hidden="true">
        <header className="worksheet-top">
          <p className="worksheet-eyebrow">{t("advancedTraining.brazilianEnglishJourneyAdvancedPractice")}</p>
          <h1 className="worksheet-intention">{intention.intention}</h1>
          <p className="worksheet-english">{intention.targetIntention ?? intention.english}</p>
        </header>

        {intention.examples && intention.examples.length > 0 && (
          <section className="worksheet-section">
            <h2 className="worksheet-section-title">{t("common.example")}</h2>
            <div className="worksheet-example">
              <p className="worksheet-example-pt">
                {renderHighlightedText(intention.examples[0].pt, intention.examples[0].ptIntent)}
              </p>
              <p className="worksheet-example-en">
                {renderHighlightedText(intention.examples[0].en, intention.examples[0].enIntent)}
              </p>
            </div>
          </section>
        )}

        {intention.pattern && (
          <section className="worksheet-section">
            <h2 className="worksheet-section-title">{t("common.usagePattern")}</h2>
            <p className="worksheet-pattern">{intention.pattern}</p>
          </section>
        )}

        {hasEnoughVocabulary && (
          <>
            <section className="worksheet-vocabulary">
              <div className="worksheet-vocab-card">
                <p className="worksheet-vocab-label">{t("advancedTraining.verbs")}</p>
                {trainingItems.verbs.map((verb) => (
                  <div className="worksheet-vocab-item" key={verb.id}>
                    <p className="worksheet-vocab-word">{verb.base}{verb.type && ` (${verb.type.toUpperCase()})`}</p>
                    <p className="worksheet-vocab-meaning">{verb.meanings?.join(" / ")}</p>
                    <div className="worksheet-verb-forms">
                      <p><strong>{t("common.present")}</strong> {verb.base}{verb.thirdPerson ? ` / ${verb.thirdPerson}` : ""}</p>
                      <p><strong>{t("common.past")}</strong> {verb.past ?? "—"}</p>
                      <p><strong>{t("common.participle")}</strong> {verb.pastParticiple ?? "—"}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="worksheet-vocab-card">
                <p className="worksheet-vocab-label">{t("advancedTraining.adjectives")}</p>
                {trainingItems.adjectives.map((adjective) => (
                  <div className="worksheet-vocab-item" key={adjective.id}>
                    <p className="worksheet-vocab-word">{adjective.adjective}</p>
                    <p className="worksheet-vocab-meaning">{adjective.meanings?.join(" / ")}</p>
                  </div>
                ))}
              </div>
              <div className="worksheet-vocab-card">
                <p className="worksheet-vocab-label">{t("advancedTraining.nounsBilingual")}</p>
                {trainingItems.nouns.map((noun) => (
                  <div className="worksheet-vocab-item" key={noun.id}>
                    <p className="worksheet-vocab-word">{noun.noun}</p>
                    <p className="worksheet-vocab-meaning">{noun.meanings?.join(" / ")}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="worksheet-connectors">
              <h2 className="worksheet-section-title">{t("advancedTraining.availableConnectorsEnUsPtBr")}</h2>
              <div className="worksheet-connector-grid">
                {trainingItems.connectors.map((connector) => (
                  <div className="worksheet-connector" key={connector.id}>
                    <strong>{connector.connector}</strong>
                    <p>{connectorMeaning(connector)}</p>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        <section className="worksheet-writing">
          <h2 className="worksheet-writing-title">{t("common.myWritingPractice")}</h2>
          <p className="worksheet-writing-instruction">
            
            {t("advancedTraining.createTwoSentencesInEnglishUsingTheRandomlySelectedVocabulary")}
          </p>
          {([t("advancedTraining.sentence1"), t("advancedTraining.sentence2"), t("advancedTraining.combineTheTwoIdeas")] as const).map((title) => (
            <div className="worksheet-writing-block" key={title}>
              <h2 className="worksheet-writing-title">{title}</h2>
              {Array.from({ length: 3 }, (_, index) => (
                <div className="worksheet-writing-line" key={index} />
              ))}
            </div>
          ))}
        </section>
      </div>
    </section>
  );
}
