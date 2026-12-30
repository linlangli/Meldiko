import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { npm, payload, writePayload } from './plugin.mjs'

const out = resolve(process.argv[2] ?? 'dist')
const stage = mkdtempSync(join(tmpdir(), 'meldiko-package-'))
try {
  const data = payload()
  const { name, engines } = JSON.parse(data.get('package.json'))
  const { version } = JSON.parse(readFileSync('packages/mcp/package.json'))
  const manifest = {
    name,
    version,
    engines,
    type: 'module',
    description: 'Meldiko Agent 插件 · 本地生成可交互的 HTML 设计稿并离线预览',
    repository: { type: 'git', url: 'git+https://github.com/linlangli/Meldiko.git' },
    homepage: 'https://github.com/linlangli/Meldiko#readme',
    keywords: ['mcp', 'agent-skills', 'ui-design', 'html-prototype', 'codex', 'claude-code', 'gemini-cli'],
    bin: { meldiko: 'scripts/setup.mjs' },
  }
  writeFileSync(join(stage, 'package.json'), JSON.stringify(manifest, null, 2))
  copyFileSync(join(import.meta.dirname, 'npm-readme.md'), join(stage, 'README.md'))
  mkdirSync(join(stage, 'scripts'))
  for (const file of ['setup.mjs', 'plugin.mjs', 'setup-output.mjs'])
    copyFileSync(join(import.meta.dirname, file), join(stage, 'scripts', file))
  writePayload(join(stage, 'runtime'), data, true)
  mkdirSync(out, { recursive: true })
  npm(stage, ['pack', '--pack-destination', out, '--silent'])
  console.log('安装命令  npx -y "file:' + join(out, name + '-' + version + '.tgz') + '" install')
} finally {
  rmSync(stage, { recursive: true, force: true })
}
