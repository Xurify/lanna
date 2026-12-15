import { setSubscriptionCredentials } from "../agent/subscription-credentials-registry.ts";
import { fileSubscriptionCredentials } from "../store/subscription-credentials.ts";

export const subscriptionCredentials = fileSubscriptionCredentials();
setSubscriptionCredentials(subscriptionCredentials);
