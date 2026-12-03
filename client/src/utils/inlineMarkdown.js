// Lesson text written in the content tables uses two bits of markdown:
// **bold** and `code` (bug report L2: they showed up as literal asterisks and
// backticks). Splits text into pieces; InlineMarkdown.jsx renders them.
// Anything else, including a lone * or `, stays as typed.
const TOKEN = /\*\*([^*\n]+?)\*\*|`([^`\n]+?)`/g;

export function parseInlineMarkdown(text) {
  const source = String(text ?? "");
  const parts = [];
  let last = 0;
  for (const match of source.matchAll(TOKEN)) {
    if (match.index > last) parts.push({ type: "text", text: source.slice(last, match.index) });
    parts.push(match[1] !== undefined
      ? { type: "bold", text: match[1] }
      : { type: "code", text: match[2] });
    last = match.index + match[0].length;
  }
  if (last < source.length) parts.push({ type: "text", text: source.slice(last) });
  return parts;
}
