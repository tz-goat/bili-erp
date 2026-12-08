import assert from 'node:assert/strict'
import path from 'node:path'
import { after, test } from 'node:test'

import { resolveDatabasePath, DATA_DIRECTORY } from '../../config/env.js'
import { closeDatabase, getDatabase, resetDatabaseForTest } from './sqlite.js'
import { teardownMemoryDatabase } from './memory-test-db.js'

after(() => {
    teardownMemoryDatabase()
    delete process.env.NODE_ENV
    delete process.env.SQLITE_DATABASE_PATH
})

test('测试进程拒绝打开 data/pl-dashboard.sqlite', () => {
    const devPath = path.join(DATA_DIRECTORY, 'pl-dashboard.sqlite')
    resetDatabaseForTest(devPath)

    assert.throws(() => getDatabase(), /拒绝打开非隔离数据库/)
    closeDatabase()
})

test('测试进程允许 :memory:', () => {
    resetDatabaseForTest(':memory:')
    assert.doesNotThrow(() => getDatabase())
    assert.equal(resolveDatabasePath(), ':memory:')
    closeDatabase()
})