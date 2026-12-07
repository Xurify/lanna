"use client";

import { useEffect, useRef, useState } from "react";
import type React from "react";
import { belongsToLayoutAccent, type ModelCatalogEntry, type ModelSlotName, type ModelsSettings } from "@/src/core";
import { ModelMenuList } from "@/components/settings/model-menu";
import { MenuShell } from "@/components/menu-shell";
import { notifySettingsSaved, useSettingsSaved } from "@/components/settings-signal";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { type ProviderKeyInfo } from "@/components/settings/keys-section";
import { ProviderMenuList } from "@/components/settings/model-menu";
import { ChevronDownIcon, SlidersIcon, XIcon } from "lucide-react";
import { Dialog, DialogPortal, DialogOverlay, DialogContent } from "@/components/ui/dialog";
import { SubscriptionsSection } from "@/components/settings/subscriptions-section";
import { populateLevel, thinkingLabel } from "@/components/thinking-default";
import { ThinkingMenuList } from "@/components/settings/model-menu";
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";

const SLOT_META: Record<ModelSlotName, { label: string; roster: string }> = {
	strong: { label: "Strong", roster: "The main model for your sessions: Chat and Learn a topic" },
	cheap: { label: "Cheap", roster: "Speak, Read, Why? and practice, plus grading" },
	vision: { label: "Vision", roster: "The assistant that reads long or scanned PDFs" },
};
const SLOT_ORDER: readonly ModelSlotName[] = ["strong", "cheap", "vision"];

interface ModelsBody {
	models: ModelCatalogEntry[];
	providers: { id: string; keyPresent: boolean }[];
	slots?: Record<ModelSlotName, { model: { provider: string; id: string }; thinkingLevel?: ThinkingLevel } | null>;
}

export function setupStage(providers: { id: string; keyPresent: boolean }[] | null): "keys" | "pickers" {
	if (providers === null) return "keys";
	return providers.some((p) => p.keyPresent) ? "pickers" : "keys";
}

export function prefillFromSlots(
	models: ModelCatalogEntry[],
	slots: Record<ModelSlotName, { model: { provider: string; id: string } } | null> | undefined,
): Partial<Record<ModelSlotName, ModelCatalogEntry>> {
	const pre: Partial<Record<ModelSlotName, ModelCatalogEntry>> = {};
	for (const slot of SLOT_ORDER) {
		const pin = slots?.[slot];
		const entry = pin?.model
			? models.find((m) => m.provider === pin.model!.provider && m.id === pin.model!.id)
			: undefined;
		if (entry) pre[slot] = entry;
	}
	return pre;
}

export function prefillLevelFromPin(
	entry: ModelCatalogEntry,
	pin: { thinkingLevel?: ThinkingLevel } | null | undefined,
): ThinkingLevel {
	return populateLevel(pin?.thinkingLevel, entry.supportedLevels);
}

