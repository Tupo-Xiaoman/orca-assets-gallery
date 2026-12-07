import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { execFile, spawn } from 'node:child_process'

const IS_WIN = process.platform === 'win32'
const IS_MAC = process.platform === 'darwin'

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.avif', '.ico', '.tif', '.tiff', '.psd'])
const DIRECT_RASTER_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif'])
const FFMPEG_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif', '.tif', '.tiff'])
const DOTNET_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.tif', '.tiff'])
const DOC_EXTS = new Set(['.pptx', '.ppt', '.docx', '.xlsx', '.xls', '.pdf', '.md'])
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.avi'])
const WEB_EXTS = new Set(['.html', '.htm'])

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'target',
  '.next', '.nuxt', '.vite', '.cache', '.parcel-cache', '.turbo', '.orca',
  '.venv', 'venv', '__pycache__', '.pytest_cache', '.mypy_cache',
  '.idea', '.vscode', '.system_generated',
  'AppData', 'Program Files', 'Windows', 'Library'
])

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon'
}

const THUMB_CACHE_DIR = path.join(os.tmpdir(), 'orca-assets-gallery-thumbs')
const MAX_DIRECT_BYTES = 450 * 1024
const MAX_SVG_BYTES = 350 * 1024

let cachedFfmpegPath = undefined
let activeResizeJobs = 0
const resizeQueue = []

function classifyExt(ext) {
  if (IMAGE_EXTS.has(ext)) return 'image'
  if (VIDEO_EXTS.has(ext)) return 'video'
  if (DOC_EXTS.has(ext)) return 'doc'
  if (WEB_EXTS.has(ext)) return 'web'
  return null
}

function findFfmpeg() {
  if (cachedFfmpegPath !== undefined) return cachedFfmpegPath
  if (IS_WIN) {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    try {
      const wingetRoot = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages')
      if (fs.existsSync(wingetRoot)) {
        for (const pkg of fs.readdirSync(wingetRoot)) {
          if (!pkg.toLowerCase().includes('ffmpeg')) continue
          const pkgDir = path.join(wingetRoot, pkg)
          for (const sub of fs.readdirSync(pkgDir)) {
            const bin = path.join(pkgDir, sub, 'bin', 'ffmpeg.exe')
            if (fs.existsSync(bin)) {
              cachedFfmpegPath = bin
              return bin
            }
          }
        }
      }
    } catch {}
    cachedFfmpegPath = 'ffmpeg.exe'
    return cachedFfmpegPath
  }
  cachedFfmpegPath = 'ffmpeg'
  return cachedFfmpegPath
}

function withResizeSlot(fn) {
  return new Promise((resolve, reject) => {
    const run = () => {
      activeResizeJobs++
      Promise.resolve()
        .then(fn)
        .then(resolve, reject)
        .finally(() => {
          activeResizeJobs--
          const next = resizeQueue.shift()
          if (next) next()
        })
    }
    if (activeResizeJobs < 3) run()
    else resizeQueue.push(run)
  })
}

function runExecFile(cmd, args, opts = {}) {
  const { timeoutMs = 15000, env } = opts
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      {
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        env: env ? { ...process.env, ...env } : process.env
      },
      (err, stdout, stderr) => {
        if (err) reject(new Error(stderr || err.message))
        else resolve({ stdout, stderr })
      }
    )
  })
}

