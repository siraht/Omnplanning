"""Versioned request, response, and probability contracts for the local engine."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import AwareDatetime, BaseModel, Field, model_validator

CURRENT_SCHEMA_VERSION = 1
PROTOCOL_VERSION = "1.0.0"
ENGINE_VERSION = "0.1.0"


NonEmptyString = Annotated[str, Field(min_length=1)]


class ActorSource(BaseModel):
    """Identity and provenance of the actor responsible for an artifact."""

    actorId: NonEmptyString
    actorType: Literal["user", "system", "ai", "import", "engine"]
    source: NonEmptyString


class Horizon(BaseModel):
    """Human label and optional aware bounds for an assessed event."""

    label: NonEmptyString
    startsAt: AwareDatetime | None = None
    endsAt: AwareDatetime | None = None


class CalibrationScope(BaseModel):
    """Reference class, resolution history, rule, and calibration status."""

    referenceClass: NonEmptyString | None = None
    comparableHistoryCount: int | None = Field(default=None, ge=0)
    resolvedOutcomeCount: int | None = Field(default=None, ge=0)
    resolutionRule: NonEmptyString | None = None
    status: Literal["calibrated", "insufficient_history", "uncalibrated", "not_applicable"]


class ProbabilityAssessment(BaseModel):
    """Semantically explicit numeric, interval, or unquantified uncertainty assessment."""

    id: NonEmptyString
    schemaVersion: Literal[1]
    createdAt: AwareDatetime
    updatedAt: AwareDatetime | None = None
    actorSource: ActorSource | None = None
    provenance: list[NonEmptyString] = Field(default_factory=list)
    eventDefinition: NonEmptyString
    targetEstimand: Literal["observational", "interventional", "counterfactual", "decision_policy", "scenario_event"]
    horizon: Horizon
    policyContext: NonEmptyString
    modelClass: NonEmptyString
    assumptionSet: list[NonEmptyString] = Field(min_length=1)
    evidenceBasis: list[NonEmptyString]
    valueMode: Literal["numeric", "credal_interval", "unquantified"]
    numericProbability: float | None = Field(default=None, ge=0, le=1)
    credalRange: tuple[float, float] | None = None
    qualitativeStatus: Literal["insufficient_history", "ambiguous", "not_quantified", "ordinal_only"] | None = None
    priorSourceType: Literal["data_estimated", "user_elicited", "expert_elicited", "heuristic", "none"]
    calibrationScope: CalibrationScope
    uncertaintyStatus: Literal["narrow", "moderate", "wide", "unknown", "conflicting"]
    semantics: Literal["marginal_event", "partition_member", "route_outcome_under_policy", "decision_weight", "resource_share"]

    @model_validator(mode="after")
    def validate_value_mode(self) -> "ProbabilityAssessment":
        """Require exactly the value fields implied by the selected uncertainty mode."""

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
    """One versioned JSON Lines procedure call into the engine."""

    id: str
    method: str
    params: dict[str, Any] = Field(default_factory=dict)
    schemaVersion: int


class EngineError(BaseModel):
    """Bounded machine-readable error returned inside a response envelope."""

    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class EngineResponse(BaseModel):
    """Versioned success or error envelope correlated to its request identifier."""

    id: str
    result: dict[str, Any] | None = None
    error: EngineError | None = None
    warnings: list[str] = Field(default_factory=list)
    schemaVersion: int
