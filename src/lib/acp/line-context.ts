// Prompt sent by "Ask agent" when lines are selected: the user's question
// followed by exactly the selected code, so the agent does not have to guess
// which lines were meant.
export function lineContextPrompt(question: string, file: string, start: number, end: number, code: string, lang?: string) {
  const range = start === end ? `${start}` : `${start}-${end}`
  return [question.trim(), "", `${file}:${range}`, "", `\`\`\`${lang ?? ""}`, code.replace(/\s+$/, ""), "```"].join("\n")
}
