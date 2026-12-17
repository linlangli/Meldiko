import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { styleText } from 'node:util'

const home = homedir()
const terminal = process.stdout.isTTY && process.env.TERM !== 'dumb'
const style = (format, text) => (terminal && !process.env.NO_COLOR ? styleText(format, text) : text)
const title = (icon, text) => console.log(`\n  ${icon}  ${style('bold', text)}`)

export function installerOutput({ verbose, 'dry-run': preview }) {
  const detailed = verbose || preview
  const short = (path) => (!detailed && path.startsWith(home + sep) ? '~' + path.slice(home.length) : path)
  const field = (label, value) => console.log('  ' + style('dim', label) + value)
  let pending = false
  function clear() {
    if (!pending) return
    process.stdout.clearLine(0)
    process.stdout.cursorTo(0)
    pending = false
  }

  return {
    verbose: Boolean(verbose),
    plan(base, root, targets) {
      title('✨', 'Meldiko  ·  ' + (preview ? '安装预览' : 'Agent 插件安装'))
      console.log(
        '  ' + style('dim', '─'.repeat(Math.max(0, Math.min(48, (process.stdout.columns || 80) - 2)))),
      )
      field('客户端      ', targets.map((c) => c.name).join('、'))
      field('插件目录    ', short(base))
      field('设计工作区  ', root ? short(root) : '当前项目根目录下的 meldiko/（首次创建设计时生成）')
      if (targets.length === 1 || detailed) {
        for (const client of targets) {
          if (targets.length > 1) console.log('\n  ' + style('bold', client.name))
          field('MCP 配置    ', short(client.config))
          field('Skill 目录  ', short(join(client.skills, 'meldiko')))
        }
      }
      if (preview) {
        console.log('\n  将安装运行依赖、检查截图浏览器并配置 Skill 和 MCP。')
        console.log('  仅预览安装计划，未写入文件。\n')
      } else {
        title('📦', '安装进度')
      }
    },
    working(message) {
      clear()
      if (terminal && !verbose && process.stdout.columns >= 48) {
        process.stdout.write('  ' + style('cyan', '…') + '  ' + message)
        pending = true
      } else if (verbose) {
        console.log('  …  ' + message)
      }
    },
    done(step, message) {
      clear()
      console.log(`  ${style('green', '✓')}  ${style('dim', step + '/4')}  ${message}`)
    },
    finish({ changed, backups }) {
      this.done(4, changed ? 'Skill 和 MCP 已配置' : 'Skill 和 MCP 已是最新配置，无需更改')
      if (backups.length) {
        console.log(style('dim', `          已备份 ${backups.length} 份原配置，备份与原文件同目录。`))
        if (verbose) for (const path of backups) console.log('          ' + path)
      }
      title('🎉', '安装完成')
      console.log('  重启客户端或新开会话，试试这句话')
      console.log('  ' + style('cyan', '「用 Meldiko 根据当前项目设计首页和详情页，打开交互预览。」') + '\n')
    },
    clear,
  }
}
