import { Fragment } from "react";
import { View } from "react-native";
import Svg, { Circle, Polygon, Rect, Text as SvgText } from "react-native-svg";
import { BAND_LABELS, radarCaption, SKILLS, trendLine, type Band, type ProgressOverview } from "@kairos/shared";
import { fonts, T, useTheme } from "./ui";

const LEVEL: Record<Band, number> = { needs_work: 1, solid: 2, strong: 3 };
const BANDS: Band[] = ["needs_work", "solid", "strong"];
const SKILL_LABELS = { content: "Content", structure: "Structure", delivery: "Delivery" };

/** The skill radar: one corner per skill, one coloured ring per band. Words only, never a number. */
export function SkillRadar({ skills }: { skills: ProgressOverview["skills"] }) {
  const t = useTheme();
  const at = (i: number, level: number) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / SKILLS.length;
    return { x: 150 + Math.cos(angle) * 88 * (level / 3), y: 116 + Math.sin(angle) * 88 * (level / 3) };
  };
  const points = (level: (i: number) => number) => SKILLS.map((_, i) => at(i, level(i))).map((p) => `${p.x},${p.y}`).join(" ");
  const levels = SKILLS.map((skill) => (skills[skill].band ? LEVEL[skills[skill].band!] : 0));
  const summary = SKILLS.map((s) => `${SKILL_LABELS[s]}: ${skills[s].band ? BAND_LABELS[skills[s].band!] : "no grade yet"}`).join(", ");
  const caption = radarCaption(skills.gradedTakes);
  const trend = trendLine(skills);
  return (
    <View style={{ gap: 12 }}>
      <View accessible accessibilityLabel={summary} style={{ width: "100%", maxWidth: 400, aspectRatio: 300 / 186, alignSelf: "center" }}>
        <Svg width="100%" height="100%" viewBox="0 0 300 186">
          {[...BANDS].reverse().map((band) => (
            <Fragment key={band}>
              <Polygon points={points(() => LEVEL[band])} fill={t.surface} />
              <Polygon points={points(() => LEVEL[band])} fill={t.bands[band].fg} fillOpacity={0.11} stroke={t.bands[band].fg} strokeOpacity={0.6} strokeWidth={1} />
            </Fragment>
          ))}
          {skills.gradedTakes > 0 && (
            <Polygon points={points((i) => levels[i]!)} fill={t.primary} fillOpacity={0.28} stroke={t.text} strokeWidth={2.2} strokeLinejoin="round" />
          )}
          {SKILLS.map((skill, i) => {
            const band = skills[skill].band;
            const dot = at(i, levels[i]!);
            const corner = at(i, 3);
            return (
              <Fragment key={skill}>
                {band && <Circle cx={dot.x} cy={dot.y} r={5.5} fill={t.bands[band].fg} stroke={t.surface} strokeWidth={2} />}
                <SvgText x={corner.x} y={i === 0 ? corner.y - 10 : corner.y + 20} textAnchor="middle" fontFamily={fonts.bodySemi} fontSize={12.5} fill={t.text}>
                  {SKILL_LABELS[skill]}
                </SvgText>
              </Fragment>
            );
          })}
        </Svg>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 14, rowGap: 6 }}>
        {BANDS.map((band) => (
          <View key={band} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <View style={{ width: 9, height: 9, borderRadius: 9, backgroundColor: t.bands[band].fg }} />
            <T variant="hint">{BAND_LABELS[band]}</T>
          </View>
        ))}
      </View>
      {skills.gradedTakes > 0 && (
        <View style={{ gap: 9, paddingTop: 12, borderTopWidth: 1, borderTopColor: t.line }}>
          {SKILLS.map((skill) => {
            const { band, recent } = skills[skill];
            return (
              <View key={skill} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <T strong style={{ width: 82 }}>
                  {SKILL_LABELS[skill]}
                </T>
                <View style={{ flex: 1, flexDirection: "row", gap: 5 }}>
                  {recent.map((one, i) => (
                    <View key={i} style={{ width: 16, height: 8, borderRadius: 4, backgroundColor: t.bands[one].fg }} />
                  ))}
                </View>
                <View style={{ borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: band ? t.bands[band].bg : "transparent" }}>
                  <T style={{ fontFamily: fonts.label, fontSize: 11, lineHeight: 16, color: band ? t.bands[band].fg : t.muted }}>
                    {band ? BAND_LABELS[band] : "not measured"}
                  </T>
                </View>
              </View>
            );
          })}
        </View>
      )}
      {trend && <T>{trend}</T>}
      <View>
        {caption.title && <T strong>{caption.title}</T>}
        <T variant="hint">{caption.text}</T>
      </View>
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
