// A mini game's square cover. The image is decorative: the game's name is
// always shown beside it as text. Until the image file exists, or if it fails
// to load, a stand-in tile is shown, so a new cover needs no code change.
import { useState } from 'react';
import { Palette } from 'lucide-react';

const SIZES = {
  md: { box: 'w-full', icon: 56 },
  lg: { box: 'w-40 sm:w-48', icon: 72 },
};

export default function GameCover({ src, size = 'md', scale = 1 }) {
  const [failed, setFailed] = useState(false);
  const { box, icon } = SIZES[size] || SIZES.md;
  return (
    <span className={`relative block aspect-square overflow-hidden rounded-3xl shadow-[0_6px_0_rgb(0_0_0/0.18)] ${box}`}>
      {failed || !src ? (
        <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1E2A78] to-[#6B2FA8] text-white">
          <Palette size={icon} strokeWidth={1.75} aria-hidden="true" />
        </span>
      ) : (
        <img
          src={src}
          alt=""
          onError={() => setFailed(true)}
          style={scale !== 1 ? { transform: `scale(${scale})` } : undefined}
          className="h-full w-full object-cover"
        />
      )}
    </span>
  );
}
