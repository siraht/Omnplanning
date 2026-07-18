import { describe, expect, it } from "vitest";
import { assertRemoteAiAllowed } from "../src/ai/privacyBoundary.js";

describe("AI privacy boundary", () => {
  it("blocks remote calls without explicit consent and retention setting", () => {
    expect(() =>
      assertRemoteAiAllowed({
        provider: "example",
        model: "remote-model",
        localVsRemote: "remote",
        fieldsSent: ["goal"],
        redactionsApplied: [],
        retentionTrainingSetting: "unknown",
        userConsentState: "unknown",
        privacyTags: ["local_only"]
      })
    ).toThrow("remote AI call requires explicit case-level user consent");
  });

  it("requires zero retention and complete sensitive-field redaction for remote calls", () => {
    expect(() => assertRemoteAiAllowed({
      provider: "example", model: "remote-model", localVsRemote: "remote",
      fieldsSent: ["currentReality.constraints"], redactionsApplied: [], sensitiveFields: ["currentReality.constraints"],
      retentionTrainingSetting: "provider_default", userConsentState: "approved_for_case", privacyTags: []
    })).toThrow("confirmed zero-retention setting");
    expect(() => assertRemoteAiAllowed({
      provider: "example", model: "remote-model", localVsRemote: "remote",
      fieldsSent: ["currentReality.constraints"], redactionsApplied: [], sensitiveFields: ["currentReality.constraints"],
      retentionTrainingSetting: "zero_retention", userConsentState: "approved_for_case", privacyTags: []
    })).toThrow("unredacted sensitive fields");
  });
});
