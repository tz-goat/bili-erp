import { AppShell } from './AppShell'
import { useBiliAuthShell } from '../features/auth/useBiliAuthShell'
import { InitializationEntry } from '../features/initialization/InitializationEntry'
import { useInitializationGate } from '../features/initialization/useInitializationGate'
import { WorkspacePage } from '../features/workspace/WorkspacePage'

/** 整理工作区：保留完整初始化门槛。 */
export function WorkspaceLayout() {
    const gate = useInitializationGate()
    const auth = useBiliAuthShell()

    return (
        <AppShell active="workspace" auth={auth}>
            {gate.phase === 'workspace' ? <WorkspacePage /> : <InitializationEntry gate={gate} />}
        </AppShell>
    )
}