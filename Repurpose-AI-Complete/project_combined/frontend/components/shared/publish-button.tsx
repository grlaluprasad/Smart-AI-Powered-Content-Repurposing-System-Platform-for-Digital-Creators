"use client";

import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import {
  buildPublishUrl,
  savePendingPublishSelection,
  type PublishVideoPayload,
} from "@/lib/publish";

interface PublishVideoButtonProps extends PublishVideoPayload {
  label?: string;
  size?: ButtonProps["size"];
  variant?: ButtonProps["variant"];
  className?: string;
  disabled?: boolean;
}

export function PublishVideoButton({
  label = "Publish",
  size = "sm",
  variant = "default",
  className,
  disabled,
  ...payload
}: PublishVideoButtonProps) {
  const router = useRouter();

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!payload.videoUrl || disabled) return;
    savePendingPublishSelection(payload);
    router.push(buildPublishUrl(payload));
  };

  return (
    <Button
      type="button"
      size={size}
      variant={variant}
      disabled={disabled || !payload.videoUrl}
      onClick={handleClick}
      className={className ? `gap-1.5 ${className}` : "gap-1.5"}
    >
      <Send className="h-3.5 w-3.5" />
      {label}
    </Button>
  );
}
