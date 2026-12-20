import { useEffect, useState } from "react";

/**
 * Syncs client clock against backend `serverNow` so Saturday 19:00 countdowns
 * tick locally without polling the server every second.
 */
export function useServerClock(serverNowIso) {
  const [offsetMs, setOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!serverNowIso) return;
    const serverMs = new Date(serverNowIso).getTime();
    if (!Number.isNaN(serverMs)) {
      setOffsetMs(serverMs - Date.now());
    }
  }, [serverNowIso]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now() + offsetMs);
    }, 1000);
    return () => clearInterval(timer);
  }, [offsetMs]);

  return nowMs;
}

export function formatCountdown(targetIso, nowMs) {
  if (!targetIso) return null;
  const diff = Math.max(0, new Date(targetIso).getTime() - nowMs);
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return {
    expired: diff <= 0,
    totalMs: diff,
    days,
    hours,
    minutes,
    seconds,
    label:
      days > 0
        ? `${days}d ${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`
        : `${String(hours).padStart(2, "0")}h : ${String(minutes).padStart(2, "0")}m : ${String(seconds).padStart(2, "0")}s`,
  };
}

export function formatSaturdaySchedule(startsAtIso, timezone = "Asia/Seoul") {
  if (!startsAtIso) return "";
  const date = new Date(startsAtIso);
  const shopTime = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);

  const localTime = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);

  return shopTime === localTime
    ? `${shopTime} (${timezone})`
    : `${shopTime} (${timezone}) · Your time: ${localTime}`;
}
