import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
} from "react";
import {
  useQuery,
  useQueryClient,
  RefetchOptions,
  RefetchQueryFilters,
} from "react-query";
import { getSession, logoutUser } from "../api";
import { Me, QueryKeys } from "../types";

const MeContext = createContext<{
  user: Me | null;
  isLoading: boolean;
  refetch: <TPageData>(
    options?: (RefetchOptions & RefetchQueryFilters<TPageData>) | undefined
  ) => Promise<any>;
  logout: () => Promise<void>;
}>({
  user: null,
  isLoading: false,
  refetch: async () => null,
  logout: async () => undefined,
});

function MeContextProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { data, isLoading, refetch } = useQuery(QueryKeys.me, getSession, {
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });

  const logout = useCallback(async () => {
    try {
      await logoutUser();
    } finally {
      queryClient.setQueryData(QueryKeys.me, null);
      queryClient.invalidateQueries(QueryKeys.videos);
      queryClient.removeQueries(QueryKeys.myVideos);
      queryClient.removeQueries(QueryKeys.likedVideos);
      queryClient.removeQueries(QueryKeys.subscriptions);
    }
  }, [queryClient]);

  return (
    <MeContext.Provider value={{ user: data ?? null, isLoading, refetch, logout }}>
      {children}
    </MeContext.Provider>
  );
}

const useMe = () => useContext(MeContext);

export { MeContextProvider, useMe };
