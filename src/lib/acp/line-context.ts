// Prompt sent by "Ask agent" when lines are selected: the user's question
// followed by a `path:a-b` reference. The agent reads the file itself, so the
// selected text is not pasted into the prompt.
export function lineContextPrompt(question: string, file: string, start: number, end: number) {
  const range = start === end ? `${start}` : `${start}-${end}`
  return `${question.trim()}\n\n${file}:${range}`
}
