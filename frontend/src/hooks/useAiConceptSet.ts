import * as React from "react"
import { getAiConceptSet, type AiConceptSet } from "@/lib/api"

export const CONCEPT_POLL_MS = 2000
/** Past this the studio stops asking: by then the server has turned a stuck set into failed cards (5 min). */
export const CONCEPT_POLL_LIMIT_MS = 330_000

/**
 * The three-variant set as it fills: asked again every 2 s while it is running, until it is done,
 * the component goes, or 5½ minutes have passed. A failed poll keeps the last state and asks again.
 * `replace` puts a set in (a new one, a retry's answer) and starts asking again if it runs.
 */
export function useAiConceptSet(initial: AiConceptSet | null = null): {
  set: AiConceptSet | null
  replace: (next: AiConceptSet | null) => void
} {
  const [set, setSet] = React.useState<AiConceptSet | null>(initial)
  const [round, setRound] = React.useState(0)
  const running = set?.status === "running"
  const id = set?.id

  React.useEffect(() => {
    if (!running || !id) return
    let alive = true
    const started = Date.now()
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      if (!alive) return
      try {
        const next = await getAiConceptSet(id)
        if (!alive) return
        setSet(next)
        if (next.status !== "running") return
      } catch {
        // keep the last state; ask again
      }
      if (alive && Date.now() - started < CONCEPT_POLL_LIMIT_MS) timer = setTimeout(tick, CONCEPT_POLL_MS)
    }
    timer = setTimeout(tick, CONCEPT_POLL_MS)
    return () => { alive = false; clearTimeout(timer) }
  }, [running, id, round])

  const replace = React.useCallback((next: AiConceptSet | null) => {
    setSet(next)
    setRound((r) => r + 1)
  }, [])
  return { set, replace }
}
