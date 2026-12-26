import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { errorMessage } from "./api";

/** Loads something each time the tab is opened, keeping what was shown before while it does. */
export function useOnFocus<V>(load: () => Promise<V>) {
  const [data, setData] = useState<V | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    let live = true;
    load().then(
      (value) => {
        if (!live) return;
        setData(value);
        setError(null);
      },
      (err) => live && setError(errorMessage(err)),
    );
    return () => {
      live = false;
    };
  }, [load]);
  useFocusEffect(reload);
  return { data, setData, error, reload };
}
