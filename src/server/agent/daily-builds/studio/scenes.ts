/** The pictures quest apps are built around (D265). An app ships only the ones it names, plus any of its own. */
export const SCENES = {
  /** People round a circle, with what matters in the middle. */
  Ring: String.raw`
export function Ring({ people, big, small, fill = 0 }: { people: { name: string; on?: boolean; now?: boolean }[]; big: string; small: string; fill?: number }) {
  const reach = 2 * Math.PI * 74;
  return <svg viewBox="0 -14 300 276" width="330" role="img" aria-label={big + " " + small}>
    <circle cx="150" cy="130" r="74" fill="var(--panel)" stroke="var(--accent)" strokeOpacity=".16" strokeWidth="13" />
    <circle cx="150" cy="130" r="74" fill="none" stroke="var(--accent)" strokeWidth="13" strokeLinecap="round" transform="rotate(-90 150 130)"
      strokeDasharray={reach} strokeDashoffset={reach * (1 - Math.min(1, fill))} opacity={fill ? 1 : 0} style={{ transition: "stroke-dashoffset .8s" }} />
    <text x="150" y="130" textAnchor="middle" fontSize={big.length > 9 ? 19 : 27} fontWeight="800" fill="var(--link)">{big}</text>
    <text x="150" y="151" textAnchor="middle" fontSize="12.5" fill="var(--muted)">{small}</text>
    {people.map((p, i) => {
      const a = (i / people.length) * 2 * Math.PI - Math.PI / 2;
      const x = 150 + Math.cos(a) * 112, y = 126 + Math.sin(a) * 102;
      return <g key={i} transform={"translate(" + x + " " + y + ")"}>
        {p.now && <circle className="pulse" r="25" fill="none" stroke="var(--spark)" strokeWidth="4" />}
        <circle r="19" fill={p.on ? "var(--accent)" : "var(--panel)"} stroke="var(--accent)" strokeWidth="2.5" strokeDasharray={p.on ? undefined : "5 4"} />
        <circle cy="-4" r="5.5" fill={p.on ? "var(--on)" : "var(--accent)"} opacity={p.on ? 1 : .35} /><path d="M-10 11c1-9 19-9 20 0" fill={p.on ? "var(--on)" : "var(--accent)"} opacity={p.on ? 1 : .35} />
        <text y={i ? 32 : -25} textAnchor="middle" fontSize="11" fontWeight="650" fill="var(--ink)">{p.name}</text>
      </g>;
    })}
  </svg>;
}
`,
  /** Steps on a winding path. */
  Track: String.raw`
export function Track({ steps }: { steps: { label: string; note?: string; state: "done" | "now" | "next" }[] }) {
  const tall = steps.length * 62 + 8;
  const at = (i: number) => ({ x: i % 2 ? 82 : 42, y: i * 62 + 34 });
  return <svg viewBox={"0 0 320 " + tall} width="360" role="img" aria-label={steps.map((s) => s.label + ", " + s.state).join("; ")}>
    {steps.slice(1).map((s, i) => { const a = at(i), b = at(i + 1);
      return <path key={i} d={"M" + a.x + " " + a.y + " C" + a.x + " " + (a.y + 38) + " " + b.x + " " + (b.y - 38) + " " + b.x + " " + b.y} fill="none"
        stroke="var(--accent)" strokeWidth="9" strokeLinecap="round" opacity={s.state === "next" ? .18 : 1} />; })}
    {steps.map((s, i) => { const { x, y } = at(i); return <g key={i}>
      {s.state === "now" && <circle cx={x} cy={y} r="24" fill="var(--spark)" opacity=".5" className="pulse" />}
      <circle cx={x} cy={y} r="18" fill={s.state === "next" ? "var(--panel)" : "var(--accent)"} stroke="var(--accent)" strokeWidth="3" />
      {s.state === "done" ? <path d={"M" + (x - 7) + " " + y + "l5 6 10-11"} fill="none" stroke="var(--on)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        : <text x={x} y={y + 5} textAnchor="middle" fontSize="14" fontWeight="800" fill={s.state === "next" ? "var(--link)" : "var(--on)"}>{i + 1}</text>}
      <text x="116" y={y - 1} fontSize="15" fontWeight="750" fill="var(--ink)">{s.label.slice(0, 25)}</text>
      {s.note && <text x="116" y={y + 16} fontSize="12" fill="var(--muted)">{s.note.slice(0, 34)}</text>}
    </g>; })}
  </svg>;
}
`,
  /** A grid of tappable squares: seats, boards, calendars. */
  Cells: String.raw`
export interface Cell { name: string; show?: ReactNode; tone?: "on" | "soft" | "spark"; off?: boolean }
export function Cells({ cols, cells, onPick, round }: { cols: number; cells: Cell[]; onPick?: (i: number) => void; round?: boolean }) {
  return <div className={"cells" + (round ? " round" : "")} style={{ gridTemplateColumns: "repeat(" + cols + ", minmax(0, 1fr))", maxWidth: Math.min(420, cols * 74) }}>
    {cells.map((cell, i) => <button key={i} type="button" className={cell.tone ?? ""} disabled={cell.off || !onPick} aria-label={cell.name} onClick={() => onPick?.(i)}>{cell.show}</button>)}
  </div>;
}
`,
  /** A ticket or card with its own drawing. */
  Pass: String.raw`
export function Pass({ title, line, serial, tag, seed = 1, rows = [] }: { title: string; line: string; serial: string; tag?: string; seed?: number; rows?: [string, string][] }) {
  return <div className="pass"><div className="front">
    <svg viewBox="0 0 300 110" aria-hidden>{Array.from({ length: 9 }, (_, i) => <circle key={i} cx={(seed * 53 + i * 71) % 300} cy={(seed * 31 + i * 47) % 110} r={12 + (seed * 7 + i * 13) % 34} fill="#fff" opacity={.07 + (i % 4) * .05} />)}
      <path d={"M0 " + (60 + seed % 30) + " Q75 " + (seed * 13 % 100) + " 150 62 T300 " + (30 + seed * 7 % 60)} stroke="var(--spark)" strokeWidth="5" fill="none" /></svg>
    {tag && <span className="tag">{tag}</span>}<strong>{title}</strong><span>{line}</span></div>
    <div className="stub"><b>{serial}</b>{rows.map(([k, v]) => <span key={k}><small>{k}</small>{v}</span>)}</div>
  </div>;
}
`,
  /** Who has how much, longest first. */
  Bars: String.raw`
export function Bars({ rows, empty }: { rows: { name: string; value: number; show: string; mine?: boolean }[]; empty: string }) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return rows.length ? <ol className="bars">{rows.map((r, i) => <li key={i} className={r.mine ? "mine" : ""}><i style={{ width: Math.max(14, r.value / top * 100) + "%", animationDelay: i * 70 + "ms" }} /><span>{r.name}</span><b>{r.show}</b></li>)}</ol>
    : <p className="empty">{empty}</p>;
}
`,
  /** One big number on a half dial. */
  Dial: String.raw`
export function Dial({ value, big, small, marks = [] }: { value: number; big: string; small: string; marks?: string[] }) {
  const turn = Math.PI * (1 - Math.min(1, Math.max(0, value)));
  return <svg viewBox="0 0 300 190" width="350" role="img" aria-label={big + " " + small}>
    <path d="M36 150a114 114 0 0 1 228 0" fill="none" stroke="var(--tint)" strokeWidth="24" strokeLinecap="round" />
    <path d="M36 150a114 114 0 0 1 228 0" fill="none" stroke="var(--accent)" strokeWidth="24" strokeLinecap="round" pathLength="100" strokeDasharray={Math.max(.5, Math.min(1, value) * 100) + " 100"} style={{ transition: "stroke-dasharray .8s" }} />
    <circle cx={150 + Math.cos(turn) * 114} cy={150 - Math.sin(turn) * 114} r="9" fill="var(--spark)" stroke="var(--panel)" strokeWidth="3" />
    <text x="150" y="128" textAnchor="middle" fontSize={big.length > 9 ? 26 : 38} fontWeight="800" fill="var(--link)">{big}</text>
    <text x="150" y="150" textAnchor="middle" fontSize="13" fill="var(--muted)">{small}</text>
    {marks.map((m, i) => <text key={m} x={i ? 264 : 36} y="182" textAnchor="middle" fontSize="12" fill="var(--muted)">{m}</text>)}
  </svg>;
}
`,
  /** Lines from the middle to everyone joined to it. */
  Net: String.raw`
export function Net({ middle, nodes }: { middle: string; nodes: { name: string; on?: boolean; note?: string }[] }) {
  return <svg viewBox="0 0 320 250" width="370" role="img" aria-label={middle + ", joined to " + nodes.length}>
    {nodes.map((n, i) => { const a = (i / Math.max(1, nodes.length)) * 2 * Math.PI - Math.PI / 2, x = 160 + Math.cos(a) * 112, y = 122 + Math.sin(a) * 84;
      return <g key={i}><path d={"M160 122Q" + (160 + Math.cos(a + .5) * 60) + " " + (122 + Math.sin(a + .5) * 50) + " " + x + " " + y} fill="none" stroke="var(--accent)" strokeWidth="3" strokeDasharray="7 7" opacity={n.on ? 1 : .3} className={n.on ? "flow" : undefined} />
        <rect x={x - 20} y={y - 20} width="40" height="40" rx="13" fill={n.on ? "var(--accent)" : "var(--panel)"} stroke="var(--accent)" strokeWidth="2.5" />
        <text x={x} y={y + 6} textAnchor="middle" fontSize="17" fontWeight="800" fill={n.on ? "var(--on)" : "var(--link)"}>{n.name.slice(0, 1).toUpperCase()}</text>
        <text x={x} y={y + 33} textAnchor="middle" fontSize="11" fontWeight="650" fill="var(--ink)">{(n.note ?? n.name).slice(0, 16)}</text></g>; })}
    <circle cx="160" cy="122" r="36" fill="var(--spark)" stroke="var(--panel)" strokeWidth="5" /><text x="160" y="127" textAnchor="middle" fontSize="13" fontWeight="800" fill="#17151c">{middle}</text>
  </svg>;
}
`,
};

