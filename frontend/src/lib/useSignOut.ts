import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { create } from 'zustand'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { unsavedMebelProjects } from '@/features/mebel/projectDraft'
import { saveSettled } from '@/features/mebel/savesUnderWay'
import { logoutApi } from '@/lib/api'
import { inTime } from '@/lib/timeLimit'
import { useAuthStore } from '@/store/authStore'

/** How many project names the question gives before "+3". */
const NAMED = 3
/** The server has this long to answer the sign-out; then it goes on without, as it does offline. */
const LOGOUT_TIMEOUT_MS = 8000

/** One sign-out at a time, whichever button began it (the side rail and the profile page have one each). */
const useLeaving = create(() => ({ leaving: false }))
const signedInAs = () => useAuthStore.getState().user?.id

/**
 * The "Chiqish" button. Signing out removes the account's unsaved work from this device, so furniture
 * edits the server never got (the editor said they stay here) are asked about first, by name.
 * `leaving`: a sign-out is under way (it may wait a few seconds for a save), and the button is busy.
 */
export function useSignOut(): { signOut: () => Promise<void>; leaving: boolean } {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const navigate = useNavigate()
  const leaving = useLeaving((s) => s.leaving)
  const signOut = useCallback(async () => {
    if (useLeaving.getState().leaving) return
    useLeaving.setState({ leaving: true })
    const who = signedInAs()
    try {
      await saveSettled(null) // a project or a room left a moment ago may be saved yet
      const unsaved = unsavedMebelProjects(who)
      if (unsaved.length > 0) {
        const more = unsaved.length > NAMED ? ` +${unsaved.length - NAMED}` : ''
        const go = await confirm({
          title: t('mebel.sync.signout_title'),
          description: t('mebel.sync.signout_text', { names: unsaved.slice(0, NAMED).join(', ') + more }),
          confirmLabel: t('auth.chiqish'),
          destructive: true,
        })
        if (!go) return
      }
      if (signedInAs() !== who) return // someone else by now: the press was not about them
      try {
        await inTime(LOGOUT_TIMEOUT_MS, logoutApi)
      } catch {
        // No answer, or the cookie is already gone (an expired session): the local state goes all the same.
      }
      useAuthStore.getState().logout()
      navigate('/login')
    } finally {
      useLeaving.setState({ leaving: false })
    }
  }, [confirm, navigate, t])
  return { signOut, leaving }
}
