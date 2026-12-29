// What the specs take from the agentloft checkout (testkit/agentloft.mjs finds it). The paths in types are for `scripts/test
// types` and an editor, which read them at `../agentloft`; what runs is loaded from the checkout that was found.

import { load } from '../testkit/agentloft.mjs'

type Goals = typeof import('../../agentloft/client/e2e/goals/helpers.ts') &
  typeof import('../../agentloft/client/e2e/goals/agent-helpers.ts') &
  typeof import('../../agentloft/client/e2e/goals/layout-helpers.ts') &
  typeof import('../../agentloft/client/e2e/goals/plugin-helpers.ts')

export type { Daemon } from '../../agentloft/client/e2e/fixture.ts'
export type { Client } from '../../agentloft/sdk/src/client.ts'
export type { Page } from '@playwright/test'
export type { PluginId, ProjectId, TerminalId } from '../../agentloft/sdk/src/protocol.gen.ts'

const goals = (name: string) => load(`client/e2e/goals/${name}.ts`) as Promise<Goals>

export const { expect, sync, test } = await goals('helpers')
export const { installAgentPlugins, openQa, standInLog, standInSessions, typeLine, untilStatus } = await goals('agent-helpers')
export const { ctrlKeysEverywhere, freshProject, inStrip } = await goals('layout-helpers')
export const { linkAndApprove, pluginDaemon, signInTrusted, untilHosts } = await goals('plugin-helpers')
