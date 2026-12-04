/* eslint-disable react-refresh/only-export-components */
// src/router.tsx
import { Suspense } from "react";
import {
  createRouter,
  createRoute,
  createRootRoute,
  Link,
  Outlet,
  type RouterHistory,
} from "@tanstack/react-router";
import { AlertTriangle, Home, RefreshCcw } from "lucide-react";
import { Dashboard } from "./pages/Dashboard";
import { PageLoader } from "./components/PageLoader";
import { DataGate } from "./components/DataGate";
import { AppShell } from "./components/navigation/AppShell";
import { isValidWorkspaceClassId } from "./schemas/workspaceSchema";
import { lazyWithRetry } from "./utils/lazyWithRetry";
import {
  CHUNK_RELOAD_KEY,
  hasUnsavedChanges,
  isChunkLoadError,
  setUnsavedChanges,
} from "./utils/preloadErrorHandler";

export { CHUNK_RELOAD_KEY, hasUnsavedChanges, isChunkLoadError, lazyWithRetry, setUnsavedChanges };

export function RouteErrorFallback({ error }: { error?: unknown }) {
  const handleReload = () => {
    if (
      hasUnsavedChanges() &&
      !window.confirm("You have unsaved changes that may be lost. Reload anyway?")
    ) {
      return;
    }
    try {
      sessionStorage.removeItem(CHUNK_RELOAD_KEY);
    } catch {
      // ignore storage access errors
    }
    window.location.reload();
  };

  const errorMessage =
    error instanceof Error ? error.message : typeof error === "string" ? error : "";

  return (
    <div className="bg-background flex min-h-[60vh] items-center justify-center p-4">
      <div className="border-border bg-surface w-full max-w-md rounded-2xl border p-6 text-center shadow-lg sm:p-8">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
          <AlertTriangle className="h-7 w-7" />
        </div>
        <h2 className="text-main text-xl font-bold">Unable to load this page</h2>
        <p className="text-secondary mt-2 text-sm">
          Unable to load this page — check your connection and reload
        </p>
        {errorMessage && (
          <div className="bg-subtle mt-4 max-h-24 overflow-auto rounded-lg p-2 text-left">
            <p className="text-muted font-mono text-xs break-all">{errorMessage}</p>
          </div>
        )}
        <button
          type="button"
          onClick={handleReload}
          className="bg-primary hover:bg-primary/90 mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 font-semibold text-white shadow-sm transition active:scale-95"
        >
          <RefreshCcw className="h-4 w-4" />
          Reload App
        </button>
      </div>
    </div>
  );
}

export function RouteNotFound() {
  return (
    <div className="bg-background flex min-h-[60vh] items-center justify-center p-4">
      <div className="border-border bg-surface w-full max-w-md rounded-2xl border p-6 text-center shadow-lg sm:p-8">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-blue-100 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
          <Home className="h-7 w-7" />
        </div>
        <h2 className="text-main text-xl font-bold">Page not found</h2>
        <p className="text-secondary mt-2 text-sm">
          The page you requested doesn&apos;t exist or may have moved.
        </p>
        <Link
          to="/"
          className="bg-primary hover:bg-primary/90 mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 font-semibold text-white shadow-sm transition active:scale-95"
        >
          <Home className="h-4 w-4" />
          Back to Home
        </Link>
      </div>
    </div>
  );
}

// Code-split heavy secondary pages and form layout with auto-reload retry on chunk failures
const SbaPage = lazyWithRetry(() =>
  import("./pages/SbaPage").then((module) => ({ default: module.SbaPage })),
);
const Analytics = lazyWithRetry(() =>
  import("./pages/Analytics").then((module) => ({ default: module.Analytics })),
);
const CombineClasses = lazyWithRetry(() =>
  import("./pages/CombineClasses").then((module) => ({ default: module.CombineClasses })),
);
const SettingsHub = lazyWithRetry(() =>
  import("./pages/settings/SettingsHub").then((module) => ({ default: module.SettingsHub })),
);
const SettingsFormLayout = lazyWithRetry(() => import("./components/settings/SettingsFormLayout"));
const SettingsSchoolPage = lazyWithRetry(() => import("./pages/settings/SettingsSchoolPage"));
const SettingsAcademicPage = lazyWithRetry(() => import("./pages/settings/SettingsAcademicPage"));
const SettingsTemplatesPage = lazyWithRetry(() => import("./pages/settings/SettingsTemplatesPage"));
const SettingsSecurityPage = lazyWithRetry(() => import("./pages/settings/SettingsSecurityPage"));
const PrintPreview = lazyWithRetry(() =>
  import("./pages/PrintPreview").then((module) => ({ default: module.PrintPreview })),
);
const BroadsheetPrintPreview = lazyWithRetry(() =>
  import("./pages/BroadsheetPrintPreview").then((module) => ({
    default: module.BroadsheetPrintPreview,
  })),
);

