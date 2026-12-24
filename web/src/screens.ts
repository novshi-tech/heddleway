import { Blocks, Inbox, KeyRound, List, type LucideIcon, Package, Plug, Server, Sparkles } from "lucide-react";
import type { Me } from "./lib/api";

// Every screen of the app, in menu order (docs/adr/0017, decision 5). `current` is the
// server-rendered page that does the job until the screen is built.

export interface Screen {
  path: "/now" | "/suggestions" | "/lists" | "/connections" | "/admin/services" | "/admin/apps" | "/admin/local-services" | "/admin/plugins";
  label: string;
  icon: LucideIcon;
  section: "業務" | "設定" | "管理";
  current: string;
}

const TOPIC_INDEX = "topic-index";

export const SCREENS: Screen[] = [
  { path: "/now", label: "今やること", icon: Inbox, section: "業務", current: "/features/topic-index" },
  { path: "/suggestions", label: "提案", icon: Sparkles, section: "業務", current: "/features/topic-index/suggestions" },
  { path: "/lists", label: "リスト", icon: List, section: "業務", current: "/features/topic-index/lists" },
  { path: "/connections", label: "接続・連携", icon: Plug, section: "設定", current: "/connections" },
  { path: "/admin/services", label: "サービス管理", icon: Blocks, section: "管理", current: "/admin/services" },
  { path: "/admin/apps", label: "アプリ管理", icon: KeyRound, section: "管理", current: "/admin/apps" },
  { path: "/admin/local-services", label: "ローカルサービス管理", icon: Server, section: "管理", current: "/admin/local-services" },
  { path: "/admin/plugins", label: "プラグイン管理", icon: Package, section: "管理", current: "/admin/plugins" },
];

/** What the menu offers this user. The Worker checks every request by itself; this only keeps the menu tidy. */
export function screensFor(me: Me): Screen[] {
  const topicIndex = me.features.some((f) => f.name === TOPIC_INDEX);
  return SCREENS.filter((s) => (s.path === "/admin/local-services" ? me.admin && me.tunnel : s.section === "業務" ? topicIndex : s.section === "管理" ? me.admin : true));
}

/** Where `/app` leads: the topic index for members of a list, the connections for everyone else (docs/adr/0011). */
export function homeOf(me: Me): Screen["path"] {
  return me.features.some((f) => f.name === TOPIC_INDEX && f.home) ? "/now" : "/connections";
}
