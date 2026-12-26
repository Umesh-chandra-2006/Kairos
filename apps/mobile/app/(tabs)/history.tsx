import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import { missingBand, type TakeHistoryItem } from "@kairos/shared";
import { api, errorMessage } from "../../src/api";
import { BandChip, Button, Card, Chevron, fonts, Row, Screen, T, useTheme } from "../../src/ui";
import { useOnFocus } from "../../src/useOnFocus";

function HistoryRow({ take, onPress }: { take: TakeHistoryItem; onPress: () => void }) {
  const t = useTheme();
  const small = { fontFamily: fonts.label, fontSize: 10, letterSpacing: 0.3, textTransform: "uppercase" as const };
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 14,
        borderBottomWidth: 1,
        borderBottomColor: t.line,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View style={{ flex: 1, gap: 8 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
          <T variant="hint" numberOfLines={1} style={[small, { flex: 1 }]}>
            {take.unitSkill}
          </T>
          <T variant="hint" style={small}>
            {new Date(`${take.date}T12:00:00`).toDateString().slice(4, 10)}
          </T>
        </View>
        <T strong numberOfLines={2}>
          {take.prompt}
        </T>
        <Row>
          <BandChip label="Content" band={take.contentBand} missing={missingBand(take.status)} />
          <BandChip label="Structure" band={take.structureBand} missing={missingBand(take.status)} />
          <BandChip label="Delivery" band={take.deliveryBand} missing="not measured" />
        </Row>
      </View>
      <Chevron />
    </Pressable>
  );
}

const loadFirstPage = () => api.history();

export default function HistoryScreen() {
  const router = useRouter();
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

  return (
    <Screen tab>
      <View style={{ gap: 4 }}>
        <T variant="eyebrow">History</T>
        <T variant="title">Past answers.</T>
      </View>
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
      {page && page.takes.length > 0 && (
        <View>
          {page.takes.map((take) => (
            <HistoryRow
              key={take.id}
              take={take}
              onPress={() => router.push({ pathname: "/take/[takeId]", params: { takeId: String(take.id) } })}
            />
          ))}
        </View>
      )}
      {olderError && <T variant="error">{olderError}</T>}
      {page?.nextBefore && <Button label="Show older answers" busy={busy} onPress={() => void loadOlder()} />}
    </Screen>
  );
}
