import type { ReactNode } from "react";
import { View } from "react-native";
import { deliveryFacts, missingBand, RECORDING_WAITS_TEXT, TRANSCRIPT_NOTE, UNGRADED_TEXT, type TakeView } from "@kairos/shared";
import { BandBar, Card, T, useTheme } from "../ui";

/** The three bands, the delivery facts, the one action item and the user's own words. Used after a rep and when opening a past one. */
export function TakeResultCard({ take, footer }: { take: TakeView; footer?: ReactNode }) {
  const t = useTheme();
  const pending = take.status === "pending";
  return (
    <>
      <Card>
        <T variant="eyebrow">Feedback</T>
        <T variant="heading">{take.status === "graded" ? "Your result" : "Your rep counts"}</T>
        <BandBar label="Content" band={take.contentBand} missing={missingBand(take.status)} />
        <BandBar label="Structure" band={take.structureBand} missing={missingBand(take.status)} />
        <BandBar label="Delivery" band={take.deliveryBand} missing={take.transcribed ? "not measured" : missingBand(take.status)} />
        {pending && !take.transcribed && <T variant="hint">{RECORDING_WAITS_TEXT}</T>}
        {pending && take.transcribed && (
          <T variant="hint">
            The AI graders are busy, so feedback on what you said (content and structure) is on its way. It usually comes within a few
            hours; you will see it on the home screen. Your streak and XP are already counted.
          </T>
        )}
        {take.status === "ungraded" && take.transcribed && <T variant="hint">{UNGRADED_TEXT}</T>}
        {take.transcribed && <T variant="hint">{deliveryFacts(take).join(" · ")}</T>}
        <View style={{ borderLeftWidth: 3, borderLeftColor: t.primary, paddingLeft: 12, gap: 4 }}>
          <T variant="eyebrow">Do this next</T>
          <T>{take.actionItem}</T>
        </View>
        {footer}
      </Card>
      {take.transcript.trim() !== "" && (
        <Card>
          <T variant="eyebrow">What you said</T>
          <T selectable>{take.transcript}</T>
          <T variant="hint">{TRANSCRIPT_NOTE}</T>
        </Card>
      )}
    </>
  );
}
