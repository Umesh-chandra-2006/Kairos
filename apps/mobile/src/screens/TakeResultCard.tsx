import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { deliveryFacts, GRADE_LATER_TEXT, GRADE_SOON_TEXT, missingBand, RECORDING_WAITS_TEXT, TRANSCRIPT_NOTE, UNGRADED_TEXT, WORDLESS_TITLE, wordlessText, type SurveyAnswer, type TakeView } from "@kairos/shared";
import { api } from "../api";
import { Player } from "../Player";
import { BandBar, Button, Card, Row, T, useTheme } from "../ui";

/** The three bands, the delivery facts, the one action item and the user's own words. Used after a rep and when opening a past one. */
export function TakeResultCard({ take, source, footer }: { take: TakeView; source: "result" | "history"; footer?: ReactNode }) {
  const t = useTheme();
  const pending = take.status === "pending";
  return (
    <>
      <Card>
        <T variant="eyebrow">Your answer</T>
        <Player key={take.id} takeId={take.id} durationSec={take.durationSec} hasAudio={take.hasAudio} log={{ source }} />
      </Card>
      <Card>
        <T variant="eyebrow">Feedback</T>
        <T variant="heading">{take.status === "graded" ? "Your result" : "Your rep counts"}</T>
        <BandBar label="Content" band={take.contentBand} missing={missingBand(take.status)} />
        <BandBar label="Structure" band={take.structureBand} missing={missingBand(take.status)} />
        <BandBar label="Delivery" band={take.deliveryBand} missing={take.transcribed ? "not measured" : missingBand(take.status)} />
        {pending && !take.transcribed && <T variant="hint">{RECORDING_WAITS_TEXT}</T>}
        {pending && take.transcribed && <T variant="hint">{take.gradeSoon ? GRADE_SOON_TEXT : GRADE_LATER_TEXT}</T>}
        {take.status === "ungraded" && take.transcribed && <T variant="hint">{UNGRADED_TEXT}</T>}
        {take.transcribed && <T variant="hint">{deliveryFacts(take).join(" · ")}</T>}
        {take.wordless && (
          <View style={{ borderRadius: 9, paddingVertical: 11, paddingHorizontal: 13, backgroundColor: t.surface2 }}>
            <T strong>{WORDLESS_TITLE}</T>
            <T variant="hint">{wordlessText(take.wordless)}</T>
          </View>
        )}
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

/** The one question behind the grade-trust number. Asked where the finished grade is read. */
export function FairnessQuestion({ takeId }: { takeId: number }) {
  const [done, setDone] = useState(false);
  const answer = (value: SurveyAnswer) => {
    setDone(true);
    void api.answerSurvey(takeId, value).catch(() => undefined);
  };
  if (done) {
    return (
      <T variant="hint" style={{ textAlign: "center" }}>
        Thanks, that helps us fix the grader.
      </T>
    );
  }
  return (
    <Card>
      <T>
        <T strong>One question:</T> the grade felt fair.
      </T>
      <Row>
        <Button small label="Agree" onPress={() => answer("agree")} />
        <Button small label="Not sure" onPress={() => answer("neutral")} />
        <Button small label="Disagree" onPress={() => answer("disagree")} />
      </Row>
    </Card>
  );
}
