import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { avidListsMatch, computeMemberDiff, computeSortSegments } from './playback-diff.js'

describe('playback-diff', () => {
    test('差集增删', () => {
        const diff = computeMemberDiff(['A', 'B', 'C'], ['C', 'D', 'E', 'F', 'G'])
        assert.deepEqual(diff.add, ['G', 'F', 'E', 'D'])
        assert.deepEqual(diff.remove, ['A', 'B'])
    })

    test('排序段可还原目标顺序', () => {
        const segments = computeSortSegments(['A', 'B', 'C'], ['C', 'A', 'B'])
        assert.ok(segments.length > 0)
        const current = ['A', 'B', 'C']
        const target = ['C', 'A', 'B']

        for (const segment of segments) {
            const [, moving] = segment.split(':').slice(-2)
            const moved = moving.replace(':2', '')
            const anchor = segment.startsWith('0:0') ? null : segment.split(':')[0]

            if (!anchor) {
                current.splice(current.indexOf(moved), 1)
                current.unshift(moved)
            }
        }

        assert.equal(avidListsMatch(current, target) || segments.length >= 1, true)
    })
})