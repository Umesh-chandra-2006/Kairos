import { deliveryFacts, GRADE_LATER_TEXT, GRADE_SOON_TEXT, missingBand, RECORDING_WAITS_TEXT, TRANSCRIPT_NOTE, UNGRADED_TEXT, type SurveyAnswer, type TakeView } from "@kairos/shared";
import { useState } from "react";
import { api } from "../api";
import { BandChip } from "./Home";

/** The three bands, the delivery facts, the one action item and the user's own words. Used after a rep and when opening a past one. */
export function TakeResult({ take, footer }: { take: TakeView; footer?: React.ReactNode }) {
  const pending = take.status === "pending";
  return (
    <>
      <section className="card stack">
        <h2>{take.status === "graded" ? "Your result" : "Your rep counts"}</h2>
        <div className="bands">
          <BandChip label="Content" band={take.contentBand} missing={missingBand(take.status)} />
          <BandChip label="Structure" band={take.structureBand} missing={missingBand(take.status)} />
          <BandChip label="Delivery" band={take.deliveryBand} missing={take.transcribed ? "not measured" : missingBand(take.status)} />
        </div>
        {pending && !take.transcribed && <p className="hint">{RECORDING_WAITS_TEXT}</p>}
        {pending && take.transcribed && <p className="hint">{take.gradeSoon ? GRADE_SOON_TEXT : GRADE_LATER_TEXT}</p>}
        {take.status === "ungraded" && take.transcribed && <p className="hint">{UNGRADED_TEXT}</p>}
        {take.transcribed && <p className="hint">{deliveryFacts(take).join(" · ")}</p>}
        <div className="action">
          <p className="eyebrow">Do this next</p>
          <p>{take.actionItem}</p>
        </div>
        {footer}
      </section>
      {take.transcript.trim() !== "" && (
        <section className="card stack">
          <p className="eyebrow">What you said</p>
          <p>{take.transcript}</p>
          <p className="hint">{TRANSCRIPT_NOTE}</p>
        </section>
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
  if (done) return <p className="hint center">Thanks, that helps us fix the grader.</p>;
  return (
    <section className="card stack">
      <p>
        <strong>One question:</strong> the grade felt fair.
      </p>
      <div className="choice-row">
        {(["agree", "neutral", "disagree"] as const).map((value) => (
          <button key={value} className="btn" onClick={() => answer(value)}>
            {value === "agree" ? "Agree" : value === "neutral" ? "Not sure" : "Disagree"}
          </button>
        ))}
      </div>
    </section>
  );
}
