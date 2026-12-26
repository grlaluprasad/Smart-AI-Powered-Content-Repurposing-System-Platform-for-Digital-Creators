import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  Bell,
  Home,
  LogOut,
  PlusSquare,
  Search,
  User as UserIcon,
  Video,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { mediaFullUrl } from "../lib/api";
import styles from "../styles/Facebook.module.css";

export function UserAvatar({
  name,
  avatarUrl,
  size = 40,
}: {
  name?: string;
  avatarUrl?: string | null;
  size?: number;
}) {
  const initial = (name || "U").trim().charAt(0).toUpperCase();
  return (
    <span
      className={styles.avatar}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
    >
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={mediaFullUrl(avatarUrl)} alt={name || "User"} />
      ) : (
        initial
      )}
    </span>
  );
}

export default function Layout({
  children,
  onSearch,
  wide = false,
}: {
  children: React.ReactNode;
  onSearch?: (q: string) => void;
  wide?: boolean;
}) {
  const router = useRouter();
  const { user, logout } = useAuth();
  const [searchText, setSearchText] = useState("");

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (onSearch) {
      onSearch(searchText);
    } else {
      router.push(searchText ? `/?search=${encodeURIComponent(searchText)}` : "/");
    }
  };

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.headerLeft}>
          <Link href="/" className={styles.fbLogo} aria-label="FaceBook Home">
            f
          </Link>
          <form className={styles.searchWrap} onSubmit={handleSearch}>
            <Search size={16} className={styles.searchIcon} />
            <input
              id="fb-search"
              name="search"
              type="text"
              className={styles.searchInput}
              placeholder="Search SocialBook"
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value);
                if (onSearch && !e.target.value) onSearch("");
              }}
            />
          </form>
        </div>

        <nav className={styles.headerCenter} aria-label="Primary navigation">
          <Link
            href="/"
            className={`${styles.navTab} ${
              router.pathname === "/" ? styles.navTabActive : ""
            }`}
            title="Home"
          >
            <Home size={24} />
          </Link>
          <Link
            href="/watch"
            className={`${styles.navTab} ${
              router.pathname === "/watch" ? styles.navTabActive : ""
            }`}
            title="Watch Videos"
          >
            <Video size={24} />
          </Link>
          <Link
            href={user ? `/profile/${user.id}` : "/auth/login"}
            className={`${styles.navTab} ${
              router.pathname.startsWith("/profile") ? styles.navTabActive : ""
            }`}
            title="Profile"
          >
            <UserIcon size={24} />
          </Link>
        </nav>

        <div className={styles.headerRight}>
          {user ? (
            <>
              <Link
                href="/?create=1"
                className={styles.circleBtn}
                title="Create Post"
                aria-label="Create Post"
              >
                <PlusSquare size={20} />
              </Link>
              <Link
                href="/watch"
                className={styles.circleBtn}
                title="Notifications"
                aria-label="Notifications"
              >
                <Bell size={20} />
              </Link>
              <Link href={`/profile/${user.id}`} title={user.name}>
                <UserAvatar name={user.name} avatarUrl={user.avatarUrl} size={38} />
              </Link>
              <button
                type="button"
                className={styles.circleBtn}
                title="Log out"
                aria-label="Log out"
                onClick={async () => {
                  await logout();
                  router.push("/auth/login");
                }}
              >
                <LogOut size={18} />
              </button>
            </>
          ) : (
            <>
              <Link href="/auth/login" className={styles.secondaryBtn}>
                Log in
              </Link>
              <Link href="/auth/register" className={styles.primaryBtn}>
                Sign up
              </Link>
            </>
          )}
        </div>
      </header>

      {wide ? (
        <main className={styles.feedOnly}>{children}</main>
      ) : (
        <div className={styles.layout}>
          <aside className={styles.leftSidebar}>
            {user && (
              <Link href={`/profile/${user.id}`} className={styles.sideItem}>
                <UserAvatar name={user.name} avatarUrl={user.avatarUrl} size={32} />
                <span>{user.name}</span>
              </Link>
            )}
            <Link href="/" className={styles.sideItem}>
              <Home size={22} color="#1877f2" />
              <span>Home Feed</span>
            </Link>
            <Link href="/watch" className={styles.sideItem}>
              <Video size={22} color="#1877f2" />
              <span>Watch Videos</span>
            </Link>
            <Link
              href={user ? `/profile/${user.id}` : "/auth/login"}
              className={styles.sideItem}
            >
              <UserIcon size={22} color="#1877f2" />
              <span>Profile</span>
            </Link>
            <Link
              href={user ? "/?create=1" : "/auth/login"}
              className={styles.sideItem}
            >
              <PlusSquare size={22} color="#42b72a" />
              <span>Create Post</span>
            </Link>
          </aside>

          <main className={styles.feedColumn}>{children}</main>

          <aside className={styles.rightSidebar}>
            <div className={styles.sideCard}>
              <h3 className={styles.sideTitle}>SocialBook</h3>
              <p style={{ fontSize: 13, color: "#65676b", margin: 0, lineHeight: 1.5 }}>
                Independent Facebook-style social network connected to Repurpose.ai
                via authenticated multipart REST APIs.
              </p>
            </div>
            <div className={styles.sideCard}>
              <h3 className={styles.sideTitle}>Quick Links</h3>
              <Link href="/watch" className={styles.sideItem}>
                <Video size={18} color="#1877f2" />
                <span>Browse Videos</span>
              </Link>
              {user && (
                <Link href={`/profile/${user.id}`} className={styles.sideItem}>
                  <UserIcon size={18} color="#1877f2" />
                  <span>My Uploads</span>
                </Link>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
