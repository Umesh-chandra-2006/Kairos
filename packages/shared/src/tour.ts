export type TabName = "today" | "practice" | "progress" | "history" | "profile";

/** The first-time tour: one step for each tab, worded once for both apps. It opens after the first rep, so it never delays it. */
export const TOUR_STEPS: { tab: TabName; title: string; text: string }[] = [
  { tab: "today", title: "Today's rep", text: "One question a day. You get 20 seconds to think and up to 90 to speak. The next one opens at midnight." },
  { tab: "practice", title: "Practice", text: "Every rep in the course. Try a finished one again as often as you like, and listen to what you said." },
  { tab: "progress", title: "Progress", text: "Your skill radar and the days you practised. It gets steadier with every answer." },
  { tab: "history", title: "History", text: "All your past answers with their feedback. Open one to play it or delete it." },
  { tab: "profile", title: "Profile", text: "Your reminder, your names and your data. You can take this tour again from here." },
];
