"""BriefReady classifier inference service.

Privacy-preserving FastAPI service:
- Never logs request text.
- Never persists input.
- Loads a trained model once on startup.
- Reports `not_configured` if artifacts are absent (does NOT fabricate
  predictions).
- Bounded concurrency.
"""
from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI, HTTPException

from .classifier import Classifier
from .schemas import ClassifyRequest, ClassifierPrediction, HealthResponse

# Disable noisy access logs that may leak request paths.
# Node's LOG_LEVEL values include "warn", "fatal", and "silent"; Python
# logging requires "WARNING", "CRITICAL", and numeric levels respectively.
_raw_log_level = os.environ.get("LOG_LEVEL", "INFO").strip().lower()
_log_level_aliases = {
    "trace": "DEBUG",
    "debug": "DEBUG",
    "info": "INFO",
    "warn": "WARNING",
    "warning": "WARNING",
    "error": "ERROR",
    "fatal": "CRITICAL",
    "critical": "CRITICAL",
    "silent": "CRITICAL",
}
logging.basicConfig(level=_log_level_aliases.get(_raw_log_level, "INFO"))


_concurrency_limit = int(os.environ.get("ML_NLP_CONCURRENCY", "4"))
if not 1 <= _concurrency_limit <= 64:
    raise RuntimeError("ML_NLP_CONCURRENCY must be between 1 and 64")
_sem: Optional[asyncio.Semaphore] = None
_classifier: Optional[Classifier] = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _sem, _classifier
    _sem = asyncio.Semaphore(_concurrency_limit)
    artifacts_dir = os.environ.get("ML_NLP_ARTIFACTS_DIR", "./artifacts")
    cls = Classifier(artifacts_dir)
    cls.load()
    _classifier = cls
    yield
    _sem = None
    _classifier = None


app = FastAPI(title="BriefReady Classifier", lifespan=lifespan)


@app.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    if _classifier is None:
        return HealthResponse(status="unavailable")
    if _classifier.available:
        return HealthResponse(status="available", model_version=_classifier.model_version)
    return HealthResponse(status="not_configured", model_version=None)

# Temporary preview diagnostic alias; remove after service routing is verified.
@app.get("/__classifier-health", response_model=HealthResponse)
async def classifier_health_diagnostic() -> HealthResponse:
    return await health()


@app.post("/classify", response_model=ClassifierPrediction)
async def classify(req: ClassifyRequest) -> ClassifierPrediction:
    if _classifier is None:
        raise HTTPException(status_code=503, detail="service-not-initialized")
    if _sem is None:
        raise HTTPException(status_code=503, detail="service-not-initialized")
    async with _sem:
        return await asyncio.to_thread(_classifier.predict, req.text)
