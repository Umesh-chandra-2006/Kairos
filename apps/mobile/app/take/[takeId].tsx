import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { DELETE_TAKE_TEXT, DELETE_TAKE_TITLE, findLesson, type TakeView, watchTake } from "@kairos/shared";
import { api, deleteTake, errorMessage } from "../../src/api";
import { FairnessQuestion, TakeResultCard } from "../../src/screens/TakeResultCard";
import { useSession } from "../../src/session";
import { markHeldTakeSeen } from "../../src/unsent";
import { Button, Screen, T, useTheme } from "../../src/ui";

/** One past rep: opened from History, from "Feedback ready" or after sending a saved recording. */
export default function TakeScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ takeId: string }>();
  const takeId = Number(params.takeId);
  const [take, setTake] = useState<(TakeView & { askSurvey: boolean }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { path, reloadPath } = useSession();
  const t = useTheme();
  const lesson = take && path ? findLesson(path, take.lessonId)?.lesson : null;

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

  // Keeps looking while the grade is on its way, so it appears here by itself.
  useEffect(
    () =>
      watchTake({
        read: () => api.take(takeId),
        onTake: (found) => {
          setTake(found);
          setError(null);
          if (found.status === "graded") void markHeldTakeSeen(found.id);
        },
        onError: (err) => setError(errorMessage(err)),
      }),
    [takeId],
  );

  return (
    <Screen>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Button kind="link" label="← Back" onPress={() => router.back()} />
        <T variant="eyebrow">{take ? new Date(`${take.date}T12:00:00`).toDateString() : "Your rep"}</T>
      </View>
      {error && <T variant="error">{error}</T>}
      {!take && !error && <ActivityIndicator />}
      {lesson && (
        <View>
          <T strong style={{ fontSize: 13, lineHeight: 19, color: t.primary }}>{lesson.name}</T>
          <T variant="prompt">{lesson.prompt}</T>
        </View>
      )}
      {take && <TakeResultCard take={take} source="history" />}
      {take?.askSurvey && <FairnessQuestion takeId={take.id} />}
      <Button kind="primary" label="Done" onPress={() => router.back()} />
      {take && <Button kind="danger" label="Delete this recording" busy={deleting} onPress={askToDelete} />}
    </Screen>
  );
}
