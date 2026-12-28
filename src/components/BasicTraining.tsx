import { completedInput } from "./framework/inputBoundary";
import { FrameworkAnalysis } from "./framework/FrameworkAnalysis";
import { useExampleAudio } from "../features/study/useExampleAudio";
import { speakStudyAudio, cancelStudyAudio } from "../features/study/studyAudio";
import { useTrainingStudy, type TrainingStudyReporter } from "../features/study/useTrainingStudy";
import { TrainingStudyTime } from "../features/study/TrainingStudyTime";
import { TrainingExampleNavigator } from "./TrainingExampleNavigator";
import { nextTrainingExampleIndex, trainingExampleIndex } from "../utils/trainingExampleNavigation";
import { t, languageName as localizedLanguageName } from "../i18n";
import { useTranslation } from "react-i18next";
import { isAuthorMode } from "../utils/authorMode";
import { GoogleTranslateIcon } from "./GoogleTranslateIcon";
import { LANGUAGES, type SourceLanguage, type StudentLanguage } from "../config/languages";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MentalIntention } from "../types/hashmap";
import {
  evaluateTrainingWithAI,
  type AIEvaluationResult
} from "../services/aiEvaluationService";
import { translateBetweenLanguages } from "../services/googleTranslateService";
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

  const index = text.toLocaleLowerCase().indexOf(highlight.toLocaleLowerCase());

  if (index === -1) {
    return text;
  }

  const before = text.slice(0, index);
  const after = text.slice(index + highlight.length);

  return (
    <>
      {before}
      <strong className="intention-highlight">
        {text.slice(index, index + highlight.length)}
      </strong>
      {after}
    </>
  );
}

interface BasicTrainingProps {
  catalog?: readonly MentalIntention[];
  onStudyState?: TrainingStudyReporter;
  intention?: MentalIntention;
  language: StudentLanguage;
  sourceLanguage: SourceLanguage;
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
  examples?: Array<{
    en: string;
    pt: string;
  }>;
}

interface NounItem {
  id: string;
  noun: string;
  meanings?: string[];
  examples?: Array<{
    en: string;
    pt: string;
  }>;
}

interface AdjectiveItem {
  id: string;
  adjective: string;
  meanings?: string[];
  examples?: Array<{
    en: string;
    pt: string;
  }>;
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

function pickRandom<T>(items: T[]): T | null {
  if (items.length === 0) {
    return null;
  }

  const randomIndex = Math.floor(Math.random() * items.length);
  return items[randomIndex];
}

const freeWritingTopic: MentalIntention = { id: "free-writing", intention: "Escrita Livre", english: "" };

export function BasicTraining({
  catalog,
  onStudyState,
  intention = freeWritingTopic,
  language,
  sourceLanguage,
  onBack
}: BasicTrainingProps) {
  const freeWriting = intention === freeWritingTopic;
  const { t } = useTranslation();
  const languageName = localizedLanguageName(language).toLowerCase();
  const sourceLanguageName = localizedLanguageName(sourceLanguage).toLowerCase();
  // Os vocabulários são em inglês, com significados apenas em pt-BR.
  // Para outros pares, a prática usa os exemplos bilíngues do Hashmap.
  const hasEnglishVocabulary = language === "en-US" && sourceLanguage === "pt-BR";
  const [verbs, setVerbs] = useState<VerbItem[]>([]);
  const [nouns, setNouns] = useState<NounItem[]>([]);
  const [adjectives, setAdjectives] = useState<AdjectiveItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [selectedExampleIndex, setSelectedExampleIndex] = useState(0);
  const exampleCount = intention.examples?.length ?? 0;
  const currentExampleIndex = trainingExampleIndex(selectedExampleIndex, exampleCount);
  const referenceExample = intention.examples?.[currentExampleIndex];
  // Printing keeps its original round-based reference, independent of manual browsing.
  const printReferenceExample = exampleCount ? intention.examples?.[round % exampleCount] : undefined;
  useEffect(() => { setSelectedExampleIndex(0); }, [intention.id]);
  const [studentText, setStudentText] = useState("");
  const [studentTextSnapshot, setStudentTextSnapshot] = useState("");
  // Keep the native textarea in charge of its DOM value. iOS keyboard dictation
  // revises words and spaces asynchronously; a controlled value can overwrite
  // those in-progress edits.
  const answerRef = useRef<HTMLTextAreaElement>(null);
  function setAnswerText(value: string) {
    setPasteMessage("");
    if (answerRef.current) answerRef.current.value = value;
    setStudentText(value);
    setStudentTextSnapshot(value);
  }
  const intentionValidation = useMemo(
    () => validateIntention(studentText, intention, language),
    [studentText, intention, language]
  );
  const [evaluating, setEvaluating] = useState(false);
  const [evaluationError, setEvaluationError] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<AIEvaluationResult | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translationError, setTranslationError] = useState<string | null>(null);
  const [googleTranslation, setGoogleTranslation] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const { playback: examplePlayback, play: playExample } = useExampleAudio();
  const [speakingExample, setSpeakingExample] = useState<"source" | "target" | null>(null);
  useEffect(() => {
    setSpeakingExample(examplePlayback?.state === "playing" ? examplePlayback.id === "reference-source" ? "source" : "target" : null);
  }, [examplePlayback]);
  const [evaluationSpeaking, setEvaluationSpeaking] = useState<
    "corrected" | "better" | null
  >(null);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [evaluationCopyStatus, setEvaluationCopyStatus] = useState<{
    target: "corrected" | "better";
    status: "copied" | "error";
  } | null>(null);
  const [pasteMessage, setPasteMessage] = useState("");
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const [dictating, setDictating] = useState(false);
  const showDictationButton = !isMobileDevice();
  const [dictationError, setDictationError] = useState<string | null>(null);
  const { recordActivity: recordStudyActivity, studyPaused, toggleStudyPause, ...studyEvents } = useTrainingStudy(`basic-training:${language}:${intention.id}`, !loading && !error,
    evaluating || translating, speaking || evaluationSpeaking !== null || speakingExample !== null, onStudyState);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const trainingGridRef = useRef<HTMLDivElement>(null);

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
      if (!hasEnglishVocabulary) {
        setVerbs([]);
        setNouns([]);
        setAdjectives([]);
        setLoading(false);
        return;
      }

