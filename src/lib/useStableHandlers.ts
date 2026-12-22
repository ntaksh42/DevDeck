import { useState } from "react";
import { useLatestRef } from "./useLatestRef";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handlers = Record<string, (...args: any[]) => unknown>;

/**
 * The same handlers with identities that never change, each calling the newest
 * version. For event handlers passed to a React.memo'd child. Do not use it for
 * functions the child calls while rendering: it would not redraw when their
 * result changes. The set of names is fixed on the first render.
 */
export function useStableHandlers<T extends Handlers>(handlers: T): T {
  const latest = useLatestRef(handlers);
  const [stable] = useState(
    () => Object.fromEntries(Object.keys(handlers).map((name) => [name, (...args: unknown[]) => latest.current[name](...args)])) as T,
  );
  return stable;
}
