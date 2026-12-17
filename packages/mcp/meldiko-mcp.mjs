#!/usr/bin/env node
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { failure, operations } from '@meldiko/tools'

const { values } = parseArgs({
  options: { root: { type: 'string', default: '.' }, help: { type: 'boolean', short: 'h' } },
})
if (values.help) {
  console.log('meldiko-mcp [--root 工作区目录] · 使用标准输入输出提供 Meldiko 项目工具')
  process.exit(0)
}
const configured = resolve(values.root)
const root = realpathSync(configured)
if (!statSync(root).isDirectory()) throw new Error('MCP 工作区必须是目录')

// Absolute paths returned to a client may use the canonical root, e.g. /private/tmp on macOS.
function directory(value) {
  const candidate = resolve(configured, value)
  const outside = (part) => part === '..' || part.startsWith('..' + sep) || isAbsolute(part)
  let sub = relative(configured, candidate)
  if (outside(sub)) sub = relative(root, candidate)
  if (outside(sub)) throw new Error('项目目录超出 MCP 工作区')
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

const server = new McpServer({ name: 'meldiko', version: '0.1.0' })
for (const [name, op] of Object.entries(operations)) {
  const readOnlyHint = ['project_inspect', 'project_validate'].includes(name)
  server.registerTool(
    name,
    {
      description: op.description,
      inputSchema: op.schema,
      annotations: {
        readOnlyHint,
        destructiveHint: ['page_update', 'project_export', 'preview_open', 'screenshot_capture'].includes(
          name,
        ),
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const result = await op.execute({ ...args, directory: directory(args.directory) })
        const content = [{ type: 'text', text: JSON.stringify(result) }]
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