      try {
        const [verbsResponse, nounsResponse, adjectivesResponse] =
          await Promise.all([
            fetch("/english-verbs-common.json"),
            fetch("/english-nouns-common.json"),
            fetch("/english-adjectives-common.json")
          ]);

        if (
          !verbsResponse.ok ||
          !nounsResponse.ok ||
          !adjectivesResponse.ok
        ) {
          throw new Error(
            t("common.couldNotLoadTheVocabularyFiles")
          );
        }

        const verbsData = (await verbsResponse.json()) as VerbData;
        const nounsData = (await nounsResponse.json()) as NounData;
        const adjectivesData =
          (await adjectivesResponse.json()) as AdjectiveData;

        if (!active) {
          return;
        }

        setVerbs(verbsData.verbs ?? []);
        setNouns(nounsData.nouns ?? []);
        setAdjectives(adjectivesData.adjectives ?? []);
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
  }, [hasEnglishVocabulary]);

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
      verb: pickRandom(verbs),
      noun: pickRandom(nouns),
      adjective: pickRandom(adjectives)
    };
  }, [verbs, nouns, adjectives, round]);

  function generateNewRound() {
    setRound((current) => current + 1);
    // Preserve the previous automatic example rotation on a new round.
    setSelectedExampleIndex((current) => nextTrainingExampleIndex(current, exampleCount));
    setAnswerText("");
    setEvaluation(null);
    setEvaluationCopyStatus(null);
    setEvaluationError(null);
    setGoogleTranslation(null);
    setTranslationError(null);
    setSpeechError(null);
    setSpeaking(false);
    setSpeakingExample(null);
    setEvaluationSpeaking(null);
    setCopyStatus("idle");
    setDictationError(null);
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    setDictating(false);

    if ("speechSynthesis" in window) {
      cancelStudyAudio();
    }

    // Após um novo sorteio, reposiciona o estudo no início dos cartões sorteados apenas no celular.
    if (window.matchMedia("(max-width: 820px)").matches) {
      window.requestAnimationFrame(() => {
        trainingGridRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start"
        });
      });
    }
  }

  function handleSpeakReferenceExample(text: string, locale: StudentLanguage, side: "source" | "target") {
    setSpeechError(null);
    setSpeaking(false);
    setEvaluationSpeaking(null);
    const example = side === "target" ? referenceExample : undefined;
    playExample(example ?? { id: `reference-${side}`, exampleItem: text, intent: text }, locale,
      () => setSpeechError(t("common.speechPlaybackIsUnavailableInThisBrowser")));
  }

  function handleToggleDictation() {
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

      const currentText = (answerRef.current?.value ?? studentText).trimEnd();
      setAnswerText(currentText ? `${currentText} ${transcript}` : transcript);

      setCopyStatus("idle");
      setEvaluation(null);
    setEvaluationCopyStatus(null);
      setEvaluationError(null);
      setGoogleTranslation(null);
      setTranslationError(null);
      setSpeechError(null);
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
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setDictating(false);
      setDictationError(t("common.couldNotStartTheMicrophone"));
    }
  }

  function handleClearStudentText() {
    setAnswerText("");
    setCopyStatus("idle");
    setEvaluation(null);
    setEvaluationCopyStatus(null);
    setEvaluationError(null);
    setGoogleTranslation(null);
    setTranslationError(null);
    setSpeechError(null);
    setSpeaking(false);
    setSpeakingExample(null);
    setEvaluationSpeaking(null);
    setDictationError(null);
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    setDictating(false);

    if ("speechSynthesis" in window) {
      cancelStudyAudio();
    }
  }

  function onAnswerEdited() {
    setPasteMessage("");
    setCopyStatus("idle");
    setEvaluation(null);
    setEvaluationCopyStatus(null);
    setEvaluationError(null);
    setGoogleTranslation(null);
    setTranslationError(null);
    setSpeechError(null);
    setSpeaking(false);
    setSpeakingExample(null);
    setEvaluationSpeaking(null);
    if ("speechSynthesis" in window) {
      cancelStudyAudio();
    }
    recordStudyActivity();
  }

  async function handlePasteStudentText() {
    const field = answerRef.current;
    if (!field) return;
    const { value, selectionStart, selectionEnd } = field;
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      if (answerRef.current !== field) return;
      field.focus();
      setPasteMessage("Acesso à área de transferência indisponível. Use Colar no campo de texto ou Ctrl+V.");
      return;
    }
    if (answerRef.current !== field) return;
    if (field.value !== value) {
      setPasteMessage("O texto mudou durante a leitura. Toque em Colar novamente.");
      return;
    }
    if (!text) {
      setPasteMessage("Não há texto na área de transferência.");
      return;
    }
    field.focus();
    field.setRangeText(text.replace(/\r\n?/g, "\n"), selectionStart, selectionEnd, "end");
    setAnswerText(field.value);
    onAnswerEdited();
  }

  async function handleCopyStudentText() {
    const textToCopy = studentText.trim();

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
    const englishText = studentText.trim();

    if (!englishText) {
      return;
    }

    const googleTranslateUrl = new URL("https://translate.google.com/");
    googleTranslateUrl.searchParams.set("hl", sourceLanguage);
    googleTranslateUrl.searchParams.set("sl", language.split("-")[0]);
    googleTranslateUrl.searchParams.set("tl", sourceLanguage.split("-")[0]);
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
    googleTranslateUrl.searchParams.set("hl", sourceLanguage);
    googleTranslateUrl.searchParams.set("sl", language.split("-")[0]);
    googleTranslateUrl.searchParams.set("tl", sourceLanguage.split("-")[0]);
    googleTranslateUrl.searchParams.set("text", englishText);
    googleTranslateUrl.searchParams.set("op", "translate");

    window.open(googleTranslateUrl.toString(), "_blank", "noopener,noreferrer");
  }

  function handlePrintWorksheet() {
    // Imprime somente a folha A4, isolada do layout e das alturas do aplicativo.
    // O HTML já contém o vocabulário do sorteio atual, sem gerar outra rodada.
    const worksheet = document.querySelector<HTMLElement>(
      ".basic-training-print-sheet"
    );
    const worksheetStyles = document.querySelector<HTMLStyleElement>(
      ".basic-training > style"
    );

    if (!worksheet || !worksheetStyles) {
      return;
    }

    const printFrame = document.createElement("iframe");
    printFrame.setAttribute("title", t("common.printWorksheet"));
    printFrame.setAttribute("aria-hidden", "true");
    printFrame.style.position = "fixed";
    printFrame.style.width = "0";
    printFrame.style.height = "0";
    printFrame.style.border = "0";
    printFrame.style.opacity = "0";
    printFrame.style.pointerEvents = "none";

    // O iframe não herda o CSS do site: isso evita páginas extras em branco.
    printFrame.srcdoc = `<!doctype html>
<html lang="${sourceLanguage}">
<head>
  <meta charset="utf-8" />
  <title>Brazilian English Journey - Treino Básico</title>
  <style>${worksheetStyles.textContent ?? ""}</style>
  <style>
    @media print {
      html, body { margin: 0 !important; padding: 0 !important; height: auto !important; min-height: 0 !important; overflow: visible !important; }
      .basic-training-print-sheet { position: static !important; top: auto !important; left: auto !important; width: 100% !important; }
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
    if (
      (hasEnglishVocabulary && (!trainingItems.verb || !trainingItems.adjective || !trainingItems.noun))
    ) {
      return;
    }

    if (!studentText.trim()) {
      setEvaluationError(
        t("common.writeOrDictateASentenceBeforeRequestingAnEvaluation")
      );
      return;
    }

    setEvaluating(true);
    setEvaluationError(null);
    setEvaluation(null);
    setEvaluationCopyStatus(null);

    try {
      const result = await evaluateTrainingWithAI({
        mode: "basic",
        freeWriting,
        language,
        sourceLanguage,
        intention,
        studentText,
        vocabulary: hasEnglishVocabulary ? {
          verbs: trainingItems.verb ? [trainingItems.verb.base] : [],
          adjectives: trainingItems.adjective ? [trainingItems.adjective.adjective] : [],
          nouns: trainingItems.noun ? [trainingItems.noun.noun] : []
        } : undefined
      });

      setEvaluation(result);
    } catch (err) {
      setEvaluationError(
        err instanceof Error
          ? err.message
          : t("common.couldNotEvaluateTheSentence")
      );
    } finally {
      setEvaluating(false);
    }
  }

  async function handleGoogleTranslate() {
    if (!isAuthorMode()) return;
    if (!studentText.trim()) {
      setTranslationError(
        t("common.writeOrDictateASentenceBeforeRequestingATranslation")
      );
      return;
    }

    setTranslating(true);
    setTranslationError(null);
    setGoogleTranslation(null);

    try {
      const result = await translateBetweenLanguages(studentText, language, sourceLanguage);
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
    const englishText = studentText.trim();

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
    <section className="basic-training" onPointerDown={studyEvents.onPointerDown} onScrollCapture={studyEvents.onScrollCapture}>
      <TrainingStudyTime module="basic-training" language={language} paused={studyPaused} onTogglePause={toggleStudyPause} />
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
        <p className="eyebrow">{t("common.basicPractice")}</p>
        <h1>{intention.intention}</h1>
        {!freeWriting && <p className="detail-english">{intention.targetIntention ?? intention.english}</p>}

        {referenceExample && (
          <section className="training-intention-example">
            <TrainingExampleNavigator
              index={currentExampleIndex}
              total={exampleCount}
              onNext={() => {
                cancelStudyAudio();
                setSpeakingExample(null);
                setSelectedExampleIndex((current) => nextTrainingExampleIndex(current, exampleCount));
              }}
            />
            <div className="example">
              <p className="training-example-language">{t("basicTraining.source")} {LANGUAGES[sourceLanguage].flag} {localizedLanguageName(sourceLanguage)}</p>
              <p>
                {renderHighlightedText(referenceExample.pt, referenceExample.ptIntent)}
                {" "}
                <button type="button" className="secondary-button training-example-audio"
                  disabled={examplePlayback?.state === "loading"}
                  aria-busy={examplePlayback?.state === "loading"}
                  onClick={() => handleSpeakReferenceExample(referenceExample.pt, sourceLanguage, "source")}
                  aria-label={t("basicTraining.listenToTheExampleInSourcelanguage", { sourceLanguage: (sourceLanguageName) })}
                  title={t("basicTraining.listenInSourcelanguage", { sourceLanguage: (sourceLanguageName) })}>
                  {examplePlayback?.id === "reference-source" && examplePlayback.state === "loading" ? "…" : speakingExample === "source" ? "■ " + t("basicTraining.listening") : "🔊 " + t("basicTraining.listen")}
                </button>
              </p>
              <p className="training-example-language">{t("basicTraining.study")} {LANGUAGES[language].flag} {localizedLanguageName(language)}</p>
              <p className="english">
                {renderHighlightedText(referenceExample.en, referenceExample.enIntent)}
                {" "}
                <button type="button" className="secondary-button training-example-audio"
                  disabled={examplePlayback?.state === "loading"}
                  aria-busy={examplePlayback?.state === "loading"}
                  onClick={() => handleSpeakReferenceExample(referenceExample.en, language, "target")}
                  aria-label={t("basicTraining.listenToTheExampleInSourcelanguage", { sourceLanguage: (languageName) })}
                  title={t("basicTraining.listenInSourcelanguage", { sourceLanguage: (languageName) })}>
                  {examplePlayback?.id === referenceExample.id && examplePlayback.state === "loading" ? "…" : speakingExample === "target" ? "■ " + t("basicTraining.listening") : "🔊 " + t("basicTraining.listen")}
                </button>
              </p>
            </div>
          </section>
        )}

        {intention.pattern && (
          <p className="training-pattern">{intention.pattern}</p>
        )}

        <p className="training-instruction">
          {freeWriting ? `Escreva sobre o tema que quiser em ${languageName}.` : hasEnglishVocabulary
            ? t("basicTraining.createASentenceUsingTheCommunicativeIntentionAndTryTo")
            : t("basicTraining.createASentenceInTargetlanguageUsingTheCommunicativeIntentionUse", { targetLanguage: (languageName), sourceLanguage: (sourceLanguageName) })}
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

      {!loading &&
        !error &&
        hasEnglishVocabulary &&
        trainingItems.verb &&
        trainingItems.adjective &&
        trainingItems.noun && (
          <div className="basic-training-grid" ref={trainingGridRef}>
            <article className="training-word-card">
              <p className="eyebrow">
                
                {t("basicTraining.verb")}{trainingItems.verb.type && (
                  <> ({trainingItems.verb.type === "irregular" ? t("basicTraining.irregular") : t("basicTraining.regular")})</>
                )}
              </p>
              <h2>{trainingItems.verb.base}</h2>

              {trainingItems.verb.meanings &&
                trainingItems.verb.meanings.length > 0 && (
                  <p className="training-translation">
                    {trainingItems.verb.meanings.join(" / ")}
                  </p>
                )}

              <div className="training-verb-forms">
                <div className="training-verb-form">
                  <span>{t("common.present")}</span>
                  <strong>
                    {trainingItems.verb.thirdPerson
                      ? `${trainingItems.verb.base} / ${trainingItems.verb.thirdPerson}`
                      : trainingItems.verb.base}
                  </strong>
                </div>

                {trainingItems.verb.past && (
                  <div className="training-verb-form">
                    <span>{t("common.past")}</span>
                    <strong>{trainingItems.verb.past}</strong>
                  </div>
                )}

                {trainingItems.verb.pastParticiple && (
                  <div className="training-verb-form">
                    <span>{t("common.participle")}</span>
                    <strong>{trainingItems.verb.pastParticiple}</strong>
                  </div>
                )}

              </div>
            </article>

            <article className="training-word-card">
              <p className="eyebrow">{t("common.adjective")}</p>
              <h2>{trainingItems.adjective.adjective}</h2>

              {trainingItems.adjective.meanings &&
                trainingItems.adjective.meanings.length > 0 && (
                  <p className="training-translation">
                    {trainingItems.adjective.meanings.join(" / ")}
                  </p>
                )}
            </article>

            <article className="training-word-card">
              <p className="eyebrow">{t("common.noun")}</p>
              <h2>{trainingItems.noun.noun}</h2>

              {trainingItems.noun.meanings &&
                trainingItems.noun.meanings.length > 0 && (
                  <p className="training-translation">
                    {trainingItems.noun.meanings.join(" / ")}
                  </p>
                )}
            </article>
          </div>
        )}

      {!loading && !error && (
        <>
          <div className="training-writing-area">
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.55rem",
                flexWrap: "wrap",
                marginBottom: "0.35rem"
              }}
            >
              <label htmlFor="basic-training-answer" style={{ margin: 0 }}>
                
                {t("common.writeDictateYourSentence")}
              </label>

              {studentText.length > 0 && (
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
                onClick={handleToggleDictation}
                title={dictating ? t("common.stopDictation") : t("basicTraining.dictateASentenceInTargetlanguage", { targetLanguage: (languageName) })}
                aria-label={dictating ? t("common.stopDictation") : t("basicTraining.dictateASentenceInTargetlanguage", { targetLanguage: (languageName) })}
                aria-pressed={dictating}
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
                  color: dictating ? "var(--bad)" : undefined,
                  boxShadow: dictating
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
                disabled={!studentText.trim()}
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
                onClick={handlePasteStudentText}
                title="Colar texto da área de transferência"
                aria-label="Colar texto da área de transferência"
                style={{
                  width: "2.25rem", minWidth: "2.25rem", height: "2.25rem", minHeight: "2.25rem",
                  padding: 0, borderRadius: "999px", display: "inline-flex",
                  alignItems: "center", justifyContent: "center", flexShrink: 0
                }}
              >
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"
                  fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="8" y="2" width="8" height="5" rx="2" />
                  <path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M8 12h8M8 16h5" />
                </svg>
              </button>

              <button
                type="button"
                className="secondary-button"
                onClick={handleOpenGoogleTranslate}
                disabled={!studentText.trim()}
                title={t("basicTraining.openInGoogleTranslateTargetlanguageSourcelanguage", { targetLanguage: (languageName), sourceLanguage: (sourceLanguageName) })}
                aria-label={t("basicTraining.openSentenceInGoogleTranslateFromTargetlanguageToSourcelanguage", { targetLanguage: (languageName), sourceLanguage: (sourceLanguageName) })}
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
                disabled={loading || Boolean(error) || (hasEnglishVocabulary && (!trainingItems.verb || !trainingItems.noun || !trainingItems.adjective))}
                title={t("common.printWorksheetA4")}
                aria-label={t("basicTraining.printBasicPracticeWorksheet")}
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
                  <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                  <rect x="6" y="14" width="12" height="8" />
                  <path d="M18 12h.01" />
                </svg>
              </button>
            </div>

            <textarea
              id="basic-training-answer"
              rows={5}
              placeholder={t("common.typeYourSentenceInTargetlanguage", { targetLanguage: (languageName) })}
              ref={answerRef}
              defaultValue=""
              onBlur={(event) => setStudentText(event.currentTarget.value)}
              onCompositionEnd={(event) => setStudentText(event.currentTarget.value)}
              onChange={(event) => {
                // Update the controlled value before notifying study tracking.
                setStudentText(event.target.value);
                const snapshot = completedInput(event.target.value, event.target.selectionStart, event.nativeEvent as InputEvent);
                if (snapshot !== undefined) setStudentTextSnapshot(snapshot);
                onAnswerEdited();
              }}
            />
            {pasteMessage && <small role="status">{pasteMessage}</small>}
            {language === "en-US" && <FrameworkAnalysis catalog={catalog} authorMode={isAuthorMode()} text={studentTextSnapshot} intention={intention} framework="Auto" />}

            {!freeWriting && intentionValidation.status !== "empty" && (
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
                    intentionValidation.status === "found"
                      ? "var(--good)"
                      : intentionValidation.status === "missing"
                        ? "var(--warning)"
                        : "var(--text-secondary)",
                  backgroundColor:
                    intentionValidation.status === "found"
                      ? "var(--good-soft)"
                      : intentionValidation.status === "missing"
                        ? "var(--warning-soft)"
                        : "var(--surface-soft)",
                  border:
                    intentionValidation.status === "found"
                      ? "1px solid var(--good-border)"
                      : intentionValidation.status === "missing"
                        ? "1px solid var(--warning-border)"
                        : "1px solid var(--text-secondary)"
                }}
              >
                {intentionValidation.status === "found"
                  ? "✓ " + t("common.communicativeIntentionIdentified")
                  : intentionValidation.status === "missing"
                    ? "⚠ " + t("common.youHavenTUsedTheCommunicativeIntentionYet")
                    : t("common.automaticValidationIsUnavailableForThisIntention")}
              </p>
            )}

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
                  disabled={evaluating || !studentText.trim()}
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
                disabled={translating || !studentText.trim()}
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
                <h2>{t("basicTraining.versionIn")} {sourceLanguageName}</h2>
                <p>{googleTranslation}</p>
              </section>

              <div className="training-action-buttons">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={handleSpeakEnglish}
                  disabled={speaking || !studentText.trim()}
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
              <h2>{t("common.couldNotEvaluateTheSentence")}</h2>
              <p>{evaluationError}</p>
            </div>
          )}

          {AI_ENABLED && isAuthorMode() && evaluation && (
            <>
            <section className="ai-evaluation-card" ref={aiEvaluationCardRef}>
              <div className="ai-evaluation-header">
                <div>
                  <p className="eyebrow">{t("common.aiEvaluation")}</p>
                  <h2>{t("common.practiceResults")}</h2>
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

                {!freeWriting && <div>
                  <span>{t("common.communicativeIntention")}</span>
                  <strong>
                    {evaluation.intentionUsedCorrectly
                      ? t("common.correct")
                      : t("common.needsImprovement")}
                  </strong>
                </div>}

                <div>
                  <span>{t("common.selectedVocabulary")}</span>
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
                    title={t("basicTraining.listenToTheCorrectionInTargetlanguage", { targetLanguage: (languageName) })}
                    aria-label={t("basicTraining.listenToTheCorrectionInTargetlanguage", { targetLanguage: (languageName) })}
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
                    title={t("basicTraining.translateCorrectionInGoogleTranslateTargetlanguageSourcelanguage", { targetLanguage: (languageName), sourceLanguage: (sourceLanguageName) })}
                    aria-label={t("basicTraining.openCorrectionInGoogleTranslateFromTargetlanguageToSourcelanguage", { targetLanguage: (languageName), sourceLanguage: (sourceLanguageName) })}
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
                    title={t("basicTraining.listenToTheMoreNaturalVersionInTargetlanguage", { targetLanguage: (languageName) })}
                    aria-label={t("basicTraining.listenToTheMoreNaturalVersionInTargetlanguage", { targetLanguage: (languageName) })}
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
                    title={t("basicTraining.translateTheMoreNaturalVersionInGoogleTranslateTargetlanguageSourcelanguage", { targetLanguage: (languageName), sourceLanguage: (sourceLanguageName) })}
                    aria-label={t("basicTraining.openTheMoreNaturalVersionInGoogleTranslateFromTargetlanguage", { targetLanguage: (languageName), sourceLanguage: (sourceLanguageName) })}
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
            <div className="training-toolbar" style={{ marginTop: "1rem", marginBottom: "1rem" }}>
              <button
                type="button"
                className="primary-button"
                onClick={generateNewRound}
              >
                
                {t("common.drawAgain")}
              </button>
            </div>
            </>
          )}
        </>
      )}

      {/* Folha A4 exclusiva para impressão. Não interfere na tela do treino. */}
      <style>{`
        @media screen {
          .basic-training-print-sheet { display: none !important; }
        }
        @media print {
          @page { size: A4 portrait; margin: 12mm 12mm 12mm 25.4mm; }
          body * { visibility: hidden !important; }
          .basic-training > :not(.basic-training-print-sheet):not(style) {
            display: none !important;
          }
          .basic-training {
            display: block !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            background: var(--surface) !important;
            box-shadow: none !important;
            min-height: 0 !important;
          }
          .basic-training-print-sheet,
          .basic-training-print-sheet * { visibility: visible !important; }
          .basic-training-print-sheet {
            display: block !important;
            position: absolute !important;
            top: 0 !important;
            left: 0 !important;
            width: 100% !important;
            box-sizing: border-box !important;
            padding: 0 !important;
            margin: 0 !important;
            background: var(--surface) !important;
            color: var(--text) !important;
            font: 11pt/1.35 Arial, Helvetica, sans-serif !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .basic-training-print-sheet * { box-sizing: border-box; }
          .basic-training-print-sheet h1,
          .basic-training-print-sheet h2,
          .basic-training-print-sheet p { margin: 0; }
          .basic-training-print-sheet .worksheet-top {
            border-bottom: 2px solid var(--accent);
            padding-bottom: 4mm;
            margin-bottom: 5mm;
          }
          .basic-training-print-sheet .worksheet-eyebrow {
            font-size: 9pt;
            letter-spacing: 1px;
            font-weight: 700;
            color: var(--accent);
            margin-bottom: 2mm;
          }
          .basic-training-print-sheet .worksheet-intention {
            font-size: 19pt;
            line-height: 1.2;
            font-weight: 750;
            margin-bottom: 1mm;
          }
          .basic-training-print-sheet .worksheet-english {
            color: var(--accent);
            font-size: 14pt;
            font-weight: 700;
          }
          .basic-training-print-sheet .worksheet-section { margin-bottom: 5mm; break-inside: avoid; }
          .basic-training-print-sheet .worksheet-section-title {
            font-size: 10pt;
            font-weight: 700;
            margin-bottom: 2mm;
          }
          .basic-training-print-sheet .worksheet-example {
            background: var(--surface-soft) !important;
            padding: 3mm 4mm;
            border-radius: 2mm;
          }
          .basic-training-print-sheet .worksheet-example p + p { margin-top: 1.5mm; }
          .basic-training-print-sheet .worksheet-example-pt .intention-highlight {
            color: var(--warning) !important;
            background: var(--warning-soft) !important;
            font-weight: 700;
          }
          .basic-training-print-sheet .worksheet-example-en { color: var(--accent-hover) !important; }
          .basic-training-print-sheet .worksheet-example-en .intention-highlight {
            color: var(--accent-hover) !important;
            background: var(--accent-soft) !important;
            font-weight: 700;
          }
          .basic-training-print-sheet .worksheet-pattern { font-family: monospace; font-size: 10pt; }
          .basic-training-print-sheet .worksheet-vocabulary {
            display: grid;
            grid-template-columns: 1.6fr 1fr 1fr;
            gap: 3mm;
            margin-bottom: 6mm;
            break-inside: avoid;
          }
          .basic-training-print-sheet .worksheet-vocab-card {
            border: 1px solid var(--border-strong);
            border-radius: 2mm;
            padding: 3mm;
            min-height: 34mm;
          }
          .basic-training-print-sheet .worksheet-vocab-label {
            color: var(--accent);
            font-size: 8pt;
            font-weight: 700;
            letter-spacing: .5px;
          }
          .basic-training-print-sheet .worksheet-vocab-word {
            font-size: 13pt;
            font-weight: 700;
            margin: 1mm 0 !important;
          }
          .basic-training-print-sheet .worksheet-vocab-meaning {
            font-size: 9pt;
            color: var(--muted);
            margin-bottom: 2mm !important;
          }
          .basic-training-print-sheet .worksheet-verb-forms {
            border-top: 1px solid var(--border);
            padding-top: 2mm;
            font-size: 9pt;
          }
          .basic-training-print-sheet .worksheet-verb-forms p + p { margin-top: 1mm; }
          .basic-training-print-sheet .worksheet-writing-title {
            font-size: 11pt;
            font-weight: 700;
            margin-bottom: 2mm;
          }
          .basic-training-print-sheet .worksheet-writing-instruction {
            font-size: 9pt;
            color: var(--muted);
            margin-bottom: 3mm;
          }
          .basic-training-print-sheet .worksheet-writing-line {
            height: 10mm;
            border-bottom: 1px solid var(--border-strong);
            break-inside: avoid;
          }
        }
      `}</style>

      <div className="basic-training-print-sheet" aria-hidden="true">
        <header className="worksheet-top">
          <p className="worksheet-eyebrow">{t("basicTraining.brazilianEnglishJourneyBasicPractice")}</p>
          <h1 className="worksheet-intention">{intention.intention}</h1>
          <p className="worksheet-english">{intention.targetIntention ?? intention.english}</p>
        </header>

        {printReferenceExample && (
          <section className="worksheet-section">
            <h2 className="worksheet-section-title">{t("common.example")}</h2>
            <div className="worksheet-example">
              <p className="worksheet-example-language">{t("basicTraining.source")} {localizedLanguageName(sourceLanguage)}</p>
              <p className="worksheet-example-pt">
                {renderHighlightedText(printReferenceExample.pt, printReferenceExample.ptIntent)}
              </p>
              <p className="worksheet-example-language">{t("basicTraining.study")} {localizedLanguageName(language)}</p>
              <p className="worksheet-example-en">
                {renderHighlightedText(printReferenceExample.en, printReferenceExample.enIntent)}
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

        {hasEnglishVocabulary && trainingItems.verb && trainingItems.noun && trainingItems.adjective && (
          <section className="worksheet-vocabulary">
            <div className="worksheet-vocab-card">
              <p className="worksheet-vocab-label">{t("basicTraining.verb")}</p>
              <p className="worksheet-vocab-word">{trainingItems.verb.base}</p>
              <p className="worksheet-vocab-meaning">{trainingItems.verb.meanings?.join(" / ")}</p>
              <div className="worksheet-verb-forms">
                <p><strong>{t("common.present")}</strong> {trainingItems.verb.base}{trainingItems.verb.thirdPerson ? ` / ${trainingItems.verb.thirdPerson}` : ""}</p>
                <p><strong>{t("common.past")}</strong> {trainingItems.verb.past ?? "—"}</p>
                <p><strong>{t("common.participle")}</strong> {trainingItems.verb.pastParticiple ?? "—"}</p>
              </div>
            </div>
            <div className="worksheet-vocab-card">
              <p className="worksheet-vocab-label">{t("common.adjective")}</p>
              <p className="worksheet-vocab-word">{trainingItems.adjective.adjective}</p>
              <p className="worksheet-vocab-meaning">{trainingItems.adjective.meanings?.join(" / ")}</p>
            </div>
            <div className="worksheet-vocab-card">
              <p className="worksheet-vocab-label">{t("common.noun")}</p>
              <p className="worksheet-vocab-word">{trainingItems.noun.noun}</p>
              <p className="worksheet-vocab-meaning">{trainingItems.noun.meanings?.join(" / ")}</p>
            </div>
          </section>
        )}

        <section className="worksheet-writing">
          <h2 className="worksheet-writing-title">{t("common.myWritingPractice")}</h2>
          <p className="worksheet-writing-instruction">
            {freeWriting ? `Escreva sobre o tema que quiser em ${languageName}.` : hasEnglishVocabulary
              ? t("basicTraining.createSentencesInEnglishUsingTheCommunicativeIntentionAndTry")
              : t("basicTraining.createSentencesInTargetlanguageUsingTheCommunicativeIntentionShownAbove", { targetLanguage: (languageName) })}
          </p>
          {Array.from({ length: 10 }, (_, index) => (
            <div className="worksheet-writing-line" key={index} />
          ))}
        </section>
      </div>
    </section>
  );
}