function SetupKeysBody({
	providers,
	provider,
	value,
	saving,
	error,
	menuOpen,
	onToggleMenu,
	onPick,
	onValue,
	onSave,
	menuAnchor,
}: {
	providers: ProviderKeyInfo[] | undefined;
	provider: ProviderKeyInfo | null;
	value: string;
	saving: boolean;
	error: string | null;
	menuOpen: boolean;
	onToggleMenu: () => void;
	onPick: (provider: ProviderKeyInfo) => void;
	onValue: (value: string) => void;
	onSave: () => void;
	menuAnchor: React.RefObject<HTMLDivElement | null>;
}) {
	return (
		<div className="flex flex-col gap-4 p-6" data-testid="setup-stage-keys">
			<div className="flex flex-col gap-1">
				<label className="font-ui text-xs font-semibold text-foreground">API key provider</label>
				<p className="text-xs text-muted-foreground">
					Choose your AI provider and paste its API key. You’ll pick your models next.
				</p>
			</div>
			<div className="flex flex-col gap-2.5">
				<div ref={menuAnchor} className="relative w-full max-w-md">
					<button
						type="button"
						aria-label="Provider"
						data-testid="setup-key-provider"
						aria-expanded={menuOpen}
						onClick={onToggleMenu}
						className="flex h-10 w-full items-center justify-between rounded-xl border border-border/80 bg-background/80 px-3.5 font-ui text-sm text-foreground transition-[color,background-color,border-color] hover:border-muted-foreground/50 hover:bg-accent focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
					>
						<span className="min-w-0 flex-1 truncate text-left font-medium">
							{provider ? provider.label : "Pick a provider…"}
						</span>
						<ChevronDownIcon
							className={cn(
								"size-3.5 shrink-0 text-ink-3 transition-transform duration-150 ease-out",
								menuOpen && "rotate-180",
							)}
						/>
					</button>
					{menuOpen && (
						<MenuShell
							anchorRef={menuAnchor}
							testid="setup-key-provider-menu"
							preferredSide="down"
							align="left"
							menuClass="flex w-[22rem] max-w-[calc(100vw-1rem)] flex-col rounded-xl border border-border bg-card p-2 text-xs shadow-xl"
						>
							<ProviderMenuList providers={providers ?? []} onPick={onPick} />
						</MenuShell>
					)}
				</div>
				{provider && (
					<div className="flex w-full max-w-md items-center gap-2">
						<input
							type="text"
							value={value}
							onChange={(e) => onValue(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter" && value.trim()) onSave();
							}}
							placeholder="Paste key…"
							aria-label={`${provider.label} key`}
							data-testid="setup-key-input"
							disabled={saving}
							autoFocus
							className="h-10 min-w-0 flex-1 rounded-xl border border-border/80 bg-background/80 px-3.5 font-mono text-xs text-foreground outline-hidden placeholder:text-muted-foreground focus:border-ring focus:ring-1 focus:ring-ring"
						/>
						<button
							type="button"
							onClick={onSave}
							disabled={saving || !value.trim()}
							data-testid="setup-key-save"
							className={cn(
								buttonVariants({ size: "default" }),
								"h-10 rounded-xl px-4 text-xs font-medium shrink-0 disabled:cursor-not-allowed",
							)}
						>
							{saving ? "Saving…" : "Save key"}
						</button>
					</div>
				)}
				{error && (
					<p role="alert" data-testid="setup-key-error" className="text-xs text-miss">
						{error}
					</p>
				)}
			</div>
			<div className="mt-2 border-t border-border/60 pt-4">
				<h3 className="mb-3 font-ui text-xs font-semiboldr text-muted-foreground">Subscriptions</h3>
				<SubscriptionsSection />
			</div>
		</div>
	);
}

