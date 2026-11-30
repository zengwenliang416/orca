// Copied from upstream test fixtures that #46786 removed (tests/e2e/agents/session-fixtures/
// agent-hook-endpoint.ts and tests/e2e/orchestration/completed-worker-retirement-fixture.ts).
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, type ElectronApplication } from '@stablyai/playwright-test'
import {
  isAgentHookEndpointFileName,
  parseAgentHookEndpointFile,
  type AgentHookEndpoint
} from '../../../src/shared/agent-hook-listener/transport/agent-hook-endpoint-file'

function findEndpointEnvFile(root: string): string | null {
  if (!existsSync(root)) {
    return null
  }
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const fullPath = path.join(root, entry.name)
    if (entry.isFile() && isAgentHookEndpointFileName(entry.name)) {
      return fullPath
    }
    if (entry.isDirectory()) {
      const nested = findEndpointEnvFile(fullPath)
      if (nested) {
        return nested
      }
    }
  }
  return null
}

export async function readHookEndpoint(app: ElectronApplication): Promise<AgentHookEndpoint> {
  const userDataPath = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
  const hookRoot = path.join(userDataPath, 'agent-hooks')
  let endpointPath: string | null = null
  await expect
    .poll(
      () => {
        endpointPath = findEndpointEnvFile(hookRoot)
        return endpointPath
      },
      { timeout: 15_000, message: `Agent hook endpoint file not found under ${hookRoot}` }
    )
    .not.toBeNull()
  if (!endpointPath) {
    throw new Error(`Agent hook endpoint file not found under ${hookRoot}`)
  }
  return parseAgentHookEndpointFile(readFileSync(endpointPath, 'utf8'))
}

export async function postClaudeHook(
  endpoint: AgentHookEndpoint,
  pane: { paneKey: string; worktreeId: string },
  payload: Record<string, unknown>
): Promise<void> {
  const response = await fetch(`http://127.0.0.1:${endpoint.port}/hook/claude`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Orca-Agent-Hook-Token': endpoint.token },
    body: JSON.stringify({
      paneKey: pane.paneKey,
      tabId: pane.paneKey.split(':')[0],
      worktreeId: pane.worktreeId,
      env: endpoint.env,
      version: endpoint.version,
      payload: { session_id: 'e2e-claude-session', ...payload }
    })
  })
  expect(response.status).toBe(204)
}

export function runBuiltOrcaCli(
  args: string[],
  options: { userDataDir: string; cwd: string }
): unknown {
  const {
    ORCA_ENVIRONMENT: _environment,
    ORCA_PAIRING_CODE: _pairingCode,
    ORCA_USER_DATA_PATH: _userDataPath,
    ...cleanEnv
  } = process.env
  void _environment
  void _pairingCode
  void _userDataPath
  const output = execFileSync(
    process.execPath,
    [path.join(process.cwd(), 'out', 'cli', 'index.js'), ...args],
    {
      cwd: options.cwd,
      env: { ...cleanEnv, ORCA_USER_DATA_PATH: options.userDataDir },
      encoding: 'utf8',
      timeout: 30_000
    }
  )
  return JSON.parse(output) as unknown
}
