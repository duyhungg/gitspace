import React, { createContext, useContext, useState } from "react";

export type AppLocale = "vi" | "en";
export type AppTheme = "dark" | "light";

export const APP_VERSION = "1.7.0";

export interface UiCopy {
  open: string;
  cloneInit: string;
  fetch: string;
  pull: string;
  push: string;
  branch: string;
  tag: string;
  stash: string;
  workingCopy: string;
  logGraph: string;
  smartAllInOne: string;
  terminal: string;
  editor: string;
  finder: string;
  lfsWorktrees: string;
  updateAvailable: string;
  staged: string;
  unstaged: string;
  stageAll: string;
  unstageAll: string;
  discardAll: string;
  filterFiles: string;
  commitPlaceholder: string;
  amend: string;
  signoff: string;
  pushImmediately: string;
  commitTo: string;
  commitAndPushTo: string;
  welcomeSubtitle: string;
  recentRepos: string;
}

const COPY_EN: UiCopy = {
  open: "Open",
  cloneInit: "Clone / Init",
  fetch: "Fetch",
  pull: "Pull",
  push: "Push",
  branch: "Branch",
  tag: "Tag",
  stash: "Stash",
  workingCopy: "Working Copy",
  logGraph: "Log / Graph",
  smartAllInOne: "Smart All-in-One",
  terminal: "Terminal",
  editor: "Editor",
  finder: "Reveal",
  lfsWorktrees: "Worktree & LFS",
  updateAvailable: "Update",
  staged: "Staged",
  unstaged: "Unstaged",
  stageAll: "Stage All",
  unstageAll: "Unstage All",
  discardAll: "Discard All",
  filterFiles: "Filter modified files…",
  commitPlaceholder: "Commit message (⌘Enter / Ctrl+Enter to commit)…",
  amend: "Amend",
  signoff: "Sign-off",
  pushImmediately: "Push immediately",
  commitTo: "Commit to",
  commitAndPushTo: "Commit & Push to",
  welcomeSubtitle:
    "The best of SourceTree and SmartGit in one fast, lightweight Rust + System Git client for macOS & Windows.",
  recentRepos: "Recent Repositories",
};

interface PreferencesContextValue {
  locale: AppLocale;
  theme: AppTheme;
  t: UiCopy;
  toggleTheme: () => void;
}

const PreferencesContext = createContext<PreferencesContextValue>({
  locale: "en",
  theme: "dark",
  t: COPY_EN,
  toggleTheme: () => {},
});

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [theme, setTheme] = useState<AppTheme>(() => {
    const saved = localStorage.getItem("gitspace.theme");
    const initial: AppTheme = saved === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", initial);
    return initial;
  });

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: AppTheme = prev === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try {
        localStorage.setItem("gitspace.theme", next);
      } catch {
        // Ignore
      }
      return next;
    });
  };

  return React.createElement(
    PreferencesContext.Provider,
    {
      value: {
        locale: "en",
        theme,
        t: COPY_EN,
        toggleTheme,
      },
    },
    children
  );
};

export function usePreferences(): PreferencesContextValue {
  return useContext(PreferencesContext);
}
