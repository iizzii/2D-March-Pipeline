#!/usr/bin/env python3
"""Resilient OpenAI-SDK-compatible multi-provider LLM fallback router for Fiblets.
Chain: OpenRouter -> Groq -> Mistral -> NVIDIA NIM -> DeepSeek -> Gemini -> optional local Ollama.
Auto-skips unconfigured providers, handles 429/402/401/403/404/timeouts, strips <think>/markdown,
retries response_format=json_object rejection + 1 Pydantic repair retry per model, and tracks
batch-exhausted providers across sequential calls.
"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.request
from dataclasses import dataclass
from typing import Any, Optional, Type, TypeVar

from openai import APIConnectionError, APIStatusError, APITimeoutError, OpenAI, RateLimitError
from pydantic import BaseModel

T = TypeVar("T", bound=BaseModel)

DEFAULT_ORDER = "openrouter,groq,mistral,nvidia,deepseek,gemini,ollama"


@dataclass
class ProviderConfig:
    name: str
    base_url: str
    api_key: str
    models: list[str]
    headers: dict[str, str]
    cooldown_s: float = 0.0
    timeout_s: float = 75.0


class BatchRouterState:
    def __init__(self) -> None:
        self.exhausted_providers: set[str] = set()
        self.rate_limit_hits: dict[str, int] = {}
        self.last_call_ts: dict[str, float] = {}


_BATCH_STATE = BatchRouterState()


def reset_batch_state() -> None:
    _BATCH_STATE.exhausted_providers.clear()
    _BATCH_STATE.rate_limit_hits.clear()
    _BATCH_STATE.last_call_ts.clear()


def _split_csv(val: str) -> list[str]:
    return [x.strip() for x in val.split(",") if x.strip()]


def _ollama_alive(base_url: str) -> bool:
    root_url = base_url.rstrip("/").removesuffix("/v1")
    try:
        with urllib.request.urlopen(f"{root_url}/api/tags", timeout=1.0) as resp:
            return resp.status == 200
    except Exception:
        return False


def get_provider_configs() -> dict[str, ProviderConfig]:
    or_key = os.getenv("OPENROUTER_API_KEY", "").strip()
    groq_key = os.getenv("GROQ_API_KEY", "").strip()
    mistral_key = os.getenv("MISTRAL_API_KEY", "").strip()
    nvidia_key = os.getenv("NVIDIA_API_KEY", "").strip()
    deepseek_key = os.getenv("DEEPSEEK_API_KEY", "").strip()
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    ollama_model = os.getenv("OLLAMA_MODEL", "").strip()
    ollama_url = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434/v1").strip()

    cfgs: dict[str, ProviderConfig] = {}

    if or_key:
        cfgs["openrouter"] = ProviderConfig(
            name="openrouter",
            base_url="https://openrouter.ai/api/v1",
            api_key=or_key,
            models=_split_csv(
                os.getenv(
                    "OPENROUTER_MODELS",
                    "openrouter/free,google/gemma-4-31b-it:free,nvidia/nemotron-3-ultra-550b-a55b:free",
                )
            ),
            headers={"HTTP-Referer": "https://github.com/iizzii/fiblets", "X-Title": "Fiblets Pipeline"},
        )

    if groq_key:
        cooldown = float(os.getenv("GROQ_COOLDOWN_SEC", "4") or "4")
        cfgs["groq"] = ProviderConfig(
            name="groq",
            base_url="https://api.groq.com/openai/v1",
            api_key=groq_key,
            models=_split_csv(os.getenv("GROQ_MODELS", "llama-3.3-70b-versatile,openai/gpt-oss-120b")),
            headers={},
            cooldown_s=max(0.0, cooldown),
        )

    if mistral_key:
        cfgs["mistral"] = ProviderConfig(
            name="mistral",
            base_url="https://api.mistral.ai/v1",
            api_key=mistral_key,
            models=_split_csv(os.getenv("MISTRAL_MODELS", "mistral-small-latest,mistral-large-latest")),
            headers={},
        )

    if nvidia_key:
        cfgs["nvidia"] = ProviderConfig(
            name="nvidia",
            base_url="https://integrate.api.nvidia.com/v1",
            api_key=nvidia_key,
            models=_split_csv(os.getenv("NVIDIA_MODELS", "deepseek-ai/deepseek-v3.2,meta/llama-3.3-70b-instruct")),
            headers={},
        )

    if deepseek_key:
        cfgs["deepseek"] = ProviderConfig(
            name="deepseek",
            base_url="https://api.deepseek.com",
            api_key=deepseek_key,
            models=_split_csv(os.getenv("DEEPSEEK_MODELS", "deepseek-chat")),
            headers={},
        )

    if gemini_key:
        # Preserve GEMINI_MODEL single override cleanly alongside GEMINI_MODELS
        gem_default = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
        gem_models = os.getenv("GEMINI_MODELS", f"{gem_default},gemini-3.5-flash-lite,gemini-3.6-flash")
        cfgs["gemini"] = ProviderConfig(
            name="gemini",
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
            api_key=gemini_key,
            models=list(dict.fromkeys(_split_csv(gem_models))),
            headers={},
        )

    if ollama_model and _ollama_alive(ollama_url):
        cfgs["ollama"] = ProviderConfig(
            name="ollama",
            base_url=ollama_url,
            api_key="ollama",
            models=_split_csv(ollama_model),
            headers={},
            timeout_s=120.0,
        )

    return cfgs


def resolve_provider_order(force_provider: str = "") -> list[ProviderConfig]:
    cfgs = get_provider_configs()
    if force_provider:
        fp = force_provider.strip().lower()
        if fp not in cfgs:
            raise RuntimeError(f"Forced provider '{fp}' is not configured or unavailable in .env.")
        return [cfgs[fp]]

    order = _split_csv(os.getenv("LLM_PROVIDER_ORDER", DEFAULT_ORDER).lower())
    out: list[ProviderConfig] = []
    for name in order:
        if name in cfgs and name not in _BATCH_STATE.exhausted_providers:
            out.append(cfgs[name])
    return out


def extract_json(raw_text: str) -> Any:
    """Strip <think> blocks, markdown fences, and surrounding prose before json.loads()."""
    cleaned = re.sub(r"<think>.*?</think>", "", raw_text, flags=re.DOTALL | re.IGNORECASE).strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned).strip()

    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        first = cleaned.find("{")
        last = cleaned.rfind("}")
        if first != -1 and last > first:
            return json.loads(cleaned[first : last + 1])
        raise


def _respect_cooldown(cfg: ProviderConfig) -> None:
    if cfg.cooldown_s <= 0:
        return
    last = _BATCH_STATE.last_call_ts.get(cfg.name)
    if last is not None:
        wait = cfg.cooldown_s - (time.time() - last)
        if wait > 0:
            time.sleep(wait)
    _BATCH_STATE.last_call_ts[cfg.name] = time.time()


def _call_chat_completion(
    cfg: ProviderConfig,
    model: str,
    messages: list[dict[str, str]],
    temperature: float,
    max_tokens: int,
    use_json_format: bool = True,
) -> tuple[str, int]:
    _respect_cooldown(cfg)
    client = OpenAI(
        base_url=cfg.base_url,
        api_key=cfg.api_key,
        default_headers=cfg.headers or None,
        timeout=cfg.timeout_s,
    )
    kwargs: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if use_json_format:
        kwargs["response_format"] = {"type": "json_object"}

    try:
        resp = client.chat.completions.create(**kwargs)
    except APIStatusError as exc:
        if use_json_format and exc.status_code == 400 and any(
            k in str(exc).lower() for k in ("response_format", "json_object", "json mode")
        ):
            kwargs.pop("response_format", None)
            resp = client.chat.completions.create(**kwargs)
        else:
            raise

    content = resp.choices[0].message.content or ""
    tokens = int(getattr(getattr(resp, "usage", None), "total_tokens", 0) or 0)
    return content, tokens


def _mark_error(cfg: ProviderConfig, exc: Exception, next_provider: Optional[str]) -> None:
    nxt = f" -> failing over to {next_provider}" if next_provider else ""
    if isinstance(exc, RateLimitError) or (isinstance(exc, APIStatusError) and exc.status_code == 429):
        hits = _BATCH_STATE.rate_limit_hits.get(cfg.name, 0) + 1
        _BATCH_STATE.rate_limit_hits[cfg.name] = hits
        if hits >= 2:
            _BATCH_STATE.exhausted_providers.add(cfg.name)
        print(f"[LLM] {cfg.name} rate-limited (429){nxt}")
    elif isinstance(exc, APIStatusError):
        if exc.status_code in (401, 402, 403):
            _BATCH_STATE.exhausted_providers.add(cfg.name)
        print(f"[LLM] {cfg.name} HTTP {exc.status_code} ({str(exc)[:90]}){nxt}")
    elif isinstance(exc, (APITimeoutError, APIConnectionError)):
        print(f"[LLM] {cfg.name} connection/timeout ({type(exc).__name__}){nxt}")
    else:
        print(f"[LLM] {cfg.name} error ({type(exc).__name__}: {str(exc)[:90]}){nxt}")


def generate_validated_json(
    system_prompt: str,
    user_prompt: str,
    model_cls: Type[T],
    force_provider: str = "",
    temperature: float = 0.8,
    max_tokens: int = 8192,
) -> tuple[T, dict[str, Any]]:
    """Run ordered provider -> model failover with 1 Pydantic repair retry per model."""
    providers = resolve_provider_order(force_provider=force_provider)
    if not providers:
        raise RuntimeError(
            "No healthy LLM providers available. Add OPENROUTER_API_KEY, GROQ_API_KEY, "
            "MISTRAL_API_KEY, NVIDIA_API_KEY, DEEPSEEK_API_KEY, or GEMINI_API_KEY to .env."
        )

    last_err: Optional[Exception] = None
    for p_idx, cfg in enumerate(providers):
        next_prov = providers[p_idx + 1].name if p_idx + 1 < len(providers) else None
        for model in cfg.models:
            t0 = time.time()
            try:
                messages = [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ]
                raw, tokens = _call_chat_completion(cfg, model, messages, temperature, max_tokens, use_json_format=True)
                try:
                    parsed = extract_json(raw)
                    validated = model_cls.model_validate(parsed)
                except Exception as val_err:
                    # 1 repair retry on the same model passing back exact Pydantic/JSON error
                    repair_messages = [
                        *messages,
                        {"role": "assistant", "content": raw[:4000]},
                        {
                            "role": "user",
                            "content": f"Your JSON failed validation with:\n{val_err}\nReturn ONLY the corrected valid JSON object.",
                        },
                    ]
                    raw2, tokens2 = _call_chat_completion(
                        cfg, model, repair_messages, max(0.2, temperature - 0.3), max_tokens, use_json_format=True
                    )
                    tokens += tokens2
                    parsed = extract_json(raw2)
                    validated = model_cls.model_validate(parsed)

                dt = time.time() - t0
                print(f"[LLM] Trying {cfg.name} ({model})... OK ({dt:.1f}s, {tokens:,} tokens)")
                return validated, {"provider": cfg.name, "model": model, "latency_s": round(dt, 2), "tokens": tokens}
            except (RateLimitError, APIStatusError, APITimeoutError, APIConnectionError) as exc:
                last_err = exc
                print(f"[LLM] Trying {cfg.name} ({model})... FAIL ({time.time() - t0:.1f}s)")
                _mark_error(cfg, exc, next_prov)
                if cfg.name in _BATCH_STATE.exhausted_providers:
                    break  # Skip remaining models on bad key / out of credits / repeated 429
            except Exception as exc:
                last_err = exc
                print(f"[LLM] Trying {cfg.name} ({model})... FAIL validation ({str(exc)[:110]})")

    raise RuntimeError(f"All configured LLM providers failed: {last_err}")


def test_providers() -> int:
    """Ping every configured provider with a tiny ~20-token JSON test and print latency table."""
    cfgs = get_provider_configs()
    if not cfgs:
        print("No LLM API keys configured in .env or environment.")
        return 1

    print("\n+------------+------------------------------------------+--------+----------+------------------+")
    print("| Provider   | Primary Model                            | Status | Latency  | Detail           |")
    print("+------------+------------------------------------------+--------+----------+------------------+")
    any_ok = False
    for name, cfg in cfgs.items():
        model = cfg.models[0]
        t0 = time.time()
        try:
            raw, _ = _call_chat_completion(
                cfg,
                model,
                [
                    {"role": "system", "content": "Return ONLY valid JSON."},
                    {"role": "user", "content": 'Return JSON {"ok": true}.'},
                ],
                temperature=0.0,
                max_tokens=30,
                use_json_format=True,
            )
            data = extract_json(raw)
            ok = isinstance(data, dict)
            dt = f"{time.time() - t0:.2f}s"
            status = "PASS" if ok else "WARN"
            detail = "json ok" if ok else "non-dict json"
            if ok:
                any_ok = True
        except Exception as exc:
            dt = f"{time.time() - t0:.2f}s"
            status = "FAIL"
            detail = str(exc).replace("\n", " ")[:16]
        print(f"| {name:<10} | {model[:40]:<40} | {status:<6} | {dt:<8} | {detail:<16} |")
    print("+------------+------------------------------------------+--------+----------+------------------+\n")
    return 0 if any_ok else 1


if __name__ == "__main__":
    from pathlib import Path
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parent.parent / ".env", override=True)
    raise SystemExit(test_providers())
