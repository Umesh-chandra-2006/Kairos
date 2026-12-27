import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { DELETE_TAKE_TEXT, DELETE_TAKE_TITLE, type TakeView } from "@kairos/shared";
import { api, deleteTake, errorMessage } from "../../src/api";
import { TakeResultCard } from "../../src/screens/TakeResultCard";
import { useSession } from "../../src/session";
import { markHeldTakeSeen } from "../../src/unsent";
import { Button, Screen, T } from "../../src/ui";

/** One past rep: opened from History, from "Feedback ready" or after sending a saved recording. */
export default function TakeScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ takeId: string }>();
  const takeId = Number(params.takeId);
  const [take, setTake] = useState<TakeView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { reloadPath } = useSession();

  async function remove() {
    setDeleting(true);
    setError(null);
    try {
      await deleteTake(takeId);
      void reloadPath();
      router.back();
    } catch (err) {
      setError(errorMessage(err));
      setDeleting(false);
    }
  }

  function askToDelete() {
    Alert.alert(DELETE_TAKE_TITLE, DELETE_TAKE_TEXT, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => void remove() },
    ]);
  }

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
      {take && <Button kind="danger" label="Delete this recording" busy={deleting} onPress={askToDelete} />}
    </Screen>
  );
}
