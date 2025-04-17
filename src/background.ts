import wcmatch from "wildcard-match";

type TimeUnit = "minute" | "hour" | "day";

interface CleaningSchedule {
  id: string;
  name: string;
  interval: number;
  timeUnit: TimeUnit;
  urlPatterns: string[];
  enabled: boolean;
  lastRun?: number;
  nextRun?: number;
  allowNoti?: boolean;
  withSparator?: boolean;
}

// Constants
const ALARM_NAME = "runCleaningSchedules";
const STORAGE_KEY = "cleaningSchedules";

// Message handlers
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {
    case "updateSchedules":
      setupPolling();
      break;
    case "runScheduleNow":
      runSchedule(message.scheduleId);
      break;
    case "clearNow":
      clearAllHistory();
      break;
  }
  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  setupPolling();
});

function setupPolling() {
  console.log("Setting up polling for cleaning schedules...");
  chrome.alarms.create(ALARM_NAME, {
    periodInMinutes: 1,
  });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    executeDueSchedules();
  }
});

async function getSchedules(): Promise<CleaningSchedule[]> {
  const data = await chrome.storage.sync.get(STORAGE_KEY);
  return data[STORAGE_KEY] || [];
}

async function saveSchedules(schedules: CleaningSchedule[]): Promise<void> {
  await chrome.storage.sync.set({ [STORAGE_KEY]: schedules });
}

async function executeDueSchedules(): Promise<void> {
  const now = Date.now();
  const schedules = await getSchedules();

  const dueSchedules = schedules.filter(
    (schedule) =>
      schedule.enabled && schedule.nextRun && schedule.nextRun <= now
  );

  for (const schedule of dueSchedules) {
    await runSchedule(schedule.id);
  }
}

async function runSchedule(scheduleId: string): Promise<void> {
  const schedules = await getSchedules();
  const scheduleIndex = schedules.findIndex((s) => s.id === scheduleId);

  if (scheduleIndex === -1) return;

  const schedule = schedules[scheduleIndex];
  console.log("Running schedule:", schedule.name);

  try {
    const deletedCount = await deleteMatchingHistory(
      schedule.urlPatterns,
      schedule.withSparator
    );

    // Update schedule metadata
    schedules[scheduleIndex] = {
      ...schedule,
      lastRun: Date.now(),
      nextRun: calculateNextRun(schedule),
    };

    await saveSchedules(schedules);

    if (schedule.allowNoti) {
      showNotification(
        "Schedule Executed",
        `Đã xoá ${deletedCount} URL theo lịch ${schedule.name}`
      );
    }
  } catch (error) {
    console.error("Error running schedule:", error);
  }
}

async function deleteMatchingHistory(
  urlPatterns: string[],
  separator = false
): Promise<number> {
  const historyItems = await chrome.history.search({
    text: "",
    startTime: 0,
    maxResults: 10000,
  });

  const isMatch = wcmatch(urlPatterns, { separator: separator });
  const urlsToDelete = historyItems.filter(
    (item) => item.url && isMatch(item.url)
  );

  for (const item of urlsToDelete) {
    if (item.url) {
      await chrome.history.deleteUrl({ url: item.url });
    }
  }

  return urlsToDelete.length;
}

function calculateNextRun(schedule: CleaningSchedule): number {
  const multipliers: Record<TimeUnit, number> = {
    minute: 60 * 1000,
    hour: 60 * 60 * 1000,
    day: 24 * 60 * 60 * 1000,
  };

  return Date.now() + schedule.interval * multipliers[schedule.timeUnit];
}

function showNotification(title: string, message: string): void {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "/icons/icon128.png",
    title,
    message,
  });
}

async function clearAllHistory(): Promise<void> {
  await chrome.history.deleteAll();
  showNotification("History Cleared", "Toàn bộ lịch sử duyệt web đã được xoá.");
}
setupPolling();
console.log("Background script loaded and polling set up.");
