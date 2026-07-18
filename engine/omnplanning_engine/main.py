from __future__ import annotations

import json
import resource
import sys
import time
from typing import Any

from .models import (
    CURRENT_SCHEMA_VERSION,
    ENGINE_VERSION,
    PROTOCOL_VERSION,
    EngineError,
    EngineRequest,
    EngineResponse,
    ProbabilityAssessment,
)


def _memory_mb() -> float:
    usage = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return round(usage / 1024, 2)


def _ping(_: dict[str, Any]) -> dict[str, Any]:
    return {
        "engineVersion": ENGINE_VERSION,
        "protocolVersion": PROTOCOL_VERSION,
        "loadedModelCount": 1,
        "memoryMb": _memory_mb(),
        "capabilities": [
            {
                "id": "route_risk_evidence_scoring",
                "status": "available",
                "semantics": "decision-analysis score; not a probability",
            },
            {
                "id": "probability_contract_validation",
                "status": "available",
                "semantics": "schema validation only; does not estimate probabilities",
            },
            {
                "id": "planning_monte_carlo",
                "status": "unavailable",
                "reason": "Omnplanning delegates supported policy forecasts to Omndiction in M4.",
            },
            {
                "id": "python_constraint_solver",
                "status": "unavailable",
                "reason": "The TypeScript layer owns the available deterministic execution solver; advanced Python solving is unavailable.",
            },
        ],
    }


def _validate_probability(params: dict[str, Any]) -> dict[str, Any]:
    assessment = ProbabilityAssessment.model_validate(params["assessment"])
    return {"assessmentId": assessment.id, "valueMode": assessment.valueMode, "semantics": assessment.semantics}


def _probability_contract(_: dict[str, Any]) -> dict[str, Any]:
    return {"contractVersion": "1.0", "jsonSchema": ProbabilityAssessment.model_json_schema()}


def _score_routes(params: dict[str, Any]) -> dict[str, Any]:
    routes = params.get("routes", [])
    scored = []
    for route in routes:
        utility = route.get("utility", {}).get("expectedUtility", 0)
        downside = route.get("downsideExposure", 0)
        voi = route.get("valueOfInformation", 0)
        scored.append(
            {
                "routeId": route.get("id"),
                "decisionScore": round(float(utility) - float(downside) + min(float(voi), 10), 4),
                "semantics": "decision-analysis score; not a probability",
            }
        )
    return {"routes": scored, "method": "route_risk_evidence_scoring"}


METHODS = {
    "ping": _ping,
    "probability_contract": _probability_contract,
    "validate_probability": _validate_probability,
    "score_routes": _score_routes,
}


def handle_request(raw: str) -> EngineResponse:
    try:
        request = EngineRequest.model_validate_json(raw)
        if request.schemaVersion != CURRENT_SCHEMA_VERSION:
            raise ValueError(f"unsupported schemaVersion {request.schemaVersion}")
        method = METHODS.get(request.method)
        if method is None:
            return EngineResponse(
                id=request.id,
                error=EngineError(code="unknown_method", message=f"Unknown method: {request.method}"),
                schemaVersion=CURRENT_SCHEMA_VERSION,
            )
        started = time.monotonic()
        result = method(request.params)
        result["elapsedMs"] = round((time.monotonic() - started) * 1000, 3)
        return EngineResponse(id=request.id, result=result, schemaVersion=CURRENT_SCHEMA_VERSION)
    except Exception as exc:  # stderr is crash diagnostics only; request errors stay in envelope.
        request_id = "unknown"
        try:
            request_id = json.loads(raw).get("id", "unknown")
        except Exception:
            pass
        return EngineResponse(
            id=request_id,
            error=EngineError(code="request_failed", message=str(exc)),
            schemaVersion=CURRENT_SCHEMA_VERSION,
        )


def main() -> None:
    for line in sys.stdin:
        response = handle_request(line)
        sys.stdout.write(response.model_dump_json(exclude_none=True) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
