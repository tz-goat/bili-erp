import { useMemo } from 'react'
import { Spin } from 'antd'

import { AppShell } from './AppShell'
import { useBiliAuthShell } from '../features/auth/useBiliAuthShell'
import { InitializationEntry } from '../features/initialization/InitializationEntry'
import { useInitializationGate } from '../features/initialization/useInitializationGate'
import { ExplorePage } from '../features/explore/ExplorePage'

/**
 * 探索入口：有库存即可使用，不阻塞在关键夹或说明录入。
 */
export function ExploreLayout() {
    const gate = useInitializationGate()
    const auth = useBiliAuthShell()

    const hasInventory = useMemo(() => {
        return (gate.sidebar?.sections ?? [])
            .flatMap((section) => (section.id === 'watch_later' ? [] : section.items))
            .length > 0
    }, [gate.sidebar])

    return (
        <AppShell active="explore" auth={auth}>
            {gate.phase === 'loading' ? (
                <Spin style={{ margin: '48px auto', display: 'block' }} />
            ) : !hasInventory ? (
                <InitializationEntry gate={gate} />
            ) : (
                <ExplorePage />
            )}
        </AppShell>
    )
}