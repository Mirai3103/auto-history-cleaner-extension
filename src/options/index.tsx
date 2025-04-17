import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { useForm, Controller, useFieldArray } from "react-hook-form";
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
  allowNoti?: boolean;
  withSparator?: boolean;
};

type FormData = {
  id: string;
  name: string;
  interval: number;
  timeUnit: TimeUnit;
  urlPatterns: { value: string }[];
  enabled: boolean;
  allowNoti?: boolean;
  withSparator?: boolean;
};

const container = document.getElementById("root");
if (container) {
  const root = createRoot(container);
  root.render(
    <div className="bg-gray-100 min-h-screen flex items-center justify-center py-8">
      <App />
    </div>
  );
}

function App() {
  const [schedules, setSchedules] = useState<CleaningSchedule[]>([]);
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [timeLeft, setTimeLeft] = useState<Record<string, string>>({});

  useEffect(() => {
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

  const { control, handleSubmit, reset, watch } = useForm<FormData>({
    defaultValues: {
      id: "",
      name: "",
      interval: 60,
      timeUnit: "minute",
      urlPatterns: [{ value: "" }],
      enabled: true,
      allowNoti: false,
      withSparator: false,
    },
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: "urlPatterns",
  });

  // Load saved schedules on component mount
  useEffect(() => {
    chrome.storage.sync.get("cleaningSchedules", (data) => {
      if (data.cleaningSchedules) {
        setSchedules(data.cleaningSchedules);
      }
    });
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

  const onSubmit = (data: FormData) => {
    // Convert interval to minutes based on the selected time unit
    let intervalInMinutes = data.interval;
    if (data.timeUnit === "hour") {
      intervalInMinutes *= 60;
    } else if (data.timeUnit === "day") {
      intervalInMinutes *= 60 * 24;
    }

    // Get urlPatterns from the array of objects
    const urlPatterns = data.urlPatterns
      .map((item) => item.value)
      .filter(Boolean);

    if (urlPatterns.length === 0) {
      alert("Please enter at least one URL pattern");
      return;
    }

    let updatedSchedules: CleaningSchedule[];
    const now = Date.now();
    const nextRun = now + intervalInMinutes * 60 * 1000;

    if (data.id) {
      // Edit existing schedule
      updatedSchedules = schedules.map((s) =>
        s.id === data.id
          ? {
              ...s,
              name: data.name,
              interval: intervalInMinutes,
              timeUnit: data.timeUnit,
              urlPatterns,
              enabled: data.enabled,
              allowNoti: data.allowNoti,
              withSparator: data.withSparator,
              nextRun: s.lastRun
                ? s.lastRun + intervalInMinutes * 60 * 1000
                : nextRun,
            }
          : s
      );
    } else {
      // Add new schedule
      updatedSchedules = [
        ...schedules,
        {
          id: Date.now().toString(),
          name: data.name,
          interval: intervalInMinutes,
          timeUnit: data.timeUnit,
          urlPatterns,
          enabled: data.enabled,
          nextRun,
          allowNoti: data.allowNoti,
          withSparator: data.withSparator,
          lastRun: Date.now(),
        },
      ];
    }

    saveSchedules(updatedSchedules);
    resetForm();
  };

  const deleteSchedule = (id: string) => {
    if (confirm("Are you sure you want to delete this schedule?")) {
      saveSchedules(schedules.filter((s) => s.id !== id));
    }
  };

  const editSchedule = (schedule: CleaningSchedule) => {
    // Convert interval back to the right unit
    let interval = schedule.interval;
    let timeUnit: TimeUnit = "minute";

    if (schedule.interval % (60 * 24) === 0) {
      interval = schedule.interval / (60 * 24);
      timeUnit = "day";
    } else if (schedule.interval % 60 === 0) {
      interval = schedule.interval / 60;
      timeUnit = "hour";
    }

    // Set form values
    reset({
      id: schedule.id,
      name: schedule.name,
      interval,
      timeUnit,
      urlPatterns: schedule.urlPatterns?.map((pattern) => ({ value: pattern })),
      enabled: schedule.enabled,
      allowNoti: schedule.allowNoti || false,
    });

    setIsAddingNew(true);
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

  const resetForm = () => {
    reset({
      id: "",
      name: "",
      interval: 60,
      timeUnit: "minute",
      urlPatterns: [{ value: "" }],
      enabled: true,
      allowNoti: false,
    });
    setIsAddingNew(false);
  };

  const getIntervalDisplay = (schedule: CleaningSchedule) => {
    // Assuming schedule.interval is stored in minutes
    if (schedule.interval >= 60 * 24 && schedule.interval % (60 * 24) === 0) {
      const days = schedule.interval / (60 * 24);
      return `${days} ${days === 1 ? "day" : "days"}`;
    } else if (schedule.interval >= 60 && schedule.interval % 60 === 0) {
      const hours = schedule.interval / 60;
      return `${hours} ${hours === 1 ? "hour" : "hours"}`;
    } else {
      return `${schedule.interval} ${
        schedule.interval === 1 ? "minute" : "minutes"
      }`;
    }
  };

  return (
    <div className="bg-white rounded-lg shadow-lg p-6 w-[600px] max-w-full">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-800 flex items-center">
          <span className="mr-2">🧹</span>
          Auto History Cleaner
        </h1>

        {!isAddingNew && (
          <button
            onClick={() => setIsAddingNew(true)}
            className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 transition flex items-center"
          >
            <LucideIcons.Plus className="h-5 w-5 mr-1" />
            Add New Schedule
          </button>
        )}
      </div>

      {isAddingNew ? (
        <div className="bg-gray-50 p-4 rounded-md mb-6 border border-gray-200">
          <h2 className="text-lg font-medium mb-4">
            {watch("id") ? "Edit Schedule" : "Add New Schedule"}
          </h2>

          <form onSubmit={handleSubmit(onSubmit)}>
            <div className="mb-4">
              <label className="block mb-2 font-medium text-gray-700">
                Schedule Name:
              </label>
              <Controller
                name="name"
                control={control}
                rules={{ required: "Please enter a schedule name" }}
                render={({ field, fieldState }) => (
                  <>
                    <input
                      {...field}
                      value={field.value || ""}
                      type="text"
                      className={`border w-full p-2 rounded-md ${
                        fieldState.error ? "border-red-500" : ""
                      }`}
                      placeholder="Enter a description for the cleaning schedule"
                    />
                    {fieldState.error && (
                      <p className="text-red-500 text-sm mt-1">
                        {fieldState.error.message}
                      </p>
                    )}
                  </>
                )}
              />
            </div>

            <div className="mb-4 grid grid-cols-2 gap-3">
              <div>
                <label className="block mb-2 font-medium text-gray-700">
                  Cleaning Interval:
                </label>
                <Controller
                  name="interval"
                  control={control}
                  rules={{ required: true, min: 1 }}
                  render={({ field }) => (
                    <input
                      {...field}
                      value={field.value || ""}
                      type="number"
                      min="1"
                      className="border w-full p-2 rounded-md"
                      onChange={(e) => field.onChange(Number(e.target.value))}
                    />
                  )}
                />
              </div>
              <div>
                <label className="block mb-2 font-medium text-gray-700">
                  Time Unit:
                </label>
                <Controller
                  name="timeUnit"
                  control={control}
                  render={({ field }) => (
                    <select
                      {...field}
                      value={field.value || ""}
                      className="border w-full p-2 rounded-md"
                      defaultValue={"minute"}
                    >
                      <option value="minute">Minutes</option>
                      <option value="hour">Hours</option>
                      <option value="day">Days</option>
                    </select>
                  )}
                />
              </div>
            </div>

            <div className="mb-4">
              <label className="block mb-2 font-medium text-gray-700">
                URL Patterns:
              </label>
              {fields.map((field, index) => (
                <div key={field.id} className="flex gap-2 mb-2">
                  <Controller
                    name={`urlPatterns.${index}.value`}
                    control={control}
                    rules={{ required: true }}
                    render={({ field }) => (
                      <input
                        {...field}
                        value={field.value || ""}
                        className="border flex-1 p-2 rounded-md"
                        placeholder="*://*.facebook.com/*"
                      />
                    )}
                  />
                  {fields.length > 1 && (
                    <button
                      type="button"
                      onClick={() => remove(index)}
                      className="p-2 bg-gray-200 rounded-md hover:bg-gray-300"
                    >
                      <LucideIcons.Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() => append({ value: "" })}
                className="text-blue-600 mt-1 flex items-center text-sm font-medium"
              >
                <LucideIcons.Plus className="h-4 w-4 mr-1" />
                Add URL Pattern
              </button>
              <p className="text-sm text-gray-500 mt-1">
                Use Chrome match pattern. E.g., *://*.youtube.com/*,
                *://*.facebook.com/*
              </p>
            </div>
            <div className="mb-4">
              <label className="inline-flex items-center">
                <Controller
                  name="allowNoti"
                  control={control}
                  render={({ field }) => (
                    <input
                      type="checkbox"
                      className="mr-2"
                      {...field}
                      checked={field.value || false}
                    />
                  )}
                />
                <span className="text-gray-700 font-medium">
                  Show notification after cleaning
                </span>
              </label>
            </div>
            <div className="mb-4">
              <label className="inline-flex items-center">
                <Controller
                  name="withSparator"
                  control={control}
                  render={({ field }) => (
                    <input
                      type="checkbox"
                      className="mr-2"
                      {...field}
                      checked={field.value || false}
                    />
                  )}
                />
                <span className="text-gray-700 font-medium">
                  Enable separator mode for wildcard pattern
                </span>
              </label>
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 transition"
              >
                {watch("id") ? "Update" : "Add Schedule"}
              </button>
              <button
                type="button"
                onClick={resetForm}
                className="bg-gray-200 text-gray-800 px-4 py-2 rounded-md hover:bg-gray-300 transition"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : schedules.length === 0 ? (
        <div className="text-center py-8 bg-gray-50 rounded-md border border-dashed border-gray-300">
          <p className="text-gray-500 mb-4">
            No cleaning schedules have been set up
          </p>
          <button
            onClick={() => setIsAddingNew(true)}
            className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 transition"
          >
            Add New Schedule
          </button>
        </div>
      ) : (
        <div className="space-y-4 mb-4">
          {schedules.map((schedule) => (
            <div
              key={schedule.id}
              className={`border rounded-md p-4 ${
                schedule.enabled ? "bg-white" : "bg-gray-50"
              }`}
            >
              <div className="flex justify-between items-center">
                <div className="flex items-center">
                  <div
                    className={`w-3 h-3 rounded-full mr-3 ${
                      schedule.enabled ? "bg-green-500" : "bg-gray-300"
                    }`}
                  ></div>
                  <div>
                    <h3 className="font-medium">{schedule.name}</h3>
                    <p className="text-sm text-gray-500">
                      {getIntervalDisplay(schedule)} |{" "}
                      {schedule.urlPatterns?.length || 0} URL pattern
                      {schedule.urlPatterns && schedule.urlPatterns.length !== 1
                        ? "s"
                        : ""}
                    </p>
                    <div className="text-xs space-y-1 mt-1">
                      {schedule.enabled && schedule.nextRun && (
                        <p className="text-blue-500">
                          <LucideIcons.Clock className="inline-block h-3 w-3 mr-1" />
                          Next run: {timeLeft[schedule.id] || "Calculating..."}
                        </p>
                      )}
                      {schedule.lastRun && (
                        <p className="text-gray-400">
                          <LucideIcons.CheckCircle className="inline-block h-3 w-3 mr-1" />
                          Last run:{" "}
                          {dayjs(schedule.lastRun).format("DD/MM/YYYY HH:mm")}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={() => toggleSchedule(schedule.id)}
                    className={`px-2 py-1 rounded text-sm ${
                      schedule.enabled
                        ? "bg-gray-100 hover:bg-gray-200"
                        : "bg-blue-100 hover:bg-blue-200 text-blue-600"
                    }`}
                    title={schedule.enabled ? "Pause" : "Activate"}
                  >
                    {schedule.enabled ? (
                      <LucideIcons.Pause className="h-4 w-4" />
                    ) : (
                      <LucideIcons.Play className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    onClick={() => runScheduleNow(schedule.id)}
                    className="px-2 py-1 bg-red-100 text-red-600 rounded text-sm hover:bg-red-200"
                    title="Clean Now"
                  >
                    <LucideIcons.Trash className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => editSchedule(schedule)}
                    className="px-2 py-1 bg-gray-100 rounded text-sm hover:bg-gray-200"
                    title="Edit"
                  >
                    <LucideIcons.Edit className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => deleteSchedule(schedule.id)}
                    className="px-2 py-1 bg-gray-100 rounded text-sm hover:bg-gray-200 text-gray-700"
                    title="Delete Schedule"
                  >
                    <LucideIcons.Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* URL patterns preview */}
              <div className="mt-2 pl-6">
                <div className="text-xs text-gray-500 flex flex-wrap gap-1">
                  {schedule.urlPatterns?.map((pattern, index) => (
                    <span
                      key={index}
                      className="bg-gray-100 px-2 py-1 rounded-full"
                    >
                      {pattern}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <footer className="mt-6 pt-4 border-t border-gray-200 text-center text-gray-500 text-sm">
        Auto History Cleaner v1.0 - Automatically cleans browsing history on
        schedule
      </footer>
    </div>
  );
}
