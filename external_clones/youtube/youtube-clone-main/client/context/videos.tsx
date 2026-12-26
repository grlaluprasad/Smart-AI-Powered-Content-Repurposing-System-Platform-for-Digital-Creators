import { createContext, ReactNode, useContext, useState } from "react";
import { useQuery, RefetchOptions, RefetchQueryFilters } from "react-query";
import { getVideos } from "../api";
import { QueryKeys, Video } from "../types";

const VideoContext = createContext<{
  videos: Video[];
  isLoading: boolean;
  isError: boolean;
  search: string;
  setSearch: (q: string) => void;
  selectedCategory: string;
  setSelectedCategory: (cat: string) => void;
  refetch: <TPageData>(
    options?: (RefetchOptions & RefetchQueryFilters<TPageData>) | undefined
  ) => Promise<any>;
}>({
  videos: [],
  isLoading: false,
  isError: false,
  search: "",
  setSearch: () => undefined,
  selectedCategory: "All",
  setSelectedCategory: () => undefined,
  refetch: async () => [],
});

function VideosContextProvider({ children }: { children: ReactNode }) {
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");

  const { data, isLoading, isError, refetch } = useQuery(
    [QueryKeys.videos, search, selectedCategory],
    () =>
      getVideos({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(selectedCategory && selectedCategory !== "All"
          ? { tag: selectedCategory }
          : {}),
      }),
    {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 10_000,
    }
  );

  return (
    <VideoContext.Provider
      value={{
        videos: Array.isArray(data) ? data : [],
        isLoading,
        isError,
        search,
        setSearch,
        selectedCategory,
        setSelectedCategory,
        refetch,
      }}
    >
      {children}
    </VideoContext.Provider>
  );
}

const useVideo = () => useContext(VideoContext);

export { VideosContextProvider, useVideo };
