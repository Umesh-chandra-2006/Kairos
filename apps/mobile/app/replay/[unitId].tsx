import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { deliveryFacts, formatClock, type ReplayView, type TakeView } from "@kairos/shared";
import { api, clearAudioCache, downloadTakeAudio, errorMessage } from "../../src/api";
import { useSession } from "../../src/session";
import { BandChip, Button, Card, Row, Screen, T } from "../../src/ui";

function Player({ uri, onFirstPlay }: { uri: string; onFirstPlay: () => void }) {
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  const logged = useRef(false);

  function toggle() {
    if (status.playing) {
      player.pause();
      return;
    }
    if (status.duration > 0 && status.currentTime >= status.duration - 0.1) void player.seekTo(0);
    player.play();
    if (!logged.current) {
      logged.current = true;
      onFirstPlay();
    }
  }

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <Button small kind="primary" label={status.playing ? "Pause" : "Play"} onPress={toggle} />
      <T variant="muted">
        {formatClock(status.currentTime)} / {formatClock(status.duration)}
      </T>
    </View>
  );
}

function TakeCard({ title, take, unitId }: { title: string; take: TakeView; unitId: number }) {
  const [uri, setUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!take.hasAudio) return;
    let cancelled = false;
    downloadTakeAudio(take.id).then(
      (local) => {
        if (!cancelled) setUri(local);
      },
      (err) => {
        if (!cancelled) setError(errorMessage(err));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [take.id, take.hasAudio]);

  return (
    <Card>
      <T variant="eyebrow">
        {title} · {new Date(take.createdAt).toLocaleDateString()}
      </T>
      {!take.hasAudio ? (
        <T variant="muted">The audio was deleted after 30 days. Your results are kept.</T>
      ) : uri ? (
        <Player uri={uri} onFirstPlay={() => void api.logEvent("replay", { unitId, takeId: take.id })} />
      ) : error ? (
        <T variant="error">{error}</T>
      ) : (
        <ActivityIndicator />
      )}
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
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    api.replay(unitId).then(setReplay, (err) => setError(errorMessage(err)));
    // The downloaded recordings are only for this screen.
    return () => {
      void clearAudioCache();
    };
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
