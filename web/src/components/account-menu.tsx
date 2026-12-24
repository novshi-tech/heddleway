import { Link } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { type ReactElement, useRef } from "react";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import type { Me } from "@/lib/api";
import { beforeSignOut } from "@/lib/writes";
import type { Screen } from "@/screens";

/** Who is signed in, and signing out. On a phone it also holds the screens that have no tab. */
export function AccountMenu({ me, screens = [], trigger, align }: { me: Me; screens?: Screen[]; trigger: ReactElement; align?: "start" | "end" }) {
  // A plain form post: the Worker clears the cookie and what the app kept on this device.
  const signOut = useRef<HTMLFormElement>(null);
  return (
    <>
      <form ref={signOut} method="post" action="/logout" hidden />
      <Menu>
        <MenuTrigger render={trigger} />
        <MenuContent align={align}>
          <div className="border-b px-2.5 pt-1.5 pb-2">
            <p className="font-semibold">{me.user.name}</p>
            <p className="text-xs text-muted">{me.organization}</p>
            {/* An admin is set by this ID in the deployment's settings. */}
            <p className="mt-1 max-w-64 text-xs break-all text-muted select-all">ユーザー ID: {me.user.id}</p>
          </div>
          {screens.map((s) => (
            <MenuItem key={s.path} render={<Link to={s.path} />}>
              <s.icon aria-hidden size={16} />
              {s.label}
            </MenuItem>
          ))}
          <MenuItem onClick={async () => {
              await Promise.all([...beforeSignOut].map((finish) => finish()));
              signOut.current?.requestSubmit();
            }}>
            <LogOut aria-hidden size={16} />
            サインアウト
          </MenuItem>
        </MenuContent>
      </Menu>
    </>
  );
}
