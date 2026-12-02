"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  apiFetch,
  AuthMeResponse,
  getStoredToken,
  setStoredToken,
} from "@/lib/api-client";
import { UserDTO } from "@/lib/mappers";

interface AuthContextValue {
  user: UserDTO | null;
  loading: boolean;
  loginWithToken: (token: string, user: UserDTO) => void;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const PUBLIC_PATHS = ["/login", "/register"];

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const pathname = usePathname();
  const router = useRouter();

  const refreshUser = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch<AuthMeResponse>("/api/auth/me");
      setUser(data.user);
    } catch {
      setStoredToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void refreshUser();
    }, 0);
    return () => clearTimeout(t);
  }, [refreshUser]);

  useEffect(() => {
    if (loading) return;
    const isPublic = PUBLIC_PATHS.includes(pathname);
    if (!user && !isPublic) {
      router.replace("/login");
    } else if (user && isPublic) {
      router.replace("/");
    } else if (user && pathname.startsWith("/admin") && user.role !== "ADMIN") {
      router.replace("/");
    }
  }, [loading, user, pathname, router]);

  const loginWithToken = useCallback((token: string, nextUser: UserDTO) => {
    setStoredToken(token);
    setUser(nextUser);
    setLoading(false);
  }, []);

  const logout = useCallback(() => {
    setStoredToken(null);
    setUser(null);
    router.replace("/login");
  }, [router]);

  return (
    <AuthContext.Provider
      value={{ user, loading, loginWithToken, logout, refreshUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
