import React, { useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useAuth } from "../../context/AuthContext";
import { fbApi } from "../../lib/api";
import styles from "../../styles/Facebook.module.css";

export default function RegisterPage() {
  const router = useRouter();
  const { setUser } = useAuth();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const res = await fbApi.register({
        name: name.trim(),
        username: username.trim(),
        email: email.trim(),
        password,
      });
      setUser(res.user);
      router.push("/");
    } catch (err: any) {
      setError(err?.message || "Could not create account.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.authShell}>
      <Head>
        <title>Create account — FaceBook</title>
      </Head>

      <div className={styles.authSplit}>
        <div>
          <h1 className={styles.authBrandTitle}>facebook</h1>
          <p className={styles.authBrandSub}>
            Create your independent SocialBook account to post updates and videos.
          </p>
        </div>

        <form className={styles.authCard} onSubmit={handleSubmit}>
          <h2 style={{ margin: "0 0 4px", fontSize: 22 }}>Create a new account</h2>
          <p style={{ margin: "0 0 8px", fontSize: 13, color: "#65676b" }}>
            It&apos;s quick and easy.
          </p>
          {error && <div className={styles.alertError}>{error}</div>}
          <input
            type="text"
            className={styles.input}
            placeholder="Full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <input
            type="text"
            className={styles.input}
            placeholder="Username (e.g. creator_jane)"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
          <input
            type="email"
            className={styles.input}
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            type="password"
            className={styles.input}
            placeholder="New password (6+ characters)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={6}
            required
          />
          <button
            type="submit"
            className={styles.primaryBtn}
            style={{ height: 44, background: "#42b72a", fontSize: 16 }}
            disabled={submitting}
          >
            {submitting ? "Creating account..." : "Sign Up"}
          </button>

          <Link
            href="/auth/login"
            style={{ textAlign: "center", fontSize: 14, color: "#1877f2", marginTop: 4 }}
          >
            Already have an account?
          </Link>
        </form>
      </div>
    </div>
  );
}
