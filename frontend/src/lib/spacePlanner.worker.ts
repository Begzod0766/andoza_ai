import { planSpace, type PlannerInput } from './spacePlanner'

self.onmessage = (event: MessageEvent<PlannerInput>) => {
  self.postMessage(planSpace(event.data))
}
