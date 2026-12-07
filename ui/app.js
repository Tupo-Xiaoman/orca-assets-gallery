const I18N = {
  zh: {
    scopeAll: '全部',
    scopeWs: '当前项目',
    scopeAi: 'AI 临时产出',
    kindAll: '全部',
    kindImage: '图片',
    kindDoc: 'PPT/文档',
    kindVideo: '视频',
    kindWeb: '网页',
    searchPh: '搜文件名或目录（如 slide / chart / pptx）...',
    emptyTitle: '没有匹配的素材',
    emptySub: '换个筛选条件，或点右上角刷新重新扫描',
    openOrca: '在 Orca 打开',
    openExt: '系统打开',
    reveal: '文件夹定位',
    copyPath: '复制路径',
    badgeAi: 'AI 临时',
    badgeWs: '项目',
    rootFolder: '根目录',
    noWs: '未检测到本地工作区',
    wsTitle: '选择扫描的工作区',
    viewTitle: '切换网格/列表视图',
    refreshTitle: '重新扫描',
    prevTitle: '上一张 (←)',
    nextTitle: '下一张 (→)',
    closeTitle: '关闭 (Esc)',
    count: n => `${n} 项`,
    justNow: '刚刚',
    minAgo: n => `${n} 分钟前`,
    hrAgo: n => `${n} 小时前`,
    docHint: ext => `${ext} 文件 — 点下方「在 Orca 打开」或「系统打开」即可查看`,
    toastOpenedOrca: '已在 Orca 打开',
    toastOpenFailed: '打开失败，改用系统打开试试',
    toastOpenedExt: '已用系统默认程序打开',
    toastRevealed: '已在文件管理器定位',
    toastCopied: '已复制完整路径',
    toastCopyFailed: '复制失败，请手动选中路径',
    toastScanErr: msg => `扫描失败：${msg}`
  },
  en: {
    scopeAll: 'All',
    scopeWs: 'Workspace',
    scopeAi: 'AI Scratch',
    kindAll: 'All',
    kindImage: 'Images',
    kindDoc: 'Docs',
    kindVideo: 'Videos',
    kindWeb: 'Web',
    searchPh: 'Search filename or folder (e.g. slide / chart / pptx)...',
    emptyTitle: 'No matching assets',
    emptySub: 'Try another filter or click refresh to rescan',
    openOrca: 'Open in Orca',
    openExt: 'Open Externally',
    reveal: 'Reveal Folder',
    copyPath: 'Copy Path',
    badgeAi: 'AI Scratch',
    badgeWs: 'Project',
    rootFolder: 'Root',
    noWs: 'No local workspace detected',
    wsTitle: 'Select workspace to scan',
    viewTitle: 'Toggle grid / list view',
    refreshTitle: 'Rescan assets',
    prevTitle: 'Previous (←)',
    nextTitle: 'Next (→)',
    closeTitle: 'Close (Esc)',
    count: n => `${n} items`,
    justNow: 'Just now',
    minAgo: n => `${n}m ago`,
    hrAgo: n => `${n}h ago`,
    docHint: ext => `${ext} file — click "Open in Orca" or "Open Externally" below`,
    toastOpenedOrca: 'Opened in Orca',
    toastOpenFailed: 'Failed to open in Orca; try Open Externally',
    toastOpenedExt: 'Opened with system app',
    toastRevealed: 'Revealed in file manager',
    toastCopied: 'Copied full path',
    toastCopyFailed: 'Copy failed — select the path manually',
    toastScanErr: msg => `Scan failed: ${msg}`
  }
}

const lang = String(window.orca?.locale || navigator.language || 'en').toLowerCase().startsWith('zh') ? 'zh' : 'en'
const t = I18N[lang]
document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'

const state = {
  scope: 'all',
  kind: 'all',
  query: '',
  listView: false,
  selectedWorkspaceId: null,
  workspaces: [],
  items: [],
  filtered: [],
  modalIndex: -1,
  thumbCache: new Map(),
  thumbPending: new Set()
}

