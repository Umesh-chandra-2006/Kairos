import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { deliveryFacts, shortDate, type ReplayView, type TakeView } from "@kairos/shared";
import { api, errorMessage } from "../../src/api";
import { Player } from "../../src/Player";
import { useSession } from "../../src/session";
import { BandChip, Button, Card, Row, Screen, T } from "../../src/ui";

function TakeCard({ title, take, unitId }: { title: string; take: TakeView; unitId: number }) {
  return (
    <Card>
      <T variant="eyebrow">
        {title} · {shortDate(take.date)}
      </T>
      <Player takeId={take.id} durationSec={take.durationSec} hasAudio={take.hasAudio} log={{ unitId }} />
      <Row>
        <BandChip label="Content" band={take.contentBand} />
        <BandChip label="Structure" band={take.structureBand} />
        <BandChip label="Delivery" band={take.deliveryBand} missing="not measured" />
      </Row>
      <T variant="hint">{deliveryFacts(take).join(" · ")}</T>
    </Card>
  );
}

export default function ReplayScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ unitId: string }>();
  const unitId = Number(params.unitId);
  const { path } = useSession();
  const unit = path?.units.find((u) => u.id === unitId);
  const [replay, setReplay] = useState<ReplayView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.replay(unitId).then(setReplay, (err) => setError(errorMessage(err)));
  }, [unitId]);

  return (
    <Screen>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Button kind="link" label="← Back" onPress={() => router.back()} />
        <T variant="eyebrow">{unit?.skill}</T>
      </View>
      <T variant="title">Hear your progress</T>
      <T variant="muted">Your first take and your latest take on this unit.</T>

      {error && <T variant="error">{error}</T>}
      {!replay && !error && <ActivityIndicator />}
      {replay && !replay.latest && <T variant="muted">Record at least two takes in this unit to compare them.</T>}
      {replay?.first && replay.latest && (
        <>
          <TakeCard title="First take" take={replay.first} unitId={unitId} />
          <TakeCard title="Latest take" take={replay.latest} unitId={unitId} />
        </>
      )}
    </Screen>
  );
}
