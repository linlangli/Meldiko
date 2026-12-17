import { execFileSync, spawnSync } from 'node:child_process'
import { join } from 'node:path'

const official =
  /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)linlangli\/Meldiko(?:\.git)?\/?$/i

export function updateCheckout(repo, verbose) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[key]
  function fail(reason) {
    throw new Error(reason + '\n  如需安装本地源码，请使用 npm run setup -- --no-update。')
  }
  function git(message, ...args) {
    try {
      return execFileSync('git', args, {
        cwd: repo,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', verbose ? 'inherit' : 'pipe'],
        timeout: args[0] === 'fetch' ? 45000 : 0,
      }).trim()
    } catch (error) {
      if (error.code === 'ENOENT') fail('未找到 Git，请先安装 Git。')
      fail(message)
    }
  }

  const branch = () => git('无法读取当前分支。', 'branch', '--show-current')
  const head = () => git('无法读取本地提交。', 'rev-parse', 'HEAD')
  if (branch() !== 'main') fail('仅在 main 分支自动更新，已保留当前分支。')
  const origin = git('未找到 origin 远程仓库。', 'config', '--get-all', 'remote.origin.url')
  if (!official.test(origin)) fail('origin 未指向 GitHub 官方仓库 linlangli/Meldiko，已停止自动更新。')

  const before = head()
  console.log('\n  🔄  正在检查 GitHub · linlangli/Meldiko (main)…')
  git(
    '无法拉取 GitHub 最新代码，请检查网络和 Git 权限。',
    'fetch',
    '--no-tags',
    '--no-recurse-submodules',
    'origin',
    'refs/heads/main:refs/remotes/origin/main',
  )
  const latest = git('无法读取 GitHub 最新提交。', 'rev-parse', 'refs/remotes/origin/main')
  if (branch() !== 'main' || head() !== before) fail('检查期间本地分支已变化，请重新运行。')
  const dirty = git('无法检查工作区。', 'status', '--porcelain', '--untracked-files=normal')
  if (latest === before) {
    console.log('  ✓  已是最新提交 ' + latest.slice(0, 7) + (dirty ? '，将包含本地修改。' : ''))
    return false
  }
  if (dirty) fail('工作区有未提交的修改，请先处理本地修改后重试。')
  git('本地提交领先或已分叉，无法快进更新。', 'merge-base', '--is-ancestor', before, latest)
  git('快进更新失败，请检查工作区。', 'merge', '--ff-only', '--no-autostash', '--no-overwrite-ignore', latest)
  if (head() !== latest) fail('本地提交与目标版本不一致，请检查工作区。')
  console.log('  ✓  源码已更新 ' + before.slice(0, 7) + ' → ' + latest.slice(0, 7))

  // The new commit can change the installer itself. Reload it exactly once with the original arguments.
  const child = spawnSync(
    process.execPath,
    [join(repo, 'scripts/setup.mjs'), ...process.argv.slice(2), '--no-update'],
    {
      stdio: 'inherit',
    },
  )
  if (child.error) throw child.error
  process.exitCode = child.status ?? 1
  return true
}
