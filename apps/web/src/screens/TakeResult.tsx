import { deliveryFacts, missingBand, RECORDING_WAITS_TEXT, TRANSCRIPT_NOTE, UNGRADED_TEXT, type TakeView } from "@kairos/shared";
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
        {pending && take.transcribed && (
          <p className="hint">
            The AI graders are busy, so feedback on what you said (content and structure) is on its way. It usually comes within a few
            hours; you will see it on the home screen. Your streak and XP are already counted.
          </p>
        )}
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