export type SceneName = keyof typeof SCENES;

export const SCENE_CSS = String.raw`.pulse { animation: pulse 1.9s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
.flow { animation: flow 1s linear infinite; }
@keyframes pulse { 0%, 100% { transform: scale(.86); } 50% { transform: scale(1.1); } }
@keyframes flow { from { stroke-dashoffset: 14; } }
.cells { display: grid; gap: 6px; width: 100%; }
.cells button { aspect-ratio: 1; min-width: 0; padding: 0; border-radius: 12px; background: var(--panel); color: var(--link); font-weight: 800; display: grid; place-items: center; overflow: hidden; line-height: 1.1; }
.cells.round button { border-radius: 50%; }
.cells button:disabled { cursor: default; opacity: 1; }
.cells .on { background: var(--accent); color: var(--on); }
.cells .soft { background: var(--tint); color: var(--muted); }
.cells .spark { background: var(--spark); color: #17151c; }
.pass { width: min(340px, 100%); border-radius: 24px; overflow: hidden; background: var(--panel); box-shadow: 0 18px 40px -22px #0008; rotate: -2deg; transition: rotate .3s; }
.pass:hover { rotate: 0deg; }
.pass .front { background: var(--accent); color: var(--on); padding: 96px 18px 16px; position: relative; display: grid; gap: 2px; }
.pass .front svg { position: absolute; inset: 0 0 auto; width: 100%; }
.pass .front .tag { position: absolute; top: 14px; left: 14px; }
.pass .front strong { font: 800 1.45rem/1.1 var(--display); overflow-wrap: anywhere; }
.pass .stub { display: flex; flex-wrap: wrap; gap: 6px 18px; align-items: end; padding: 12px 18px; border-top: 3px dashed var(--accent); }
.pass .stub b { font: 800 1.1rem var(--display); color: var(--link); margin-right: auto; }
.pass .stub span { display: grid; font-weight: 680; font-size: .88rem; line-height: 1.25; }
.pass small { color: var(--muted); font-weight: 500; }
.bars { list-style: none; width: 100%; display: grid; gap: 8px; }
.bars li { position: relative; display: flex; justify-content: space-between; align-items: center; gap: 8px; min-height: 42px; padding: 0 13px; border-radius: 13px; background: var(--panel); overflow: hidden; isolation: isolate; }
.bars i { position: absolute; z-index: -1; inset: 0 auto 0 0; background: var(--accent); opacity: .2; animation: grow .7s backwards; }
.bars .mine { box-shadow: inset 0 0 0 2.5px var(--accent); }
.bars span { font-weight: 650; overflow-wrap: anywhere; }
@keyframes grow { from { width: 0; } }
`;
