"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatSettings, ModelCatalogEntry, ModelCatalogResponse, ModelsSettings, UserSettings } from "@/src/core";
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { modelName } from "@/components/model-names";
import { ModelMenuList, ThinkingMenuList } from "@/components/settings/model-menu";
import { composeSlotModel } from "@/components/settings/ai-section";
import { MenuShell } from "@/components/menu-shell";
import { Hint } from "@/components/ui/hint";
import { notifySettingsSaved, useSettingsSaved } from "@/components/settings-signal";
import { defaultOrderLevel, populateLevel, thinkingLabel } from "@/components/thinking-default";

import { useModelCatalog } from "@/components/model-catalog-hook";
export { useModelCatalog };

export function catalogLimits(catalog: Pick<ModelCatalogResponse, "models">): Map<string, number> {
	return new Map(catalog.models.map((m) => [`${m.provider}:${m.id}`, m.contextWindow]));
}

export function ModelControl({
	chatId,
	onModelChange,
}: {
	chatId?: string;
	onModelChange?: (model: string | undefined) => void;
}) {
	const { catalog, refresh } = useModelCatalog();
	const [models, setModels] = useState<ModelsSettings | undefined>();
	const [session, setSession] = useState<ChatSettings | undefined>();
	const [open, setOpen] = useState<"model" | "thinking" | null>(null);
	const [error, setError] = useState<string | null>(null);
	const containerRef = useRef<HTMLDivElement>(null);

	const readRecord = useCallback(() => {
		if (chatId) {
			fetch(`/api/chats/${chatId}`)
				.then((r) => r.json() as Promise<{ settings?: ChatSettings }>)
				.then((body) => setSession(body.settings))
				.catch(() => {});
		}
		fetch("/api/settings")
			.then((r) => r.json() as Promise<{ settings: { models?: ModelsSettings } | null }>)
			.then((body) => setModels(body.settings?.models ?? undefined))
			.catch(() => {});
	}, [chatId]);

	useEffect(() => {
		readRecord();
	}, [readRecord]);

	useSettingsSaved((section) => {
		if (section === "models") readRecord();
	});

	const strong = models?.strong;
	const override: ChatSettings | undefined = chatId
		? {
				model: session?.model ?? strong?.model,
				thinkingLevel: session?.thinkingLevel ?? strong?.thinkingLevel,
			}
		: strong;
	const effectiveId = override?.model?.id;
	const effectiveProvider = override?.model?.provider;
	useEffect(() => {
		onModelChange?.(effectiveProvider && effectiveId ? `${effectiveProvider}:${effectiveId}` : undefined);
	}, [effectiveProvider, effectiveId, onModelChange]);
	const storedLevel = override?.thinkingLevel;
	const entry = catalog?.models.find((m) => m.id === effectiveId && m.provider === effectiveProvider);
	const levels = entry?.supportedLevels ?? [];
	const effectiveLevel = storedLevel ?? (entry ? defaultOrderLevel(levels) : undefined);

	useEffect(() => {
		if (open === null) return;
		const onPointerDown = (e: PointerEvent) => {
			const t = e.target as Element;
			if (t instanceof Element && t.closest("[data-lanna-menu]")) return;
			if (containerRef.current && !containerRef.current.contains(t)) {
				setOpen(null);
			}
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				e.stopPropagation();
				setOpen(null);
			}
		};
		document.addEventListener("pointerdown", onPointerDown);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("pointerdown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [open]);

	const save = useCallback(async (next: ModelsSettings) => {
		setError(null);
		try {
			const res = await fetch("/api/settings/models", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(next),
			});
			if (!res.ok) {
				const body = (await res.json().catch(() => ({}))) as { error?: string };
				setError(body.error ?? `settings rejected (${res.status})`);
				return;
			}
			const stored = ((await res.json().catch(() => null)) as { settings?: UserSettings } | null)?.settings?.models;
			setModels(stored ?? next);
			setOpen(null);
			notifySettingsSaved("models");
		} catch {
			setError("Could not reach the server — try again.");
		}
	}, []);

	const saveChat = useCallback(
		async (next: ChatSettings) => {
			setError(null);
			try {
				const res = await fetch(`/api/chats/${chatId}/settings`, {
					method: "PUT",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(next),
				});
				if (!res.ok) {
					const body = (await res.json().catch(() => ({}))) as { error?: string };
					setError(body.error ?? `settings rejected (${res.status})`);
					return;
				}
				const stored = (await res.json().catch(() => null)) as { settings?: ChatSettings } | null;
				setSession(stored?.settings ?? next);
				setOpen(null);
			} catch {
				setError("Could not reach the server — try again.");
			}
		},
		[chatId],
	);

	const apply = useCallback(
		(provider: string, id: string, level: ThinkingLevel | undefined) => {
			if (chatId) {
				void saveChat({ model: { provider, id }, thinkingLevel: level });
			} else {
				void save(composeSlotModel(models, "strong", provider, id, level ?? ""));
			}
		},
		[chatId, models, save, saveChat],
	);

	useEffect(() => {
		const onOpenPicker = () => {
			setOpen("model");
			setError(null);
			refresh();
		};
		window.addEventListener("lanna:kbd-open-model-picker", onOpenPicker);
		return () => window.removeEventListener("lanna:kbd-open-model-picker", onOpenPicker);
	}, [refresh]);

	useEffect(() => {
		const onCycleThinking = () => {
			if (levels.length === 0) return;
			const idx = effectiveLevel === undefined ? -1 : levels.indexOf(effectiveLevel);
			const next = levels[(idx + 1) % levels.length];
			if (next === undefined) return;
			apply(effectiveProvider ?? "", effectiveId ?? "", next);
		};
		window.addEventListener("lanna:kbd-cycle-thinking", onCycleThinking);
		return () => window.removeEventListener("lanna:kbd-cycle-thinking", onCycleThinking);
	}, [levels, effectiveLevel, effectiveProvider, effectiveId, apply]);

	const pickModel = (m: ModelCatalogEntry) => {
		const nextLevel = populateLevel(storedLevel, m.supportedLevels);
		apply(m.provider, m.id, nextLevel);
	};

	const openMenu = (kind: "model" | "thinking") => {
		setOpen((o) => (o === kind ? null : kind));
		setError(null);
		if (kind === "model") refresh();
	};

	return (
		<div ref={containerRef} className="relative flex items-center gap-1.5" data-testid="model-control">
			<Hint label="Model selector" action="open-model-picker" side="bottom">
				<button
					type="button"
					data-testid="stats-model"
					onClick={() => openMenu("model")}
					aria-expanded={open === "model"}
					className="flex items-center gap-1.5 rounded-full bg-card px-2.5 py-1 shadow-raise transition-colors hover:bg-well"
				>
					<span className="text-card-foreground">
						<span className="inline-block min-w-[6.5rem] text-center">
							{effectiveId
								? modelName(catalog?.models, effectiveProvider, effectiveId)
								: catalog
									? "No model"
									: "Model"}
						</span>
					</span>
					<span aria-hidden className="text-xs text-muted-foreground">
						▾
					</span>
				</button>
			</Hint>
			<Hint label="Thinking" action="cycle-thinking" side="bottom">
				<button
					type="button"
					data-testid="stats-thinking"
					onClick={() => {
						if (entry === undefined) return;
						openMenu("thinking");
					}}
					aria-expanded={open === "thinking"}
					className="flex items-center gap-1.5 rounded-full bg-card px-2.5 py-1 shadow-raise transition-colors hover:bg-well"
				>
					<span className="text-card-foreground">
						<span className="inline-block min-w-16 text-center">
							{effectiveLevel === undefined
								? effectiveId
									? "Thinking"
									: "Thinking off"
								: thinkingLabel(effectiveLevel)}
						</span>
					</span>
					<span aria-hidden className="text-xs text-muted-foreground">
						▾
					</span>
				</button>
			</Hint>

			{open === "model" && (
				<MenuShell
					anchorRef={containerRef}
					testid="model-menu"
					preferredSide="up"
					menuClass="flex w-[22rem] max-w-[calc(100vw-1rem)] flex-col rounded-xl border bg-card p-2 text-xs shadow-xl"
				>
					{error && <div className="mb-1.5 text-destructive">{error}</div>}
					<ModelMenuList
						models={catalog?.models}
						effectiveId={effectiveId}
						effectiveProvider={effectiveProvider}
						onPick={pickModel}
						footer={
							catalog && catalog.models.length === 0
								? "No models — add a provider key in Settings → API keys"
								: chatId
									? "This chat's model"
									: "The default for new chats"
						}
					/>
				</MenuShell>
			)}

			{open === "thinking" && (
				<MenuShell
					anchorRef={containerRef}
					testid="thinking-menu"
					preferredSide="up"
					menuClass="flex w-44 flex-col gap-0.5 rounded-xl border bg-card p-2 text-xs shadow-xl"
				>
					<ThinkingMenuList
						levels={catalog ? levels : []}
						effectiveLevel={effectiveLevel}
						onPick={(level) => apply(effectiveProvider ?? "", effectiveId ?? "", level as ThinkingLevel)}
						empty={
							catalog
								? effectiveId
									? `${modelName(catalog?.models, effectiveProvider, effectiveId)} has no thinking levels.`
									: "Pick a model first."
								: "Loading…"
						}
						footer="Levels this model supports"
					/>
					{error && <div className="mt-1 text-destructive">{error}</div>}
				</MenuShell>
			)}
		</div>
	);
}
