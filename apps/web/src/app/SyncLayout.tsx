import { AppShell } from './AppShell'
import { useBiliAuthShell } from '../features/auth/useBiliAuthShell'
import { SyncCenterPage } from '../features/sync-center/SyncCenterPage'

export function SyncLayout() {
    const auth = useBiliAuthShell()

    return (
        <AppShell active="sync" auth={auth}>
            <SyncCenterPage />
        </AppShell>
    )
}