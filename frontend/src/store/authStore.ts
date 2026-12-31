import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { checkSession, updateMe, type AuthUser } from '@/lib/api'
import { dropSessionRequests } from '@/lib/api/client'
import { applyLanguage, isLanguage, pendingLanguage, setPendingLanguage, type Language } from '@/i18n'
import { claimRoomDrafts, clearAllRoomDrafts } from '@/lib/roomDraft'
import { clearMebelDrafts, noteGuest } from '@/features/mebel/projectDraft'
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

/** The sign-outs in this tab, which a session that only ran out is not. */
let signOuts = 0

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
        noteGuest(user)
        clearMebelDrafts({ except: user.id })
        // Nor may they see what the last account read (audit 2026-12-31, server-2).
        if (get().user?.id !== user.id) forgetCachedData()
        set({ user, isAuthenticated: true })
      },

      setUser(user) {
        set({ user })
      },

      logout(options) {
        dropSessionRequests()
        setPendingLanguage(null)
        if (!options?.keepDrafts) {
          signOuts += 1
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
        // Offline too: the server's answer (setAuthenticated) may not come before they sign in.
        if (state?.user) noteGuest(state.user)
      },
      partialize: (state) => ({
        user: state.user,
        isAuthenticated: state.isAuthenticated,
      }),
    },
  ),
)

/** For what is begun for the account signed in now and ends later: whether it is signed in still, and did
 *  not sign out in between. */
export function stillSignedIn(): () => boolean {
  const who = useAuthStore.getState().user?.id
  const before = signOuts
  return () => signOuts === before && useAuthStore.getState().user?.id === who
}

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

/** Tells of every change of the signed-in account made in another tab: who is signed in here (as this
 *  tab knows it) and there. Returns how to stop. */
function watchOtherTabs(told: (here: string | undefined, there: string | undefined) => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return
    let there: string | undefined
    try {
      there = (JSON.parse(e.newValue) as { state: { user: AuthUser | null } }).state.user?.id
    } catch { return /* not the store's own value */ }
    told(useAuthStore.getState().user?.id, there)
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}

/**
 * Follows a sign-out or another account's sign-in made in another tab: this one still shows the last
 * account's pages, from its cache, while its requests already carry the other's session. It starts
 * over (a reload), as whoever is signed in now. The old page runs on until the new one is here: what it
 * asked about the session is given up, or the answer would bring the last account back, in every tab.
 * Returns how to stop.
 */
export const followOtherTabs = (reload: () => void = () => window.location.reload()): (() => void) =>
  watchOtherTabs((here, there) => {
    if (!here || here === there) return
    dropSessionRequests()
    reload()
  })

/** Who this browser remembers as signed in, whichever tab wrote it. */
function rememberedUser(): string | undefined {
  try {
    return (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { state: { user: AuthUser | null } } | null)?.state.user?.id
  } catch { return undefined }
}

/**
 * For the sign-in form: someone signed in in another tab, so there is nothing to ask here. Now, or while
 * this tab could not hear of it: its form was still loading, or the browser had put the page away. Then
 * the server is asked first, or a session that ran out would send the page back here again. Returns how
 * to stop.
 */
export function onSignInElsewhere(go: () => void): () => void {
  let listening = true
  const look = () => {
    if (!rememberedUser()) return // signed out, whatever cookie is left (a sign-out made offline)
    checkSession().then((user) => { if (user && listening) go() }, () => { /* no answer: the form stays */ })
  }
  const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) look() }
  const stop = watchOtherTabs((here, there) => { if (!here && there) go() })
  window.addEventListener('pageshow', onPageShow)
  look()
  return () => {
    listening = false
    stop()
    window.removeEventListener('pageshow', onPageShow)
  }
}

export const selectUser = (s: AuthStore) => s.user
export const selectIsAuthenticated = (s: AuthStore) => s.isAuthenticated
