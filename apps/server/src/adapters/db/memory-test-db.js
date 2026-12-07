import { closeDatabase, migrateDatabase, resetDatabaseForTest } from './sqlite.js'

/** 单测用：内存库 + 全量迁移，每次调用都是干净 schema。 */
export function bootstrapMemoryDatabase() {
    resetDatabaseForTest(':memory:')
    migrateDatabase()
}

export function teardownMemoryDatabase() {
    closeDatabase()
}