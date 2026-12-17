const probe = require('../../utils/probe')

const DIR = 'wxfile://usr/gallery'
const FILE = DIR + '/note.txt'

function fs() {
  return wx.getFileSystemManager()
}

Page(Object.assign({
  data: {
    names: [],
    log: '',
  },

  onLoad() {
    this.entries = [
      // Storage: async + sync + batch.
      ['setStorage', () => wx.setStorage({ key: 'gallery-key', data: { value: 1 } })],
      ['getStorage', () => wx.getStorage({ key: 'gallery-key' })],
      ['setStorageSync/getStorageSync', () => {
        wx.setStorageSync('gallery-sync', 'hello')
        return wx.getStorageSync('gallery-sync')
      }],
      ['removeStorage', () => wx.removeStorage({ key: 'gallery-key' })],
      ['removeStorageSync', () => wx.removeStorageSync('gallery-sync')],
      ['getStorageInfo', () => wx.getStorageInfo()],
      ['getStorageInfoSync', () => wx.getStorageInfoSync()],
      ['batchSetStorage', () => wx.batchSetStorage({
        kvList: [{ key: 'batch-a', value: 1 }, { key: 'batch-b', value: 2 }],
      })],
      ['batchGetStorage', () => wx.batchGetStorage({ keyList: ['batch-a', 'batch-b'] })],
      ['batchSetStorageSync/batchGetStorageSync', () => {
        wx.batchSetStorageSync([{ key: 'batch-c', value: 3 }])
        return wx.batchGetStorageSync(['batch-c'])
      }],
      ['clearStorage', () => wx.clearStorage()],
      ['clearStorageSync', () => wx.clearStorageSync()],

      // File system: sync write / read / append / dirs / stats / copy / rename.
      ['fs write+read (sync)', () => {
        const manager = fs()
        manager.mkdirSync(DIR, true)
        manager.writeFileSync(FILE, 'hello', 'utf8')
        return manager.readFileSync(FILE, 'utf8')
      }],
      ['fs append (sync)', () => {
        const manager = fs()
        manager.appendFileSync(FILE, '!', 'utf8')
        return manager.readFileSync(FILE, 'utf8')
      }],
      ['fs stat (sync)', () => {
        const stats = fs().statSync(FILE)
        return { size: stats.size, isFile: stats.isFile(), isDirectory: stats.isDirectory() }
      }],
      ['fs access/realdir (sync)', () => {
        const manager = fs()
        manager.accessSync(DIR)
        return manager.readdirSync(DIR)
      }],
      ['fs copy+rename (sync)', () => {
        const manager = fs()
        manager.copyFileSync(FILE, DIR + '/copy.txt')
        manager.renameSync(DIR + '/copy.txt', DIR + '/renamed.txt')
        return manager.readdirSync(DIR)
      }],
      ['fs write (async)', () => fs().writeFile({ filePath: DIR + '/async.txt', data: 'async', encoding: 'utf8' })],
      ['fs read (async)', () => fs().readFile({ filePath: DIR + '/async.txt', encoding: 'utf8' })],
      ['fs append (async)', () => fs().appendFile({
        filePath: DIR + '/async.txt',
        data: '+',
        encoding: 'utf8',
      })],
      ['fs stat (async)', async () => {
        const stats = await fs().stat({ path: DIR + '/async.txt' })
        return { size: stats.size, isFile: stats.isFile() }
      }],
      ['fs readdir (async)', () => fs().readdir({ dirPath: DIR })],
      ['fs copy+rename (async)', async () => {
        const manager = fs()
        await manager.copyFile({ srcPath: DIR + '/async.txt', destPath: DIR + '/async-copy.txt' })
        await manager.rename({ oldPath: DIR + '/async-copy.txt', newPath: DIR + '/async-renamed.txt' })
        return manager.readdir({ dirPath: DIR })
      }],
      ['fs mkdir (async)', () => fs().mkdir({ dirPath: DIR + '/nested', recursive: true })],
      ['fs access (async)', () => fs().access({ path: DIR + '/async.txt' })],

      // Files exposed as WeChat APIs.
      ['openDocument(text)', () => wx.openDocument({ filePath: FILE, showMenu: true })],
      ['saveFileToDisk(text)', () => wx.saveFileToDisk({ filePath: FILE })],
      ['fs saveFile (needs temp path)', () => fs().saveFile({ tempFilePath: FILE })],
      ['fs unlink (sync)', () => {
        fs().unlinkSync(FILE)
        return fs().readdirSync(DIR)
      }],
      ['fs unlink (async)', () => fs().unlink({ filePath: DIR + '/async.txt' })],
      ['fs rmdir recursive (async)', () => fs().rmdir({ dirPath: DIR, recursive: true })],
      ['getFileSystemManager', () => typeof wx.getFileSystemManager()],
    ]
    this.setData({ names: this.entries.map((entry) => entry[0]) })
  },
}, probe.methods))
