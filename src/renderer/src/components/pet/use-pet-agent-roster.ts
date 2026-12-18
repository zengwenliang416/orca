import { useCallback, useEffect, useState } from 'react'
import { AGENT_STATUS_STALE_AFTER_MS } from '../../../../shared/agent-status/contracts/agent-status-freshness'
import { getAgentStatusEpochNow } from '@/lib/agent-status/evidence/agent-status-epoch-clock'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { createPetAgentRosterSelector, type PetAgentGroup } from './pet-agent-roster'

/** Agent kinds with fresh sessions and what each is doing; re-reads when the earliest dance, song or held pose ends. */
export function usePetAgentRoster(): readonly PetAgentGroup[] {
  const [select] = useState(() =>
    createPetAgentRosterSelector(getAgentStatusEpochNow, Date.now, AGENT_STATUS_STALE_AFTER_MS)
  )
  const [clockTick, setClockTick] = useState(0)
  const roster = useAppStoreFields(
    ['agentStatusByPaneKey', 'acknowledgedAgentsByPaneKey', 'agentStatusEpoch'],
    useCallback((state) => select(state, clockTick), [select, clockTick])
  )
  const revisitAt = roster.reduce<number | null>(
    (earliest, group) =>
      group.revisitAt !== null && (earliest === null || group.revisitAt < earliest)
        ? group.revisitAt
        : earliest,
    null
  )
  useEffect(() => {
    if (revisitAt === null) {
      return
    }
    const timer = setTimeout(
      () => setClockTick((tick) => tick + 1),
      Math.max(0, revisitAt - Date.now())
    )
    return () => clearTimeout(timer)
  }, [revisitAt])
  return roster
}
