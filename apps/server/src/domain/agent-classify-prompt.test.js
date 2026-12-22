import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { buildBatchUserPrompt, buildSingleUserPrompt } from './agent-classify-prompt.js'

describe('agent classify prompt', () => {
    test('单条 user 是 JSON：空样本省略，有词表只留 3 条，失效标题丢掉', () => {
        const raw = buildSingleUserPrompt({
            item: { id: 'item_1', title: '杭州西湖', intro: '' },
            contextFolderId: 'folder_current',
            contextFolderTitle: '默认收藏夹',
            eligibleFolders: [
                {
                    folderId: 'folder_empty',
                    folderTitle: '瑜伽',
                    attr: 1,
                    isKeyFolder: false,
                    includeTopics: '',
                    sampleTitles: []
                },
                {
                    folderId: 'folder_key',
                    folderTitle: '前端',
                    attr: 1,
                    isKeyFolder: true,
                    includeTopics: '前端, 工程化',
                    sampleTitles: ['a', 'b', 'c', 'd', '已失效视频', 'e']
                },
                {
                    folderId: 'folder_default',
                    folderTitle: '默认收藏夹',
                    attr: 0,
                    isKeyFolder: false,
                    includeTopics: '',
                    sampleTitles: ['不该出现']
                }
            ]
        })

        const payload = JSON.parse(raw)
        assert.equal(payload.item.intro, undefined)
        assert.equal(payload.folders.find((folder) => folder.id === 'folder_empty').samples, undefined)
        assert.deepEqual(payload.folders.find((folder) => folder.id === 'folder_key').samples, ['a', 'b', 'c'])
        assert.equal(payload.folders.find((folder) => folder.id === 'folder_key').includeTopics, '前端, 工程化')
        assert.equal(payload.folders.some((folder) => folder.id === 'folder_default'), false)
    })

    test('批量目录只保留本批 allowed 的夹', () => {
        const raw = buildBatchUserPrompt({
            items: [{ id: 'item_1', title: '火锅', intro: '成都' }],
            contextFolderId: 'folder_current',
            contextFolderTitle: '默认收藏夹',
            catalog: [
                { folderId: 'folder_food', folderTitle: '吃吃吃', attr: 1, isKeyFolder: false, includeTopics: '', sampleTitles: ['火锅探店'] },
                { folderId: 'folder_other', folderTitle: '游戏', attr: 1, isKeyFolder: false, includeTopics: '', sampleTitles: ['LOL'] },
                { folderId: 'folder_default', folderTitle: '默认收藏夹', attr: 0, isKeyFolder: false, includeTopics: '', sampleTitles: [] }
            ],
            perItemAllowedIds: new Map([['item_1', ['folder_food']]])
        })

        const payload = JSON.parse(raw)
        assert.deepEqual(payload.folders.map((folder) => folder.id), ['folder_food'])
        assert.deepEqual(payload.folders[0].samples, ['火锅探店'])
        assert.equal(payload.items[0].intro, '成都')
        assert.deepEqual(payload.items[0].allowedFolderIds, ['folder_food'])
    })
})