export function SetupDialog({
	open,
	onClose,
	onDone,
}: {
	open: boolean;
	onClose: () => void;
	onDone: (models: ModelsSettings) => void;
}) {
	const [body, setBody] = useState<ModelsBody | null>(null);
	const [failed, setFailed] = useState(false);
	const [picked, setPicked] = useState<Partial<Record<ModelSlotName, ModelCatalogEntry>>>({});
	const [levels, setLevels] = useState<Partial<Record<ModelSlotName, ThinkingLevel>>>({});
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [openMenu, setOpenMenu] = useState<{ slot: ModelSlotName; kind: "model" | "thinking" } | null>(null);
	const [keyProviders, setKeyProviders] = useState<ProviderKeyInfo[] | undefined>(undefined);
	const [keyProvider, setKeyProvider] = useState<ProviderKeyInfo | null>(null);
	const [keyValue, setKeyValue] = useState("");
	const [keySaving, setKeySaving] = useState(false);
	const [keyError, setKeyError] = useState<string | null>(null);
	const [keyMenuOpen, setKeyMenuOpen] = useState(false);
	const keyTriggerRef = useRef<HTMLDivElement>(null);

	const [keysTick, setKeysTick] = useState(0);
	useSettingsSaved((section) => {
		if (section === "keys") setKeysTick((t) => t + 1);
	});

	useEffect(() => {
		if (!open) return;
		let cancelled = false;
		setBody(null);
		setPicked({});
		setLevels({});
		setError(null);
		fetch("/api/keys")
			.then((r) => r.json())
			.then((b: { providers?: ProviderKeyInfo[] }) => {
				if (!cancelled) setKeyProviders(b.providers ?? []);
			})
			.catch(() => {
				if (!cancelled) setKeyProviders([]);
			});
		fetch("/api/models")
			.then((r) => {
				if (!r.ok) throw new Error("Catalog unavailable");
				return r.json();
			})
			.then((b: ModelsBody) => {
				if (cancelled) return;
				setBody(b);
				setFailed(false);
				const pre = prefillFromSlots(b.models, b.slots);
				setPicked(pre);
				const preLevels: Partial<Record<ModelSlotName, ThinkingLevel>> = {};
				for (const slot of SLOT_ORDER) {
					const entry = pre[slot];
					if (entry) preLevels[slot] = prefillLevelFromPin(entry, b.slots?.[slot]);
				}
				setLevels(preLevels);
			})
			.catch(() => {
				if (!cancelled) setFailed(true);
			});
		return () => {
			cancelled = true;
		};
	}, [open, keysTick]);

	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (belongsToLayoutAccent(event) || event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			if (keyMenuOpen) {
				setKeyMenuOpen(false);
				return;
			}
			if (openMenu !== null) setOpenMenu(null);
			else onClose();
		};
		const onPointerDown = (e: PointerEvent) => {
			if (!(e.target instanceof Element)) return;
			const t = e.target;
			if (keyMenuOpen) {
				if (t.closest("[data-lanna-menu]") || t.closest('[data-testid="setup-key-provider"]')) return;
				setKeyMenuOpen(false);
			}
			if (openMenu === null) return;
			const triggerTestid =
				openMenu.kind === "model" ? `setup-trigger-${openMenu.slot}` : `setup-thinking-${openMenu.slot}`;
			if (t.closest("[data-lanna-menu]") || t.closest(`[data-testid="${triggerTestid}"]`)) return;
			setOpenMenu(null);
		};
		document.addEventListener("keydown", onKey);
		document.addEventListener("pointerdown", onPointerDown);
		return () => {
			document.removeEventListener("keydown", onKey);
			document.removeEventListener("pointerdown", onPointerDown);
		};
	}, [open, onClose, openMenu, keyMenuOpen]);

	if (!open) return null;

	const stage = failed ? "keys" : setupStage(body ? body.providers : null);
	const allPicked = SLOT_ORDER.every((s) => picked[s]);

	async function saveKey() {
		if (!keyProvider || !keyValue.trim() || keySaving) return;
		setKeySaving(true);
		setKeyError(null);
		const res = await fetch(`/api/keys/${encodeURIComponent(keyProvider.envVar)}`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ value: keyValue }),
		}).catch(() => null);
		setKeySaving(false);
		if (!res || !res.ok) {
			const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
			setKeyError(
				res
					? (body?.error ?? `Couldn't save the key (error ${res.status}). Try again.`)
					: "Couldn't save. Check your connection and try again.",
			);
			return;
		}
		setKeyProvider(null);
		setKeyValue("");
		notifySettingsSaved("keys");
	}

	async function save() {
		if (!allPicked || saving) return;
		setSaving(true);
		setError(null);
		const models: ModelsSettings = {};
		for (const slot of SLOT_ORDER) {
			const level = levels[slot];
			models[slot] = {
				model: { provider: picked[slot]!.provider, id: picked[slot]!.id },
				...(level ? { thinkingLevel: level } : {}),
			};
		}
		const res = await fetch("/api/settings/models", {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(models),
		}).catch(() => null);
		if (!res || !res.ok) {
			setSaving(false);
			setError(
				res
					? `Couldn't save: ${(await res.json().catch(() => ({}))).error ?? res.status}`
					: "Couldn't save. Check your connection and try again.",
			);
			return;
		}
		notifySettingsSaved("models");
		onDone(models);
	}

	if (!open) return null;

	return (
		<Dialog open={open} onClose={onClose}>
			<DialogPortal>
				<DialogOverlay data-testid="setup-backdrop">
					<DialogContent
						aria-label="Set up your models"
						data-testid="setup-dialog"
						className="max-h-[85vh] w-[640px] max-w-[92vw] overflow-hidden p-0"
					>
						<header className="flex shrink-0 items-center justify-between border-b border-border/50 px-6 py-4">
							<div className="flex items-center gap-3">
								<div className="flex size-9 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
									<SlidersIcon className="size-5" />
								</div>
								<div>
									<h2 className="font-ui text-lg font-semibold tracking-tight text-foreground">Set up your models</h2>
									<p className="text-xs text-muted-foreground">Add an AI key, then pick your models</p>
								</div>
							</div>
							<button
								type="button"
								aria-label="Close setup"
								data-testid="setup-close"
								onClick={onClose}
								className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
							>
								<XIcon className="size-4" />
							</button>
						</header>

						{stage === "keys" ? (
							<div className="flex flex-col overflow-y-auto">
								{failed ? (
									<div className="p-6">
										<p className="text-sm text-foreground">
											The list of models could not be loaded. Check your connection, then close this and open it again.
										</p>
									</div>
								) : (
									<SetupKeysBody
										providers={keyProviders}
										provider={keyProvider}
										value={keyValue}
										saving={keySaving}
										error={keyError}
										menuOpen={keyMenuOpen}
										menuAnchor={keyTriggerRef}
										onToggleMenu={() => setKeyMenuOpen((v) => !v)}
										onPick={(p) => {
											setKeyProvider(p);
											setKeyMenuOpen(false);
											setKeyError(null);
										}}
										onValue={setKeyValue}
										onSave={() => void saveKey()}
									/>
								)}
							</div>
						) : (
							<div className="flex flex-col gap-4 overflow-y-auto p-6" data-testid="setup-stage-pickers">
								<p className="text-xs text-muted-foreground">
									Pick the model for each tier. All three are required before chats can start.
								</p>
								{SLOT_ORDER.map((slot) => {
									const entry = picked[slot];
									const level = levels[slot];
									const levelsForEntry = entry?.supportedLevels ?? [];
									const catalog =
										slot === "vision" ? body?.models.filter((m) => m.input.includes("image")) : body?.models;
									return (
										<div key={slot} data-testid={`setup-slot-${slot}`} className="flex flex-col gap-1.5">
											<span className="flex items-center gap-1.5">
												<span className="font-ui text-sm text-foreground">{SLOT_META[slot].label}</span>
												{!body?.slots?.[slot]?.model && !picked[slot] && (
													<span
														data-testid={`setup-needed-${slot}`}
														className="rounded-sm border border-border px-1 py-0.5 text-xs font-normal tracking-wide text-muted-foreground"
													>
														needed
													</span>
												)}
											</span>
											<span className="text-xs text-muted-foreground">{SLOT_META[slot].roster}</span>
											<div className="flex items-center gap-2">
												<div className="relative flex-1">
													<button
														type="button"
														aria-label={`${SLOT_META[slot].label} model`}
														data-testid={`setup-trigger-${slot}`}
														aria-expanded={openMenu?.slot === slot && openMenu.kind === "model"}
														onClick={() =>
															setOpenMenu(
																openMenu?.slot === slot && openMenu.kind === "model" ? null : { slot, kind: "model" },
															)
														}
														className="flex h-7 min-w-40 w-full items-center gap-1 rounded-sm border border-border bg-background px-1.5 font-ui text-xs text-foreground transition-colors hover:border-muted-foreground/50"
													>
														<span className="min-w-0 flex-1 truncate">{entry ? entry.name : "Pick a model…"}</span>
														<ChevronDownIcon
															aria-hidden
															className={cn(
																"size-3.5 shrink-0 text-ink-3 transition-transform duration-150 ease-out",
																openMenu?.slot === slot && openMenu.kind === "model" && "rotate-180",
															)}
														/>
													</button>
													{/* React attaches a host element's ref after its descendants' layout effects run. A ref set in the same commit is still null when a layout effect measures it. */}
													{openMenu?.slot === slot && openMenu.kind === "model" && (
														<MenuShell
															anchorTestid={`setup-trigger-${slot}`}
															testid={`setup-menu-${slot}`}
															preferredSide="down"
															align="left"
															menuClass="flex w-[22rem] max-w-[calc(100vw-1rem)] flex-col rounded-xl border border-border bg-card p-2 text-xs shadow-xl"
														>
															<ModelMenuList
																models={catalog}
																effectiveId={entry?.id}
																effectiveProvider={entry?.provider}
																onPick={(m) => {
																	setPicked((prev) => ({ ...prev, [slot]: m }));
																	setLevels((prev) => ({
																		...prev,
																		[slot]: populateLevel(prev[slot], m.supportedLevels),
																	}));
																	setOpenMenu(null);
																}}
																footer={
																	catalog && catalog.length === 0
																		? "No image-capable models. Add an AI key for a service that has one."
																		: undefined
																}
															/>
														</MenuShell>
													)}
												</div>
												<div className="relative">
													<button
														type="button"
														aria-label={`${SLOT_META[slot].label} thinking`}
														data-testid={`setup-thinking-${slot}`}
														aria-expanded={openMenu?.slot === slot && openMenu.kind === "thinking"}
														disabled={!entry}
														onClick={() =>
															setOpenMenu(
																openMenu?.slot === slot && openMenu.kind === "thinking"
																	? null
																	: { slot, kind: "thinking" },
															)
														}
														className="flex h-7 w-24 items-center gap-1 rounded-sm border border-border bg-background px-1.5 font-ui text-xs text-foreground transition-colors hover:border-muted-foreground/50 disabled:cursor-not-allowed disabled:opacity-40"
													>
														<span className="min-w-0 flex-1 truncate text-left">
															{entry ? (level ? thinkingLabel(level) : "…") : "—"}
														</span>
														<ChevronDownIcon
															aria-hidden
															className={cn(
																"size-3.5 shrink-0 text-ink-3 transition-transform duration-150 ease-out",
																openMenu?.slot === slot && openMenu.kind === "thinking" && "rotate-180",
															)}
														/>
													</button>
													{openMenu?.slot === slot && openMenu.kind === "thinking" && (
														<MenuShell
															anchorTestid={`setup-thinking-${slot}`}
															testid={`setup-thinking-menu-${slot}`}
															preferredSide="down"
															align="left"
															menuClass="flex w-44 flex-col gap-0.5 rounded-xl border border-border bg-card p-2 text-xs shadow-xl"
														>
															<ThinkingMenuList
																levels={levelsForEntry.map(String)}
																effectiveLevel={level}
																onPick={(lv) => {
																	setLevels((prev) => ({ ...prev, [slot]: lv as ThinkingLevel }));
																	setOpenMenu(null);
																}}
															/>
														</MenuShell>
													)}
												</div>
											</div>
										</div>
									);
								})}
								<div className="flex items-center gap-3">
									<button
										type="button"
										data-testid="setup-save"
										disabled={!allPicked || saving}
										onClick={() => void save()}
										className={cn(buttonVariants({ size: "sm" }), "disabled:cursor-not-allowed")}
									>
										{saving ? "Saving…" : "Save models"}
									</button>
									{error && <p className="text-xs text-miss">{error}</p>}
								</div>
							</div>
						)}
					</DialogContent>
				</DialogOverlay>
			</DialogPortal>
		</Dialog>
	);
}
