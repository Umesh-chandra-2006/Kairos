import { BAND_LABELS, radarCaption, SKILLS, trendLine, type Band, type ProgressOverview } from "@kairos/shared";

const LEVEL: Record<Band, number> = { needs_work: 1, solid: 2, strong: 3 };
const BANDS: Band[] = ["needs_work", "solid", "strong"];
const SKILL_LABELS = { content: "Content", structure: "Structure", delivery: "Delivery" };

/** The skill radar: one corner per skill, one coloured ring per band. Words only, never a number. */
export function SkillRadar({ skills }: { skills: ProgressOverview["skills"] }) {
  const at = (i: number, level: number) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / SKILLS.length;
    return { x: 150 + Math.cos(angle) * 88 * (level / 3), y: 116 + Math.sin(angle) * 88 * (level / 3) };
  };
  const points = (level: (i: number) => number) => SKILLS.map((_, i) => at(i, level(i))).map((p) => `${p.x},${p.y}`).join(" ");
  const level = (i: number) => (skills[SKILLS[i]!].band ? LEVEL[skills[SKILLS[i]!].band!] : 0);
  const summary = SKILLS.map((s) => `${SKILL_LABELS[s]}: ${skills[s].band ? BAND_LABELS[skills[s].band!] : "no grade yet"}`).join(", ");
  const caption = radarCaption(skills.gradedTakes);
  const trend = trendLine(skills);
  return (
    <div className="stack">
      <svg className="radar" viewBox="0 0 300 186" role="img" aria-label={summary}>
        {[...BANDS].reverse().map((band) => (
          <g key={band}>
            <polygon className="ring-base" points={points(() => LEVEL[band])} />
            <polygon className={`ring ring-${band}`} points={points(() => LEVEL[band])} />
          </g>
        ))}
        {skills.gradedTakes > 0 && <polygon className="shape" points={points(level)} />}
        {SKILLS.map((skill, i) => {
          const band = skills[skill].band;
          const dot = at(i, level(i));
          const corner = at(i, 3);
          return (
            <g key={skill}>
              {band && <circle className={`dot dot-${band}`} cx={dot.x} cy={dot.y} r="5.5" />}
              <text x={corner.x} y={i === 0 ? corner.y - 10 : corner.y + 20} textAnchor="middle">
                {SKILL_LABELS[skill]}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="legend hint">
        {BANDS.map((band) => (
          <span key={band}>
            <i className={`fill-${band}`} />
            {BAND_LABELS[band]}
          </span>
        ))}
      </div>
      {skills.gradedTakes > 0 && (
        <div className="recent">
          {SKILLS.map((skill) => (
            <div key={skill}>
              <strong>{SKILL_LABELS[skill]}</strong>
              <span className="bars">
                {skills[skill].recent.map((band, i) => (
                  <i key={i} className={`fill-${band}`} title={BAND_LABELS[band]} />
                ))}
              </span>
              <span className={`chip band-${skills[skill].band ?? "pending"}`}>
                {skills[skill].band ? BAND_LABELS[skills[skill].band!] : "not measured"}
              </span>
            </div>
          ))}
        </div>
      )}
      {trend && <p>{trend}</p>}
      <div>
        {caption.title && <p className="strong">{caption.title}</p>}
        <p className="hint">{caption.text}</p>
      </div>
    </div>
  );
}

const WEEKS = 18;
const STEP = 17;

/** One square per day for 18 weeks, Monday at the top; gold means a rep was done. */
export function Heatmap({ activeDates, today }: { activeDates: string[]; today: string }) {
  const active = new Set(activeDates);
  const end = new Date(`${today}T12:00:00Z`);
  const weekday = (end.getUTCDay() + 6) % 7;
  const days = (WEEKS - 1) * 7 + weekday + 1;
  return (
    <svg className="heatmap" viewBox={`0 0 ${WEEKS * STEP} ${7 * STEP}`} role="img" aria-label={`Practised on ${activeDates.length} days in the last 18 weeks`}>
      {Array.from({ length: days }, (_, index) => {
        const date = new Date(end.getTime() - (days - 1 - index) * 86_400_000).toISOString().slice(0, 10);
        return (
          <rect
            key={date}
            className={`${active.has(date) ? "on" : ""} ${date === today ? "now" : ""}`}
            x={Math.floor(index / 7) * STEP + 1}
            y={(index % 7) * STEP + 1}
            width="13"
            height="13"
            rx="3"
          />
        );
      })}
    </svg>
  );
}
