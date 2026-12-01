// Animated SVG scenes for the client's progress page (drawn here, no images). One scene per stage.
// Motion is decorative and stops under prefers-reduced-motion (see .scene-* rules in index.css).
const INK = "#1A1D29", BLUE = "var(--brand)", SUN = "var(--sun)", GREEN = "var(--success)", ORANGE = "var(--w2)";

function Ground() {
  return <><rect x="0" y="196" width="480" height="44" fill="#E9EEF5" /><path d="M0 214H480" stroke="#fff" strokeWidth="3" strokeDasharray="18 14" className="scene-road" /></>;
}
function House({ x = 300, panels = 0 }: { x?: number; panels?: number }) {
  return (
    <g transform={`translate(${x} 96)`}>
      <rect x="0" y="40" width="120" height="60" fill="#fff" stroke="#C9D6E5" strokeWidth="2" />
      <path d="M-10 42 L60 0 L130 42Z" fill="#DDE6F0" stroke="#C9D6E5" strokeWidth="2" />
      {Array.from({ length: panels }).map((_, i) => (
        <path key={i} d={`M${66 + i * 15} ${6 + i * 8} l14 8 l-11 7 l-14 -8z`} fill={BLUE} className="scene-panel" style={{ animationDelay: `${i * 0.25}s` }} />
      ))}
      <rect x="48" y="64" width="24" height="36" fill="#DDE6F0" />
    </g>
  );
}
function Helmet({ x, y, color = SUN }: { x: number; y: number; color?: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle cx="0" cy="14" r="9" fill="#F2D3B3" />
      <path d="M-12 10 a12 12 0 0 1 24 0 z" fill={color} stroke={INK} strokeWidth="1.5" />
      <rect x="-14" y="9" width="28" height="4" rx="2" fill={color} stroke={INK} strokeWidth="1.5" />
      <rect x="-10" y="24" width="20" height="26" rx="5" fill={BLUE} />
    </g>
  );
}
function Truck({ x = 0, cls = "scene-drive" }: { x?: number; cls?: string }) {
  return (
    <g className={cls} style={{ transform: `translateX(${x}px)` }}>
      <g transform="translate(0 160)">
        <rect x="0" y="0" width="70" height="36" rx="4" fill="#fff" stroke="#C9D6E5" strokeWidth="2" />
        <path d="M70 10 H94 L106 24 V36 H70Z" fill={BLUE} />
        <rect x="8" y="8" width="30" height="12" rx="2" fill={GREEN} />
        <circle cx="18" cy="40" r="9" fill={INK} /><circle cx="88" cy="40" r="9" fill={INK} />
      </g>
    </g>
  );
}

