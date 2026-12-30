import { ActivityIndicator, View } from "react-native";
import { useSession } from "../session";
import { Button, Screen, T } from "../ui";

/** Shown while the course is loading, or when it could not be loaded. */
export function PathPending() {
  const { pathError, reloadPath } = useSession();
  return (
    <Screen tab scroll={false}>
      <View style={{ flex: 1, justifyContent: "center", gap: 16 }}>
        {pathError ? (
          <>
            <T variant="error" style={{ textAlign: "center" }}>
              {pathError}
            </T>
            <Button label="Try again" onPress={() => void reloadPath()} />
          </>
        ) : (
          <ActivityIndicator />
        )}
      </View>
    </Screen>
  );
}
