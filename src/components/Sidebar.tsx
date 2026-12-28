import { t } from "../i18n";
import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";

const SIDEBAR_COLLAPSED_KEY = "bej-sidebar-collapsed";
import type { ThemePreference } from "../theme";
export type AppView = "settings" | "study-dashboard" | "extra-activities" | "personal-flashcards" | "memory-flashcards" | "daily-phrases" | "hashmap" | "exercises" | "free-writing" | "speaking-game" | "would-you-rather" | "chunk-flashcards" | "favorite-chunks" | "interpretation" | "shadowing" | "youtube-shadowing" | "youtube-listening" | "small-talk" | "brain-learning" | "donation" | "video-studio" | "recording-studio";
interface SidebarProps {
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  onOpenLanguages: () => void;
  onOpenAbout: () => void;
  currentView: AppView;
  personalCount: number;
  favoriteChunkCount?: number;
  onViewChange: (view: AppView) => void;
  mobileMenuOpenRequest?: number;
  donationEnabled?: boolean;
  authorMode?: boolean;
}

export function Sidebar({
  theme,
  onThemeChange,
  currentView,
  personalCount,
  favoriteChunkCount = 0,
  onViewChange,
  onOpenLanguages,
  onOpenAbout,
  mobileMenuOpenRequest = 0,
  donationEnabled = false,
  authorMode = false
}: SidebarProps) {
  const { t } = useTranslation();
const menuItems: Array<{
  id: AppView;
  label: string;
  icon: string | React.ReactElement;
}> = [
    { id: "study-dashboard", label: t("study.title"), icon: "\u{1F4CA}" },
    { id: "extra-activities", label: t("extras.title"), icon: "\u{23F1}" },
    { id: "small-talk", label: "Small Talk", icon: "💬" },
    { id: "brain-learning", label: "BEJ e seu Cérebro", icon: "🧠" },
    {
      id: "hashmap",
      label: "Hashmap",
      icon: "🧠"
    },
    { 
      id: "shadowing", 
      label: t("common.shadowing"),
      icon: "🎧" 
    },
    { id: "youtube-shadowing", label: "YouTube Shadowing", icon: <img src="/images/youtube-video.png" alt="" width="24" height="24" style={{ objectFit: "contain" }} /> },
     { id: "youtube-listening", label: "YouTube Listening", icon: <img src="/images/youtube-video.png" alt="" width="24" height="24" style={{ objectFit: "contain" }} /> },
    {
      id: "exercises",
      label: t("common.exercises"),
      icon: "✏️"
    },
    {
      id: "free-writing",
      label: "Escrita Livre",
      icon: <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/>
        <path d="m18 3 3 3-10 10-4 1 1-4zM16 5l3 3"/>
      </svg>
    },
    {
      id: "chunk-flashcards",
      label: t("common.chunkFlashcards"),
      icon: "🗂️"
    },
    ...(favoriteChunkCount > 0 ? [{ id: "favorite-chunks" as AppView, label: t("favorites.title"), icon: "⭐" }] : []),
    { id: "daily-phrases", label: "Frases do Dia a Dia", icon: "💬" },
    {
      id: "memory-flashcards",
      label: t("memory.title"),
      icon: "🃏"
    },
    ...(personalCount >= 1 ? [{ id: "personal-flashcards" as AppView, label: t("personal.title"), icon: "⭐" }] : []),
    {
      id: "would-you-rather", label: "Would You Rather?", icon: "🤔"
    },
    {
      id: "speaking-game",
      label: t("common.speakingGame"),
      icon: "🎮"
    },
    {
      id: "interpretation",
      label: t("common.interpretation"),
      icon: "💬"
    }
  ];

  const [menuOpen, setMenuOpen] = useState(false);
  // O botão Home do Dashboard solicita a abertura do hambúrguer no mobile.
  useEffect(() => {
    if (mobileMenuOpenRequest > 0 && window.matchMedia("(max-width: 820px)").matches) {
      setMenuOpen(true);
    }
  }, [mobileMenuOpenRequest]);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true";
    } catch {
      return false;
    }
  });

  function changeCollapsed(next: boolean) {
    setCollapsed(next);
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
    } catch {
      // A preferência é opcional quando o armazenamento estiver indisponível.
    }
  }

  return (
    <aside className={`sidebar${collapsed ? " sidebar--collapsed" : ""}`}>
      <div className="sidebar-brand">
        <span className="sidebar-brand-short">BEJ</span>
        <span className="sidebar-brand-name">
          Brazilian English Journey
        </span>
        <button
          type="button"
          className="sidebar-desktop-collapse-toggle"
          onClick={() => changeCollapsed(!collapsed)}
          aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
          title={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
          aria-expanded={!collapsed}
          aria-controls="sidebar-navigation"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round"
            strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M9 4v16" />
            {collapsed ? <path d="m13 9 3 3-3 3" /> : <path d="m16 9-3 3 3 3" />}
          </svg>
        </button>
      </div>

      <button type="button" className="sidebar-mobile-toggle" aria-expanded={menuOpen}
        aria-label={t("navigation.openMenu")} title={t("navigation.openMenu")}
        aria-controls="sidebar-navigation" onClick={() => setMenuOpen(open => !open)}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>
      <nav id="sidebar-navigation" className={`sidebar-menu${menuOpen ? " mobile-open" : ""}`} aria-label={t("navigation.mainMenu")}>
        {menuItems.map((item) => {
          const isActive = currentView === item.id;

          return (
            <button
              key={item.id}
              type="button"
              className={
                isActive
                  ? "sidebar-menu-item active"
                  : "sidebar-menu-item"
              }
              onClick={() => { setMenuOpen(false); onViewChange(item.id); }}
              aria-current={isActive ? "page" : undefined}
              aria-label={item.label}
              title={collapsed ? item.label : undefined}
            >
              <span className="sidebar-menu-icon" aria-hidden="true">{item.icon}</span>
              <span className="sidebar-menu-label">{item.label}</span>
            </button>
          );
        })}
        {authorMode && (
          <button type="button" className={`sidebar-menu-item${currentView === "recording-studio" ? " active" : ""}`}
            aria-current={currentView === "recording-studio" ? "page" : undefined}
            aria-label="Recording Studio" title={collapsed ? "Recording Studio" : undefined}
            onClick={() => { setMenuOpen(false); onViewChange("recording-studio"); }}>
            <span className="sidebar-menu-icon" aria-hidden="true">🎥</span>
            <span className="sidebar-menu-label">Recording Studio</span>
          </button>
        )}
        {authorMode && (
          <button type="button" className={`sidebar-menu-item${currentView === "video-studio" ? " active" : ""}`}
            aria-current={currentView === "video-studio" ? "page" : undefined}
            aria-label="Video Studio" title={collapsed ? "Video Studio" : undefined}
            onClick={() => { setMenuOpen(false); onViewChange("video-studio"); }}>
            <span className="sidebar-menu-icon" aria-hidden="true">🎬</span>
            <span className="sidebar-menu-label">Video Studio</span>
          </button>
        )}
        <button type="button" className="sidebar-menu-item" aria-haspopup="dialog"
          aria-label={t("navigation.languages")} title={collapsed ? t("navigation.languages") : undefined}
          onClick={() => { setMenuOpen(false); onOpenLanguages(); }}>
          <span className="sidebar-menu-icon" aria-hidden="true">🌐</span>
          <span className="sidebar-menu-label">{t("navigation.languages")}</span>
        </button>
        <button type="button" className="sidebar-theme-shortcut"
          aria-label={t("theme.label")} title={t("theme.label")}
          onClick={() => changeCollapsed(false)}>
          <span className="sidebar-menu-icon" aria-hidden="true">🎨</span>
          <span className="sidebar-menu-label">{t("theme.label")}</span>
        </button>
        <div className="sidebar-theme-control">
          <label htmlFor="bej-theme-select">{t("theme.label")}</label>
          <select id="bej-theme-select" value={theme} onChange={event => onThemeChange(event.target.value as ThemePreference)}>
            <option value="light">{t("theme.light")}</option>
            <option value="dark">{t("theme.dark")}</option>
            <option value="auto">{t("theme.auto")}</option>
          </select>
        </div>
        <button type="button" className={`sidebar-menu-item${currentView === "settings" ? " active" : ""}`}
          aria-current={currentView === "settings" ? "page" : undefined}
          aria-label={t("settingsPage.title")} title={collapsed ? t("settingsPage.title") : undefined}
          onClick={() => { setMenuOpen(false); onViewChange("settings"); }}>
          <span className="sidebar-menu-icon" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 3-.5 2-2 1-2-.5-2 3 1.5 1.5v3L2.5 15l2 3 2-.5 2 1L9 21h4l.5-2 2-1 2 .5 2-3L18 14v-3l1.5-1.5-2-3-2 .5-2-1L13 3Z" />
              <circle cx="11" cy="12" r="3" />
            </svg>
          </span>
          <span className="sidebar-menu-label">{t("settingsPage.title")}</span>
        </button>
        <button type="button" className="sidebar-menu-item" aria-haspopup="dialog"
          aria-label={t("common.aboutTheApp")} title={collapsed ? t("common.aboutTheApp") : undefined}
          onClick={() => { setMenuOpen(false); onOpenAbout(); }}>
          <span className="sidebar-menu-icon" aria-hidden="true">ⓘ</span>
          <span className="sidebar-menu-label">{t("common.aboutTheApp")}</span>
        </button>
        {donationEnabled && (
          <button type="button" className={`sidebar-menu-item${currentView === "donation" ? " active" : ""}`}
            aria-current={currentView === "donation" ? "page" : undefined}
            aria-label={t("donation.title")} title={collapsed ? t("donation.title") : undefined}
            onClick={() => { setMenuOpen(false); onViewChange("donation"); }}>
            <span className="sidebar-menu-icon" aria-hidden="true">❤️</span>
            <span className="sidebar-menu-label">{t("donation.title")}</span>
          </button>
        )}
      </nav>
    </aside>
  );
}
