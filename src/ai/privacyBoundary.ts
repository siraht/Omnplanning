export type AiCallBoundary = {
  provider: string;
  model: string;
  localVsRemote: "local" | "remote";
  fieldsSent: string[];
  redactionsApplied: string[];
  retentionTrainingSetting: "not_sent" | "zero_retention" | "provider_default" | "unknown";
  userConsentState: "not_required_local" | "approved_for_case" | "denied" | "unknown";
  privacyTags: string[];
};

export function assertRemoteAiAllowed(boundary: AiCallBoundary): void {
  if (boundary.localVsRemote === "local") return;
  if (boundary.userConsentState !== "approved_for_case") {
    throw new Error("remote AI call requires explicit case-level user consent");
  }
  if (boundary.retentionTrainingSetting === "provider_default" || boundary.retentionTrainingSetting === "unknown") {
    throw new Error("remote AI call requires explicit retention/training setting");
  }
}
