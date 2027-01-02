import { app, BrowserWindow, Menu, ipcMain, screen, type Rectangle } from 'electron'
import { join } from 'node:path'
import { addCharacter, cachedCharacters, cancelLogin, characterMarketRegion, hasStoredCharacters, hubDepth, itemHistory, itemMarket, listCharacters, listIndustry, loadColonies, loadKillmailFeed, loadKillmailTops, loadKillmails, locationSellBook, openZkillKill, quoteAppraisal, quoteIndustry, removeCharacter, reorderCharacters, resolveAppraisalLines, searchMarketTypes, skillDescription, systemDepth } from './eve'
import type { ParsedAppraisalLine } from '../shared/appraisal'
import type { AppraisalItem } from '../renderer/src/types'
import { MIN_WINDOW_HEIGHT, MIN_WINDOW_WIDTH, readStore, writeStore, type WindowState } from './store'
import { checkForUpdates, currentUpdate, installUpdate, startUpdates } from './update'

Menu.setApplicationMenu(null)

function defaultWindow(): WindowState {
  return { width: 1440, height: 900, maximized: false }
}

function windowOnScreen(state: WindowState): WindowState {
  if (state.x == null || state.y == null) return state
  const bounds = { x: state.x, y: state.y, width: state.width, height: state.height }
  const visible = screen.getAllDisplays().some((display) => intersects(display.workArea, bounds))
  if (!visible) return { width: state.width, height: state.height, maximized: state.maximized }
  return state
}

function intersects(area: Rectangle, bounds: Rectangle): boolean {
  return bounds.x < area.x + area.width - 80 && bounds.x + bounds.width > area.x + 80 && bounds.y < area.y + area.height - 80 && bounds.y + 40 > area.y
}

function rememberWindow(win: BrowserWindow): void {
  const bounds = win.getNormalBounds()
  const store = readStore()
  store.window = {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    maximized: win.isMaximized()
  }
  writeStore(store)
}

function appIconPath(): string {
  return join(__dirname, '../../resources/icon.png')
}

function createWindow(): void {
  const state = windowOnScreen(readStore().window ?? defaultWindow())
  const win = new BrowserWindow({
    ...(state.x != null && state.y != null ? { x: state.x, y: state.y } : {}),
    width: state.width,
    height: state.height,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    show: false,
    frame: false,
    backgroundColor: '#07090d',
    title: 'capsuleerOS',
    icon: appIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // La UniWiki incrustada usa este invitado para poder volver atrás.
      webviewTag: true
    }
  })

  win.on('close', () => rememberWindow(win))

  win.on('ready-to-show', () => {
    if (state.maximized) win.maximize()
    win.show()
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function bindWindow(channel: string, action: (win: BrowserWindow) => void): void {
  ipcMain.on(channel, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) action(win)
  })
}

bindWindow('window:minimize', (win) => win.minimize())
bindWindow('window:toggle-maximize', (win) => {
  if (win.isMaximized()) win.unmaximize()
  else win.maximize()
})
bindWindow('window:close', (win) => win.close())

ipcMain.handle('sso:has', () => hasStoredCharacters())
ipcMain.handle('sso:cached', () => cachedCharacters())
ipcMain.handle('sso:list', () => listCharacters())
ipcMain.handle('sso:add', () => addCharacter())
ipcMain.handle('sso:cancel', () => {
  cancelLogin()
})
ipcMain.handle('sso:remove', (_event, id: string) => {
  removeCharacter(id)
})
ipcMain.handle('sso:reorder', (_event, ids: string[]) => {
  reorderCharacters(ids)
})
ipcMain.handle('market:search', (_event, query: string) => searchMarketTypes(query))
ipcMain.handle('market:region', (_event, characterId: number) => characterMarketRegion(characterId))
ipcMain.handle('market:orders', (_event, characterId: number, regionId: number, typeId: number) =>
  itemMarket(characterId, regionId, typeId)
)
ipcMain.handle('market:location-sells', (_event, characterId: number, orderId: string) =>
  locationSellBook(characterId, orderId)
)
ipcMain.handle('market:history', (_event, regionId: number, typeId: number) => itemHistory(regionId, typeId))
ipcMain.handle('skills:description', (_event, typeId: number) => skillDescription(typeId))
ipcMain.handle('kills:board', (_event, characterId: number) => loadKillmails(characterId))
ipcMain.handle(
  'kills:feed',
  (_event, characterId: number, kind: 'character' | 'corporation' | 'alliance', side: 'all' | 'kills' | 'losses', period: 'allTime' | 'days30' | 'month' | 'year') =>
    loadKillmailFeed(characterId, kind, side, period)
)
ipcMain.handle(
  'kills:tops',
  (event, characterId: number, kind: 'character' | 'corporation' | 'alliance', side: 'all' | 'kills' | 'losses', period: 'allTime' | 'days30' | 'month' | 'year', token: number) =>
    loadKillmailTops(characterId, kind, side, period, (tops) => {
      if (!event.sender.isDestroyed()) event.sender.send('kills:tops-progress', { token, ...tops })
    })
)
ipcMain.handle('kills:open', (_event, killId: number) => openZkillKill(killId))
ipcMain.handle('appraisal:resolve', (_event, lines: ParsedAppraisalLine[]) => resolveAppraisalLines(lines))
ipcMain.handle('appraisal:quote', (_event, characterId: number, hubId: string, items: AppraisalItem[]) =>
  quoteAppraisal(characterId, hubId, items)
)
ipcMain.handle('planets:colonies', (_event, characterId: number) => loadColonies(characterId))
ipcMain.handle('industry:list', (_event, characterId: number) => listIndustry(characterId))
ipcMain.handle('industry:quote', (_event, characterId: number, typeId: number, systemId: number, me: number | null, hubId: string) =>
  quoteIndustry(characterId, typeId, systemId, me, hubId)
)
ipcMain.handle(
  'industry:depth',
  (_event, typeId: number, hubId: string, system?: { regionId: number; systemId: number }, characterId?: number) =>
    system ? systemDepth(characterId ?? 0, typeId, system.systemId, system.regionId) : hubDepth(typeId, hubId)
)
ipcMain.handle('update:state', () => currentUpdate())
ipcMain.handle('update:version', () => app.getVersion())
ipcMain.handle('update:check', () => {
  checkForUpdates()
})
ipcMain.handle('update:install', () => {
  installUpdate()
})

const primary = !app.isPackaged || app.requestSingleInstanceLock()
if (!primary) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
  })

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event, webPreferences, params) => {
      delete webPreferences.preload
      webPreferences.nodeIntegration = false
      webPreferences.nodeIntegrationInSubFrames = false
      webPreferences.contextIsolation = true
      webPreferences.sandbox = true
      if (params.src && !params.src.startsWith('https://wiki.eveuniversity.org/')) event.preventDefault()
    })
  })

  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('app.capsuleeros.desktop')
    createWindow()
    startUpdates()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
