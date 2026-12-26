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
import { showNotification, updateNotification } from "@mantine/notifications";
import { AxiosError } from "axios";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useState } from "react";
import { useMutation } from "react-query";
import { AlertCircle, PlayerPlay } from "tabler-icons-react";
import { registerUser } from "../../api";
import styles from "../../styles/YouTube.module.css";

function RegisterPage() {
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState("");

  const form = useForm({
    initialValues: {
      email: "",
      username: "",
      password: "",
      confirmPassword: "",
    },
  });

  const mutation = useMutation<
    string,
    AxiosError,
    Parameters<typeof registerUser>["0"]
  >(registerUser, {
    onMutate: () => {
      setErrorMsg("");
      showNotification({
        id: "register",
        title: "Creating account",
        message: "Please wait...",
        loading: true,
      });
    },
    onSuccess: () => {
      updateNotification({
        id: "register",
        title: "Account created",
        message: "You can now sign in.",
        color: "green",
      });
      router.push("/auth/login");
    },
    onError: (err: any) => {
      const msg = err?.response?.data || "Could not create account.";
      setErrorMsg(typeof msg === "string" ? msg : "Could not create account.");
      updateNotification({
        id: "register",
        title: "Registration failed",
        message: typeof msg === "string" ? msg : "Could not create account.",
        color: "red",
      });
    },
  });

  return (
    <>
      <Head>
        <title>Create account — StreamTube</title>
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
            Create your account
          </Title>
          <Text size="sm" color="dimmed" mb={20}>
            Join StreamTube to publish and share your videos.
          </Text>

          {errorMsg && (
            <Alert icon={<AlertCircle size={16} />} color="red" mb={16}>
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
              <TextInput
                label="Channel Name / Username"
                placeholder="yourchannel"
                required
                {...form.getInputProps("username")}
              />
              <PasswordInput
                label="Password"
                placeholder="At least 6 characters"
                required
                {...form.getInputProps("password")}
              />
              <PasswordInput
                label="Confirm password"
                placeholder="Repeat your password"
                required
                {...form.getInputProps("confirmPassword")}
              />

              <Button type="submit" color="red" fullWidth loading={mutation.isLoading}>
                Create account
              </Button>
            </Stack>
          </form>

          <Text size="sm" align="center" color="dimmed" mt={20}>
            Already have an account?{" "}
            <Link href="/auth/login" passHref>
              <a style={{ color: "#065fd4", fontWeight: 500 }}>Sign in</a>
            </Link>
          </Text>
        </div>
      </div>
    </>
  );
}

export default RegisterPage;
