import { type QueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createRootRouteWithContext, createRoute, createRouter, type ErrorComponentProps, Outlet, redirect, type RouterHistory, useLocation, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { AppShell } from "@/components/app-shell";
import { Message } from "@/components/message";
import { ScreenHeader } from "@/components/screen-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { meQuery, SignedOut } from "@/lib/api";
import { homeOf, type Screen, SCREENS, screensFor } from "@/screens";

const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  loader: ({ context }) => context.queryClient.ensureQueryData(meQuery),
  component: Root,
  pendingComponent: () => <Message>読み込んでいます…</Message>,
  errorComponent: LoadError,
  notFoundComponent: NotFound,
});

function Root() {
  const { data: me } = useSuspenseQuery(meQuery);
  return (
    <AppShell me={me}>
      <Outlet />
    </AppShell>
  );
}

function LoadError({ error }: ErrorComponentProps) {
  const router = useRouter();
  const { href } = useLocation();
  if (error instanceof SignedOut) {
    const next = router.options.basepath + href;
    return (
      <div className="flex min-h-dvh">
        <Message action={<a href={`/login?next=${encodeURIComponent(next)}`} className={buttonVariants({ variant: "primary" })}>サインイン</a>}>サインインの有効期限が切れました。</Message>
      </div>
    );
  }
  return (
    <div className="flex min-h-dvh">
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

/** Stands in for a screen until it is built: the server-rendered page does the job. */
function Upcoming({ screen }: { screen: Screen }) {
  const { data: me } = useSuspenseQuery(meQuery);
  useEffect(() => {
    document.title = `${screen.label} · ${me.organization}`;
  }, [screen, me]);
  if (!screensFor(me).includes(screen)) return <NotFound />;
  return (
    <>
      <ScreenHeader title={screen.label} />
      <Message action={<a href={screen.current} className={buttonVariants({ variant: "primary" })}>現在の画面を開く</a>}>この画面は準備中です。</Message>
    </>
  );
}

const screens = SCREENS.map((screen) => createRoute({ getParentRoute: () => root, path: screen.path, component: () => <Upcoming screen={screen} /> }));

export function makeRouter(queryClient: QueryClient, history?: RouterHistory) {
  return createRouter({ routeTree: root.addChildren([index, ...screens]), basepath: "/app", context: { queryClient }, history, defaultErrorComponent: LoadError });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof makeRouter>;
  }
}
