import type { ReactNode } from "react";
import { View } from "react-native";
import { deliveryFacts, type TakeView } from "@kairos/shared";
import { BandChip, Card, Row, T, useTheme } from "../ui";

/** The three bands, the delivery facts and the one action item. Used after a rep and when opening a past one. */
export function TakeResultCard({ take, footer }: { take: TakeView; footer?: ReactNode }) {
  const t = useTheme();
  const pending = take.status === "pending";
  return (
    <Card>
      <T variant="heading">{pending ? "Your rep counts" : "Your result"}</T>
      <Row>
        <BandChip large label="Content" band={take.contentBand} />
        <BandChip large label="Structure" band={take.structureBand} />
        <BandChip large label="Delivery" band={take.deliveryBand} />
      </Row>
      {pending && (
        <T variant="hint">
          The AI graders are busy, so feedback on what you said (content and structure) is on its way. It usually comes within a few
          hours; you will see it on the home screen. Your streak and XP are already counted.
        </T>
      )}
      <T variant="hint">{deliveryFacts(take).join(" · ")}</T>
      <View style={{ borderLeftWidth: 3, borderLeftColor: t.primary, paddingLeft: 12, gap: 4 }}>
        <T variant="eyebrow">Do this next</T>
        <T>{take.actionItem}</T>
      </View>
      {footer}
    </Card>
  );
}
