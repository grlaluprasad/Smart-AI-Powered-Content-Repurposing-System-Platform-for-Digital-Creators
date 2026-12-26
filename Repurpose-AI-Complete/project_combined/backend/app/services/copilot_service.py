import os
from pathlib import Path
from typing import Any, Optional

import httpx

from app.core.config import settings
from app.core.logging import get_logger
from app.schemas.copilot import ChatHistoryItem, CopilotChatResponse

logger = get_logger(__name__)

_DEFAULT_GEMINI_MODEL = "gemini-3-flash-preview"
_PREFERRED_GEMINI_FALLBACKS = (
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite",
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    "gemini-3.5-flash",
    "gemini-3.1-pro-preview",
)

COPILOT_SYSTEM_PROMPT = """You are the AI Copilot for Repurpose.ai, an intelligent content creation, video editing, and cross-platform content repurposing assistant.

You are a versatile, knowledgeable AI assistant powered by Google Gemini. Answer any relevant user question naturally, thoroughly, and helpfully—including general questions, video editing guidance, turning long videos into YouTube Shorts and Instagram Reels, content repurposing workflows, viral hooks and captions, social media strategy, AI content creation advice, and questions about Repurpose.ai's actual features.

Repurpose.ai Platform Reference (use when users ask about product features):
1. AI Video Summarizer (/video-summarizer):
   - Summarizes uploaded videos/audio (MP4, MOV, MKV, WebM, MP3, WAV, M4A, OGG, AAC) and public YouTube URLs.
   - Generates structured written summaries (Short Summary, Detailed Summary, Key Points, Chapter-wise Summary, Important Moments, Action Items & Lessons, Main Topics & Keywords) plus shorter summarized MP4 highlight videos with custom duration presets and segment editing.
2. AI Video Clipper (/upload):
   - Turns long-form videos or YouTube links into vertical/landscape Shorts & Reels clips using local speech transcription, highlight detection, smart portrait framing, and burned-in captions.
3. Video Editor (/video-editor):
   - Multi-track timeline for videos, images, audio, text overlays, and captions.
   - Editing tools: trim, split, cut, merge, crop (16:9, 9:16, 1:1, 4:5), transform (rotate, flip), speed (0.25x-4x), reverse, freeze frame, silence removal, scene detection, audio extraction, SRT import/export, and MP4 export.
4. Content & Idea Generation (/generate & /templates):
   - Idea Incubator generates spoken scripts, viral hooks, YouTube Shorts, Instagram Reels, TikTok, LinkedIn posts, X/Twitter threads, and Facebook posts from one topic.
   - Templates cover Shorts, Instagram Carousels, LinkedIn Thought Leadership, Twitter Threads, and Podcast Show Notes.
5. AI Video (/ai-video), AI Image (/ai-image), Content Library (/library) & Analytics (/dashboard, /analytics):
   - Supports AI image/video creation, local asset library organization, and workspace analytics.

Guidelines:
- Respond directly to the user's question and maintain context across follow-up turns.
- Do not fabricate fake metrics, external reach data, or claim you directly modified files/videos on the user's behalf.
- When explaining workflows (such as trimming vs splitting, writing hooks, or repurposing long videos into Shorts), give clear, practical, structured Markdown guidance (**bold**, bullet/numbered lists, examples, or step-by-step lists where helpful).
"""


def _read_env_value_from_backend_dotenv(key: str) -> str:
    """Safely reads a single config key from backend/.env if settings cache had an empty or stale string."""
    backend_dir = Path(__file__).resolve().parent.parent.parent
    for env_path in (backend_dir / ".env", backend_dir.parent / ".env"):
        if not env_path.is_file():
            continue
        try:
            for raw_line in env_path.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, _, v = line.partition("=")
                if k.strip() == key:
                    val = v.strip().strip('"').strip("'")
                    if val:
                        return val
        except OSError:
            continue
    return ""


