#!/usr/bin/env node
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { failure, operations, projectRoot } from '@meldiko/tools'
import manifest from './package.json' with { type: 'json' }

const { values } = parseArgs({
  options: { root: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
})
if (values.help) {
  console.log('meldiko-mcp [--root 工作区目录] · 默认使用当前项目根目录下的 meldiko/')
  process.exit(0)
}
const fixed = values.root === undefined ? undefined : resolve(values.root)
if (fixed && !statSync(fixed).isDirectory()) throw new Error('MCP 工作区必须是目录')

function inside(base, path) {
  const part = relative(base, path)
  return part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part)
}

// Resolve on each call: a client may change workspaces without restarting stdio.
async function workspace(value) {
  if (fixed) return fixed
  if (!server.server.getClientCapabilities()?.roots) return projectRoot()
  const { roots } = await server.server.listRoots()
  const folders = roots.filter((r) => r.uri.startsWith('file:')).map((r) => fileURLToPath(r.uri))
  if (folders.length === 1) return folders[0]
  const selected = folders.filter((dir) => isAbsolute(value) && inside(join(dir, 'meldiko'), value))
  if (selected.length !== 1) throw new Error('请指定客户端工作区内唯一的 <项目根目录>/meldiko 绝对路径')
  return selected[0]
}

async function directory(value) {
  const configured = await workspace(value)
  const root = realpathSync(configured)
  if (!fixed && (root === dirname(root) || root === realpathSync(homedir())))
    throw new Error('请打开具体的业务项目，不能在用户主目录或磁盘根目录创建画板')
  const base = fixed ? root : join(root, 'meldiko')
  // Accept project-relative meldiko/ as well as paths relative to the design folder.
  const local = !fixed && /^meldiko(?:[\\/]|$)/.test(value)
  let candidate = resolve(local ? root : base, value)
  if (isAbsolute(value) && inside(configured, value)) candidate = resolve(root, relative(configured, value))
  if (!inside(base, candidate)) throw new Error('项目目录超出 MCP 工作区')
  const sub = relative(root, candidate)
  let target = root
  for (const part of sub.split(sep).filter(Boolean)) {
    if (['.git', 'node_modules', 'dist'].includes(part.toLowerCase()))
      throw new Error('不可将仓库元数据、依赖或导出目录作为项目')
    target = join(target, part)
    if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error('项目目录包含符号链接')
  }
  return target
}

const server = new McpServer({ name: 'meldiko', version: manifest.version })
for (const [name, op] of Object.entries(operations)) {
  server.registerTool(
    name,
    {
      description: op.description,
      inputSchema: op.schema,
      annotations: {
        readOnlyHint: op.readOnly,
        destructiveHint: ['page_update', 'project_export', 'preview_open', 'screenshot_capture'].includes(
          name,
        ),
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const target = await directory(args.directory)
        const { thumbnail, beforeThumbnail, ...result } = await op.execute({ ...args, directory: target })
        const content = [{ type: 'text', text: JSON.stringify(result) }]
        for (const data of [beforeThumbnail, thumbnail]) {
          if (typeof data === 'string') content.push({ type: 'image', mimeType: 'image/png', data })
        }
        if (name === 'screenshot_capture') {
          const png = readFileSync(result.output)
          content.push({ type: 'image', mimeType: 'image/png', data: png.toString('base64') })
        }
        return { content, structuredContent: result }
      } catch (error) {
        const result = failure(error)
        return { isError: true, content: [{ type: 'text', text: result.error }], structuredContent: result }
      }
    },
  )
}
await server.connect(new StdioServerTransport())
