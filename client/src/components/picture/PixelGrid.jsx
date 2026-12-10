import { COLOR_HEX } from './pictureGrid.js';

// One picture of the mini game: `colors` is one colour name (or null) per
// square, row by row. A null square is drawn hatched: in the player's picture
// it is a square their code gave no colour (an error, or a word that is not one
// of the eight colours). `wrong` marks squares that differ from the target.
export default function PixelGrid({ colors, width, height, wrong, label, className = '' }) {
  const wrongSet = wrong instanceof Set ? wrong : new Set(wrong || []);
  return (
    <div
      role="img"
      aria-label={label}
      className={`grid gap-px overflow-hidden rounded-md border border-slate-300 bg-slate-300 ${className}`}
      style={{ gridTemplateColumns: `repeat(${width}, minmax(0, 1fr))`, aspectRatio: `${width} / ${height}` }}
    >
      {Array.from({ length: width * height }, (_, i) => {
        const color = colors?.[i] || null;
        const isWrong = wrongSet.has(i);
        return (
          <span
            key={i}
            className={`block ${isWrong ? 'relative z-[1] outline outline-2 -outline-offset-2 outline-red-600' : ''}`}
            style={color
              ? { backgroundColor: COLOR_HEX[color] }
              : { backgroundImage: 'repeating-linear-gradient(45deg, #e2e8f0 0 3px, #f8fafc 3px 6px)' }}
          />
        );
      })}
    </div>
  );
}