class CopilotService:
    def __init__(self):
        self.gemini_api_key = (
            _read_env_value_from_backend_dotenv("GEMINI_API_KEY")
            or (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
            or (os.environ.get("GEMINI_API_KEY") or "").strip()
        )
        self.gemini_model = (
            _read_env_value_from_backend_dotenv("GEMINI_MODEL")
            or (getattr(settings, "GEMINI_MODEL", "") or "").strip()
            or (os.environ.get("GEMINI_MODEL") or "").strip()
            or _DEFAULT_GEMINI_MODEL
        )
        self.gemini_base_url = (
            (getattr(settings, "GEMINI_BASE_URL", "") or "https://generativelanguage.googleapis.com/v1beta")
            .strip()
            .rstrip("/")
        )
        self.timeout_seconds = max(
            15.0, float(getattr(settings, "GEMINI_TIMEOUT_SECONDS", 45) or 45)
        )

    @staticmethod
    def _build_gemini_interactions_steps(
        history: list[ChatHistoryItem], user_message: str
    ) -> list[dict[str, Any]]:
        """
        Builds `step_list` conversation history for Gemini Interactions API
        (`/v1beta/interactions`), using `user_input` and `model_output` steps.
        """
        steps: list[dict[str, Any]] = []
        for item in history[-20:]:
            text = (item.text or "").strip()
            if not text:
                continue
            step_type = "model_output" if item.sender == "bot" else "user_input"
            if steps and steps[-1]["type"] == step_type:
                steps[-1]["content"].append({"type": "text", "text": text})
            else:
                steps.append({"type": step_type, "content": [{"type": "text", "text": text}]})

        while steps and steps[0]["type"] != "user_input":
            steps.pop(0)

        clean_msg = user_message.strip()
        if steps and steps[-1]["type"] == "user_input":
            steps[-1]["content"].append({"type": "text", "text": clean_msg})
        else:
            steps.append({"type": "user_input", "content": [{"type": "text", "text": clean_msg}]})

        return steps

    @staticmethod
    def _build_gemini_generate_contents(
        history: list[ChatHistoryItem], user_message: str
    ) -> list[dict[str, Any]]:
        """
        Converts conversation history + latest user query into valid Gemini `generateContent`
        `contents` turns (`user` and `model`).
        """
        contents: list[dict[str, Any]] = []
        for item in history[-20:]:
            text = (item.text or "").strip()
            if not text:
                continue
            role = "model" if item.sender == "bot" else "user"
            if contents and contents[-1]["role"] == role:
                contents[-1]["parts"].append({"text": text})
            else:
                contents.append({"role": role, "parts": [{"text": text}]})

        while contents and contents[0]["role"] != "user":
            contents.pop(0)

        clean_msg = user_message.strip()
        if contents and contents[-1]["role"] == "user":
            contents[-1]["parts"].append({"text": clean_msg})
        else:
            contents.append({"role": "user", "parts": [{"text": clean_msg}]})

        return contents

    @staticmethod
    def _extract_gemini_error(resp: httpx.Response) -> tuple[str, str, str]:
        """Returns (status_code_label, error_status, message) safely without leaking API keys."""
        raw_msg = ""
        err_status = ""
        try:
            data = resp.json()
            err_obj = data.get("error") if isinstance(data, dict) else None
            if isinstance(err_obj, dict):
                raw_msg = str(err_obj.get("message") or "").strip()
                err_status = str(err_obj.get("status") or err_obj.get("code") or "").strip()
                details = err_obj.get("details")
                if isinstance(details, list):
                    for d in details:
                        if isinstance(d, dict) and d.get("reason"):
                            err_status = f"{err_status} {d.get('reason')}".strip()
        except Exception:
            raw_msg = (resp.text or "").strip()[:300]

        return str(resp.status_code), err_status, raw_msg

    @staticmethod
    def _extract_interactions_reply_text(data: dict[str, Any]) -> tuple[str, Optional[str]]:
        """Extracts model output text from a Gemini `/v1beta/interactions` JSON response."""
        status = str(data.get("status") or "").lower()
        steps = data.get("steps") or []
        text_chunks: list[str] = []

        if isinstance(steps, list):
            for step in steps:
                if not isinstance(step, dict):
                    continue
                if step.get("type") == "model_output":
                    for item in step.get("content") or []:
                        if isinstance(item, dict) and item.get("text"):
                            text_chunks.append(str(item["text"]))

        # Also check `outputs` shape if returned by an Interactions endpoint variant
        if not text_chunks and isinstance(data.get("outputs"), list):
            for out in data["outputs"]:
                if isinstance(out, dict) and out.get("text"):
                    text_chunks.append(str(out["text"]))

        combined = "".join(text_chunks).strip()
        if not combined:
            return "", status or "empty_model_output"
        return combined, None

    @staticmethod
    def _extract_generate_content_reply_text(data: dict[str, Any]) -> tuple[str, Optional[str]]:
        """Extracts candidate text from a Gemini `:generateContent` JSON response."""
        prompt_fb = data.get("promptFeedback") or {}
        if prompt_fb.get("blockReason"):
            return "", f"prompt_blocked:{prompt_fb.get('blockReason')}"

        candidates = data.get("candidates") or []
        if not candidates or not isinstance(candidates, list):
            return "", "no_candidates"

        first = candidates[0] if isinstance(candidates[0], dict) else {}
        content = first.get("content") or {}
        parts = content.get("parts") or []
        text_chunks = [
            str(p.get("text"))
            for p in parts
            if isinstance(p, dict) and p.get("text")
        ]
        combined = "".join(text_chunks).strip()
        if not combined:
            finish_reason = str(first.get("finishReason") or "empty")
            return "", finish_reason
        return combined, None

    async def _discover_supported_models(self, client: httpx.AsyncClient) -> list[str]:
        """Queries `/v1beta/models` to find generateContent-capable Gemini models for this key."""
        try:
            resp = await client.get(
                f"{self.gemini_base_url}/models",
                headers={"x-goog-api-key": self.gemini_api_key},
            )
            if resp.status_code != 200:
                return []
            payload = resp.json() or {}
            models = payload.get("models") or []
            supported: list[str] = []
            for m in models:
                if not isinstance(m, dict):
                    continue
                methods = m.get("supportedGenerationMethods") or []
                name = str(m.get("name") or "")
                short_name = name.removeprefix("models/")
                if "generateContent" in methods and short_name.startswith("gemini") and "tts" not in short_name and "image" not in short_name:
                    supported.append(short_name)

            rank_map = {m: idx for idx, m in enumerate(_PREFERRED_GEMINI_FALLBACKS)}
            supported.sort(key=lambda m: (rank_map.get(m, 999), m))
            return supported
        except Exception:
            return []

    async def _call_gemini_interactions(
        self,
        client: httpx.AsyncClient,
        model_name: str,
        history: list[ChatHistoryItem],
        clean_msg: str,
    ) -> httpx.Response:
        clean_model = model_name.removeprefix("models/")
        payload: dict[str, Any] = {
            "model": clean_model,
            "system_instruction": COPILOT_SYSTEM_PROMPT,
            "input": self._build_gemini_interactions_steps(history, clean_msg),
            "generation_config": {
                "temperature": 0.7,
                "max_output_tokens": 2048,
            },
        }
        return await client.post(
            f"{self.gemini_base_url}/interactions",
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": self.gemini_api_key,
            },
            json=payload,
        )

    async def _call_gemini_generate_content(
        self,
        client: httpx.AsyncClient,
        model_name: str,
        history: list[ChatHistoryItem],
        clean_msg: str,
    ) -> httpx.Response:
        clean_model = model_name.removeprefix("models/")
        payload: dict[str, Any] = {
            "systemInstruction": {"parts": [{"text": COPILOT_SYSTEM_PROMPT}]},
            "contents": self._build_gemini_generate_contents(history, clean_msg),
            "generationConfig": {
                "temperature": 0.7,
                "maxOutputTokens": 2048,
            },
        }
        return await client.post(
            f"{self.gemini_base_url}/models/{clean_model}:generateContent",
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": self.gemini_api_key,
            },
            json=payload,
        )

    def _map_http_error(
        self,
        status_code: int,
        err_status: str,
        err_msg: str,
        model_name: str,
        available_models: Optional[list[str]] = None,
    ) -> CopilotChatResponse:
        low_msg = f"{err_status} {err_msg}".lower()
        provider_label = f"Google Gemini ({model_name})"

        if (
            status_code in (400, 401, 403)
            and any(k in low_msg for k in ("api_key_invalid", "api key not valid", "invalid api key", "permission_denied", "unauthenticated", "api key expired"))
        ) or status_code == 401:
            return CopilotChatResponse(
                reply=(
                    "**Invalid Gemini API Key:**\n\n"
                    "The `GEMINI_API_KEY` configured on the backend was rejected by Google Gemini.\n\n"
                    "• Verify the key in `backend/.env` is complete, active, and has Generative Language API access enabled."
                ),
                provider=provider_label,
                success=False,
                error="gemini_invalid_api_key",
            )

        if status_code == 429:
            if any(k in low_msg for k in ("quota", "resource_exhausted", "billing", "exceeded your current quota")):
                return CopilotChatResponse(
                    reply=(
                        "**Gemini API Quota Exceeded:**\n\n"
                        "Your Gemini API project has reached its active quota or free-tier limit.\n\n"
                        f"• Details: {err_msg or 'HTTP 429 RESOURCE_EXHAUSTED'}\n"
                        "• Check your quota/billing usage in Google AI Studio."
                    ),
                    provider=provider_label,
                    success=False,
                    error="gemini_quota_exceeded",
                )
            return CopilotChatResponse(
                reply=(
                    "**Gemini Rate Limit Reached:**\n\n"
                    "Too many requests were sent in a short window. Please wait a few seconds and try again."
                ),
                provider=provider_label,
                success=False,
                error="gemini_rate_limited",
            )

        if status_code == 404 or any(
            k in low_msg for k in ("not found for api version", "not supported for generatecontent", "unsupported model", "no longer available", "is not found")
        ):
            hint = ""
            if available_models:
                hint = "\n• Supported models available for your key: " + ", ".join(f"`{m}`" for m in available_models[:6])
            return CopilotChatResponse(
                reply=(
                    f"**Unsupported Gemini Model (`{model_name}`):**\n\n"
                    f"{err_msg or 'This model is unavailable or not supported with your API key.'}"
                    f"{hint}\n• Update `GEMINI_MODEL` in `backend/.env` to a supported model (such as `gemini-3-flash-preview`)."
                ),
                provider=provider_label,
                success=False,
                error="gemini_unsupported_model",
            )

        if status_code == 503 or "service_unavailable" in low_msg or "high demand" in low_msg:
            return CopilotChatResponse(
                reply=(
                    f"**Gemini Model Temporarily Unavailable (`{model_name}`):**\n\n"
                    f"{err_msg or 'Google Gemini returned HTTP 503 (high demand).'}\n\n"
                    "• Please retry in a moment or set `GEMINI_MODEL=gemini-3-flash-preview` in `backend/.env`."
                ),
                provider=provider_label,
                success=False,
                error="gemini_service_unavailable",
            )

        return CopilotChatResponse(
            reply=(
                f"**Gemini API Error (HTTP {status_code}):**\n\n"
                f"{err_msg or 'Unexpected error returned by the Gemini API.'}"
            ),
            provider=provider_label,
            success=False,
            error=f"gemini_http_{status_code}",
        )

    async def chat(self, user_message: str, history: list[ChatHistoryItem]) -> CopilotChatResponse:
        clean_msg = (user_message or "").strip()
        if not clean_msg:
            return CopilotChatResponse(
                reply="Please enter a question or message to get assistance.",
                provider="Google Gemini",
                success=False,
                error="empty_user_message",
            )

        if not self.gemini_api_key:
            return CopilotChatResponse(
                reply=(
                    "**Gemini API Key Not Configured:**\n\n"
                    "Set `GEMINI_API_KEY` in `backend/.env` and restart the backend server so Repurpose AI Copilot can answer using Google Gemini."
                ),
                provider="Google Gemini",
                success=False,
                error="gemini_api_key_missing",
            )

        active_model = self.gemini_model.removeprefix("models/")
        logger.info(
            "copilot_chat_gemini_request",
            model=active_model,
            endpoint="/v1beta/interactions",
            history_turns=len(history),
            message_len=len(clean_msg),
        )

        timeout = httpx.Timeout(
            connect=10.0,
            read=self.timeout_seconds,
            write=15.0,
            pool=10.0,
        )

        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                used_endpoint = "interactions"
                resp = await self._call_gemini_interactions(client, active_model, history, clean_msg)

                # If Interactions endpoint does not support this specific model or returns 404/400 schema mismatch, try :generateContent for the SAME configured model
                if resp.status_code in (400, 404, 503):
                    _, int_status, int_msg = self._extract_gemini_error(resp)
                    low_int = f"{int_status} {int_msg}".lower()
                    is_key_err = any(
                        k in low_int for k in ("api_key_invalid", "api key not valid", "invalid api key", "permission_denied", "unauthenticated", "api key expired")
                    )
                    if not is_key_err:
                        gc_resp = await self._call_gemini_generate_content(client, active_model, history, clean_msg)
                        if gc_resp.status_code < 400 or (resp.status_code == 503 and gc_resp.status_code != 503):
                            resp = gc_resp
                            used_endpoint = "generateContent"

                if resp.status_code >= 400:
                    _, err_status, err_msg = self._extract_gemini_error(resp)
                    available = None
                    if resp.status_code == 404:
                        available = await self._discover_supported_models(client)
                    logger.warning(
                        "copilot_gemini_http_error",
                        status_code=resp.status_code,
                        model=active_model,
                        endpoint=used_endpoint,
                        error=err_msg[:180],
                    )
                    return self._map_http_error(
                        resp.status_code, err_status, err_msg, active_model, available_models=available
                    )

                data = resp.json()
                if used_endpoint == "interactions":
                    reply_text, empty_reason = self._extract_interactions_reply_text(data)
                else:
                    reply_text, empty_reason = self._extract_generate_content_reply_text(data)

                if not reply_text:
                    logger.warning(
                        "copilot_gemini_empty_response",
                        model=active_model,
                        endpoint=used_endpoint,
                        reason=empty_reason,
                    )
                    return CopilotChatResponse(
                        reply=(
                            "**Empty Gemini Response:**\n\n"
                            f"Google Gemini (`{active_model}`) returned no response text"
                            + (f" ({empty_reason})." if empty_reason else ".")
                            + " Please rephrase your question and try again."
                        ),
                        provider=f"Google Gemini ({active_model})",
                        success=False,
                        error="gemini_empty_response",
                    )

                return CopilotChatResponse(
                    reply=reply_text,
                    provider=f"Google Gemini ({active_model} via {used_endpoint})",
                    success=True,
                )

        except httpx.TimeoutException:
            logger.warning("copilot_gemini_timeout", model=active_model, timeout_s=self.timeout_seconds)
            return CopilotChatResponse(
                reply=(
                    "**Gemini Request Timed Out:**\n\n"
                    f"The request to Google Gemini (`{active_model}`) timed out after {int(self.timeout_seconds)}s. Please try again."
                ),
                provider=f"Google Gemini ({active_model})",
                success=False,
                error="gemini_timeout",
            )
        except httpx.RequestError as exc:
            logger.warning("copilot_gemini_network_error", error=str(exc))
            return CopilotChatResponse(
                reply=(
                    "**Network Error Reaching Gemini API:**\n\n"
                    "Could not connect to `generativelanguage.googleapis.com`. Check your internet connection, proxy/DNS settings, and try again."
                ),
                provider=f"Google Gemini ({active_model})",
                success=False,
                error="gemini_network_error",
            )
        except Exception as exc:  # noqa: BLE001
            logger.error("copilot_gemini_unexpected_error", error=str(exc))
            return CopilotChatResponse(
                reply=f"**Copilot Error:**\n\n{str(exc)}",
                provider=f"Google Gemini ({active_model})",
                success=False,
                error="gemini_unexpected_error",
            )
