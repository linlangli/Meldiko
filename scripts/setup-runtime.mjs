import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { prepare } from './setup-profiles.mjs'

const require = createRequire(import.meta.url)

async function checkBrowser(output) {
  const { initProject } = await import('@meldiko/core')
  const { screenshot } = await import('@meldiko/viewer')
  // Some system Chrome builds launch but crash on our sandboxed iframe. Exercise the real capture path.
  const scratch = mkdtempSync(join(tmpdir(), 'meldiko-check-'))
  try {
    const bundle = initProject(join(scratch, 'smoke'), {})
    const capture = () => screenshot(bundle, bundle.data.project.pages[0])
    try {
      await capture()
    } catch {
      output.working('正在下载 Playwright Chromium…')
      const cli = join(dirname(require.resolve('playwright/package.json')), 'cli.js')
      execFileSync(process.execPath, [cli, 'install', 'chromium', '--only-shell', '--no-remove'], {
        stdio: output.verbose ? 'inherit' : ['ignore', 'ignore', 'inherit'],
      })
      await capture()
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  output.done(2, '截图浏览器可用')
}

async function checkMcp(server) {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
  const { operations } = await import('@meldiko/tools')
  const client = new Client({ name: 'meldiko-setup', version: '1.0.0' })
  try {
    await client.connect(new StdioClientTransport(server))
    const { tools } = await client.listTools()
    for (const name of Object.keys(operations)) {
      if (!tools.some((tool) => tool.name === name)) throw new Error('MCP 缺少工具 ' + name)
    }
    return tools.length
  } finally {
    await client.close()
  }
}

export async function preparePlugin({ targets, root, current, output, checkout }) {
  const args = root ? ['--root', root] : []
  const server = {
    command: process.execPath,
    args: [join(current, 'packages/mcp/meldiko-mcp.mjs'), ...args],
  }
  const source = join(current, 'skills/meldiko')
  const runtime = join(import.meta.dirname, '..')
  const changes = prepare(targets, source, server, { runtime, checkout })
  output.working('正在验证截图浏览器…')
  await checkBrowser(output)
  output.working('正在连接 MCP…')
  if (root) mkdirSync(root, { recursive: true })
  const count = await checkMcp({
    ...server,
    args: [join(runtime, 'packages/mcp/meldiko-mcp.mjs'), ...args],
  })
  output.done(3, `MCP 已连接，发现 ${count} 个工具`)
  return changes
}
