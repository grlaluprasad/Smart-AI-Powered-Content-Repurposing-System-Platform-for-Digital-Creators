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
import { Eye, EyeOff, Loader2, Check, User, Mail, Lock, ShieldAlert } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";
import { authApi, extractApiErrorMessage } from "@/lib/api";

const schema = z.object({
  name: z.string().min(2, "Full name must be at least 2 characters"),
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});
type FormValues = z.infer<typeof schema>;

export default function RegisterPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const router = useRouter();
  const { toast } = useToast();
  const { setUser, addRegisteredUser } = useAppStore();

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
    },
  });

  const password = watch("password") || "";
  const rules = [
    { label: "8+ characters", pass: password.length >= 8 },
    { label: "1 number", pass: /\d/.test(password) },
    { label: "1 uppercase", pass: /[A-Z]/.test(password) },
  ];

  const onSubmit = async (data: FormValues) => {
    setRegisterError(null);
    try {
      // 1. Attempt backend account creation
      let userId = `usr-${Date.now()}`;
      try {
        const res = await authApi.register({
          name: data.name.trim(),
          email: data.email.trim(),
          password: data.password.trim(),
        });
        if (res.data?.data?.id) {
          userId = String(res.data.data.id);
        }
      } catch (backendErr: any) {
        // If conflict (email already registered), show error
        if (backendErr?.response?.status === 409 || backendErr?.response?.status === 400) {
          const msg = extractApiErrorMessage(backendErr, "An account with this email already exists.");
          setRegisterError(msg);
          toast({ title: "Registration failed", description: msg, variant: "destructive" });
          return;
        }
        console.warn("Backend registration endpoint unavailable, storing local session:", backendErr?.message);
      }

      // 2. Provision user in app store
      const newUser = {
        id: userId,
        name: data.name.trim(),
        email: data.email.trim(),
        role: "user" as const,
        isAdmin: false,
        plan: "Pro",
        status: "Active" as const,
        joinedAt: "Today",
      };

      setUser(newUser);
      addRegisteredUser(newUser);

      toast({
        title: "Account created",
        description: `Welcome to Repurpose AI, ${data.name.split(" ")[0]}.`,
        variant: "success",
      });

      router.push("/dashboard");
    } catch (err: any) {
      const msg = extractApiErrorMessage(err, "Failed to create account. Please try again.");
      setRegisterError(msg);
      toast({ title: "Error", description: msg, variant: "destructive" });
    }
  };

  return (
    <AuthShell
      title="Create workspace account"
      description="Start turning long video recordings into multi-platform assets."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-foreground hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <div className="space-y-4">
        {registerError && (
          <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{registerError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="name" className="text-xs font-medium">
              Full name
            </Label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground stroke-[1.5]" />
              <Input
                id="name"
                placeholder="Jordan Lee"
                className="h-9 pl-9 text-xs rounded-md"
                autoComplete="name"
                {...register("name")}
              />
            </div>
            {errors.name && (
              <p className="text-[11px] text-destructive">{errors.name.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-xs font-medium">
              Work email address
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
            <Label htmlFor="password" className="text-xs font-medium">
              Create password
            </Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground stroke-[1.5]" />
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                placeholder="At least 8 characters"
                className="h-9 pl-9 pr-9 text-xs rounded-md"
                autoComplete="new-password"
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

            {/* Validation Checklist */}
            <div className="flex flex-wrap gap-2.5 pt-1 text-[11px] font-mono">
              {rules.map((r) => (
                <span
                  key={r.label}
                  className={cn(
                    "flex items-center gap-1",
                    r.pass ? "text-success font-medium" : "text-muted-foreground"
                  )}
                >
                  <Check className={cn("h-3 w-3 stroke-[2]", !r.pass && "opacity-30")} />
                  {r.label}
                </span>
              ))}
            </div>
          </div>

          <Button
            type="submit"
            className="w-full h-9 text-xs font-medium mt-2"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                Creating account...
              </>
            ) : (
              "Create workspace account"
            )}
          </Button>

          <p className="text-center text-[11px] text-muted-foreground">
            By registering, you agree to the Studio Terms of Service and Privacy Policy.
          </p>
        </form>
      </div>
    </AuthShell>
  );
}
