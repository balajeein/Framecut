"use client";

interface FrameArtProps {
  variant: 1 | 2 | 3 | 4;
  width: number;
  height: number;
}

/** Minimal geometric photographic-study composition (zero cartoons/emojis). */
function FrameArt({ variant, width, height }: FrameArtProps) {
  return (
    <g>
      <rect width={width} height={height} rx="2" fill="#e6e6e6" />
      {variant === 1 && (
        <>
          <rect x="0" y={height * 0.56} width={width} height={height * 0.44} fill="#d4d4d4" />
          <circle cx={width * 0.28} cy={height * 0.34} r={height * 0.14} fill="#737373" />
          <path
            d={`M0 ${height * 0.68} L${width * 0.36} ${height * 0.44} L${width * 0.72} ${height * 0.66} L${width} ${height * 0.5} V${height} H0 Z`}
            fill="#3a3a3a"
            opacity="0.85"
          />
        </>
      )}
      {variant === 2 && (
        <>
          <rect x="0" y={height * 0.54} width={width} height={height * 0.46} fill="#d4d4d4" />
          <circle
            cx={width * 0.46}
            cy={height * 0.31}
            r={height * 0.14}
            fill="#FF8C17"
            opacity="0.72"
          />
          <path
            d={`M0 ${height * 0.6} L${width * 0.45} ${height * 0.42} L${width * 0.85} ${height * 0.64} L${width} ${height * 0.56} V${height} H0 Z`}
            fill="#2a2a2a"
            opacity="0.85"
          />
        </>
      )}
      {variant === 3 && (
        <>
          <rect x="0" y={height * 0.58} width={width} height={height * 0.42} fill="#d4d4d4" />
          <circle cx={width * 0.64} cy={height * 0.3} r={height * 0.13} fill="#737373" />
          <path
            d={`M0 ${height * 0.52} L${width * 0.24} ${height * 0.64} L${width * 0.6} ${height * 0.38} L${width} ${height * 0.66} V${height} H0 Z`}
            fill="#1f1f1f"
            opacity="0.88"
          />
        </>
      )}
      {variant === 4 && (
        <>
          <rect x="0" y={height * 0.55} width={width} height={height * 0.45} fill="#d4d4d4" />
          <circle
            cx={width * 0.78}
            cy={height * 0.33}
            r={height * 0.14}
            fill="#FF8C17"
            opacity="0.82"
          />
          <path
            d={`M0 ${height * 0.64} L${width * 0.38} ${height * 0.48} L${width * 0.76} ${height * 0.36} L${width} ${height * 0.58} V${height} H0 Z`}
            fill="#141414"
            opacity="0.9"
          />
        </>
      )}
    </g>
  );
}

const SPROCKETS = Array.from({ length: 17 }, (_, i) => 10 + i * 24);
const STRIP_FRAMES: Array<{ x: number; v: 1 | 2 | 3 | 4 }> = [
  { x: 10, v: 4 },
  { x: 86, v: 1 },
  { x: 162, v: 2 },
  { x: 238, v: 3 },
  { x: 314, v: 4 },
];

const DETACHED_FRAMES: Array<{ cls: string; v: 1 | 2 | 3 | 4; label: string }> = [
  { cls: "vtf-f1", v: 1, label: "S1F1" },
  { cls: "vtf-f2", v: 2, label: "S1F2" },
  { cls: "vtf-f3", v: 3, label: "S1F3" },
  { cls: "vtf-f4", v: 4, label: "S1F4" },
];

