import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { Menu as MantineMenu } from "@mantine/core";
import {
  Bell,
  Clock,
  Home as HomeIcon,
  Logout,
  Menu2,
  Microphone,
  PlayerPlay,
  Playlist,
  Search,
  ThumbUp,
  UserCircle,
  Video,
  X,
} from "tabler-icons-react";
import { useMe } from "../context/me";
import { useVideo } from "../context/videos";
import { getAvatarColor } from "../api";
import UploadVideo from "../components/UploadVideo";
import styles from "../styles/YouTube.module.css";

function HomePageLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { user, logout } = useMe();
  const { search, setSearch, setSelectedCategory } = useVideo();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState(search);

  useEffect(() => {
    setLocalSearch(search);
  }, [search]);

  useEffect(() => {
    setMobileOpen(false);
  }, [router.asPath]);

  const handleToggleSidebar = () => {
    if (typeof window !== "undefined" && window.innerWidth <= 820) {
      setMobileOpen((v) => !v);
    } else {
      setSidebarOpen((v) => !v);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearch(localSearch);
    if (router.pathname !== "/") {
      router.push("/");
    }
  };

  const handleClearSearch = () => {
    setLocalSearch("");
    setSearch("");
  };

  const handleHomeClick = () => {
    setSearch("");
    setLocalSearch("");
    setSelectedCategory("All");
  };

  const isActive = (path: string) => router.pathname === path;
  const isChannelMe =
    router.pathname === "/channel/[userId]" &&
    (router.query.userId === "me" ||
      (user && router.query.userId === user._id));

  const sidebarClasses = [
    styles.sidebar,
    !sidebarOpen ? styles.sidebarCollapsed : "",
    mobileOpen ? styles.sidebarOpenMobile : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={styles.shell}>
      {/* Fixed YouTube-style Header */}
      <header className={styles.header}>
        <div className={styles.headerLeft}>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={handleToggleSidebar}
            aria-label="Toggle navigation"
          >
            <Menu2 size={22} />
          </button>

          <Link href="/" passHref>
            <a className={styles.brand} onClick={handleHomeClick}>
              <span className={styles.brandBadge}>
                <PlayerPlay size={14} fill="#ffffff" />
              </span>
              <span className={styles.brandText}>StreamTube</span>
            </a>
          </Link>
        </div>

        <div className={styles.headerCenter}>
          <form className={styles.searchForm} onSubmit={handleSearchSubmit}>
            <input
              id="streamtube-search"
              name="search"
              type="text"
              className={styles.searchInput}
              placeholder="Search"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              aria-label="Search videos"
            />
            {localSearch && (
              <button
                type="button"
                className={styles.searchClear}
                onClick={handleClearSearch}
                aria-label="Clear search"
              >
                <X size={16} />
              </button>
            )}
            <button
              type="submit"
              className={styles.searchBtn}
              aria-label="Search"
            >
              <Search size={19} />
            </button>
          </form>

          <button
            type="button"
            className={styles.micBtn}
            title="Voice search not available in local mode"
            aria-label="Voice search"
            onClick={() => undefined}
          >
            <Microphone size={19} />
          </button>
        </div>

        <div className={styles.headerRight}>
          {user ? (
            <>
              <UploadVideo />
              <button
                type="button"
                className={styles.iconBtn}
                title="Notifications"
                aria-label="Notifications"
                onClick={() => router.push("/subscriptions")}
              >
                <Bell size={21} />
              </button>

              <MantineMenu
                placement="end"
                control={
                  <button
                    type="button"
                    className={styles.avatarBtn}
                    style={{ background: getAvatarColor(user.username) }}
                    title={user.username}
                    aria-label="Account menu"
                  >
                    {(user.username || "U").charAt(0).toUpperCase()}
                  </button>
                }
              >
                <MantineMenu.Label>
                  {user.username}
                </MantineMenu.Label>
                <MantineMenu.Item
                  icon={<UserCircle size={16} />}
                  onClick={() => router.push(`/channel/${user._id}`)}
                >
                  Your channel
                </MantineMenu.Item>
                <MantineMenu.Item
                  icon={<Video size={16} />}
                  onClick={() => router.push(`/channel/${user._id}`)}
                >
                  Your videos
                </MantineMenu.Item>
                <MantineMenu.Item
                  icon={<ThumbUp size={16} />}
                  onClick={() => router.push("/liked")}
                >
                  Liked videos
                </MantineMenu.Item>
                <MantineMenu.Item
                  color="red"
                  icon={<Logout size={16} />}
                  onClick={async () => {
                    await logout();
                    router.push("/");
                  }}
                >
                  Sign out
                </MantineMenu.Item>
              </MantineMenu>
            </>
          ) : (
            <Link href="/auth/login" passHref>
              <a className={styles.signInBtn}>
                <UserCircle size={20} />
                <span>Sign in</span>
              </a>
            </Link>
          )}
        </div>
      </header>

      {/* Body with Sidebar + Main Content */}
      <div className={styles.body}>
        <aside className={sidebarClasses} aria-label="Sidebar navigation">
          <div className={styles.navSection}>
            <Link href="/" passHref>
              <a
                className={`${styles.navItem} ${
                  isActive("/") ? styles.navItemActive : ""
                } ${!sidebarOpen ? styles.navItemCollapsed : ""}`}
                onClick={handleHomeClick}
              >
                <HomeIcon size={21} />
                <span>Home</span>
              </a>
            </Link>

            <Link href="/subscriptions" passHref>
              <a
                className={`${styles.navItem} ${
                  isActive("/subscriptions") ? styles.navItemActive : ""
                } ${!sidebarOpen ? styles.navItemCollapsed : ""}`}
              >
                <Playlist size={21} />
                <span>Subscriptions</span>
              </a>
            </Link>
          </div>

          <div className={styles.navSection}>
            {sidebarOpen && <div className={styles.navSectionTitle}>You</div>}

            <Link
              href={user ? `/channel/${user._id}` : "/auth/login"}
              passHref
            >
              <a
                className={`${styles.navItem} ${
                  isChannelMe ? styles.navItemActive : ""
                } ${!sidebarOpen ? styles.navItemCollapsed : ""}`}
              >
                <Video size={21} />
                <span>Your videos</span>
              </a>
            </Link>

            <Link href="/liked" passHref>
              <a
                className={`${styles.navItem} ${
                  isActive("/liked") ? styles.navItemActive : ""
                } ${!sidebarOpen ? styles.navItemCollapsed : ""}`}
              >
                <ThumbUp size={21} />
                <span>Liked videos</span>
              </a>
            </Link>

            {user && sidebarOpen && (
              <Link href={`/channel/${user._id}`} passHref>
                <a className={styles.navItem}>
                  <Clock size={21} />
                  <span>My channel</span>
                </a>
              </Link>
            )}
          </div>

          {!user && sidebarOpen && (
            <div style={{ padding: "8px 12px" }}>
              <p style={{ fontSize: 13, color: "#606060", margin: "0 0 10px" }}>
                Sign in to upload videos, like, and subscribe to channels.
              </p>
              <Link href="/auth/login" passHref>
                <a className={styles.signInBtn}>
                  <UserCircle size={18} />
                  <span>Sign in</span>
                </a>
              </Link>
            </div>
          )}
        </aside>

        <div
          className={`${styles.content} ${
            !sidebarOpen ? styles.contentExpanded : ""
          }`}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export default HomePageLayout;
