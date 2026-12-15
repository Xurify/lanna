import type { ComponentType } from "react";
import type { ArtifactPartProps } from "@/src/core";
import { JobCard, PdfJobCard } from "@/components/artifacts/job-card";
import { ToolCallCard } from "@/components/artifacts/tool-call-card";
import { ProblemCard, ConcludeCard } from "@/components/practice-cards";

export const artifactRenderers: Record<string, ComponentType<ArtifactPartProps>> = {
	research: JobCard,
	pdf: PdfJobCard,
	read: ToolCallCard,
	problem: ProblemCard,
	conclude: ConcludeCard,
};
