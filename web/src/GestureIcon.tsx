// Small pictures of gestures: a finger is a dot in the text color, movement
// is an arrow in the accent color.

export type GestureIconKind =
  | "pointer"
  | "narrow"
  | "lift"
  | "cursorInertia"
  | "tap"
  | "tapDrag"
  | "circle"
  | "twoFingerTap"
  | "twoFingerScroll"
  | "scrollInertia"
  | "pinch"
  | "edgeSlide"
  | "edgeSwipe";

const Finger = ({ x, y }: { x: number; y: number }) => (
  <circle cx={x} cy={y} r={3.5} fill="currentColor" />
);

const Ring = ({ x, y }: { x: number; y: number }) => (
  <circle
    cx={x}
    cy={y}
    r={7}
    stroke="var(--accent-text)"
    strokeWidth={1.5}
    fill="none"
  />
);

function Arrow({
  from,
  to,
  dashed = false,
}: {
  from: [number, number];
  to: [number, number];
  dashed?: boolean;
}) {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const head = (turn: number) =>
    `${to[0] - 4 * Math.cos(angle + turn)} ${to[1] - 4 * Math.sin(angle + turn)}`;
  return (
    <g stroke="var(--accent-text)" strokeWidth={2} fill="none">
      <path
        d={`M${from[0]} ${from[1]} L${to[0]} ${to[1]}`}
        strokeDasharray={dashed ? "2 3" : undefined}
      />
      <path d={`M${head(-0.6)} L${to[0]} ${to[1]} L${head(0.6)}`} />
    </g>
  );
}

// A tall pad with its left edge highlighted, for the edge pictures.
const EdgePad = () => (
  <>
    <rect
      x={8}
      y={3}
      width={16}
      height={26}
      rx={3}
      stroke="currentColor"
      strokeWidth={1.5}
      fill="none"
    />
    <path d="M9 6 L9 26" stroke="var(--accent-text)" strokeWidth={3} />
  </>
);

const PICTURES: Record<GestureIconKind, React.ReactNode> = {
  pointer: (
    <>
      <Finger x={9} y={23} />
      <Arrow from={[12, 20]} to={[25, 8]} />
    </>
  ),
  narrow: (
    <>
      <rect
        x={10}
        y={3}
        width={12}
        height={26}
        rx={3}
        stroke="currentColor"
        strokeWidth={1.5}
        fill="none"
      />
      <Arrow from={[13, 16]} to={[27, 16]} />
      <Arrow from={[19, 16]} to={[5, 16]} />
    </>
  ),
  lift: (
    <>
      <Finger x={16} y={22} />
      <Arrow from={[16, 17]} to={[16, 5]} />
      <path d="M8 28 L24 28" stroke="currentColor" strokeWidth={1.5} />
    </>
  ),
  cursorInertia: (
    <>
      <Finger x={7} y={16} />
      <Arrow from={[11, 16]} to={[19, 16]} />
      <Arrow from={[19, 16]} to={[28, 16]} dashed />
    </>
  ),
  tap: (
    <>
      <Finger x={16} y={16} />
      <Ring x={16} y={16} />
    </>
  ),
  tapDrag: (
    <>
      <Finger x={9} y={20} />
      <Ring x={9} y={20} />
      <Arrow from={[13, 16]} to={[27, 6]} />
    </>
  ),
  circle: (
    <>
      <path
        d="M16 6 A10 10 0 1 1 6.5 13"
        stroke="var(--accent-text)"
        strokeWidth={2}
        fill="none"
      />
      <path
        d="M3.5 9.5 L6.5 13 L10 10.5"
        stroke="var(--accent-text)"
        strokeWidth={2}
        fill="none"
      />
      <Finger x={16} y={6} />
    </>
  ),
  twoFingerTap: (
    <>
      <Finger x={10} y={16} />
      <Ring x={10} y={16} />
      <Finger x={22} y={16} />
      <Ring x={22} y={16} />
    </>
  ),
  twoFingerScroll: (
    <>
      <Finger x={11} y={18} />
      <Finger x={21} y={18} />
      <Arrow from={[11, 14]} to={[11, 4]} />
      <Arrow from={[21, 14]} to={[21, 4]} />
    </>
  ),
  scrollInertia: (
    <>
      <Finger x={11} y={27} />
      <Finger x={21} y={27} />
      <Arrow from={[11, 23]} to={[11, 15]} />
      <Arrow from={[11, 15]} to={[11, 4]} dashed />
      <Arrow from={[21, 23]} to={[21, 15]} />
      <Arrow from={[21, 15]} to={[21, 4]} dashed />
    </>
  ),
  pinch: (
    <>
      <Finger x={13} y={19} />
      <Finger x={19} y={13} />
      <Arrow from={[11, 21]} to={[4, 28]} />
      <Arrow from={[21, 11]} to={[28, 4]} />
    </>
  ),
  edgeSlide: (
    <>
      <EdgePad />
      <Finger x={13} y={16} />
      <Arrow from={[13, 12]} to={[13, 6]} />
      <Arrow from={[13, 20]} to={[13, 26]} />
    </>
  ),
  edgeSwipe: (
    <>
      <EdgePad />
      <Finger x={12} y={16} />
      <Arrow from={[16, 16]} to={[28, 16]} />
    </>
  ),
};

/** A 44px picture of a gesture; decorative, the setting's label names it. */
export function GestureIcon({ kind }: { kind?: GestureIconKind }) {
  return (
    <span className="gesture-icon" aria-hidden="true">
      {kind && (
        <svg
          width={32}
          height={32}
          viewBox="0 0 32 32"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {PICTURES[kind]}
        </svg>
      )}
    </span>
  );
}
