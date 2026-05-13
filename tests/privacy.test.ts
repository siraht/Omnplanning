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
});
