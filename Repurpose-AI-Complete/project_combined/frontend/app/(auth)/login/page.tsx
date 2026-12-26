"use client";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/shared/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff, Loader2, Mail, Lock, CheckCircle2, ShieldAlert } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAppStore } from "@/store/useAppStore";
import { authApi, userApi, extractApiErrorMessage } from "@/lib/api";

const schema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(4, "Password must be at least 4 characters"),
});
type FormValues = z.infer<typeof schema>;

export default function LoginPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const router = useRouter();
  const { setUser } = useAppStore();
  const { toast } = useToast();

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const onSubmit = async (data: FormValues) => {
    setAuthError(null);
    try {
      // 1. Attempt real backend authentication
      let profileData: any = null;
      try {
        const loginRes = await authApi.login({
          email: data.email.trim(),
          password: data.password.trim(),
        });
        const token = loginRes.data?.data?.access_token;
        if (token && typeof window !== "undefined") {
          localStorage.setItem("access_token", token);
          if (rememberMe) {
            localStorage.setItem("remember_email", data.email.trim());
          } else {
            localStorage.removeItem("remember_email");
          }
          // Fetch authenticated user profile
          const meRes = await userApi.getProfile();
          profileData = meRes.data?.data;
        }
      } catch (backendErr: any) {
        const msg = extractApiErrorMessage(backendErr, "Invalid email or password.");
        setAuthError(msg);
        toast({
          title: "Authentication Failed",
          description: msg,
          variant: "destructive",
        });
        return;
      }

      // 2. Set active user in app store based on authenticated profile
      const userRole = (profileData?.role || "user").toLowerCase();
      const isAdmin = userRole === "admin";

      const userName =
        profileData?.name ||
        data.email.split("@")[0].replace(/[._]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

      setUser({
        id: profileData?.id ? String(profileData.id) : `usr-${Date.now()}`,
        name: userName,
        email: data.email.trim(),
        role: isAdmin ? "admin" : "user",
        isAdmin,
        plan: profileData?.plan || (isAdmin ? "Enterprise" : "Pro"),
        status: "Active",
      });

      toast({
        title: "Signed in successfully",
        description: `Welcome back, ${userName}.`,
        variant: "success",
      });

      // 3. Role-based redirection: Admins to /admin, regular users to /dashboard
      if (isAdmin) {
        router.push("/admin");
      } else {
        router.push("/dashboard");
      }
    } catch (err: any) {
      const msg = extractApiErrorMessage(err, "Failed to sign in. Please verify your credentials.");
      setAuthError(msg);
      toast({
        title: "Error",
        description: msg,
        variant: "destructive",
      });
    }
  };

  return (
    <AuthShell
      title="Sign in to workspace"
      description="Enter your credentials to continue to Repurpose AI Studio."
      footer={
        <>
          Don&apos;t have an account?{" "}
          <Link href="/register" className="font-medium text-foreground hover:underline">
            Sign up free
          </Link>
        </>
      }
    >
      <div className="space-y-5">
        {/* Auth Error Banner */}
        {authError && (
          <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{authError}</span>
          </div>
        )}

        {/* Login Form */}
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-xs font-medium">
              Email address
            </Label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground stroke-[1.5]" />
              <Input
                id="email"
                type="email"
                placeholder="you@example.com"
                className="h-9 pl-9 text-xs rounded-md"
                autoComplete="email"
                {...register("email")}
              />
            </div>
            {errors.email && (
              <p className="text-[11px] text-destructive">{errors.email.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="password" className="text-xs font-medium">
                Password
              </Label>
              <Link
                href="/forgot-password"
                className="text-[11px] text-muted-foreground hover:text-foreground transition-colors"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground stroke-[1.5]" />
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                placeholder="••••••••"
                className="h-9 pl-9 pr-9 text-xs rounded-md"
                autoComplete="current-password"
                {...register("password")}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="h-4 w-4 stroke-[1.5]" /> : <Eye className="h-4 w-4 stroke-[1.5]" />}
              </button>
            </div>
            {errors.password && (
              <p className="text-[11px] text-destructive">{errors.password.message}</p>
            )}
          </div>

          {/* Remember Me Checkbox */}
          <div className="flex items-center justify-between pt-0.5">
            <label className="flex items-center gap-2 cursor-pointer text-xs text-muted-foreground select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-3.5 w-3.5 rounded border border-border bg-secondary accent-primary text-primary focus:ring-0"
              />
              <span>Remember me on this browser</span>
            </label>
          </div>

          {/* Submit Button */}
          <Button
            type="submit"
            className="w-full h-9 text-xs font-medium"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                Signing in...
              </>
            ) : (
              "Sign in to workspace"
            )}
          </Button>
        </form>
      </div>
    </AuthShell>
  );
}
