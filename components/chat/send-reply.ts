import { createContext } from "react";

export const SendReply = createContext<((text: string) => void) | null>(null);
