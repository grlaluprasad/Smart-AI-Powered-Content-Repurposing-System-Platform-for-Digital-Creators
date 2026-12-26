import json
from unittest.mock import AsyncMock, patch

import httpx
import pytest

from app.schemas.copilot import ChatHistoryItem
from app.services.copilot_service import CopilotService


def _make_response(status_code: int, json_body: dict) -> httpx.Response:
    req = httpx.Request("POST", "https://generativelanguage.googleapis.com/v1beta/interactions")
    return httpx.Response(status_code=status_code, content=json.dumps(json_body).encode("utf-8"), request=req)


@pytest.mark.asyncio
async def test_copilot_missing_api_key():
    with patch("app.services.copilot_service._read_env_value_from_backend_dotenv", return_value=""), \
         patch("app.services.copilot_service.settings.GEMINI_API_KEY", ""), \
         patch.dict("os.environ", {"GEMINI_API_KEY": ""}, clear=False):
        svc = CopilotService()
        res = await svc.chat("Hello, what can you do?", [])
    assert res.success is False
    assert res.error == "gemini_api_key_missing"
    assert "GEMINI_API_KEY" in res.reply


@pytest.mark.asyncio
async def test_copilot_invalid_api_key():
    resp = _make_response(400, {"error": {"code": 400, "message": "API key not valid.", "status": "INVALID_ARGUMENT", "details": [{"reason": "API_KEY_INVALID"}]}})
    with patch("app.services.copilot_service._read_env_value_from_backend_dotenv", return_value=""), \
         patch("app.services.copilot_service.settings.GEMINI_API_KEY", "bad-key"), \
         patch("httpx.AsyncClient.post", new=AsyncMock(return_value=resp)):
        svc = CopilotService()
        res = await svc.chat("Hello", [])
    assert res.success is False
    assert res.error == "gemini_invalid_api_key"


@pytest.mark.asyncio
async def test_copilot_quota_exceeded_rate_limit_and_503():
    quota_resp = _make_response(429, {"error": {"code": 429, "message": "You exceeded your current quota.", "status": "RESOURCE_EXHAUSTED"}})
    rate_resp = _make_response(429, {"error": {"code": 429, "message": "Too many requests right now.", "status": "TOO_MANY_REQUESTS"}})
    unavail_resp = _make_response(503, {"error": {"code": "service_unavailable", "message": "Model is experiencing high demand."}})

    with patch("app.services.copilot_service._read_env_value_from_backend_dotenv", return_value=""), \
         patch("app.services.copilot_service.settings.GEMINI_API_KEY", "test-key"), \
         patch("app.services.copilot_service.settings.GEMINI_MODEL", "gemini-3-flash-preview"):
        svc = CopilotService()
        with patch("httpx.AsyncClient.post", new=AsyncMock(return_value=quota_resp)):
            q_res = await svc.chat("Hello", [])
        assert q_res.success is False
        assert q_res.error == "gemini_quota_exceeded"

        with patch("httpx.AsyncClient.post", new=AsyncMock(return_value=rate_resp)):
            r_res = await svc.chat("Hello", [])
        assert r_res.success is False
        assert r_res.error == "gemini_rate_limited"

        with patch("httpx.AsyncClient.post", new=AsyncMock(return_value=unavail_resp)):
            u_res = await svc.chat("Hello", [])
        assert u_res.success is False
        assert u_res.error == "gemini_service_unavailable"


@pytest.mark.asyncio
async def test_copilot_unsupported_model():
    not_found = _make_response(404, {"error": {"code": 404, "message": "models/nonexistent-model is not found for API version v1beta", "status": "NOT_FOUND"}})
    models_ok = _make_response(200, {"models": [{"name": "models/gemini-3-flash-preview", "supportedGenerationMethods": ["generateContent"]}]})
    with patch("app.services.copilot_service._read_env_value_from_backend_dotenv", return_value=""), \
         patch("app.services.copilot_service.settings.GEMINI_API_KEY", "test-key"), \
         patch("app.services.copilot_service.settings.GEMINI_MODEL", "nonexistent-model"), \
         patch("httpx.AsyncClient.post", new=AsyncMock(return_value=not_found)), \
         patch("httpx.AsyncClient.get", new=AsyncMock(return_value=models_ok)):
        svc = CopilotService()
        res = await svc.chat("Hello", [])
    assert res.success is False
    assert res.error == "gemini_unsupported_model"
    assert "gemini-3-flash-preview" in res.reply


