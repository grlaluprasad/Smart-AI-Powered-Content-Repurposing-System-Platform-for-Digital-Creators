"use client";
import { useState, useRef, useEffect } from "react";
import {
  Sparkles,
  X,
  Send,
  Bot,
  Copy,
  Check,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { copilotApi } from "@/lib/api";
import { MarkdownMessage } from "@/components/shared/markdown-message";

interface Message {
  id: string;
  sender: "user" | "bot";
  text: string;
  timestamp: string;
  isError?: boolean;
}

const WELCOME_MESSAGE: Message = {
  id: "m-welcome",
  sender: "bot",
  text: "I am your Repurpose AI Assistant, part of the Smart AI-Powered Content Repurposing System for Digital Creators.\n\nAsk anything about video editing (trimming, splitting, 9:16 vertical formatting), content repurposing strategies, viral hooks, or navigating tools like Video Summarizer, AI Clipper, and Video Editor.",
  timestamp: "12:00",
};

const PRESET_QUESTIONS = [
  "Turn lengthy video into Shorts and Reels",
  "5 viral hooks for educational videos",
  "Trimming vs splitting clips",
  "Repurposing long-form videos for Facebook",
];

export function AiHelpBot() {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [messages, setMessages] = useState<Message[]>([WELCOME_MESSAGE]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesRef = useRef<Message[]>(messages);
  const inFlightRef = useRef<boolean>(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isTyping, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const resetTextareaHeight = () => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "36px";
    }
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleResetChat = () => {
    if (inFlightRef.current && abortControllerRef.current) {
      abortControllerRef.current.abort();
      inFlightRef.current = false;
    }
    setIsTyping(false);
    setInput("");
    setMessages([
      {
        id: `m-${Date.now()}`,
        sender: "bot",
        text: "Conversation cleared. How can I help with your content today?",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
    resetTextareaHeight();
  };

  const handleSend = async (customPrompt?: string) => {
    const textToSend = (customPrompt || input).trim();
    if (!textToSend || inFlightRef.current) return;

    const userMessage: Message = {
      id: `u-${Date.now()}`,
      sender: "user",
      text: textToSend,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    const nextMessages = [...messagesRef.current, userMessage];
    setMessages(nextMessages);
    setInput("");
    resetTextareaHeight();
    setIsTyping(true);
    inFlightRef.current = true;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const historyPayload = nextMessages
        .filter((m) => !m.isError)
        .map((m) => ({
          sender: m.sender,
          text: m.text,
        }));

      const res = await copilotApi.chat(textToSend, historyPayload, controller.signal);

      const botReply =
        res.data?.data?.reply ||
        res.data?.reply ||
        res.data?.data?.response ||
        res.data?.response;
      if (!botReply) {
        throw new Error(res.data?.detail || "Empty response from Repurpose AI");
      }

      const botMessage: Message = {
        id: `b-${Date.now()}`,
        sender: "bot",
        text: botReply,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };

      setMessages((prev) => [...prev, botMessage]);
    } catch (err: any) {
      if (err.name === "CanceledError" || err.name === "AbortError") {
        return;
      }
      console.error("Repurpose AI Chat Error:", err);
      const errorMsg =
        err.response?.data?.detail ||
        err.response?.data?.message ||
        err.message ||
        "Could not connect to Repurpose AI service";

      const errBotMessage: Message = {
        id: `err-${Date.now()}`,
        sender: "bot",
        text: `Error: ${errorMsg}`,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        isError: true,
      };

      setMessages((prev) => [...prev, errBotMessage]);
      toast({
        title: "Repurpose AI Error",
        description: errorMsg,
        variant: "destructive",
      });
    } finally {
      setIsTyping(false);
      inFlightRef.current = false;
      abortControllerRef.current = null;
    }
  };

  return (
    <>
      {/* Quiet Capsule Trigger Button */}
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-2.5 text-xs font-medium text-foreground shadow-md transition-colors hover:bg-secondary active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          aria-label="Open Repurpose AI Assistant"
          aria-expanded={isOpen}
        >
          <span className="flex h-2 w-2 rounded-full bg-success" aria-hidden="true" />
          <Bot className="h-4 w-4 stroke-[1.5] text-foreground" aria-hidden="true" />
          <span>Repurpose AI</span>
        </button>
      )}

      {/* Floating Chat Drawer */}
      {isOpen && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Repurpose AI Assistant"
          className="fixed bottom-5 right-5 z-50 flex w-[calc(100vw-2.5rem)] max-w-sm sm:max-w-md flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg transition-all animate-in fade-in"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border bg-secondary/40 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <div className="flex h-6 w-6 items-center justify-center rounded-md border border-border bg-secondary text-foreground">
                <Bot className="h-3.5 w-3.5 stroke-[1.5]" />
              </div>
              <div>
                <p className="text-xs font-medium text-foreground">Repurpose AI Assistant</p>
                <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" />
                  Gemini Active
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={handleResetChat}
                className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                title="Clear chat"
                aria-label="Clear chat"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setIsOpen(false)}
                className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                aria-label="Close assistant"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Messages Scroll Area */}
          <div className="flex-1 space-y-3 overflow-y-auto p-3.5 max-h-[380px] text-xs">
            {messages.map((m) => (
              <div
                key={m.id}
                className={cn(
                  "flex flex-col gap-1",
                  m.sender === "user" ? "items-end" : "items-start"
                )}
              >
                <div
                  className={cn(
                    "max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed",
                    m.sender === "user"
                      ? "bg-secondary text-foreground border border-border"
                      : m.isError
                      ? "border border-destructive/30 bg-destructive/10 text-destructive"
                      : "bg-secondary/40 text-foreground border border-border/60"
                  )}
                >
                  <MarkdownMessage content={m.text} />
                </div>
                <div className="flex items-center gap-1 px-1">
                  <span className="font-mono text-[10px] text-muted-foreground tabular-nums">{m.timestamp}</span>
                  {m.sender === "bot" && !m.isError && (
                    <button
                      onClick={() => handleCopy(m.id, m.text)}
                      className="text-[10px] text-muted-foreground hover:text-foreground ml-1"
                    >
                      {copiedId === m.id ? "Copied" : "Copy"}
                    </button>
                  )}
                </div>
              </div>
            ))}

            {isTyping && (
              <div className="flex items-center gap-2 text-muted-foreground text-xs">
                <span className="font-mono text-[11px]">Repurpose AI is drafting...</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Preset Prompts Chips */}
          <div className="border-t border-border bg-secondary/20 p-2 overflow-x-auto no-scrollbar flex gap-1.5">
            {PRESET_QUESTIONS.map((q) => (
              <button
                key={q}
                disabled={isTyping}
                onClick={() => handleSend(q)}
                className="whitespace-nowrap rounded-md border border-border bg-card px-2 py-0.5 text-[10px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input Box */}
          <div className="border-t border-border p-2.5 bg-card flex items-end gap-1.5">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = "32px";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 88)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Ask anything..."
              aria-label="Message Repurpose AI Assistant"
              className="flex min-h-[32px] max-h-24 w-full flex-1 resize-none rounded-md border border-border bg-secondary/40 px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-foreground/40 disabled:cursor-not-allowed disabled:opacity-50"
            />
            <Button
              size="sm"
              onClick={() => handleSend()}
              disabled={isTyping || !input.trim()}
              className="h-8 w-8 p-0 shrink-0 rounded-md"
              aria-label="Send message"
            >
              <Send className="h-3.5 w-3.5 stroke-[1.5]" />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
