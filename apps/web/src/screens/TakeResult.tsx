import { deliveryFacts, type TakeView } from "@kairos/shared";
import { BandChip } from "./Home";

/** The three bands, the delivery facts and the one action item. Used after a rep and when opening a past one. */
export function TakeResult({ take, footer }: { take: TakeView; footer?: React.ReactNode }) {
  const pending = take.status === "pending";
  return (
    <section className="card stack">
      <h2>{pending ? "Your rep counts" : "Your result"}</h2>
      <div className="bands">
        <BandChip label="Content" band={take.contentBand} />
        <BandChip label="Structure" band={take.structureBand} />
        <BandChip label="Delivery" band={take.deliveryBand} />
      </div>
      {pending && (
        <p className="hint">
          The AI graders are busy, so feedback on what you said (content and structure) is on its way. It usually comes within a few
          hours; you will see it on the home screen. Your streak and XP are already counted.
        </p>
      )}
      <p className="hint">{deliveryFacts(take).join(" · ")}</p>
      <div className="action">
        <p className="eyebrow">Do this next</p>
        <p>{take.actionItem}</p>
      </div>
      {footer}
    </section>
  );
}