// 2. Define the Root Layout
const rootRoute = createRootRoute({
  component: () => (
    <>
      {/* Suspense boundary for lazy-loaded routes */}
      <Suspense fallback={<PageLoader />}>
        <Outlet />
      </Suspense>
    </>
  ),
});

// 3. Navigation Shell Layout Route (Excluded on /print and DataGate error/recovery screens)
function ShellLayout() {
  return (
    <DataGate>
      <AppShell>
        <Outlet />
      </AppShell>
    </DataGate>
  );
}

// Shared draft & auto-save provider scoped strictly to SBA and Settings routes
const shellRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "shell",
  component: ShellLayout,
});

const settingsFormRoute = createRoute({
  getParentRoute: () => shellRoute,
  id: "settings-form",
  component: SettingsFormLayout,
});

// 4. Define the Routes
const indexRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/",
  component: Dashboard,
});

const sbaRoute = createRoute({
  getParentRoute: () => settingsFormRoute,
  path: "/sba",
  component: SbaPage,
});

const analyticsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/analytics",
  component: Analytics,
});

const combineRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/combine",
  component: CombineClasses,
});

const settingsRoute = createRoute({
  getParentRoute: () => settingsFormRoute,
  path: "/settings",
  component: SettingsHub,
});

const settingsSchoolRoute = createRoute({
  getParentRoute: () => settingsFormRoute,
  path: "/settings/school",
  component: SettingsSchoolPage,
});

const settingsAcademicRoute = createRoute({
  getParentRoute: () => settingsFormRoute,
  path: "/settings/academic",
  component: SettingsAcademicPage,
});

const settingsTemplatesRoute = createRoute({
  getParentRoute: () => settingsFormRoute,
  path: "/settings/templates",
  component: SettingsTemplatesPage,
});

const settingsSecurityRoute = createRoute({
  getParentRoute: () => settingsFormRoute,
  path: "/settings/security",
  component: SettingsSecurityPage,
});

const printRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/print",
  component: () => (
    <DataGate>
      <PrintPreview />
    </DataGate>
  ),
  // Accepts optional student 'id' and workspace 'classId' so open print tabs stay pinned across class switches
  validateSearch: (search: Record<string, unknown>): { id?: string; classId?: string } => {
    const rawClassId = typeof search.classId === "string" ? search.classId : undefined;
    return {
      id: typeof search.id === "string" && search.id ? search.id : undefined,
      classId: rawClassId && isValidWorkspaceClassId(rawClassId) ? rawClassId : undefined,
    };
  },
});

const printBroadsheetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/print-broadsheet",
  component: () => (
    <DataGate>
      <BroadsheetPrintPreview />
    </DataGate>
  ),
  validateSearch: (search: Record<string, unknown>): { source?: "class" | "combined" } => ({
    source:
      search.source === "combined"
        ? "combined"
        : search.source === "class"
          ? "class"
          : undefined,
  }),
});

// 5. Build the Tree
export const routeTree = rootRoute.addChildren([
  shellRoute.addChildren([
    indexRoute,
    analyticsRoute,
    combineRoute,
    settingsFormRoute.addChildren([
      sbaRoute,
      settingsRoute,
      settingsSchoolRoute,
      settingsAcademicRoute,
      settingsTemplatesRoute,
      settingsSecurityRoute,
    ]),
  ]),
  printRoute,
  printBroadsheetRoute,
]);

// 6. Create the Router
export function createAppRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    history,
    defaultPreload: "intent",
    scrollRestoration: true,
    defaultErrorComponent: RouteErrorFallback,
    defaultNotFoundComponent: RouteNotFound,
  });
}

export const router = createAppRouter();

// 7. Register types
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
