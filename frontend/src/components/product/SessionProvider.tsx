"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  createSessionStore,
  initialSession,
  type Session,
} from "../../lib/product-session";
const Context = createContext(createSessionStore());
function browserStorage() {
  try {
    return typeof window === "undefined" ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}
export function SessionProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createSessionStore);
  useEffect(() => {
    try {
      store.hydrate(sessionStorage);
    } catch {
      /* private browsing */
    }
  }, [store]);
  return <Context.Provider value={store}>{children}</Context.Provider>;
}
export function useSession() {
  const store = useContext(Context);
  const state = useSyncExternalStore(
    store.subscribe,
    store.get,
    () => initialSession,
  );
  return {
    state,
    update: (fn: (s: Session) => Session) => {
      const storage = browserStorage();
      if (storage) store.hydrate(storage);
      store.update(fn, storage);
    },
  };
}
export function useSimField<K extends keyof Session["sim"]>(
  key: K,
): [Session["sim"][K], (v: SetStateAction<Session["sim"][K]>) => void] {
  const { state, update } = useSession();
  return [
    state.sim[key],
    (v) =>
      update((s) => ({
        ...s,
        sim: {
          ...s.sim,
          [key]:
            typeof v === "function"
              ? (v as (prev: Session["sim"][K]) => Session["sim"][K])(
                  s.sim[key],
                )
              : v,
        },
      })),
  ];
}
