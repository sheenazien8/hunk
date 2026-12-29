import { connection } from "next/server"
import { HunkApp } from "@/features/app/hunk-app"
import { loadSettings } from "@/server/settings"

export default async function Page() {
  await connection()
  const { appearance } = await loadSettings()
  return <HunkApp appName={appearance.appName} />
}