function readCachedJpeg(outPath) {
  if (!fs.existsSync(outPath)) return null
  const buf = fs.readFileSync(outPath)
  if (buf.length > 0 && buf.length < 720 * 1024) {
    return { ok: true, dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}` }
  }
  return null
}

function scanDirectory(rootDir, opts) {
  const {
    source,
    sourceLabel,
    workspaceId = null,
    maxDepth = 5,
    maxVisited = 2500,
    maxFiles = 400,
    skipUserUploaded = false
  } = opts

  const results = []
  if (!rootDir || !fs.existsSync(rootDir)) return results

  let visited = 0
  const stack = [{ dir: rootDir, depth: 0 }]

  while (stack.length > 0 && visited < maxVisited && results.length < maxFiles) {
    const { dir, depth } = stack.pop()
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of entries) {
      if (visited >= maxVisited || results.length >= maxFiles) break
      visited++
      const name = entry.name
      if (name.startsWith('~$')) continue
      const fullPath = path.join(dir, name)

      if (entry.isDirectory()) {
        if (depth >= maxDepth) continue
        if (SKIP_DIRS.has(name)) continue
        if (skipUserUploaded && name === '.user_uploaded') continue
        if (name.startsWith('.') && name !== '.gemini') continue
        stack.push({ dir: fullPath, depth: depth + 1 })
      } else if (entry.isFile()) {
        const ext = path.extname(name).toLowerCase()
        const kind = classifyExt(ext)
        if (!kind) continue
        let st
        try {
          st = fs.statSync(fullPath)
        } catch {
          continue
        }
        if (st.size === 0) continue
        const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/')
        results.push({
          id: crypto.createHash('sha1').update(fullPath.toLowerCase()).digest('hex').slice(0, 16),
          name,
          ext,
          kind,
          absPath: fullPath,
          relPath,
          folder: path.dirname(relPath) === '.' ? '' : path.dirname(relPath),
          size: st.size,
          mtimeMs: Math.round(st.mtimeMs),
          source,
          sourceLabel,
          workspaceId,
          canThumb: kind === 'image' || kind === 'video'
        })
      }
    }
  }

  return results
}

function getOrcaScratchDir() {
  const home = os.homedir()
  if (IS_WIN) {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
    return path.join(appData, 'orca', 'chat-scratch')
  }
  if (IS_MAC) {
    return path.join(home, 'Library', 'Application Support', 'orca', 'chat-scratch')
  }
  const xdg = process.env.XDG_CONFIG_HOME || path.join(home, '.config')
  return path.join(xdg, 'orca', 'chat-scratch')
}

function scanAiTempDirs() {
  const home = os.homedir()
  const items = []

  const brainRoots = [
    { dir: path.join(home, '.gemini', 'antigravity-cli', 'brain'), label: 'AGY Scratch', limitDirs: 20 },
    { dir: path.join(home, '.gemini', 'antigravity', 'brain'), label: 'AGY Brain', limitDirs: 15 },
    { dir: getOrcaScratchDir(), label: 'Orca Scratch', limitDirs: 15 }
  ]

  for (const root of brainRoots) {
    if (!fs.existsSync(root.dir)) continue
    let subdirs = []
    try {
      subdirs = fs.readdirSync(root.dir, { withFileTypes: true })
        .filter(e => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'tempmediaStorage')
        .map(e => {
          const full = path.join(root.dir, e.name)
          try {
            return { name: e.name, full, mtimeMs: fs.statSync(full).mtimeMs }
          } catch {
            return null
          }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, root.limitDirs)
    } catch {
      continue
    }

    for (const sub of subdirs) {
      const found = scanDirectory(sub.full, {
        source: 'ai',
        sourceLabel: `${root.label} · ${sub.name.slice(0, 8)}`,
        workspaceId: null,
        maxDepth: 3,
        maxVisited: 250,
        maxFiles: 40,
        skipUserUploaded: true
      })
      items.push(...found)
    }
  }

  return items
}

async function resizeViaWindowsDotNet(absPath, outPath, maxWidth) {
  const psScript = [
    'Add-Type -AssemblyName System.Drawing;',
    '$src = $env:ORCA_AG_SRC; $dst = $env:ORCA_AG_DST; $mw = [int]$env:ORCA_AG_W;',
    '$img = [System.Drawing.Image]::FromFile($src);',
    'try {',
    '  $scale = [Math]::Min(1.0, $mw / [double]$img.Width);',
    '  $nw = [Math]::Max(1, [int][Math]::Round($img.Width * $scale));',
    '  $nh = [Math]::Max(1, [int][Math]::Round($img.Height * $scale));',
    '  $bmp = New-Object System.Drawing.Bitmap($nw, $nh);',
    '  try {',
    '    $g = [System.Drawing.Graphics]::FromImage($bmp);',
    '    $g.Clear([System.Drawing.Color]::White);',
    '    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic;',
    '    $g.DrawImage($img, 0, 0, $nw, $nh);',
    '    $g.Dispose();',
    '    $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" };',
    '    $ep = New-Object System.Drawing.Imaging.EncoderParameters(1);',
    '    $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]82);',
    '    $bmp.Save($dst, $codec, $ep);',
    '  } finally { $bmp.Dispose(); }',
    '} finally { $img.Dispose(); }'
  ].join(' ')
  await runExecFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    { env: { ORCA_AG_SRC: absPath, ORCA_AG_DST: outPath, ORCA_AG_W: String(maxWidth) } }
  )
}

async function generateThumbDataUrl(absPath, maxWidth = 420) {
  if (!absPath || typeof absPath !== 'string' || !fs.existsSync(absPath)) {
    return { ok: false, error: 'file_not_found' }
  }
  const st = fs.statSync(absPath)
  if (!st.isFile()) return { ok: false, error: 'not_a_file' }

  const ext = path.extname(absPath).toLowerCase()
  const clampedWidth = Math.max(120, Math.min(1600, Number(maxWidth) || 420))

  // Direct SVG
  if (ext === '.svg') {
    if (st.size > MAX_SVG_BYTES) return { ok: false, error: 'svg_too_large' }
    const b64 = fs.readFileSync(absPath).toString('base64')
    return { ok: true, dataUrl: `data:image/svg+xml;base64,${b64}` }
  }

  // Small raster image: instant return, zero subprocess cost
  if (DIRECT_RASTER_EXTS.has(ext) && st.size <= MAX_DIRECT_BYTES) {
    const mime = MIME_BY_EXT[ext] || 'image/png'
    const b64 = fs.readFileSync(absPath).toString('base64')
    return { ok: true, dataUrl: `data:${mime};base64,${b64}` }
  }

  // Larger image or video: resize & cache to JPEG
  fs.mkdirSync(THUMB_CACHE_DIR, { recursive: true })
  const key = crypto
    .createHash('sha1')
    .update(`${absPath.toLowerCase()}|${Math.round(st.mtimeMs)}|${st.size}|${clampedWidth}`)
    .digest('hex')
  const outPath = path.join(THUMB_CACHE_DIR, `${key}.jpg`)

  const hit = readCachedJpeg(outPath)
  if (hit) return hit

  return withResizeSlot(async () => {
    const hit2 = readCachedJpeg(outPath)
    if (hit2) return hit2

    const q = clampedWidth > 800 ? '3' : '5'
    const ffmpeg = findFfmpeg()

    // 1. Try ffmpeg (fast for both images & videos)
    if (FFMPEG_IMAGE_EXTS.has(ext)) {
      try {
        await runExecFile(ffmpeg, [
          '-y', '-v', 'error',
          '-i', absPath,
          '-frames:v', '1',
          '-vf', `scale='min(${clampedWidth},iw)':-2`,
          '-q:v', q,
          outPath
        ])
        const res = readCachedJpeg(outPath)
        if (res) return res
      } catch {}
    } else if (VIDEO_EXTS.has(ext)) {
      try {
        await runExecFile(ffmpeg, [
          '-y', '-v', 'error',
          '-ss', '0.5',
          '-i', absPath,
          '-frames:v', '1',
          '-vf', `scale='min(${clampedWidth},iw)':-2`,
          '-q:v', '5',
          outPath
        ])
        let res = readCachedJpeg(outPath)
        if (!res) {
          await runExecFile(ffmpeg, [
            '-y', '-v', 'error',
            '-i', absPath,
            '-frames:v', '1',
            '-vf', `scale='min(${clampedWidth},iw)':-2`,
            '-q:v', '5',
            outPath
          ])
          res = readCachedJpeg(outPath)
        }
        if (res) return res
      } catch (e) {
        return { ok: false, error: `video_thumb_failed: ${e.message}` }
      }
    }

    // 2. OS built-in zero-dependency fallbacks
    if (IS_WIN && DOTNET_IMAGE_EXTS.has(ext)) {
      try {
        await resizeViaWindowsDotNet(absPath, outPath, clampedWidth)
        const res = readCachedJpeg(outPath)
        if (res) return res
      } catch {}
    } else if (IS_MAC && FFMPEG_IMAGE_EXTS.has(ext)) {
      try {
        await runExecFile('sips', ['-Z', String(clampedWidth), '-s', 'format', 'jpeg', '-s', 'formatOptions', '82', absPath, '--out', outPath])
        const res = readCachedJpeg(outPath)
        if (res) return res
      } catch {}
    }

    // 3. Python PIL fallback (also supports .psd / .webp / .ico)
    try {
      const pyCode = [
        'import sys',
        'from PIL import Image',
        'src, dst, mw = sys.argv[1], sys.argv[2], int(sys.argv[3])',
        'im = Image.open(src)',
        'im.thumbnail((mw, mw * 2))',
        'if im.mode not in ("RGB", "L"):',
        '    bg = Image.new("RGB", im.size, (255, 255, 255))',
        '    im = im.convert("RGBA")',
        '    bg.paste(im, mask=im.split()[3])',
        '    im = bg',
        'im.save(dst, "JPEG", quality=82, optimize=True)'
      ].join('\n')
      await runExecFile(IS_WIN ? 'python' : 'python3', ['-c', pyCode, absPath, outPath, String(clampedWidth)])
      const res = readCachedJpeg(outPath)
      if (res) return res
    } catch {}

    return { ok: false, error: 'thumb_unavailable' }
  })
}

function openExternalPath(absPath) {
  if (IS_WIN) {
    const child = spawn('cmd.exe', ['/c', 'start', '', absPath], { detached: true, stdio: 'ignore', windowsHide: true })
    child.unref()
  } else if (IS_MAC) {
    const child = spawn('open', [absPath], { detached: true, stdio: 'ignore' })
    child.unref()
  } else {
    const child = spawn('xdg-open', [absPath], { detached: true, stdio: 'ignore' })
    child.unref()
  }
}

function revealInFileManager(absPath) {
  if (IS_WIN) {
    const child = spawn('explorer.exe', [`/select,${absPath}`], { detached: true, stdio: 'ignore', windowsHide: false })
    child.unref()
  } else if (IS_MAC) {
    const child = spawn('open', ['-R', absPath], { detached: true, stdio: 'ignore' })
    child.unref()
  } else {
    const child = spawn('xdg-open', [path.dirname(absPath)], { detached: true, stdio: 'ignore' })
    child.unref()
  }
}

export default function activate(orca) {
  let refreshTimer = null

  function schedulePanelRefresh(reason) {
    if (refreshTimer) clearTimeout(refreshTimer)
    refreshTimer = setTimeout(() => {
      refreshTimer = null
      try {
        orca.panels.post('assets.changed', { reason, at: Date.now() })
      } catch {}
    }, 350)
  }

  async function getLocalWorkspaces() {
    const [ctx, listRes] = await Promise.all([
      orca.host.call('workspace.readContext').catch(() => null),
      orca.host.call('workspace.list', { includeStatus: false }).catch(() => ({ workspaces: [] }))
    ])
    const all = (listRes?.workspaces || []).filter(w => {
      if (!w || !w.path) return false
      const isLocal = !w.hostId || w.hostId === 'local'
      return isLocal && fs.existsSync(w.path)
    })
    return {
      focusedId: ctx?.workspaceId || null,
      focusedName: ctx?.displayName || null,
      workspaces: all.map(w => ({
        id: w.id,
        name: w.project ? `${w.project} / ${w.name}` : w.name,
        shortName: w.name,
        path: w.path,
        kind: w.kind
      }))
    }
  }

  orca.panels.handle('assets.list', async (input) => {
    const req = (input && typeof input === 'object') ? input : {}
    const scope = req.scope || 'all'
    const wsInfo = await getLocalWorkspaces()
    const requestedWsId = req.workspaceId || wsInfo.focusedId
    const activeWs = wsInfo.workspaces.find(w => w.id === requestedWsId) || wsInfo.workspaces[0] || null

    const allItems = []
    if ((scope === 'all' || scope === 'workspace') && activeWs) {
      const wsItems = scanDirectory(activeWs.path, {
        source: 'workspace',
        sourceLabel: activeWs.shortName || activeWs.name,
        workspaceId: activeWs.id,
        maxDepth: 5,
        maxVisited: 3000,
        maxFiles: 300
      })
      allItems.push(...wsItems)
    }

    if (scope === 'all' || scope === 'ai') {
      const aiItems = scanAiTempDirs()
      allItems.push(...aiItems)
    }

    const seen = new Set()
    const deduped = []
    for (const item of allItems) {
      const k = item.absPath.toLowerCase()
      if (seen.has(k)) continue
      seen.add(k)
      deduped.push(item)
    }
    deduped.sort((a, b) => b.mtimeMs - a.mtimeMs)

    return {
      focusedWorkspaceId: wsInfo.focusedId,
      activeWorkspace: activeWs,
      workspaces: wsInfo.workspaces,
      items: deduped.slice(0, 240),
      scannedAt: Date.now()
    }
  })

  orca.panels.handle('assets.thumb', async (input) => {
    const req = (input && typeof input === 'object') ? input : {}
    return generateThumbDataUrl(req.absPath, req.maxWidth || 420)
  })

  orca.panels.handle('assets.openInOrca', async (input) => {
    const req = (input && typeof input === 'object') ? input : {}
    if (!req.workspaceId || !req.relPath) {
      return { ok: false, error: 'missing_workspace_or_path' }
    }
    try {
      await orca.host.call('editor.open', { workspaceId: req.workspaceId, path: req.relPath })
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e?.message || 'open_failed' }
    }
  })

  orca.panels.handle('assets.openExternal', async (input) => {
    const req = (input && typeof input === 'object') ? input : {}
    const absPath = req.absPath
    if (!absPath || typeof absPath !== 'string' || !fs.existsSync(absPath)) {
      return { ok: false, error: 'file_not_found' }
    }
    openExternalPath(absPath)
    return { ok: true }
  })

  orca.panels.handle('assets.revealInExplorer', async (input) => {
    const req = (input && typeof input === 'object') ? input : {}
    const absPath = req.absPath
    if (!absPath || typeof absPath !== 'string' || !fs.existsSync(absPath)) {
      return { ok: false, error: 'file_not_found' }
    }
    revealInFileManager(absPath)
    return { ok: true }
  })

  orca.events.on('workspace.changed', () => schedulePanelRefresh('workspace.changed'))
  orca.events.on('workspace.created', () => schedulePanelRefresh('workspace.created'))
  orca.events.on('workspace.removed', () => schedulePanelRefresh('workspace.removed'))
  orca.events.on('agent.status.changed', (ev) => {
    if (!ev || ev.state === 'done' || ev.state === 'waiting') {
      schedulePanelRefresh('agent.done')
    }
  })

  orca.log(`Assets Gallery worker started (${process.platform})`)
}
