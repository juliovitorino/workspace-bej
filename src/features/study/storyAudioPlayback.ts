// Read the title and then each non-empty paragraph. Advance only on the
// synthesizer's end event; the start event is the source of the reading cursor.
export type StoryAudioSegment = { text: string; paragraphIndex: number | null };

export function storyAudioSegments(title: string, paragraphs: readonly { text: string }[]): StoryAudioSegment[] {
  return [
    { text: title, paragraphIndex: null },
    ...paragraphs.map((paragraph, paragraphIndex) => ({ text: paragraph.text, paragraphIndex }))
  ].map(segment => ({ ...segment, text: segment.text.trim() }))
    .filter(segment => segment.text.length > 0);
}

export function playStoryAudio(options: {
  segments: readonly StoryAudioSegment[];
  isCurrent: () => boolean;
  createUtterance: (text: string) => SpeechSynthesisUtterance;
  speak: (utterance: SpeechSynthesisUtterance, onCancelled: () => void) => void;
  onParagraphStart: (index: number) => void;
  onParagraphEnd: () => void;
  onFinish: () => void;
  onError: () => void;
}) {
  let cursor = 0;
  let active: SpeechSynthesisUtterance | null = null;
  let finished = false;

  function finish(failed = false) {
    if (finished || !options.isCurrent()) return;
    finished = true;
    active = null;
    if (failed) options.onError();
    else options.onFinish();
  }

  function next() {
    if (finished || !options.isCurrent()) return;
    const segment = options.segments[cursor++];
    if (!segment) { finish(); return; }
    try {
      const utterance = options.createUtterance(segment.text);
      active = utterance;
      let started = false;
      const current = () => !finished && options.isCurrent() && active === utterance;
      utterance.onstart = () => {
        if (!current() || started) return;
        started = true;
        if (segment.paragraphIndex !== null) options.onParagraphStart(segment.paragraphIndex);
      };
      utterance.onend = () => {
        if (!current()) return;
        active = null;
        if (segment.paragraphIndex !== null) options.onParagraphEnd();
        next();
      };
      utterance.onerror = event => {
        if (current()) finish(event.error !== "canceled" && event.error !== "interrupted");
      };
      options.speak(utterance, () => { if (current()) finish(); });
    } catch {
      finish(true);
    }
  }

  next();
}

// Centre short paragraphs; start at the first line of very tall text so it
// remains readable on a phone or with the enlarged story font.
export function scrollToSpokenParagraph(paragraph: HTMLElement) {
  const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
  paragraph.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    block: paragraph.getBoundingClientRect().height > viewportHeight * 0.75 ? "start" : "center",
    inline: "nearest"
  });
}