export default function Scene({ scene }: { scene: string }) {
  return (
    <svg viewBox="0 0 480 240" className="w-full h-auto" role="img" aria-label={`Illustration: ${scene}`}>
      <circle cx="420" cy="44" r="26" fill={SUN} className="scene-sun" />
      <Ground />
      {scene === "review" && (<>
        <House />
        <g transform="translate(80 60)">
          <rect x="0" y="0" width="110" height="130" rx="10" fill="#fff" stroke="#C9D6E5" strokeWidth="2" />
          {[0, 1, 2, 3].map((i) => <rect key={i} x="16" y={22 + i * 22} width={i === 3 ? 50 : 78} height="8" rx="4" fill="#DDE6F0" />)}
          <g transform="translate(78 92)"><g className="scene-spin"><circle r="16" fill={BLUE} /><path d="M0 -8 V0 L6 4" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" /></g></g>
        </g>
      </>)}
      {scene === "engineers" && (<>
        <House />
        <Truck cls="scene-arrive" />
        <g className="scene-walk"><Helmet x={150} y={146} /><Helmet x={182} y={146} color={ORANGE} /></g>
        <g transform="translate(206 150)"><g className="scene-bob"><rect width="22" height="28" rx="3" fill="#fff" stroke={INK} strokeWidth="1.5" /><path d="M5 9h12M5 15h12M5 21h8" stroke={INK} strokeWidth="1.5" /></g></g>
      </>)}
      {scene === "chat" && (<>
        <House />
        <g transform="translate(60 50)">
          <rect x="0" y="0" width="80" height="140" rx="14" fill={INK} /><rect x="6" y="14" width="68" height="112" rx="6" fill="#fff" />
          <rect x="12" y="24" width="44" height="14" rx="7" fill="#E8F1FA" className="scene-msg" style={{ animationDelay: "0s" }} />
          <rect x="24" y="44" width="44" height="14" rx="7" fill={BLUE} className="scene-msg" style={{ animationDelay: ".6s" }} />
          <rect x="12" y="64" width="50" height="14" rx="7" fill="#E8F1FA" className="scene-msg" style={{ animationDelay: "1.2s" }} />
          <rect x="22" y="84" width="40" height="14" rx="7" fill={BLUE} className="scene-msg" style={{ animationDelay: "1.8s" }} />
        </g>
      </>)}
      {scene === "design" && (<>
        <House panels={4} />
        <g transform="translate(70 56)">
          <rect x="0" y="0" width="150" height="110" rx="8" fill="#fff" stroke="#C9D6E5" strokeWidth="2" />
          <path d="M14 90 L50 60 L80 74 L120 30" stroke={BLUE} strokeWidth="3" fill="none" className="scene-draw" />
          <circle cx="120" cy="30" r="5" fill={GREEN} />
          <path d="M14 96 H136" stroke="#DDE6F0" strokeWidth="2" />
        </g>
      </>)}
      {scene === "plan" && (<>
        <House />
        <g transform="translate(70 50)">
          <rect x="0" y="0" width="140" height="120" rx="10" fill="#fff" stroke="#C9D6E5" strokeWidth="2" />
          <rect x="0" y="0" width="140" height="28" rx="10" fill={BLUE} />
          {Array.from({ length: 12 }).map((_, i) => <rect key={i} x={14 + (i % 4) * 30} y={40 + Math.floor(i / 4) * 24} width="22" height="16" rx="4"
            fill={i === 6 ? GREEN : "#E8F1FA"} className={i === 6 ? "scene-pulse" : ""} />)}
        </g>
      </>)}
      {scene === "warehouse" && (<>
        <g transform="translate(40 70)">
          <path d="M0 126 V40 L90 0 L180 40 V126Z" fill="#fff" stroke="#C9D6E5" strokeWidth="2" />
          <rect x="54" y="70" width="72" height="56" fill="#DDE6F0" />
          <rect x="10" y="48" width="34" height="12" rx="3" fill="var(--w1)" /><rect x="136" y="48" width="34" height="12" rx="3" fill={ORANGE} />
          <text x="90" y="56" textAnchor="middle" fontSize="16" fontWeight="700" fill={INK} fontFamily="Rubik">GPC</text>
        </g>
        {[0, 1, 2].map((i) => (
          <g key={i} className="scene-box" style={{ animationDelay: `${i * 0.9}s` }}>
            <rect x="150" y="170" width="24" height="20" rx="2" fill="#D9B27C" stroke={INK} strokeWidth="1.2" /><path d="M150 178h24" stroke={INK} strokeWidth="1" />
          </g>
        ))}
        <Helmet x={260} y={146} color={ORANGE} />
        <Truck x={330} cls="" />
      </>)}
      {scene === "truck" && (<><House x={330} /><Truck cls="scene-drive" /></>)}
      {scene === "install" && (<><House panels={6} /><Helmet x={330} y={60} /><Helmet x={400} y={150} color={ORANGE} /></>)}
      {scene === "done" && (<>
        <House panels={6} />
        <g className="scene-pulse"><circle cx="150" cy="120" r="44" fill={GREEN} /><path d="M128 120 l15 15 l28 -30" stroke="#fff" strokeWidth="8" fill="none" strokeLinecap="round" strokeLinejoin="round" /></g>
        {[0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={`M420 44 L${420 + Math.cos(i) * 50} ${44 + Math.sin(i) * 50}`} stroke={SUN} strokeWidth="3" className="scene-ray" />)}
      </>)}
      {scene === "rejected" && <House />}
    </svg>
  );
}
