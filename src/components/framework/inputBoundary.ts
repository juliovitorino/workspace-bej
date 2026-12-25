// Return undefined while a word is being edited, preserving the last snapshot.
export function completedInput(
  value: string,
  caret: number,
  event: Pick<InputEvent, "inputType" | "data" | "isComposing">,
): string | undefined {
  if (!value.trim()) return "";
  if (event.isComposing) return;
  if (
    event.inputType === "insertFromPaste" ||
    event.inputType === "insertFromDrop" ||
    event.inputType === "insertFromDictation"
  )
    return value;
  if (event.inputType?.startsWith("delete")) return;
  if (
    event.inputType === "insertLineBreak" ||
    event.inputType === "insertParagraph"
  )
    return value;
  const inserted = event.data || value.slice(Math.max(0, caret - 1), caret);
  if (/[\s.,?!:;]$/u.test(inserted)) return value;
}
