from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

CURRENT_SCHEMA_VERSION = 1
PROTOCOL_VERSION = "1.0.0"
ENGINE_VERSION = "0.1.0"


class Horizon(BaseModel):
    label: str
    startsAt: str | None = None
    endsAt: str | None = None


class ProbabilityAssessment(BaseModel):
    id: str
    schemaVersion: Literal[1]
    createdAt: str
    eventDefinition: str
    targetEstimand: Literal["observational", "interventional", "counterfactual", "decision_policy", "scenario_event"]
    horizon: Horizon
    policyContext: str
    modelClass: str
    assumptionSet: list[str]
    evidenceBasis: list[str]
    valueMode: Literal["numeric", "credal_interval", "unquantified"]
    numericProbability: float | None = Field(default=None, ge=0, le=1)
    credalRange: tuple[float, float] | None = None
    qualitativeStatus: str | None = None
    priorSourceType: str
    calibrationScope: dict[str, Any]
    uncertaintyStatus: str
    semantics: str

    @model_validator(mode="after")
    def validate_value_mode(self) -> "ProbabilityAssessment":
        if self.valueMode == "numeric" and self.numericProbability is None:
            raise ValueError("numeric value mode requires numericProbability")
        if self.valueMode != "numeric" and self.numericProbability is not None:
            raise ValueError("non-numeric assessments cannot carry numericProbability")
        if self.valueMode == "credal_interval":
            if self.credalRange is None:
                raise ValueError("credal_interval value mode requires credalRange")
            lower, upper = self.credalRange
            if not 0 <= lower <= upper <= 1:
                raise ValueError("credalRange must satisfy 0 <= lower <= upper <= 1")
        if self.valueMode != "credal_interval" and self.credalRange is not None:
            raise ValueError("non-interval assessments cannot carry credalRange")
        if self.valueMode == "unquantified" and not self.qualitativeStatus:
            raise ValueError("unquantified assessments require qualitativeStatus")
        return self


class EngineRequest(BaseModel):
    id: str
    method: str
    params: dict[str, Any] = Field(default_factory=dict)
    schemaVersion: int


class EngineError(BaseModel):
    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class EngineResponse(BaseModel):
    id: str
    result: dict[str, Any] | None = None
    error: EngineError | None = None
    warnings: list[str] = Field(default_factory=list)
    schemaVersion: int
