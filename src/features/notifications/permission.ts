const KEY = "hunk-notify"

export type NotificationState = "on" | "off" | "blocked" | "unavailable"

export function notificationState(): NotificationState {
  if (typeof window === "undefined" || !window.isSecureContext || !("Notification" in window)) return "unavailable"
  if (Notification.permission === "denied") return "blocked"
  try {
    return Notification.permission === "granted" && localStorage.getItem(KEY) === "true" ? "on" : "off"
  } catch {
    return "off"
  }
}

export const notificationsEnabled = () => notificationState() === "on"

export async function setNotifications(enabled: boolean): Promise<NotificationState> {
  if (enabled && Notification.permission !== "granted") await Notification.requestPermission()
  try {
    localStorage.setItem(KEY, String(enabled))
  } catch {}
  return notificationState()
}