export function VideoToFramesMotion() {
  return (
    <svg
      viewBox="0 0 460 288"
      className="h-full w-full select-none"
      fill="none"
      role="img"
      aria-label="Animation showing a moving filmstrip scanned and separated into a grid of individual frames"
    >
      <defs>
        <linearGradient id="vtf-scan-glow" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#FF8C17" stopOpacity="0" />
          <stop offset="100%" stopColor="#FF8C17" stopOpacity="0.16" />
        </linearGradient>
        <filter id="vtf-soft-shadow" x="-15%" y="-15%" width="130%" height="140%">
          <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#141414" floodOpacity="0.1" />
        </filter>
        <clipPath id="vtf-rail-clip">
          <rect x="20" y="16" width="420" height="78" rx="4" />
        </clipPath>
      </defs>

      {/* Subtle technical frame ruler marks */}
      <g opacity="0.5">
        {Array.from({ length: 19 }, (_, i) => {
          const x = 28 + i * 22.5;
          const major = i % 3 === 0;
          return (
            <line
              key={i}
              x1={x}
              y1={major ? 9 : 12}
              x2={x}
              y2={15}
              stroke="#a3a3a3"
              strokeWidth="0.75"
            />
          );
        })}
      </g>

      {/* Subtle rail guide */}
      <rect
        x="20"
        y="16"
        width="420"
        height="78"
        rx="4"
        fill="#e4e4e4"
        stroke="#d6d6d6"
        strokeWidth="1"
      />

      {/* Moving horizontal filmstrip */}
      <g clipPath="url(#vtf-rail-clip)">
        <g className="vtf-strip">
          <rect
            x="2"
            y="20"
            width="408"
            height="70"
            rx="3"
            fill="#1A1A1A"
            className="kb-strip-highlight"
            stroke="#2e2e2e"
            strokeWidth="1"
          />

          {/* Top & bottom authentic sprocket perforations */}
          {SPROCKETS.map((sx) => (
            <g key={sx}>
              <rect x={sx} y="24" width="10" height="5.5" rx="1.2" fill="#f5f5f5" opacity="0.88" />
              <rect
                x={sx}
                y="80.5"
                width="10"
                height="5.5"
                rx="1.2"
                fill="#f5f5f5"
                opacity="0.88"
              />
            </g>
          ))}

          {/* Filmstrip frame sequence */}
          {STRIP_FRAMES.map((frame, i) => (
            <g key={i} transform={`translate(${frame.x}, 34)`}>
              <FrameArt variant={frame.v} width={68} height={42} />
              <rect
                width="68"
                height="42"
                rx="2"
                stroke="#f5f5f5"
                strokeOpacity="0.18"
                strokeWidth="0.75"
              />
            </g>
          ))}
        </g>

        {/* Precision vertical scanning line */}
        <g className="vtf-scan" transform="translate(88, 16)">
          <rect x="-26" y="0" width="26" height="78" fill="url(#vtf-scan-glow)" />
          <line x1="0" y1="0" x2="0" y2="78" stroke="#FF8C17" strokeWidth="1.75" />
          <circle cx="0" cy="4" r="2.5" fill="#FF8C17" />
          <circle cx="0" cy="74" r="2.5" fill="#FF8C17" />
        </g>
      </g>

      {/* Subtle guide slot under rail */}
      <g className="vtf-pulse">
        <line
          x1="230"
          y1="98"
          x2="230"
          y2="112"
          stroke="#FF8C17"
          strokeWidth="1"
          strokeDasharray="2 2"
        />
      </g>

      {/* Crop/registration marks around final 2×2 grid */}
      <g className="vtf-guides" stroke="#FF8C17" strokeWidth="1" opacity="0.7">
        {/* Top-left corner */}
        <path d="M104 120 v-12 h12" />
        {/* Top-right corner */}
        <path d="M356 120 v-12 h-12" />
        {/* Bottom-left corner */}
        <path d="M104 260 v12 h12" />
        {/* Bottom-right corner */}
        <path d="M356 260 v12 h-12" />
        <text
          x="230"
          y="276"
          textAnchor="middle"
          fill="#525252"
          fontSize="9"
          stroke="none"
          className="font-mono"
        >
          4 FRAMES EXTRACTED
        </text>
      </g>

      {/* Detached frames moving from filmstrip rail into 2×2 grid */}
      {DETACHED_FRAMES.map((frame) => (
        <g key={frame.label} className={frame.cls} filter="url(#vtf-soft-shadow)">
          <rect
            x="0"
            y="0"
            width="110"
            height="68"
            rx="4"
            fill="#ffffff"
            stroke="#d9d9d9"
            strokeWidth="1"
          />
          <g transform="translate(5, 5)">
            <FrameArt variant={frame.v} width={100} height={47} />
          </g>
          <text x="7" y="62.5" fill="#525252" fontSize="7.5" className="font-mono">
            {frame.label}
          </text>
          <circle cx="101" cy="60" r="1.75" fill="#FF8C17" opacity="0.7" />
        </g>
      ))}
    </svg>
  );
}
