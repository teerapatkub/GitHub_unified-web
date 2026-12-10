import { useEffect, useRef } from 'react';
import PixelGrid from './PixelGrid.jsx';
import { paintCells } from './canvasPaint.js';

const CELL_PX = 8;
const EMPTY = '#e2e8f0';
const EMPTY_STROKE = '#94a3b8';
const WRONG = 'rgba(229, 72, 77, 0.65)';

// A picture of the mini game at any size. Up to 10x10 each square is its own
// box (PixelGrid), which shows wrong squares with an outline; bigger pictures
// have squares too small for that, so they are painted on one canvas, scaled
// to fit, and wrong squares are tinted red while `showWrong` is on.
export default function PictureView({ colors, width, height, wrong, showWrong = true, label, className = '' }) {
  const canvasRef = useRef(null);
  const small = width <= 10 && height <= 10;

  useEffect(() => {
    if (small) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const cell of paintCells(colors, width, wrong, showWrong)) {
      const left = cell.x * CELL_PX;
      const top = cell.y * CELL_PX;
      if (cell.fill) {
        ctx.fillStyle = cell.fill;
        ctx.fillRect(left, top, CELL_PX, CELL_PX);
      } else {
        ctx.fillStyle = EMPTY;
        ctx.fillRect(left, top, CELL_PX, CELL_PX);
        ctx.strokeStyle = EMPTY_STROKE;
        ctx.beginPath();
        ctx.moveTo(left, top + CELL_PX);
        ctx.lineTo(left + CELL_PX, top);
        ctx.stroke();
      }
      if (cell.overlay) {
        ctx.fillStyle = WRONG;
        ctx.fillRect(left, top, CELL_PX, CELL_PX);
      }
    }
  }, [small, colors, width, height, wrong, showWrong]);

  if (small) {
    return <PixelGrid colors={colors} width={width} height={height} wrong={showWrong ? wrong : []} label={label} className={className} />;
  }
  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      width={width * CELL_PX}
      height={height * CELL_PX}
      className={`block w-full rounded-md border border-slate-300 ${className}`}
      style={{ imageRendering: 'pixelated', aspectRatio: `${width} / ${height}` }}
    />
  );
}
