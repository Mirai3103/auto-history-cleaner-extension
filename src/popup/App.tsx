import React, { useEffect, useState } from "react";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import * as LucideIcons from "lucide-react";

// Configure dayjs
dayjs.extend(relativeTime);

// Define TypeScript types
type TimeUnit = "minute" | "hour" | "day";

type CleaningSchedule = {
  id: string;
  name: string;
  interval: number;
  timeUnit: TimeUnit;
  urlPatterns: string[];
  enabled: boolean;
  lastRun?: number;
  nextRun?: number;
};

export function App() {
  const [schedules, setSchedules] = useState<CleaningSchedule[]>([]);
  const [timeLeft, setTimeLeft] = useState<Record<string, string>>({});

  // Load saved schedules on component mount
  useEffect(() => {
    chrome.storage.sync.get("cleaningSchedules", (data) => {
      if (data.cleaningSchedules) {
        setSchedules(data.cleaningSchedules);
      }
    });
  }, []);
  React.useEffect(() => {
    const handleMessage = (message: {
      type: string;
      schedules: CleaningSchedule[];
    }) => {
      if (message.type === "schedulesUpdated") {
        chrome.storage.sync.get("cleaningSchedules", (data) => {
          if (data.cleaningSchedules) {
            setSchedules(data.cleaningSchedules);
          }
        });
      }
    };
    chrome.runtime.onMessage.addListener(handleMessage);

    return () => {
      chrome.runtime.onMessage.removeListener(handleMessage);
    };
  }, []);
  // Update remaining time
  useEffect(() => {
    const calculateTimeLeft = () => {
      const newTimeLeft: Record<string, string> = {};
      schedules.forEach((schedule) => {
        if (schedule.nextRun && schedule.enabled) {
          const remaining = dayjs(schedule.nextRun).fromNow();
          newTimeLeft[schedule.id] = remaining;
        }
      });
      setTimeLeft(newTimeLeft);
    };

    calculateTimeLeft();
    const interval = setInterval(calculateTimeLeft, 10000); // Update every 10 seconds

    return () => clearInterval(interval);
  }, [schedules]);

  const saveSchedules = (updatedSchedules: CleaningSchedule[]) => {
    setSchedules(updatedSchedules);
    chrome.storage.sync.set({ cleaningSchedules: updatedSchedules }, () => {
      // Notify background script to update cronjobs
      chrome.runtime.sendMessage({ type: "updateSchedules" });
    });
  };

  const toggleSchedule = (id: string) => {
    saveSchedules(
      schedules.map((s) => {
        if (s.id === id) {
          const enabled = !s.enabled;
          const nextRun = enabled
            ? Date.now() + s.interval * 60 * 1000
            : undefined;
          return { ...s, enabled, nextRun };
        }
        return s;
      })
    );
  };

  const runScheduleNow = (id: string) => {
    chrome.runtime.sendMessage({
      type: "runScheduleNow",
      scheduleId: id,
    });

    // Update lastRun and nextRun times
    saveSchedules(
      schedules.map((s) => {
        if (s.id === id) {
          const now = Date.now();
          return {
            ...s,
            lastRun: now,
            nextRun: now + s.interval * 60 * 1000,
          };
        }
        return s;
      })
    );
  };

  const getIntervalDisplay = (schedule: CleaningSchedule) => {
    if (schedule.interval >= 60 * 24 && schedule.interval % (60 * 24) === 0) {
      return `${schedule.interval / (60 * 24)} ngày`;
    } else if (schedule.interval >= 60 && schedule.interval % 60 === 0) {
      return `${schedule.interval / 60} giờ`;
    } else {
      return `${schedule.interval} phút`;
    }
  };

  const openOptionsPage = () => {
    chrome.runtime.openOptionsPage();
  };

  return (
    <div className="w-[350px] bg-white p-4">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-lg font-bold text-gray-800 flex items-center">
          <span className="mr-2">🧹</span>
          Auto History Cleaner
        </h1>
        <button
          onClick={openOptionsPage}
          className="bg-blue-600 text-white p-2 rounded-md hover:bg-blue-700 transition flex items-center"
          title="Cài đặt"
        >
          <LucideIcons.Settings className="h-4 w-4" />
        </button>
      </div>

      {schedules.length === 0 ? (
        <div className="text-center py-6 bg-gray-50 rounded-md border border-dashed border-gray-300">
          <p className="text-gray-500 mb-3">
            Chưa có lịch xoá nào được thiết lập
          </p>
          <button
            onClick={openOptionsPage}
            className="bg-blue-600 text-white px-3 py-1 rounded-md hover:bg-blue-700 transition text-sm"
          >
            Thêm lịch mới
          </button>
        </div>
      ) : (
        <div className="space-y-3 max-h-[400px] overflow-auto">
          {schedules.map((schedule) => (
            <div
              key={schedule.id}
              className={`border rounded-md p-3 ${
                schedule.enabled ? "bg-white" : "bg-gray-50"
              }`}
            >
              <div className="flex justify-between items-start">
                <div className="flex items-start">
                  <div
                    className={`w-3 h-3 rounded-full mt-1 mr-2 ${
                      schedule.enabled ? "bg-green-500" : "bg-gray-300"
                    }`}
                  ></div>
                  <div>
                    <h3 className="font-medium text-sm">{schedule.name}</h3>
                    <p className="text-xs text-gray-500">
                      {getIntervalDisplay(schedule)} |{" "}
                      {schedule.urlPatterns.length} mẫu URL
                    </p>
                    {schedule.enabled && schedule.nextRun && (
                      <p className="text-xs text-blue-500 mt-1">
                        <LucideIcons.Clock className="inline-block h-3 w-3 mr-1" />
                        Chạy tiếp theo:{" "}
                        {timeLeft[schedule.id] || "Đang tính..."}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex gap-1">
                  <button
                    onClick={() => toggleSchedule(schedule.id)}
                    className={`p-1 rounded text-xs ${
                      schedule.enabled
                        ? "bg-gray-100 hover:bg-gray-200"
                        : "bg-blue-100 hover:bg-blue-200 text-blue-600"
                    }`}
                    title={schedule.enabled ? "Tạm dừng" : "Kích hoạt"}
                  >
                    {schedule.enabled ? (
                      <LucideIcons.Pause className="h-3 w-3" />
                    ) : (
                      <LucideIcons.Play className="h-3 w-3" />
                    )}
                  </button>
                  <button
                    onClick={() => runScheduleNow(schedule.id)}
                    className="p-1 bg-red-100 text-red-600 rounded text-xs hover:bg-red-200"
                    title="Xoá ngay"
                  >
                    <LucideIcons.Trash className="h-3 w-3" />
                  </button>
                </div>
              </div>

              {/* URL patterns preview - only show first pattern with count */}
              <div className="mt-1 pl-5">
                <div className="text-xs text-gray-500">
                  {schedule.urlPatterns[0]}
                  {schedule.urlPatterns.length > 1 && (
                    <span className="ml-1 text-gray-400">
                      +{schedule.urlPatterns.length - 1} khác
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-4 pt-2 border-t border-gray-200 flex justify-between items-center text-xs text-gray-500">
        <span>Auto History Cleaner v1.0</span>
        <button
          onClick={openOptionsPage}
          className="text-blue-600 hover:text-blue-800 flex items-center"
        >
          Cài đặt
          <LucideIcons.ChevronRight className="h-3 w-3 ml-1" />
        </button>
      </div>
    </div>
  );
}
