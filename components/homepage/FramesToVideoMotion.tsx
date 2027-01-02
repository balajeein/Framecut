"use client";

interface SequenceArtProps {
  variant: 1 | 2 | 3 | 4;
}

/** Crisp architectural frame study matching VideoToFramesMotion visual language. */
function SequenceArt({ variant }: SequenceArtProps) {
  const w = 66;
  const h = 44;
  return (
    <g>
      <rect width={w} height={h} rx="2" fill="#e6e6e6" />
      {variant === 1 && (
        <>
          <rect x="0" y="25" width={w} height="19" fill="#d4d4d4" />
          <circle cx="18" cy="15" r="6" fill="#737373" />
          <path d="M0 30 L24 20 L48 29 L66 22 V44 H0 Z" fill="#3a3a3a" opacity="0.86" />
        </>
      )}
      {variant === 2 && (
        <>
          <rect x="0" y="24" width={w} height="20" fill="#d4d4d4" />
          <circle cx="30" cy="14" r="6" fill="#FF8C17" opacity="0.72" />
          <path d="M0 27 L30 19 L56 28 L66 25 V44 H0 Z" fill="#2a2a2a" opacity="0.86" />
        </>
      )}
      {variant === 3 && (
        <>
          <rect x="0" y="25" width={w} height="19" fill="#d4d4d4" />
          <circle cx="42" cy="13" r="5.5" fill="#737373" />
          <path d="M0 23 L16 29 L40 17 L66 29 V44 H0 Z" fill="#1f1f1f" opacity="0.88" />
        </>
      )}
      {variant === 4 && (
        <>
          <rect x="0" y="24" width={w} height="20" fill="#d4d4d4" />
          <circle cx="51" cy="15" r="6" fill="#FF8C17" opacity="0.82" />
          <path d="M0 28 L25 21 L50 16 L66 26 V44 H0 Z" fill="#141414" opacity="0.9" />
        </>
      )}
    </g>
  );
}

const DOCK_SPROCKETS = Array.from({ length: 14 }, (_, i) => 76 + i * 23);

const FRAMES: Array<{ cls: string; v: 1 | 2 | 3 | 4; index: string }> = [
  { cls: "ftv-f1", v: 1, index: "01" },
  { cls: "ftv-f2", v: 2, index: "02" },
  { cls: "ftv-f3", v: 3, index: "03" },
  { cls: "ftv-f4", v: 4, index: "04" },
];

export function FramesToVideoMotion() {
  return (
    <svg
      viewBox="0 0 460 288"
      className="h-full w-full select-none"
      fill="none"
      role="img"
      aria-label="Animation showing separate image frames moving together, docking into a filmstrip, and playing back as video"
    >
      <defs>
        <filter id="ftv-soft-shadow" x="-15%" y="-15%" width="130%" height="140%">
          <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#141414" floodOpacity="0.1" />
        </filter>
        <clipPath id="ftv-stage-clip">
          <rect x="14" y="14" width="432" height="260" rx="4" />
        </clipPath>
      </defs>

      {/* Quiet guide track for incoming sequence alignment */}
      <line
        x1="44"
        y1="158"
        x2="416"
        y2="158"
        stroke="#d4d4d4"
        strokeWidth="1"
        strokeDasharray="3 4"
      />

      {/* Technical ruler markings along bottom */}
      <g opacity="0.45">
        {Array.from({ length: 17 }, (_, i) => {
          const x = 60 + i * 21.5;
          const major = i % 4 === 0;
          return (
            <line
              key={i}
              x1={x}
              y1={236}
              x2={x}
              y2={major ? 245 : 241}
              stroke="#737373"
              strokeWidth="0.75"
            />
          );
        })}
      </g>

      <g clipPath="url(#ftv-stage-clip)">
        {/* Group that rolls forward once the strip is assembled */}
        <g className="ftv-roll">
          {/* Docking dark filmstrip casing */}
          <g className="ftv-shell">
            <rect
              x="66"
              y="108"
              width="338"
              height="100"
              rx="5"
              fill="#1A1A1A"
              stroke="#2e2e2e"
              strokeWidth="1"
              className="kb-strip-highlight"
            />
            {DOCK_SPROCKETS.map((sx) => (
              <g key={sx}>
                <rect
                  x={sx}
                  y="114"
                  width="10"
                  height="6.5"
                  rx="1.2"
                  fill="#f5f5f5"
                  opacity="0.88"
                />
                <rect
                  x={sx}
                  y="195.5"
                  width="10"
                  height="6.5"
                  rx="1.2"
                  fill="#f5f5f5"
                  opacity="0.88"
                />
              </g>
            ))}
          </g>

          {/* Four separate frames converging into tight sequence */}
          {FRAMES.map((frame) => (
            <g key={frame.index} className={frame.cls} filter="url(#ftv-soft-shadow)">
              <rect
                x="0"
                y="0"
                width="74"
                height="60"
                rx="3"
                fill="#ffffff"
                stroke="#d4d4d4"
                strokeWidth="1"
              />
              <g transform="translate(4, 4)">
                <SequenceArt variant={frame.v} />
              </g>
              <text x="5" y="56.5" fill="#525252" fontSize="6.5" className="font-mono">
                {frame.index}
              </text>
            </g>
          ))}
        </g>

        {/* Precision vertical playback head sweeping across joined strip */}
        <g className="ftv-playhead" transform="translate(76, 98)">
          <line x1="0" y1="0" x2="0" y2="120" stroke="#FF8C17" strokeWidth="1.75" />
          <path d="M-5 -2 h10 l-5 7 z" fill="#FF8C17" />
        </g>
      </g>

      {/* Subtle playback timeline bar below strip */}
      <rect x="76" y="226" width="316" height="2" rx="1" fill="#d4d4d4" />
      <rect x="76" y="226" width="316" height="2" rx="1" fill="#FF8C17" className="ftv-progress" />
      <text x="76" y="261" fill="#525252" fontSize="8.5" className="font-mono">
        00:00
      </text>
      <text x="392" y="261" textAnchor="end" fill="#525252" fontSize="8.5" className="font-mono">
        24 FPS · MP4
      </text>
    </svg>
  );
}
