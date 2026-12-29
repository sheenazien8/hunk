import { useEffect, useState } from "react"
import { useSessionList } from "@/features/agent/use-session-list"

export function usePaletteSessions(repo: string, agentId: string, resolveAgent: () => Promise<string>, paletteOpen: boolean) {
  const { live, past, loadingLive, hasMore, reload, loadMore } = useSessionList(repo, agentId)
  const [wanted, setWanted] = useState(false)
  if (wanted && !paletteOpen) setWanted(false)

  useEffect(() => {
    if (wanted) reload()
  }, [wanted, reload])

  useEffect(() => {
    if (wanted) loadMore()
  }, [wanted, loadMore])

  const load = () => {
    setWanted(true)
    resolveAgent().catch(() => setWanted(false))
  }

  return { list: [...live, ...past], loading: wanted && (!agentId || loadingLive || hasMore), load }
}
