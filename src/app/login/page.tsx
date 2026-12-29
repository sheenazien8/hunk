import { connection } from "next/server"
import { LoginForm } from "@/features/auth/login-form"
import { loadSettings } from "@/server/settings"

export default async function LoginPage() {
  await connection()
  const { appearance } = await loadSettings()
  return <LoginForm appName={appearance.appName} />
}
