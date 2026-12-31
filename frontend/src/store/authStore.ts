import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { updateMe, type AuthUser } from '@/lib/api'
import { applyLanguage, isLanguage, pendingLanguage, setPendingLanguage, type Language } from '@/i18n'
import { claimRoomDrafts, clearAllRoomDrafts } from '@/lib/roomDraft'
import { clearMebelDrafts, handOverMebelDrafts } from '@/features/mebel/projectDraft'
import { forgetCachedData, forgetOffScreen } from '@/lib/queryClient'

export type { AuthUser }

interface AuthStore {
  user: AuthUser | null
  isAuthenticated: boolean

  setAuthenticated(user: AuthUser): void
  setUser(user: AuthUser): void
  /** `keepDrafts`: the session simply ran out (RootLayout) — the same person signs in again, and
   *  their unsaved edits (rooms, /mebel projects), kept per account, wait for them. A sign-out removes
   *  them (lib/useSignOut asks first about /mebel). */
  logout(options?: { keepDrafts?: boolean }): void
}

/** The studio's in-memory room: someone else's must not be left on screen, or written back to the
 *  device by its persist. Loaded lazily: the room store is the studio's, not every page's. */
function forgetRoomInMemory() {
  void import('@/store/roomStore').then(({ useRoomStore }) => useRoomStore.getState().resetRoom()).catch(() => {})
}

/** Where the signed-in user is remembered, for every tab of this browser. */
const STORAGE_KEY = 'uy-tamir-auth'

export const useAuthStore = create<AuthStore>()(
  persist(
    (set, get) => ({
      user: null,
      isAuthenticated: false,

      setAuthenticated(user) {
        // The account's own language wins over this browser's, except a
        // choice made here that the account has not saved yet: keep it and
        // try saving it again.
        const pending = pendingLanguage()
        if (pending && pending !== user.language) {
          user = { ...user, language: pending }
          saveAccountLanguage(pending)
        } else if (pending) {
          setPendingLanguage(null)
        }
        if (isLanguage(user.language)) applyLanguage(user.language)
        // Another account's drafts on this device go (tashqi tahlil 02).
        if (claimRoomDrafts(user.id)) forgetRoomInMemory()
        const before = get().user
        if (before?.is_guest && before.id !== user.id) handOverMebelDrafts(before.id, user.id)
        clearMebelDrafts({ except: user.id })
        // Nor may they see what the last account read (audit 2026-12-31, server-2).
        if (before?.id !== user.id) forgetCachedData()
        set({ user, isAuthenticated: true })
      },

      setUser(user) {
        set({ user })
      },

      logout(options) {
        setPendingLanguage(null)
        if (!options?.keepDrafts) {
          clearAllRoomDrafts()
          clearMebelDrafts()
          forgetRoomInMemory()
        }
        set({ user: null, isAuthenticated: false })
        forgetOffScreen()
      },
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      // Only persist the flag and user profile — the JWT stays in the HttpOnly cookie
      // A page load starts in the language of the remembered account, unless a
      // language picked but not saved yet (or passed in the URL) is pending.
      onRehydrateStorage: () => (state) => {
        const language = pendingLanguage() ?? state?.user?.language
        if (isLanguage(language)) applyLanguage(language)
      },
      partialize: (state) => ({
        user: state.user,
        isAuthenticated: state.isAuthenticated,
      }),
    },
  ),
)

/** Saves the language on the signed-in account. Until the server confirms,
 *  the choice is kept as pending (see setAuthenticated). */
export function saveAccountLanguage(language: Language): void {
  setPendingLanguage(language)
  updateMe({ language }).then(
    (saved) => {
      if (pendingLanguage() === language) setPendingLanguage(null)
      const { user, setUser } = useAuthStore.getState()
      if (user) setUser({ ...user, ...saved, language: user.language ?? saved.language })
    },
    () => {},
  )
}

/**
 * Follows a sign-out or another account's sign-in made in another tab: this one still shows the last
 * account's pages, from its cache, while its requests already carry the other's session. It starts
 * over (a reload), as whoever is signed in now. Returns how to stop.
 */
export function followOtherTabs(reload: () => void = () => window.location.reload()): () => void {
  const onStorage = (e: StorageEvent) => {
    const mine = useAuthStore.getState().user?.id
    if (e.key !== STORAGE_KEY || !e.newValue || !mine) return
    try {
      const { state } = JSON.parse(e.newValue) as { state: { user: AuthUser | null } }
      if (state.user?.id !== mine) reload()
    } catch { /* not the store's own value */ }
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}

export const selectUser = (s: AuthStore) => s.user
export const selectIsAuthenticated = (s: AuthStore) => s.isAuthenticated
