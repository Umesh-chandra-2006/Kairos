import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { nextReminderDates } from "@kairos/shared";

const CHANNEL_ID = "daily-rep";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/** Asks for notification permission if it has not been decided yet. */
export async function ensureReminderPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/**
 * The daily reminder is a local notification scheduled on the phone, so it
 * needs no push server. Each time the app opens or a rep is graded, the next
 * 7 days are rescheduled, and today is skipped once the rep is done.
 */
export async function scheduleDailyReminders(reminderTime: string | null, repDoneToday: boolean): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
    if (!reminderTime) return;
    if (!(await Notifications.getPermissionsAsync()).granted) return;

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: "Daily rep reminder",
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }

    for (const date of nextReminderDates(reminderTime, repDoneToday)) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: "Time for your 90-second rep",
          body: "One spoken answer keeps your streak going.",
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: CHANNEL_ID },
      });
    }
  } catch {
    // Reminders must never break the app.
  }
}

export async function cancelReminders(): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => undefined);
}
