// Separate distribution. Never infer eligibility from saved credentials.
export const storeBuild = import.meta.env.MODE === "store";
