import { Fragment } from "react";
import { View } from "react-native";
import Svg, { Circle, Line, Polygon, Rect, Text as SvgText } from "react-native-svg";
import { BAND_LABELS, SKILLS, type Band, type ProgressOverview } from "@kairos/shared";
import { fonts, useTheme } from "./ui";

const LEVEL: Record<Band, number> = { needs_work: 1, solid: 2, strong: 3 };
const SKILL_LABELS = { content: "Content", structure: "Structure", delivery: "Delivery" };

/** The skill radar: one corner per skill, one ring per band. Words only, never a number. */
export function SkillRadar({ skills }: { skills: ProgressOverview["skills"] }) {
  const t = useTheme();
  const center = { x: 150, y: 124 };
  const radius = 84;
  const at = (i: number, level: number) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / SKILLS.length;
    return { x: center.x + Math.cos(angle) * radius * (level / 3), y: center.y + Math.sin(angle) * radius * (level / 3) };
  };
  const points = (level: (i: number) => number) => SKILLS.map((_, i) => at(i, level(i))).map((p) => `${p.x},${p.y}`).join(" ");
  const levels = SKILLS.map((skill) => (skills[skill].band ? LEVEL[skills[skill].band!] : 0));
  const summary = SKILLS.map((s) => `${SKILL_LABELS[s]}: ${skills[s].band ? BAND_LABELS[skills[s].band!] : "no grade yet"}`).join(", ");
  return (
    <View accessible accessibilityLabel={summary} style={{ alignItems: "center" }}>
      <Svg width="100%" height={232} viewBox="0 0 300 232">
        {[1, 2, 3].map((level) => (
          <Polygon key={level} points={points(() => level)} fill="none" stroke={t.muted} strokeOpacity={0.35} strokeWidth={1} />
        ))}
        {SKILLS.map((skill, i) => {
          const end = at(i, 3);
          return <Line key={skill} x1={center.x} y1={center.y} x2={end.x} y2={end.y} stroke={t.muted} strokeOpacity={0.35} strokeWidth={1} />;
        })}
        <Polygon points={points((i) => levels[i]!)} fill={t.primary} fillOpacity={0.2} stroke={t.primary} strokeWidth={2} strokeLinejoin="round" />
        {SKILLS.map((skill, i) => {
          const dot = at(i, levels[i]!);
          const corner = at(i, 3);
          const band = skills[skill].band;
          const y = i === 0 ? corner.y - 22 : corner.y + 20;
          return (
            <Fragment key={skill}>
              {band && <Circle cx={dot.x} cy={dot.y} r={4} fill={t.primary} />}
              <SvgText x={corner.x} y={y} textAnchor="middle" fontFamily={fonts.bodySemi} fontSize={12} fill={t.text}>
                {SKILL_LABELS[skill]}
              </SvgText>
              <SvgText x={corner.x} y={y + 14} textAnchor="middle" fontFamily={fonts.label} fontSize={10} fill={band ? t.bands[band].fg : t.muted}>
                {band ? BAND_LABELS[band] : "–"}
              </SvgText>
            </Fragment>
          );
        })}
      </Svg>
    </View>
  );
}

const WEEKS = 18;
const CELL = 13;
const STEP = 17;

/** One square per day for 18 weeks, Monday at the top; gold means a rep was done. */
export function Heatmap({ activeDates, today }: { activeDates: string[]; today: string }) {
  const t = useTheme();
  const active = new Set(activeDates);
  const end = new Date(`${today}T12:00:00Z`);
  const weekday = (end.getUTCDay() + 6) % 7;
  const cells = [];
  for (let ago = (WEEKS - 1) * 7 + weekday; ago >= 0; ago--) {
    const date = new Date(end.getTime() - ago * 86_400_000).toISOString().slice(0, 10);
    const index = (WEEKS - 1) * 7 + weekday - ago;
    cells.push(
      <Rect
        key={date}
        x={Math.floor(index / 7) * STEP + 1}
        y={(index % 7) * STEP + 1}
        width={CELL}
        height={CELL}
        rx={3}
        fill={active.has(date) ? t.primary : t.surface2}
        stroke={date === today ? t.primary : t.line}
        strokeWidth={1}
      />,
    );
  }
  const width = WEEKS * STEP;
  return (
    <View accessible accessibilityLabel={`Practised on ${activeDates.length} days in the last 18 weeks`}>
      <Svg width="100%" height={7 * STEP} viewBox={`0 0 ${width} ${7 * STEP}`}>
        {cells}
      </Svg>
    </View>
  );
}
