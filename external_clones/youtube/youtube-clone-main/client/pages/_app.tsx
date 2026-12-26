import "../styles/globals.css";
import { AppProps } from "next/app";
import Head from "next/head";
import { QueryClient, QueryClientProvider } from "react-query";
import { MantineProvider } from "@mantine/core";
import { NotificationsProvider } from "@mantine/notifications";
import { NextPage } from "next";
import { ReactElement, ReactNode, useState } from "react";
import { MeContextProvider } from "../context/me";
import { VideosContextProvider } from "../context/videos";

type NextPageWithLayout = NextPage & {
  getLayout?: (page: ReactElement) => ReactNode;
};

type AppPropsWithLayout = AppProps & {
  Component: NextPageWithLayout;
};

export default function App(props: AppPropsWithLayout) {
  const { Component, pageProps } = props;

  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            refetchOnWindowFocus: false,
            staleTime: 30_000,
          },
        },
      })
  );

  const getLayout = Component.getLayout ?? ((page) => page);

  return (
    <>
      <Head>
        <title>StreamTube — Video Platform</title>
        <meta
          name="viewport"
          content="minimum-scale=1, initial-scale=1, width=device-width"
        />
      </Head>

      <MantineProvider
        withGlobalStyles
        withNormalizeCSS
        theme={{
          colorScheme: "light",
          fontFamily:
            '"Roboto", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif',
          primaryColor: "red",
        }}
      >
        <NotificationsProvider position="bottom-left">
          <QueryClientProvider client={queryClient}>
            <MeContextProvider>
              <VideosContextProvider>
                {getLayout(
                  <main>
                    <Component {...pageProps} />
                  </main>
                )}
              </VideosContextProvider>
            </MeContextProvider>
          </QueryClientProvider>
        </NotificationsProvider>
      </MantineProvider>
    </>
  );
}