const el = {
  wsSelect: document.getElementById('wsSelect'),
  viewToggle: document.getElementById('viewToggle'),
  refreshBtn: document.getElementById('refreshBtn'),
  countBadge: document.getElementById('countBadge'),
  searchInput: document.getElementById('searchInput'),
  grid: document.getElementById('grid'),
  emptyState: document.getElementById('emptyState'),
  modal: document.getElementById('modal'),
  modalBackdrop: document.getElementById('modalBackdrop'),
  modalTitle: document.getElementById('modalTitle'),
  modalMeta: document.getElementById('modalMeta'),
  modalImg: document.getElementById('modalImg'),
  modalPlaceholder: document.getElementById('modalPlaceholder'),
  modalPath: document.getElementById('modalPath'),
  prevBtn: document.getElementById('prevBtn'),
  nextBtn: document.getElementById('nextBtn'),
  closeBtn: document.getElementById('closeBtn'),
  btnOpenOrca: document.getElementById('btnOpenOrca'),
  btnOpenExt: document.getElementById('btnOpenExt'),
  btnReveal: document.getElementById('btnReveal'),
  btnCopy: document.getElementById('btnCopy'),
  toast: document.getElementById('toast')
}

function applyStaticI18n() {
  document.querySelectorAll('[data-i18n]').forEach(node => {
    const key = node.dataset.i18n
    if (typeof t[key] === 'string') node.textContent = t[key]
  })
  el.searchInput.placeholder = t.searchPh
  el.wsSelect.title = t.wsTitle
  el.viewToggle.title = t.viewTitle
  el.refreshBtn.title = t.refreshTitle
  el.prevBtn.title = t.prevTitle
  el.nextBtn.title = t.nextTitle
  el.closeBtn.title = t.closeTitle
}

let toastTimer = null
function showToast(msg) {
  el.toast.textContent = msg
  el.toast.hidden = false
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { el.toast.hidden = true }, 1800)
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatTime(ms) {
  const diff = Date.now() - ms
  const min = Math.floor(diff / 60000)
  if (min < 1) return t.justNow
  if (min < 60) return t.minAgo(min)
  const hr = Math.floor(min / 60)
  if (hr < 24) return t.hrAgo(hr)
  const d = new Date(ms)
  const pad = n => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const thumbObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue
    const wrap = entry.target
    thumbObserver.unobserve(wrap)
    const absPath = wrap.dataset.path
    if (absPath) loadCardThumb(wrap, absPath)
  }
}, { rootMargin: '160px' })

async function loadCardThumb(wrap, absPath) {
  const cacheKey = `${absPath}|420`
  const cached = state.thumbCache.get(cacheKey)
  if (cached) {
    applyThumb(wrap, cached)
    return
  }
  if (state.thumbPending.has(cacheKey)) return
  state.thumbPending.add(cacheKey)
  try {
    const res = await window.orca.plugin.request('assets.thumb', { absPath, maxWidth: 420 })
    if (res && res.ok && res.dataUrl) {
      state.thumbCache.set(cacheKey, res.dataUrl)
      applyThumb(wrap, res.dataUrl)
    }
  } catch {
    // Keep extension fallback badge
  } finally {
    state.thumbPending.delete(cacheKey)
  }
}

function applyThumb(wrap, dataUrl) {
  const img = document.createElement('img')
  img.src = dataUrl
  img.alt = ''
  img.loading = 'lazy'
  const fb = wrap.querySelector('.thumb-fallback')
  if (fb) fb.remove()
  wrap.appendChild(img)
}