@pytest.mark.asyncio
async def test_copilot_timeout_and_network_error():
    with patch("app.services.copilot_service._read_env_value_from_backend_dotenv", return_value=""), \
         patch("app.services.copilot_service.settings.GEMINI_API_KEY", "test-key"):
        svc = CopilotService()
        with patch("httpx.AsyncClient.post", new=AsyncMock(side_effect=httpx.ReadTimeout("timed out"))):
            t_res = await svc.chat("Hello", [])
        assert t_res.success is False
        assert t_res.error == "gemini_timeout"

        with patch("httpx.AsyncClient.post", new=AsyncMock(side_effect=httpx.ConnectError("DNS failure"))):
            n_res = await svc.chat("Hello", [])
        assert n_res.success is False
        assert n_res.error == "gemini_network_error"


@pytest.mark.asyncio
async def test_copilot_empty_response():
    empty_ok = _make_response(200, {"status": "completed", "steps": [{"type": "thought", "signature": "abc"}]})
    with patch("app.services.copilot_service._read_env_value_from_backend_dotenv", return_value=""), \
         patch("app.services.copilot_service.settings.GEMINI_API_KEY", "test-key"), \
         patch("httpx.AsyncClient.post", new=AsyncMock(return_value=empty_ok)):
        svc = CopilotService()
        res = await svc.chat("Hello", [])
    assert res.success is False
    assert res.error == "gemini_empty_response"


@pytest.mark.asyncio
async def test_copilot_interactions_multi_turn_step_list_and_header_auth():
    ok_resp = _make_response(
        200,
        {
            "id": "v1_test",
            "status": "completed",
            "steps": [
                {"type": "thought", "signature": "sig"},
                {
                    "type": "model_output",
                    "content": [{"type": "text", "text": "**Splitting** divides a clip into two segments so you can remove a middle mistake."}],
                },
            ],
        },
    )
    mock_post = AsyncMock(return_value=ok_resp)
    history = [
        ChatHistoryItem(sender="user", text="Explain the difference between trimming and splitting."),
        ChatHistoryItem(sender="bot", text="Trimming adjusts start/end; splitting divides one clip into two."),
    ]
    with patch("app.services.copilot_service._read_env_value_from_backend_dotenv", return_value=""), \
         patch("app.services.copilot_service.settings.GEMINI_API_KEY", "secret-key-123"), \
         patch("app.services.copilot_service.settings.GEMINI_MODEL", "gemini-3-flash-preview"), \
         patch("httpx.AsyncClient.post", new=mock_post):
        svc = CopilotService()
        res = await svc.chat("Give me an example using my previous answer.", history)

    assert res.success is True
    assert res.provider == "Google Gemini (gemini-3-flash-preview via interactions)"
    assert "Splitting" in res.reply

    call_args, call_kwargs = mock_post.call_args
    url = call_args[0]
    assert url.endswith("/v1beta/interactions")
    assert "secret-key-123" not in url
    assert call_kwargs["headers"]["x-goog-api-key"] == "secret-key-123"
    sent_steps = call_kwargs["json"]["input"]
    assert [s["type"] for s in sent_steps] == ["user_input", "model_output", "user_input"]
    assert "previous answer" in sent_steps[-1]["content"][0]["text"].lower()


@pytest.mark.asyncio
async def test_copilot_falls_back_to_generate_content_on_503_interactions():
    int_503 = _make_response(503, {"error": {"code": "service_unavailable", "message": "high demand"}})
    gc_ok = _make_response(200, {"candidates": [{"content": {"parts": [{"text": "Direct generateContent reply."}]}, "finishReason": "STOP"}]})
    mock_post = AsyncMock(side_effect=[int_503, gc_ok])
    with patch("app.services.copilot_service._read_env_value_from_backend_dotenv", return_value=""), \
         patch("app.services.copilot_service.settings.GEMINI_API_KEY", "secret-key-123"), \
         patch("app.services.copilot_service.settings.GEMINI_MODEL", "gemini-3.5-flash"), \
         patch("httpx.AsyncClient.post", new=mock_post):
        svc = CopilotService()
        res = await svc.chat("Hi!", [])

    assert res.success is True
    assert res.provider == "Google Gemini (gemini-3.5-flash via generateContent)"
    assert res.reply == "Direct generateContent reply."
