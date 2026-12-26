import React, { useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useAuth } from "../../context/AuthContext";
import { fbApi } from "../../lib/api";
import styles from "../../styles/Facebook.module.css";

export default function LoginPage() {
  const router = useRouter();
  const { setUser } = useAuth();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const res = await fbApi.login({ identifier: identifier.trim(), password });
      setUser(res.user);
      router.push("/");
    } catch (err: any) {
      setError(err?.message || "Invalid email/username or password.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.authShell}>
      <Head>
        <title>Log in — FaceBook</title>
      </Head>

      <div className={styles.authSplit}>
        <div>
          <h1 className={styles.authBrandTitle}>facebook</h1>
          <p className={styles.authBrandSub}>
            Connect with creators and share videos across your independent social feed.
          </p>
        </div>

        <form className={styles.authCard} onSubmit={handleSubmit}>
          {error && <div className={styles.alertError}>{error}</div>}
          <input
            type="text"
            className={styles.input}
            placeholder="Email or username"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
          />
          <input
            type="password"
            className={styles.input}
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button
            type="submit"
            className={styles.primaryBtn}
            style={{ height: 44, fontSize: 16 }}
            disabled={submitting}
          >
            {submitting ? "Logging in..." : "Log In"}
          </button>

          <hr style={{ border: "none", borderTop: "1px solid #e4e6eb", margin: "6px 0" }} />

          <Link
            href="/auth/register"
            className={styles.primaryBtn}
            style={{
              height: 44,
              background: "#42b72a",
              margin: "0 auto",
              padding: "0 20px",
            }}
          >
            Create new account
          </Link>
        </form>
      </div>
    </div>
  );
}
