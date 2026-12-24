import { useState } from "react";
import { Refused, SignedOut } from "./api";

/** One request at a time from a form or a box, and what to say when it did not work. */
export function useAction() {
  const [state, setState] = useState({ busy: false, error: "" });
  return {
    ...state,
    reset: () => setState({ busy: false, error: "" }),
    run: async <T>(work: () => Promise<T>, done?: (result: T) => void) => {
      if (state.busy) return;
      setState({ busy: true, error: "" });
      try {
        const result = await work();
        setState({ busy: false, error: "" });
        done?.(result);
      } catch (error) {
        setState({ busy: false, error: messageOf(error) });
      }
    },
  };
}

function messageOf(error: unknown): string {
  if (error instanceof SignedOut) return "サインインの有効期限が切れました。再読み込みしてサインインしてください。";
  if (error instanceof Refused) return error.reason ?? "他の場所で変更されたため、実行できませんでした。再読み込みしてください。";
  return "実行できませんでした。時間をおいて再度操作してください。";
}
