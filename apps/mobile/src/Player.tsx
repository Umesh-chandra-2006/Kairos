import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import Svg, { Path } from "react-native-svg";
import { formatClock } from "@kairos/shared";
import { api, deleteFile, downloadTakeAudio, errorMessage } from "./api";
import { T, useTheme } from "./ui";

/** Puts away the answer that is playing now: only one at a time. */
let stopCurrent: (() => void) | null = null;

interface BarProps {
  state: "idle" | "loading" | "playing";
  at: number;
  total: number;
  onPress: () => void;
}

function Bar({ state, at, total, onPress }: BarProps) {
  const t = useTheme();
  const share = total > 0 ? Math.min(1, at / total) : 0;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 10, backgroundColor: t.surface2 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={state === "playing" ? "Pause" : "Play your answer"}
        disabled={state === "loading"}
        hitSlop={6}
        onPress={onPress}
        style={({ pressed }) => ({
          width: 42,
          height: 42,
          borderRadius: 21,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: t.primary,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        {state === "loading" ? (
          <ActivityIndicator color={t.primaryText} />
        ) : (
          <Svg width={22} height={22} viewBox="0 0 24 24">
            <Path d={state === "playing" ? "M7 5h4v14H7zM13 5h4v14h-4z" : "M8 4.5l12 7.5-12 7.5z"} fill={t.primaryText} />
          </Svg>
        )}
      </Pressable>
      <View style={{ flex: 1, height: 4, borderRadius: 4, overflow: "hidden", backgroundColor: `${t.muted}66` }}>
        <View style={{ height: 4, width: `${share * 100}%`, backgroundColor: t.primary }} />
      </View>
      <T variant="hint" style={{ fontVariant: ["tabular-nums"] }}>
        {total > 0 ? `${formatClock(at)} / ${formatClock(total)}` : formatClock(at)}
      </T>
    </View>
  );
}

/** Exists only once the file is on the phone, so a long list does not open a player for every answer. */
function Playing({ uri, durationSec }: { uri: string; durationSec: number }) {
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  useEffect(() => {
    player.play();
  }, [player]);
  const total = durationSec > 0 ? durationSec : status.duration;

  function toggle() {
    if (status.playing) return player.pause();
    if (status.duration > 0 && status.currentTime >= status.duration - 0.1) void player.seekTo(0);
    player.play();
  }
  return <Bar state={status.playing ? "playing" : "idle"} at={status.currentTime} total={total} onPress={toggle} />;
}

interface Props {
  takeId: number;
  durationSec: number;
  hasAudio: boolean;
  /**
   * What the "replay" event says. The comparison screen sends only its unit; every other place names
   * itself in `source`, which keeps the pilot's replay number meaning the same as before.
   */
  log: { unitId: number } | { source: "result" | "history" | "practice" | "today" };
  /** Start at once: the user already pressed "Listen". */
  autoPlay?: boolean;
}

/** Plays one answer. The audio is fetched on the first press and deleted from the phone on leaving the screen. */
export function Player({ takeId, durationSec, hasAudio, log, autoPlay = false }: Props) {
  const [uri, setUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logged = useRef(false);
  /** Goes up whenever this player is put away, so a download that ends later is dropped. */
  const turn = useRef(0);
  const file = useRef<string | null>(null);

  const putAway = useCallback(() => {
    turn.current += 1;
    if (stopCurrent === putAway) stopCurrent = null;
    void deleteFile(file.current);
    file.current = null;
    setUri(null);
    setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => putAway, [putAway]));

  async function start() {
    if (stopCurrent !== putAway) stopCurrent?.();
    stopCurrent = putAway;
    const mine = ++turn.current;
    setLoading(true);
    setError(null);
    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const local = await downloadTakeAudio(takeId);
      if (mine !== turn.current) return void deleteFile(local);
      file.current = local;
      setUri(local);
      if (!logged.current) {
        logged.current = true;
        void api.logEvent("replay", { ...log, takeId });
      }
    } catch (err) {
      if (mine === turn.current) setError(errorMessage(err));
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  }

  const begin = useRef(start);
  begin.current = start;
  useEffect(() => {
    if (autoPlay && hasAudio) void begin.current();
  }, [autoPlay, hasAudio]);

  if (!hasAudio) return <T variant="hint">The audio was deleted after 30 days. Your results are kept.</T>;
  return (
    <View style={{ gap: 6 }}>
      {uri ? (
        <Playing key={uri} uri={uri} durationSec={durationSec} />
      ) : (
        <Bar state={loading ? "loading" : "idle"} at={0} total={durationSec} onPress={() => void start()} />
      )}
      {error && <T variant="error">{error}</T>}
    </View>
  );
}
