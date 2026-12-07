import { useEffect } from 'react'
import type { CSSProperties } from 'react'
import { useSearchParams } from 'react-router-dom'

type PrototypeSwitcherProps = {
    variants: { key: string; name: string }[]
}

const barStyle: CSSProperties = {
    position: 'fixed',
    left: '50%',
    bottom: 20,
    transform: 'translateX(-50%)',
    zIndex: 1000,
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '10px 14px',
    borderRadius: 999,
    background: '#111',
    color: '#fff',
    boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
    fontSize: 13,
    userSelect: 'none'
}

const buttonStyle: CSSProperties = {
    border: '1px solid #444',
    background: '#222',
    color: '#fff',
    borderRadius: 999,
    width: 32,
    height: 32,
    cursor: 'pointer'
}

/**
 * PROTOTYPE ONLY — 底部变体切换条。生产构建不渲染。
 */
export function PrototypeSwitcher({ variants }: PrototypeSwitcherProps) {
    const [params, setParams] = useSearchParams()
    const currentKey = params.get('variant') ?? variants[0]?.key ?? 'A'
    const index = Math.max(
        0,
        variants.findIndex((item) => item.key === currentKey)
    )
    const current = variants[index] ?? variants[0]

    const go = (nextIndex: number) => {
        const wrapped = (nextIndex + variants.length) % variants.length
        const next = variants[wrapped]
        const nextParams = new URLSearchParams(params)
        nextParams.set('variant', next.key)
        setParams(nextParams, { replace: true })
    }

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null
            if (
                target &&
                (target.tagName === 'INPUT' ||
                    target.tagName === 'TEXTAREA' ||
                    target.isContentEditable)
            ) {
                return
            }
            if (event.key === 'ArrowLeft') {
                go(index - 1)
            }
            if (event.key === 'ArrowRight') {
                go(index + 1)
            }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
        // prototype: rebind when current index changes
    }, [index, params, setParams, variants])

    if (import.meta.env.PROD) {
        return null
    }

    return (
        <div style={barStyle} aria-label="prototype variant switcher">
            <button type="button" style={buttonStyle} onClick={() => go(index - 1)} aria-label="上一个变体">
                ←
            </button>
            <span>
                {current?.key} ({current?.name})
            </span>
            <button type="button" style={buttonStyle} onClick={() => go(index + 1)} aria-label="下一个变体">
                →
            </button>
        </div>
    )
}
