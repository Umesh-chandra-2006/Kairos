import { useCallback, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useRouter } from "expo-router";
import { findLesson, missingBand, shortDate, type TakeHistoryItem } from "@kairos/shared";
import { api, errorMessage } from "../../src/api";
import { Player } from "../../src/Player";
import { useSession } from "../../src/session";
import { TourTarget } from "../../src/Tour";
import { BandChip, Button, Card, Row, Screen, T } from "../../src/ui";
import { useOnFocus } from "../../src/useOnFocus";

interface CardProps {
  take: TakeHistoryItem;
  onOpen: () => void;
  /** Only on the newest answer of a unit that has an earlier one. */
  onCompare?: () => void;
}

function HistoryCard({ take, onOpen, onCompare }: CardProps) {
  return (
    <Card>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <T variant="eyebrow" numberOfLines={1} style={{ flexShrink: 1 }}>
          {take.unitSkill}
        </T>
        <T variant="hint">{shortDate(take.date)}</T>
      </View>
      <View>
        <T strong>{take.name}</T>
        <T variant="hint">{take.prompt}</T>
      </View>
      <Row>
        <BandChip label="Content" band={take.contentBand} missing={missingBand(take.status)} />
        <BandChip label="Structure" band={take.structureBand} missing={missingBand(take.status)} />
        <BandChip label="Delivery" band={take.deliveryBand} missing="not measured" />
      </Row>
      <Player takeId={take.id} durationSec={take.durationSec} hasAudio={take.hasAudio} log={{ source: "history" }} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 16 }}>
        <Button kind="link" label="See the full feedback ›" onPress={onOpen} />
        {onCompare && <Button kind="link" label="Compare with your first ›" onPress={onCompare} />}
      </View>
    </Card>
  );
}

const loadFirstPage = () => api.history();

export default function HistoryScreen() {
  const router = useRouter();
  const { path } = useSession();
  const { data: page, setData, error, reload } = useOnFocus(loadFirstPage);
  const [busy, setBusy] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);

  const loadOlder = useCallback(async () => {
    if (!page?.nextBefore) return;
    setBusy(true);
    setOlderError(null);
    try {
      const older = await api.history(page.nextBefore);
      setData({ takes: [...page.takes, ...older.takes], nextBefore: older.nextBefore });
    } catch (err) {
      setOlderError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [page, setData]);

  const compare = new Map<number, number>();
  for (const take of page?.takes ?? []) {
    const unit = path && findLesson(path, take.lessonId)?.unit;
    if (unit && unit.gradedTakes >= 2 && ![...compare.values()].includes(unit.id)) compare.set(take.id, unit.id);
  }

  return (
    <Screen tab>
      <TourTarget tab="history">
        <View style={{ gap: 4 }}>
          <T variant="eyebrow">History</T>
          <T variant="title">Past answers.</T>
        </View>
      </TourTarget>
      {error && (
        <Card>
          <T variant="error">{error}</T>
          <Button label="Try again" onPress={reload} />
        </Card>
      )}
      {!page && !error && <ActivityIndicator />}
      {page?.takes.length === 0 && (
        <Card>
          <T variant="eyebrow">Nothing here yet</T>
          <T variant="muted">Do today&apos;s rep to start your history.</T>
        </Card>
      )}
      {page?.takes.map((take) => {
        const unitId = compare.get(take.id);
        return (
          <HistoryCard
            key={take.id}
            take={take}
            onOpen={() => router.push({ pathname: "/take/[takeId]", params: { takeId: String(take.id) } })}
            onCompare={unitId === undefined ? undefined : () => router.push({ pathname: "/replay/[unitId]", params: { unitId: String(unitId) } })}
          />
        );
      })}
      {olderError && <T variant="error">{olderError}</T>}
      {page?.nextBefore && <Button label="Show older answers" busy={busy} onPress={() => void loadOlder()} />}
    </Screen>
  );
}
