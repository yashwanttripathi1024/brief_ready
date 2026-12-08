"""Wire schemas for the local NLP classifier service."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class ClassifyRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=4000)


class ClassifierLabel(BaseModel):
    label: str
    score: float = Field(..., ge=0.0, le=1.0)


class ClassifierPrediction(BaseModel):
    labels: List[ClassifierLabel] = Field(default_factory=list)
    abstained: bool = False
    model_version: Optional[str] = None
    language: Optional[str] = None
    signals: Dict[str, Any] = Field(default_factory=dict)


class HealthResponse(BaseModel):
    status: str  # available | not_configured | unavailable
    model_version: Optional[str] = None
