import { useEffect, useState } from "react"
import { apiClient } from "@/lib/api/client"
import { compareRender } from "@/lib/renderComparison"

export function useRenderSource(output: string, local?: Blob, id?: string) {
  const [source, setSource] = useState({ output: "", url: "", status: "" })
  useEffect(() => {
    if (!output || (!local && !id)) return
    const abort = new AbortController()
    let url = ""
    async function load() {
      try {
        const image = local ?? await apiClient<Blob>("/renders/" + encodeURIComponent(id!) + "/source", { signal: abort.signal })
        if (abort.signal.aborted) return
        url = URL.createObjectURL(image)
        setSource({ output, url, status: "checking" })
        const result = await compareRender(url, output)
        if (!abort.signal.aborted) setSource({ output, url, status: result.possibleAddedLight ? "extraLight" : result.changed ? "different" : "similar" })
      } catch {
        if (!abort.signal.aborted) setSource({ output, url, status: "unchecked" })
      }
    }
    void load()
    return () => {
      abort.abort()
      if (url) URL.revokeObjectURL(url)
      setSource({ output: "", url: "", status: "" })
    }
  }, [output, local, id])
  return output && source.output === output ? source : null
}
