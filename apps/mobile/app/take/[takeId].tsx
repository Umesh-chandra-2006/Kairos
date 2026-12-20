import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { TakeView } from "@kairos/shared";
import { api, errorMessage } from "../../src/api";
import { TakeResultCard } from "../../src/screens/TakeResultCard";
import { markHeldTakeSeen } from "../../src/unsent";
import { Button, Screen, T } from "../../src/ui";

/** One past rep: opened from "Feedback ready" or after sending a saved recording. */
export default function TakeScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ takeId: string }>();
  const takeId = Number(params.takeId);
  const [take, setTake] = useState<TakeView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.take(takeId).then(
      (found) => {
        if (!live) return;
        setTake(found);
        if (found.status === "graded") void markHeldTakeSeen(found.id);
      },
      (err) => live && setError(errorMessage(err)),
    );
    return () => {
      live = false;
    };
  }, [takeId]);

  return (
    <Screen>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Button kind="link" label="← Back" onPress={() => router.back()} />
        <T variant="eyebrow">{take ? new Date(`${take.date}T12:00:00`).toDateString() : "Your rep"}</T>
      </View>
      {error && <T variant="error">{error}</T>}
      {!take && !error && <ActivityIndicator />}
      {take && <TakeResultCard take={take} />}
      <Button kind="primary" label="Done" onPress={() => router.back()} />
    </Screen>
  );
}
