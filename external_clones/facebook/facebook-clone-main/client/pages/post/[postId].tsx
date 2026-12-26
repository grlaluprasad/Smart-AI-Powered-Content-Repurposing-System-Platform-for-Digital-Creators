import React, { useEffect, useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import Layout from "../../components/Layout";
import PostCard from "../../components/PostCard";
import { fbApi, FbPost } from "../../lib/api";
import styles from "../../styles/Facebook.module.css";

export default function PostDetailPage() {
  const router = useRouter();
  const postId = typeof router.query.postId === "string" ? router.query.postId : "";
  const [post, setPost] = useState<FbPost | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!postId) return;
    setLoading(true);
    fbApi
      .getPost(postId)
      .then(setPost)
      .catch(() => setPost(null))
      .finally(() => setLoading(false));
  }, [postId]);

  return (
    <Layout>
      <Head>
        <title>{post?.title ? `${post.title} — FaceBook` : "Post — FaceBook"}</title>
      </Head>

      {loading ? (
        <div className={styles.emptyCard}>Loading post...</div>
      ) : !post ? (
        <div className={styles.emptyCard}>
          <h3 style={{ margin: "0 0 8px", color: "#050505" }}>Post not found</h3>
          <Link href="/" className={styles.secondaryBtn}>
            Back to Home
          </Link>
        </div>
      ) : (
        <PostCard
          post={post}
          onDeleted={() => {
            router.push("/");
          }}
        />
      )}
    </Layout>
  );
}