function applyFilter() {
  const q = state.query.trim().toLowerCase()
  state.filtered = state.items.filter(item => {
    if (state.kind !== 'all' && item.kind !== state.kind) return false
    if (q) {
      const hay = `${item.name} ${item.folder} ${item.sourceLabel} ${item.ext}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
  renderGrid()
}

function renderGrid() {
  el.countBadge.textContent = t.count(state.filtered.length)
  el.grid.classList.toggle('list-view', state.listView)
  el.grid.innerHTML = ''

  if (state.filtered.length === 0) {
    el.emptyState.hidden = false
    return
  }
  el.emptyState.hidden = true

  const frag = document.createDocumentFragment()
  state.filtered.forEach((item, idx) => {
    const card = document.createElement('div')
    card.className = 'card'
    card.title = item.absPath
    card.addEventListener('click', () => openModal(idx))

    const thumbWrap = document.createElement('div')
    thumbWrap.className = 'thumb-wrap'
    thumbWrap.dataset.path = item.absPath

    const badge = document.createElement('span')
    badge.className = `src-badge ${item.source === 'ai' ? 'ai' : ''}`
    badge.textContent = item.source === 'ai' ? t.badgeAi : t.badgeWs
    thumbWrap.appendChild(badge)

    const fallback = document.createElement('div')
    fallback.className = 'thumb-fallback'
    fallback.textContent = item.ext.replace('.', '') || item.kind
    thumbWrap.appendChild(fallback)

    if (item.canThumb) {
      const cached = state.thumbCache.get(`${item.absPath}|420`)
      if (cached) applyThumb(thumbWrap, cached)
      else thumbObserver.observe(thumbWrap)
    }

    const body = document.createElement('div')
    body.className = 'card-body'

    const nameEl = document.createElement('div')
    nameEl.className = 'card-name'
    nameEl.textContent = item.name

    const subEl = document.createElement('div')
    subEl.className = 'card-sub'
    const folderPart = item.source === 'ai' ? item.sourceLabel : (item.folder || t.rootFolder)
    subEl.textContent = `${formatTime(item.mtimeMs)} · ${formatSize(item.size)} · ${folderPart}`

    body.appendChild(nameEl)
    body.appendChild(subEl)
    card.appendChild(thumbWrap)
    card.appendChild(body)
    frag.appendChild(card)
  })
  el.grid.appendChild(frag)
}

async function openModal(index) {
  if (index < 0 || index >= state.filtered.length) return
  state.modalIndex = index
  const item = state.filtered[index]

  el.modal.hidden = false
  el.modalTitle.textContent = item.name
  el.modalMeta.textContent = `${item.source === 'ai' ? item.sourceLabel : t.scopeWs} · ${formatSize(item.size)} · ${formatTime(item.mtimeMs)}`
  el.modalPath.textContent = item.absPath
  el.prevBtn.disabled = index <= 0
  el.nextBtn.disabled = index >= state.filtered.length - 1
  el.btnOpenOrca.hidden = !(item.source === 'workspace' && item.workspaceId)

  el.modalImg.classList.remove('zoomed')
  if (item.canThumb) {
    el.modalImg.hidden = false
    el.modalPlaceholder.hidden = true
    const small = state.thumbCache.get(`${item.absPath}|420`)
    const large = state.thumbCache.get(`${item.absPath}|1400`)
    el.modalImg.src = large || small || ''
    if (!large) {
      try {
        const res = await window.orca.plugin.request('assets.thumb', { absPath: item.absPath, maxWidth: 1400 })
        if (state.modalIndex === index && res && res.ok && res.dataUrl) {
          state.thumbCache.set(`${item.absPath}|1400`, res.dataUrl)
          el.modalImg.src = res.dataUrl
        }
      } catch {}
    }
  } else {
    el.modalImg.hidden = true
    el.modalPlaceholder.hidden = false
    el.modalPlaceholder.textContent = t.docHint(item.ext.toUpperCase())
  }
}

function closeModal() {
  el.modal.hidden = true
  state.modalIndex = -1
}

async function refresh(followFocused = false) {
  el.refreshBtn.classList.add('spinning')
  try {
    const res = await window.orca.plugin.request('assets.list', {
      scope: state.scope,
      workspaceId: followFocused ? null : state.selectedWorkspaceId
    })
    state.workspaces = res.workspaces || []
    state.selectedWorkspaceId = res.activeWorkspace?.id || null
    state.items = res.items || []
    renderWorkspaceSelect()
    applyFilter()
  } catch (err) {
    showToast(t.toastScanErr(err?.message || 'unknown'))
  } finally {
    el.refreshBtn.classList.remove('spinning')
  }
}

function renderWorkspaceSelect() {
  el.wsSelect.innerHTML = ''
  if (state.workspaces.length === 0) {
    const opt = document.createElement('option')
    opt.value = ''
    opt.textContent = t.noWs
    el.wsSelect.appendChild(opt)
    return
  }
  for (const ws of state.workspaces) {
    const opt = document.createElement('option')
    opt.value = ws.id
    opt.textContent = ws.name
    if (ws.id === state.selectedWorkspaceId) opt.selected = true
    el.wsSelect.appendChild(opt)
  }
}

el.wsSelect.addEventListener('change', () => {
  state.selectedWorkspaceId = el.wsSelect.value || null
  refresh(false)
})

el.refreshBtn.addEventListener('click', () => refresh(false))

el.viewToggle.addEventListener('click', () => {
  state.listView = !state.listView
  el.viewToggle.textContent = state.listView ? '☰' : '⊞'
  renderGrid()
})

document.querySelectorAll('.scope-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    state.scope = btn.dataset.scope
    document.querySelectorAll('.scope-tab').forEach(b => b.setAttribute('aria-selected', String(b === btn)))
    refresh(false)
  })
})

document.querySelectorAll('.pill').forEach(btn => {
  btn.addEventListener('click', () => {
    state.kind = btn.dataset.kind
    document.querySelectorAll('.pill').forEach(b => b.setAttribute('aria-pressed', String(b === btn)))
    applyFilter()
  })
})

el.searchInput.addEventListener('input', () => {
  state.query = el.searchInput.value
  applyFilter()
})

el.modalBackdrop.addEventListener('click', closeModal)
el.closeBtn.addEventListener('click', closeModal)
el.prevBtn.addEventListener('click', () => openModal(state.modalIndex - 1))
el.nextBtn.addEventListener('click', () => openModal(state.modalIndex + 1))
el.modalImg.addEventListener('click', () => el.modalImg.classList.toggle('zoomed'))

el.btnOpenOrca.addEventListener('click', async () => {
  const item = state.filtered[state.modalIndex]
  if (!item) return
  const res = await window.orca.plugin.request('assets.openInOrca', {
    workspaceId: item.workspaceId,
    relPath: item.relPath
  })
  if (res?.ok) {
    closeModal()
    showToast(t.toastOpenedOrca)
  } else {
    showToast(t.toastOpenFailed)
  }
})

el.btnOpenExt.addEventListener('click', async () => {
  const item = state.filtered[state.modalIndex]
  if (!item) return
  const res = await window.orca.plugin.request('assets.openExternal', { absPath: item.absPath })
  if (res?.ok) showToast(t.toastOpenedExt)
})

el.btnReveal.addEventListener('click', async () => {
  const item = state.filtered[state.modalIndex]
  if (!item) return
  const res = await window.orca.plugin.request('assets.revealInExplorer', { absPath: item.absPath })
  if (res?.ok) showToast(t.toastRevealed)
})

el.btnCopy.addEventListener('click', async () => {
  const item = state.filtered[state.modalIndex]
  if (!item) return
  try {
    await navigator.clipboard.writeText(item.absPath)
    showToast(t.toastCopied)
  } catch {
    showToast(t.toastCopyFailed)
  }
})

window.addEventListener('keydown', (e) => {
  if (el.modal.hidden) return
  if (e.key === 'Escape') closeModal()
  else if (e.key === 'ArrowLeft') openModal(state.modalIndex - 1)
  else if (e.key === 'ArrowRight') openModal(state.modalIndex + 1)
})

if (window.orca?.plugin?.on) {
  window.orca.plugin.on('assets.changed', (payload) => {
    const follow = payload?.reason === 'workspace.changed'
    refresh(follow)
  })
}

applyStaticI18n()
refresh(true)
