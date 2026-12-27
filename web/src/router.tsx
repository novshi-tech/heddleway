import { type QueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createRootRouteWithContext, createRoute, createRouter, type ErrorComponentProps, lazyRouteComponent, Outlet, redirect, type RouterHistory, useLocation, useRouter } from "@tanstack/react-router";
import { type ReactNode, Suspense, useEffect } from "react";
import { AppShell } from "@/components/app-shell";
import { Loading, LoadingScreen } from "@/components/loading";
import { Message } from "@/components/message";
import { Button, buttonVariants } from "@/components/ui/button";
import { meQuery, SignedOut } from "@/lib/api";
import { FEATURE, type SectionId } from "@/features/topic-index/api";
import { useFindTopics } from "@/features/topic-index/find";
import { ListsScreen, type ListsSearch, TEAM_SECTIONS, type TeamSection } from "@/features/topic-index/lists";
import { type NowSearch, NowScreen, SECTIONS } from "@/features/topic-index/now";
import { SuggestionsScreen } from "@/features/topic-index/suggestions";
import { WritesProvider } from "@/features/topic-index/writes";
import { type ConnectionsSearch, ConnectionsScreen, readSearch } from "@/features/settings/connections";
import { type AdminPath, homeOf, type Screen, SCREENS, screensFor } from "@/screens";

const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  loader: ({ context }) => context.queryClient.ensureQueryData({ ...meQuery, revalidateIfStale: true }),
  component: Root,
  pendingComponent: Loading,
  errorComponent: LoadError,
  notFoundComponent: NotFound,
});

// Which one a user gets does not change while the page is open: the features come from the deployment.
const findNothing = () => ({ hits: [], busy: false });

function Root() {
  const { data: me, error } = useSuspenseQuery(meQuery);
  return (
    <WritesProvider>
      <AppShell me={me} useFind={me.features.some((f) => f.name === FEATURE) ? useFindTopics : findNothing}>
        {error instanceof SignedOut && <SignedOutNote />}
        <Outlet />
      </AppShell>
    </WritesProvider>
  );
}

/** What this device kept is still on the screen; signing in brings the rest. */
function SignedOutNote() {
  return (
    <p role="status" className="flex-none border-b bg-surface px-3 py-2">
      サインインの有効期限が切れたため、前回の内容を表示しています。<a href={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} className="text-primary underline">サインイン</a>
    </p>
  );
}

function LoadError({ error }: ErrorComponentProps) {
  const router = useRouter();
  const { href } = useLocation();
  if (error instanceof SignedOut) {
    const next = router.options.basepath + href;
    return (
      <div className="flex min-h-[80dvh] flex-1">
        <Message action={<a href={`/login?next=${encodeURIComponent(next)}`} className={buttonVariants({ variant: "primary" })}>サインイン</a>}>サインインの有効期限が切れました。</Message>
      </div>
    );
  }
  return (
    <div className="flex min-h-[80dvh] flex-1">
      <Message action={<Button variant="primary" onClick={() => router.invalidate()}>再読み込み</Button>}>データを取得できませんでした。</Message>
    </div>
  );
}

function NotFound() {
  return <Message>ページが見つかりません。</Message>;
}

const index = createRoute({
  getParentRoute: () => root,
  path: "/",
  beforeLoad: async ({ context }) => {
    throw redirect({ to: homeOf(await context.queryClient.ensureQueryData(meQuery)), replace: true });
  },
});

/** Every screen: its title, and not found for a user whose menu does not have it. */
function ScreenFrame({ screen, children }: { screen: Screen; children: ReactNode }) {
  const { data: me } = useSuspenseQuery(meQuery);
  useEffect(() => {
    document.title = `${screen.label} · ${me.organization}`;
  }, [screen, me]);
  if (!screensFor(me).includes(screen)) return <NotFound />;
  return children;
}

function Now({ search }: { search: NowSearch }) {
  const { data: me } = useSuspenseQuery(meQuery);
  return <NowScreen search={search} enabled={me.features.some((f) => f.name === FEATURE && f.enabled)} />;
}

const screenAt = (path: Screen["path"]) => SCREENS.find((s) => s.path === path)!;

const now = createRoute({
  getParentRoute: () => root,
  path: "/now",
  validateSearch: (search: Record<string, unknown>): NowSearch => ({
    topic: typeof search.topic === "string" ? search.topic : undefined,
    section: SECTIONS.some((s) => s.id === search.section) ? (search.section as SectionId) : undefined,
  }),
  component: function NowRoute() {
    return (
      <ScreenFrame screen={screenAt("/now")}>
        <Now search={now.useSearch()} />
      </ScreenFrame>
    );
  },
});

const suggestions = createRoute({
  getParentRoute: () => root,
  path: "/suggestions",
  component: () => (
    <ScreenFrame screen={screenAt("/suggestions")}>
      <SuggestionsScreen />
    </ScreenFrame>
  ),
});

const lists = createRoute({
  getParentRoute: () => root,
  path: "/lists",
  validateSearch: (search: Record<string, unknown>): ListsSearch => ({
    list: typeof search.list === "string" ? search.list : undefined,
    topic: typeof search.topic === "string" ? search.topic : undefined,
    section: TEAM_SECTIONS.some((s) => s.id === search.section) ? (search.section as TeamSection) : undefined,
  }),
  component: function ListsRoute() {
    return (
      <ScreenFrame screen={screenAt("/lists")}>
        <ListsScreen search={lists.useSearch()} />
      </ScreenFrame>
    );
  },
});

const connections = createRoute({
  getParentRoute: () => root,
  path: "/connections",
  validateSearch: (search: Record<string, unknown>): ConnectionsSearch => readSearch(search),
  component: function ConnectionsRoute() {
    return (
      <ScreenFrame screen={screenAt("/connections")}>
        <ConnectionsScreen search={connections.useSearch()} />
      </ScreenFrame>
    );
  },
});

// Read when an admin opens one of them: most users never do (docs/adr/0017, decision 2).
const adminScreens = () => import("@/features/admin");
const adminRoute = (path: AdminPath, name: "ServicesScreen" | "AppsScreen" | "LocalServicesScreen" | "PluginsScreen") => {
  const Content = lazyRouteComponent(adminScreens, name);
  return createRoute({
    getParentRoute: () => root,
    path,
    component: () => (
      <ScreenFrame screen={screenAt(path)}>
        <Suspense fallback={<LoadingScreen title={screenAt(path).label} />}>
          <Content />
        </Suspense>
      </ScreenFrame>
    ),
  });
};

const admin = [
  adminRoute("/admin/services", "ServicesScreen"),
  adminRoute("/admin/apps", "AppsScreen"),
  adminRoute("/admin/local-services", "LocalServicesScreen"),
  adminRoute("/admin/plugins", "PluginsScreen"),
];

export function makeRouter(queryClient: QueryClient, history?: RouterHistory) {
  return createRouter({ routeTree: root.addChildren([index, now, suggestions, lists, connections, ...admin]), basepath: "/app", context: { queryClient }, history, defaultErrorComponent: LoadError });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof makeRouter>;
  }
}
