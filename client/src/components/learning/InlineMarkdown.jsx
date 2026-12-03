import { parseInlineMarkdown } from "../../utils/inlineMarkdown.js";

// Renders lesson text with its **bold** and `code` (bug report L2).
export default function InlineMarkdown({ text }) {
  return parseInlineMarkdown(text).map((part, i) => {
    if (part.type === "bold") return <strong key={i}>{part.text}</strong>;
    if (part.type === "code") {
      return (
        <code key={i} className="rounded bg-pysim-surface-container px-1.5 py-0.5 font-mono text-[0.9em]">
          {part.text}
        </code>
      );
    }
    return part.text;
  });
}
