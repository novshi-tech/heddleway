import { Message } from "@/components/message";
import { Screen } from "@/components/screen";
import { ScreenHeader } from "@/components/screen-header";

/** In place of what is on its way. It appears after a moment, so that a quick answer does not flash it. */
export const Loading = () => (
  <div role="status" className="flex flex-1 animate-appear flex-col">
    <Message>読み込んでいます…</Message>
  </div>
);

/** A screen before its first data: its header is already where it will stay. */
export const LoadingScreen = ({ title }: { title: string }) => (
  <Screen>
    <ScreenHeader title={title} />
    <Loading />
  </Screen>
);

/** On what stays on the screen until its successor arrives: dimmed, once that takes longer than a moment. */
export const AWAITING_NEXT = "opacity-60 transition-opacity delay-200";
