import { SUBSCRIPTIONS } from "./contracts/subscriptions.ts";

export function subscriptionLabel(qualifiedModel: string | undefined): string | undefined {
	const provider = qualifiedModel?.split(":", 1)[0];
	return SUBSCRIPTIONS.find((plan) => plan.id === provider)?.label;
}

export function isSubscriptionModel(qualifiedModel: string | undefined): boolean {
	return subscriptionLabel(qualifiedModel) !== undefined;
}
