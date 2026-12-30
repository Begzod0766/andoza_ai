import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRoomStore } from '@/store/roomStore'
import { useRoomShare } from '../useRoomShare'

const { create, revoke, toast } = vi.hoisted(() => ({ create: vi.fn(), revoke: vi.fn(), toast: vi.fn() }))
vi.mock('@/lib/api', () => ({ createShareLink: create, revokeShareLink: revoke }))
vi.mock('@/components/ui/ConfirmDialog', () => ({ useConfirm: () => async () => true }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast }) }))

beforeEach(() => {
  vi.clearAllMocks()
  create.mockImplementation(async (id: string) => ({ share_token: 'token-' + id }))
  useRoomStore.setState({ roomId: 'a', isDirty: true })
})
afterEach(() => useRoomStore.getState().resetRoom())

describe('sharing the active room', () => {
  it('waits until the latest design is saved, then creates the link and can revoke it', async () => {
    const save = vi.fn(async () => {
      expect(create).not.toHaveBeenCalled()
      useRoomStore.getState().markSaved()
    })
    const { result } = renderHook(() => useRoomShare('a', save))
    await act(() => result.current.openShare())
    expect(save).toHaveBeenCalledOnce()
    expect(result.current.url).toBe(window.location.origin + '/share/token-a')
    await act(() => result.current.revokeShare())
    expect(revoke).toHaveBeenCalledWith('a')
    expect(result.current.open).toBe(false)
  })

  it('does not offer a stale link if save failed or conflicted', async () => {
    const { result } = renderHook(() => useRoomShare('a', async () => {}))
    await act(() => result.current.openShare())
    expect(create).not.toHaveBeenCalled()
    expect(result.current.url).toBeNull()
    expect(toast).toHaveBeenCalled()
  })

  it('ignores a late reply after changing rooms', async () => {
    let done!: (data: {share_token: string}) => void
    create.mockImplementationOnce(() => new Promise(resolve => { done = resolve }))
    useRoomStore.getState().markSaved()
    const { result, rerender } = renderHook(id => useRoomShare(id, async () => {}), { initialProps: 'a' })
    let first!: Promise<void>
    act(() => { first = result.current.openShare() })
    useRoomStore.setState({ roomId: 'b' })
    rerender('b')
    expect(result.current.open).toBe(false)
    await act(() => result.current.openShare())
    await act(async () => { done({ share_token: 'old-a' }); await first })
    expect(result.current.url).toBe(window.location.origin + '/share/token-b')
  })
})
