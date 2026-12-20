/** Review item 07: the cart survives a reload, per account, and never shows another account's items. */
import { describe, it, expect, beforeEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { cartOwner, cartStorageKey, checkoutSignature, loadCart, saveCart, usePersistedCart, type CartItem } from '../cart'

const item = (over: Partial<CartItem> = {}): CartItem => ({
  id: 'f1', materialId: null, furnitureId: 'f1', storeId: 's1', name: 'Divan', price: 4_500_000,
  quantity: 1, dealer: 'Mebel Plus', unit: 'dona', ...over,
})
const delivery = { address: 'Chilonzor 5', phone: '+998901234567', paymentMethod: 'cash' }

beforeEach(() => localStorage.clear())

describe('cart storage', () => {
  it('is kept per account, and under "anon" when nobody is signed in', () => {
    saveCart('u1', { items: [item()], keys: {} })
    expect(loadCart('u1').items).toHaveLength(1)
    expect(loadCart('u2').items).toEqual([])
    expect(cartOwner(null)).toBe('anon')
    expect(localStorage.getItem(cartStorageKey('u1'))).toContain('Divan')
  })

  it('an emptied cart leaves nothing behind', () => {
    saveCart('u1', { items: [item()], keys: {} })
    saveCart('u1', { items: [], keys: {} })
    expect(localStorage.getItem(cartStorageKey('u1'))).toBeNull()
  })

  it('unreadable storage starts an empty cart instead of breaking the shop', () => {
    localStorage.setItem(cartStorageKey('u1'), '{not json')
    expect(loadCart('u1')).toEqual({ items: [], keys: {} })
    localStorage.setItem(cartStorageKey('u1'), JSON.stringify({ items: [{ id: 1 }, item()] }))
    expect(loadCart('u1').items).toHaveLength(1)
  })
})

describe('usePersistedCart', () => {
  it('restores the cart after a reload (a new mount)', () => {
    const first = renderHook(() => usePersistedCart('u1'))
    act(() => first.result.current.setItems(() => [item()]))
    first.unmount()
    const again = renderHook(() => usePersistedCart('u1'))
    expect(again.result.current.items.map((i) => i.name)).toEqual(['Divan'])
  })

  it('switching account shows that account’s own cart at once; signing out shows none', () => {
    saveCart('u2', { items: [item({ id: 'm9', name: 'Bo‘yoq' })], keys: {} })
    const hook = renderHook(({ id }: { id: string | null }) => usePersistedCart(id), { initialProps: { id: 'u1' as string | null } })
    act(() => hook.result.current.setItems(() => [item()]))
    hook.rerender({ id: 'u2' })
    expect(hook.result.current.items.map((i) => i.name)).toEqual(['Bo‘yoq'])
    hook.rerender({ id: null })
    expect(hook.result.current.items).toEqual([])
    hook.rerender({ id: 'u1' })
    expect(hook.result.current.items.map((i) => i.name)).toEqual(['Divan'])
    // Nothing of u1 leaked into u2's storage.
    expect(loadCart('u2').items.map((i) => i.name)).toEqual(['Bo‘yoq'])
  })

  it('keeps one idempotency key per shop checkout until the order is confirmed', () => {
    const hook = renderHook(() => usePersistedCart('u1'))
    const sig = checkoutSignature('Mebel Plus', [item()], delivery)
    let a = '', b = '', c = '', d = ''
    act(() => { a = hook.result.current.keyFor('s1', sig) })
    act(() => { b = hook.result.current.keyFor('s1', sig) })
    expect(a).toMatch(/^[0-9a-f-]{36}$/)
    expect(b).toBe(a) // a retry of the same order
    // Stored at once: a reload mid-request still has it.
    expect(loadCart('u1').keys.s1.key).toBe(a)
    act(() => { c = hook.result.current.keyFor('s1', checkoutSignature('Mebel Plus', [item({ quantity: 2 })], delivery)) })
    expect(c).not.toBe(a) // a different order gets a new key
    act(() => hook.result.current.forgetKey('s1'))
    act(() => { d = hook.result.current.keyFor('s1', sig) })
    expect(d).not.toBe(a)
  })

  it('the signature ignores the order of lines and their prices', () => {
    const x = item({ id: 'a', furnitureId: 'a' }), y = item({ id: 'b', furnitureId: 'b' })
    expect(checkoutSignature('D', [x, y], delivery)).toBe(checkoutSignature('D', [y, { ...x, price: 1 }], delivery))
  })
})
