import {
  Alert,
  Button,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useForm } from "@mantine/hooks";
import { showNotification } from "@mantine/notifications";
import { AxiosError } from "axios";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useState } from "react";
import { useMutation, useQueryClient } from "react-query";
import { AlertCircle, PlayerPlay } from "tabler-icons-react";
import { login } from "../../api";
import { useMe } from "../../context/me";
import { QueryKeys } from "../../types";
import styles from "../../styles/YouTube.module.css";

function LoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { refetch } = useMe();
  const [errorMsg, setErrorMsg] = useState("");

  const form = useForm({
    initialValues: {
      email: "",
      password: "",
    },
  });

  const mutation = useMutation<
    string,
    AxiosError,
    Parameters<typeof login>["0"]
  >(login, {
    onSuccess: async () => {
      setErrorMsg("");
      await refetch();
      queryClient.invalidateQueries(QueryKeys.videos);
      showNotification({
        title: "Welcome back",
        message: "You are now signed in.",
        color: "green",
      });
      router.push("/");
    },
    onError: (err: any) => {
      setErrorMsg(
        err?.response?.data || "Invalid email or password. Please try again."
      );
    },
  });

  return (
    <>
      <Head>
        <title>Sign in — StreamTube</title>
      </Head>
      <div className={styles.authPage}>
        <div className={styles.authCard}>
          <Link href="/" passHref>
            <a
              className={styles.brand}
              style={{ marginBottom: 20, display: "inline-flex" }}
            >
              <span className={styles.brandBadge}>
                <PlayerPlay size={14} fill="#ffffff" />
              </span>
              <span className={styles.brandText}>StreamTube</span>
            </a>
          </Link>

          <Title order={2} style={{ marginBottom: 4 }}>
            Sign in
          </Title>
          <Text size="sm" color="dimmed" mb={20}>
            Continue to upload videos and manage your channel.
          </Text>

          {errorMsg && (
            <Alert
              icon={<AlertCircle size={16} />}
              color="red"
              mb={16}
            >
              {errorMsg}
            </Alert>
          )}

          <form onSubmit={form.onSubmit((values) => mutation.mutate(values))}>
            <Stack spacing="md">
              <TextInput
                label="Email"
                placeholder="jane@example.com"
                required
                type="email"
                {...form.getInputProps("email")}
              />

              <PasswordInput
                label="Password"
                placeholder="Your password"
                required
                {...form.getInputProps("password")}
              />

              <Button type="submit" color="red" fullWidth loading={mutation.isLoading}>
                Sign in
              </Button>
            </Stack>
          </form>

          <Text size="sm" align="center" color="dimmed" mt={20}>
            New to StreamTube?{" "}
            <Link href="/auth/register" passHref>
              <a style={{ color: "#065fd4", fontWeight: 500 }}>
                Create an account
              </a>
            </Link>
          </Text>
        </div>
      </div>
    </>
  );
}

export default LoginPage;
