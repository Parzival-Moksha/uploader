'use client'

// Settings > Agents > Plans & Failover: merges Claude accounts, Claude billing mode (ClaudePays),
// and Harness Parity Repair 3's failover & new-agent default controls (`planMove` + `newAgentDefault`).

import type { ReactNode } from 'react'
import { AccountsSettings } from './AccountsSettings'
import { ClaudePaysSetting } from './ClaudePaysSetting'
import { PlanFailoverControls } from './PlanFailoverControls'

export interface PlansAndFailoverProps {
  /**
   * Optional override for the failover slot (defaults to Repair 3's live PlanMoveSetting + NewAgentDefaultSetting;
   * pass `null` to omit).
   */
  failoverSlot?: ReactNode
}

export function PlansAndFailoverSection({ failoverSlot }: PlansAndFailoverProps) {
  const slot = failoverSlot === undefined ? <PlanFailoverControls /> : failoverSlot
  return (
    <section data-plans-failover className="space-y-3">
      <div className="kit-label">Plans &amp; Failover</div>
      <AccountsSettings embedded />
      <ClaudePaysSetting embedded />
      {slot ? <div data-failover-slot>{slot}</div> : null}
    </section>
  )
}
