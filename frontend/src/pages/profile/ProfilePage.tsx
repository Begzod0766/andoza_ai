import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, ChevronRight, Calculator, FolderOpen, Images, LayoutDashboard, LogOut, Ruler, Store, User, Users, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getMe, logoutApi } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import { useNavigate } from "react-router-dom";
import "@/styles/accountDirectory.css";
import { DeleteAccountDialog } from "./DeleteAccountDialog";
import { LANGUAGES } from "@/i18n";
import { useLocale } from "@/i18n/useLocale";

const MENU_ITEMS: Array<{
  icon: LucideIcon;
  label: "profile.mening_loyihalarim" | "profile.yangi_hisob_kitob" | "profile.ustalar" | "profile.sotuvchi_paneli" | "profile.mebel" | "profile.renderlarim" | "profile.sorovlar_jurnali" | "workbench.title";
  to: string;
  /** Shown to administrators only. */
  adminOnly?: boolean;
}> = [
  { icon: FolderOpen, label: "profile.mening_loyihalarim", to: "/projects" },
  { icon: Images, label: "profile.renderlarim", to: "/renders" },
  { icon: Calculator, label: "profile.yangi_hisob_kitob", to: "/wizard" },
  { icon: Users, label: "profile.ustalar", to: "/ustalar" },
  { icon: Store, label: "profile.sotuvchi_paneli", to: "/seller" },
  // The furniture workshop tool: cut list, edge banding and price from cabinet sizes.
  { icon: Ruler, label: "profile.mebel", to: "/mebel" },
  { icon: LayoutDashboard, label: "workbench.title", to: "/admin", adminOnly: true },
  // Admin: the request log — on a phone the sidebar rail is not there, so it is reached from here.
  { icon: Activity, label: "profile.sorovlar_jurnali", to: "/admin/sorovlar", adminOnly: true },
];

export default function ProfilePage() {
  const { t } = useTranslation()
  const { language, setLanguage } = useLocale();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);

  // The route is behind RequireAuth, but the persisted user can be missing
  // (e.g. storage cleared while the cookie lives on) — ask the server then.
  const me = useQuery({ queryKey: ["auth", "me"], queryFn: getMe, enabled: !user });
  useEffect(() => {
    if (me.data) setUser(me.data);
  }, [me.data, setUser]);

  const displayName = user?.name || user?.username || user?.phone || t("profile.foydalanuvchi");
  const secondary = user?.username ? `@${user.username}` : user?.phone ?? "";

  async function handleLogout() {
    try {
      await logoutApi();
    } catch {
      // ignore errors — navigate to login regardless
    }
    // Clears the persisted user/is_admin from authStore too — logoutApi()
    // only drops the server-side cookie, so without this the sidebar's
    // admin-only "Boshqaruv paneli" link stayed visible after logging out.
    useAuthStore.getState().logout();
    navigate("/login");
  }

  return (
    <div className="quiet-workspace profile-workspace" data-page="profile">
      <header className="quiet-page-header">
        <h1>{t("nav.profil")}</h1>
        <button type="button" className="quiet-action" onClick={handleLogout}>
          <LogOut size={16} strokeWidth={1.6} aria-hidden="true" />
          {t("auth.chiqish")}
        </button>
      </header>

      <div className="profile-grid">
        <div className="profile-settings">
          <section className="quiet-panel profile-identity">
            <span className="quiet-avatar" aria-hidden="true"><User size={24} strokeWidth={1.5} /></span>
            <div className="min-w-0">
              <h2>{displayName}</h2>
              {secondary && secondary !== displayName && <p>{secondary}</p>}
            </div>
          </section>

          <section className="quiet-panel profile-language">
            <h2>{t("profile.til")}</h2>
            <div className="flex flex-wrap gap-2">
              {LANGUAGES.map(({ id, label }) => (
                <button key={id} type="button" className="quiet-action" lang={id}
                  aria-pressed={id === language} onClick={() => setLanguage(id)}>{label}</button>
              ))}
            </div>
          </section>
        </div>

        <nav className="quiet-panel profile-links" aria-label={t("nav.profil")}>
          {MENU_ITEMS.filter(item => !item.adminOnly || user?.is_admin === true).map(item => {
            const Icon = item.icon;
            return (
              <button key={item.to} type="button" onClick={() => navigate(item.to)}>
                <Icon size={19} strokeWidth={1.5} aria-hidden="true" />
                <span>{t(item.label)}</span>
                <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            );
          })}
        </nav>

        <section className="profile-danger">
          <div>
            <h2>{t("profile.hisobni_ochirish")}</h2>
            <p>{t("profile.hisobni_ochirish_izoh")}</p>
          </div>
          <button type="button" className="quiet-action quiet-action-danger" onClick={() => setDeleting(true)}>
            {t("profile.hisobni_ochirish")}
          </button>
        </section>
      </div>

      <DeleteAccountDialog open={deleting} onOpenChange={setDeleting} />
    </div>
  );
}
