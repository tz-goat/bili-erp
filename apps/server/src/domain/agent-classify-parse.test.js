import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { parseSingleClassifyPayload } from './agent-classify-parse.js'

describe('parseSingleClassifyPayload', () => {
    test('空对象视为缺 candidates', () => {
        assert.throws(() => parseSingleClassifyPayload('{}'), (error) => error.code === 'invalid_classify_response')
    })

    test('缺少 candidates 数组', () => {
        assert.throws(
            () => parseSingleClassifyPayload('{"outcome":"folder"}'),
            (error) => error.code === 'invalid_classify_response'
        )
    })

    test('stay 不要求 candidates', () => {
        const parsed = parseSingleClassifyPayload('{"outcome":"stay"}')
        assert.equal(parsed.outcome, 'stay')
        assert.deepEqual(parsed.candidates, [])
    })
})